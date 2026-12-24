/**
 * Pesanan di panel admin (PRD "Panel admin", baris Pesanan).
 *
 * - Tambah: lewat layar loket (lihat loket.ts).
 * - Ubah: kontak pemesan, nama penumpang, dan jadwal (pindah ke keberangkatan lain).
 * - Hapus: tidak ada. Pesanan dibatalkan dengan alasan, dan baris-barisnya tetap tersimpan (Aturan 12).
 *
 * Setiap fungsi memeriksa izin `pesanan:kelola` di server (Aturan 11) dan menulis log audit serta
 * riwayat pesanan di transaksi yang sama dengan perubahannya (Aturan 12).
 *
 * Yang sengaja tidak bisa dilakukan dari sini:
 * - mengubah harga atau status secara manual: status hanya berubah lewat sistem (PRD "Alur pemesanan");
 * - memindahkan pesanan ke keberangkatan dengan tarif berbeda: selisih harga adalah keputusan
 *   bisnis yang belum ada di PRD, jadi pesanan seperti itu dibatalkan lalu dijual lagi;
 * - mengubah apa pun setelah bus berangkat dari kota naik atau setelah penumpang naik.
 */
import { and, asc, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, KODE_PG, sebagaiGalatPg } from "@/db/klien";
import { kota, pengiriman, perjalananKota, peristiwaPesanan, pesanan, tiket, type Pesanan, type StatusPesanan } from "@/db/skema";
import { bungkusDaftar, PER_HALAMAN, polaCari, type HasilDaftar } from "@/lib/daftar";
import { GalatAturan, GalatKursiDiambil, GalatTidakDitemukan, GalatValidasi, type GalatKolom } from "@/lib/galat";
import { normalKode, normalTelepon, STATUS_PESANAN } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggalPanjang, tambahHari, tanggalSah, tanggalWib, wibKeUtc } from "@/lib/waktu";
import { catatAudit } from "../audit";
import { wajibIzin } from "../izin";
import { log } from "../log";
import { email as skemaEmail, namaOrang, teks, telepon as skemaTelepon, urai, z } from "../validasi";
import type { AktorMungkin } from "./bersama";
import { siapkanPenjualan } from "./jual";
import { pindahkanTiketTerjual } from "./pembayaran";
import { cariPerjalanan, rincianRuas, type PilihanPerjalanan } from "./pencarian";
import { antrekanKabar, antrekanTiket, prosesAntrean } from "./pengiriman";
import { batalkanDalamTx, hitungBatal, tutupBayarSebelumBatal, type DataBatal, type HasilBatal } from "./pesanan";
import { muatRincian, type RincianPesanan } from "./rincian";
import { jamBasisData, kunciPerjalanan, kursiBentrok, lepasKunciPerjalanan, muatRuas } from "./ruas";

type Opsi = { sekarang?: Date };

const naik = alias(perjalananKota, "naik");
const turun = alias(perjalananKota, "turun");
const kotaNaik = alias(kota, "kota_naik");
const kotaTurun = alias(kota, "kota_turun");

const alasan = teks("Alasan", 200).pipe(z.string().min(5, "Alasan minimal 5 karakter, supaya bisa dipahami orang lain yang membaca riwayatnya."));
const kodePesanan = z.string({ error: "Pesanan tidak dikenali." }).transform((v, ctx) => {
  const kode = normalKode(v);
  if (!kode) {
    ctx.addIssue({ code: "custom", message: "Pesanan tidak dikenali." });
    return z.NEVER;
  }
  return kode;
});

async function pesananDari(kode: unknown): Promise<Pesanan> {
  const normal = typeof kode === "string" ? normalKode(kode) : null;
  if (!normal) throw new GalatTidakDitemukan("Pesanan");
  const [p] = await db.select().from(pesanan).where(eq(pesanan.kodeBooking, normal));
  if (!p) throw new GalatTidakDitemukan("Pesanan");
  return p;
}

const tulisBerangkat = (saat: Date) => `${formatTanggalPanjang(tanggalWib(saat))}, ${formatJam(saat)} WIB`;

/** Pesan tidak boleh menahan perubahan yang sudah tersimpan; worker mengulanginya. */
async function kirimSegera(pesananId: string, opsi: Opsi): Promise<void> {
  try {
    await prosesAntrean({ pesananId, sekarang: opsi.sekarang });
  } catch (e) {
    log.waspada("pengiriman.ditunda", "pesan perubahan pesanan belum terkirim; worker akan mencobanya lagi", {}, e);
  }
}

// ---------------------------------------------------------------------------
// Daftar dan rincian
// ---------------------------------------------------------------------------

export type BarisPesananStaf = {
  kode: string;
  status: StatusPesanan;
  kanal: "web" | "loket";
  namaPemesan: string;
  telepon: string;
  kotaNaik: string;
  kotaTurun: string;
  berangkatPada: Date;
  jumlahTiket: number;
  total: number;
  dibuatPada: Date;
};

export type SaringPesanan = { q?: string; status?: string; kanal?: string; tanggal?: string; halaman?: number };

/**
 * Semua pesanan, terbaru lebih dulu. Pencarian mencocokkan kode booking, nama pemesan, nama
 * penumpang, email, dan nomor telepon; `tanggal` adalah tanggal berangkat di kota naik (WIB).
 */
export async function daftarPesanan(aktor: AktorMungkin, saring: SaringPesanan = {}): Promise<HasilDaftar<BarisPesananStaf>> {
  wajibIzin(aktor, "pesanan:kelola");
  const halaman = saring.halaman ?? 1;
  const q = saring.q?.trim() ?? "";
  const telp = q ? normalTelepon(q) : null;
  const status = STATUS_PESANAN.find((s) => s === saring.status);
  const kanal = saring.kanal === "web" || saring.kanal === "loket" ? saring.kanal : undefined;
  const tanggal = saring.tanggal && tanggalSah(saring.tanggal) ? saring.tanggal : undefined;

  const syarat = and(
    q
      ? or(
          ilike(pesanan.kodeBooking, polaCari(q)),
          ilike(pesanan.namaPemesan, polaCari(q)),
          ilike(pesanan.email, polaCari(q)),
          ilike(pesanan.telepon, polaCari(q)),
          telp ? eq(pesanan.telepon, telp) : undefined,
          sql`EXISTS (SELECT 1 FROM tiket t WHERE t.pesanan_id = ${pesanan.id} AND t.nama_penumpang ILIKE ${polaCari(q)})`,
        )
      : undefined,
    status ? eq(pesanan.status, status) : undefined,
    kanal ? eq(pesanan.kanal, kanal) : undefined,
    tanggal ? and(gte(naik.berangkatPada, wibKeUtc(tanggal, "00:00")), lt(naik.berangkatPada, wibKeUtc(tambahHari(tanggal, 1), "00:00"))) : undefined,
  );
  const dasar = () =>
    db
      .select({
        kode: pesanan.kodeBooking,
        status: pesanan.status,
        kanal: pesanan.kanal,
        namaPemesan: pesanan.namaPemesan,
        telepon: pesanan.telepon,
        kotaNaik: kotaNaik.nama,
        kotaTurun: kotaTurun.nama,
        berangkatPada: naik.berangkatPada,
        jumlahTiket: sql<number>`(SELECT count(*)::int FROM tiket t WHERE t.pesanan_id = ${pesanan.id})`,
        total: pesanan.total,
        dibuatPada: pesanan.dibuatPada,
      })
      .from(pesanan)
      .innerJoin(naik, and(eq(naik.perjalananId, pesanan.perjalananId), eq(naik.urutan, pesanan.urutanNaik)))
      .innerJoin(turun, and(eq(turun.perjalananId, pesanan.perjalananId), eq(turun.urutan, pesanan.urutanTurun)))
      .innerJoin(kotaNaik, eq(kotaNaik.id, naik.kotaId))
      .innerJoin(kotaTurun, eq(kotaTurun.id, turun.kotaId));

  const [baris, [jumlah]] = await Promise.all([
    dasar()
      .where(syarat)
      .orderBy(desc(pesanan.dibuatPada), desc(pesanan.id))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(pesanan)
      .innerJoin(naik, and(eq(naik.perjalananId, pesanan.perjalananId), eq(naik.urutan, pesanan.urutanNaik)))
      .where(syarat),
  ]);
  return bungkusDaftar(
    baris.map((b) => ({ ...b, berangkatPada: b.berangkatPada! })),
    jumlah?.n ?? 0,
    halaman,
  );
}

export type RiwayatPesanan = { jenis: string; keterangan: string; waktu: Date };

export type PesananStaf = {
  rincian: RincianPesanan;
  riwayat: RiwayatPesanan[];
  /** Nilai refund bila dibatalkan sekarang, dihitung dengan aturan yang sama dengan penumpang. */
  batal: DataBatal;
  /** Kontak, nama penumpang, dan jadwal hanya bisa diubah selama tiket masih bisa dipakai. */
  bisaDiubah: boolean;
  halanganUbah: string | null;
  jadwalDiubahPada: Date | null;
};

function halanganUbah(r: RincianPesanan, sekarang: Date): string | null {
  if (r.status !== "terbit" && r.status !== "menunggu_bayar") return "Pesanan ini sudah tidak berlaku, jadi tidak bisa diubah.";
  if (r.statusPerjalanan !== "terjadwal") return "Perjalanan pesanan ini dibatalkan.";
  if (r.tiket.some((t) => t.statusNaik === "naik")) return "Penumpang pesanan ini sudah naik bus.";
  if (r.berangkatPada <= sekarang) return "Bus sudah berangkat dari kota naik.";
  return null;
}

export async function ambilPesananStaf(aktor: AktorMungkin, kode: unknown, opsi: Opsi = {}): Promise<PesananStaf> {
  wajibIzin(aktor, "pesanan:kelola");
  const p = await pesananDari(kode);
  const sekarang = opsi.sekarang ?? new Date();
  const [rincian, riwayat, batal] = await Promise.all([
    muatRincian(db, p, sekarang),
    db
      .select({ jenis: peristiwaPesanan.jenis, keterangan: peristiwaPesanan.keterangan, waktu: peristiwaPesanan.waktu })
      .from(peristiwaPesanan)
      .where(eq(peristiwaPesanan.pesananId, p.id))
      .orderBy(desc(peristiwaPesanan.waktu), desc(peristiwaPesanan.id)),
    hitungBatal(db, p, sekarang),
  ]);
  const halangan = halanganUbah(rincian, sekarang);
  return { rincian, riwayat, batal, bisaDiubah: halangan === null, halanganUbah: halangan, jadwalDiubahPada: p.jadwalDiubahPada };
}

// ---------------------------------------------------------------------------
// Ubah: kontak pemesan
// ---------------------------------------------------------------------------

const emailBolehKosong = z
  .string({ error: "Email harus berupa teks." })
  .trim()
  .toLowerCase()
  .max(254, "Email terlalu panjang.")
  .nullish()
  .transform((v) => (v ? v : null))
  .pipe(z.union([z.null(), skemaEmail]));

const skemaKontak = z.object({
  kode: kodePesanan,
  namaPemesan: namaOrang("Nama pemesan"),
  email: emailBolehKosong,
  telepon: skemaTelepon,
  alasan,
});

/**
 * Membetulkan kontak pemesan, misalnya nomor yang salah ketik di loket. Tautan tiket yang sudah
 * dikirim ke kontak lama dimatikan (versi akses naik), dan e-tiket dikirim lagi ke kontak baru.
 */
export async function ubahKontakPesanan(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<{ pesan: string }> {
  wajibIzin(aktor, "pesanan:kelola");
  const data = urai(skemaKontak, masukan);
  const awal = await pesananDari(data.kode);

  const hasil = await db.transaction(async (tx) => {
    const [p] = await tx.select().from(pesanan).where(eq(pesanan.id, awal.id)).for("update");
    if (!p) throw new GalatTidakDitemukan("Pesanan");
    const sekarang = opsi.sekarang ?? (await jamBasisData(tx));
    const halangan = halanganUbah(await muatRincian(tx, p, sekarang), sekarang);
    if (halangan) throw new GalatAturan(`${halangan} Kontaknya tidak bisa diubah lagi.`);
    // ATURAN 8: pesanan web wajib punya email, karena e-tiketnya dikirim ke sana.
    if (p.kanal === "web" && !data.email) throw new GalatValidasi({ email: ["Pesanan dari web wajib punya email."] });

    const berubah = { nama: p.namaPemesan !== data.namaPemesan, email: p.email !== data.email, telepon: p.telepon !== data.telepon };
    if (!berubah.nama && !berubah.email && !berubah.telepon) throw new GalatValidasi({ _: ["Tidak ada yang berubah."] });
    const kontakBerubah = berubah.email || berubah.telepon;

    const [baru] = await tx
      .update(pesanan)
      .set({ namaPemesan: data.namaPemesan, email: data.email, telepon: data.telepon, ...(kontakBerubah ? { versiAkses: p.versiAkses + 1 } : {}) })
      .where(eq(pesanan.id, p.id))
      .returning();
    const bagian = [berubah.nama ? "nama pemesan" : null, berubah.email ? "email" : null, berubah.telepon ? "nomor telepon" : null].filter(Boolean).join(", ");
    await tx.insert(peristiwaPesanan).values({
      pesananId: p.id,
      jenis: "kontak_diubah",
      // Riwayat pesanan terbaca pemesan; isi kontak lama dan baru hanya ada di log audit.
      keterangan: `Admin ${aktor.nama} mengubah ${bagian}.${kontakBerubah ? " Tautan tiket lama dimatikan." : ""} Alasan: ${data.alasan}.`,
      waktu: sekarang,
    });
    await catatAudit(tx, aktor, {
      aksi: "ubah",
      entitas: "pesanan",
      entitasId: p.kodeBooking,
      ringkasan: `Mengubah ${bagian} pesanan ${p.kodeBooking}. Alasan: ${data.alasan}`,
      sebelum: { namaPemesan: p.namaPemesan, email: p.email, telepon: p.telepon },
      sesudah: { namaPemesan: data.namaPemesan, email: data.email, telepon: data.telepon },
    });
    // Kontak lama mungkin milik orang lain. Pesan yang masih antre (misalnya menunggu dicoba lagi)
    // dialihkan ke kontak baru, supaya tidak ada lagi yang terkirim ke kontak lama.
    const antre = and(eq(pengiriman.pesananId, p.id), eq(pengiriman.status, "antre"));
    if (berubah.telepon) await tx.update(pengiriman).set({ tujuan: data.telepon }).where(and(antre, inArray(pengiriman.kanal, ["whatsapp", "sms"])));
    if (berubah.email) {
      await tx
        .update(pengiriman)
        .set(data.email ? { tujuan: data.email } : { status: "gagal", cobaBerikutPada: null, galatTerakhir: "Email dihapus dari pesanan oleh admin." })
        .where(and(antre, eq(pengiriman.kanal, "email")));
    }
    // E-tiket dikirim lagi hanya ke kontak yang berubah, kecuali e-tiket untuk kanal itu memang masih antre.
    const tiketAntre = new Set(
      (await tx.select({ kanal: pengiriman.kanal }).from(pengiriman).where(and(antre, eq(pengiriman.jenis, "tiket")))).map((k) => (k.kanal === "sms" ? "whatsapp" : k.kanal)),
    );
    const berganti = [berubah.email && data.email ? ("email" as const) : null, berubah.telepon ? ("whatsapp" as const) : null].filter((k) => k !== null);
    const kanal = berganti.filter((k) => !tiketAntre.has(k));
    const kirim = p.status === "terbit" && berganti.length > 0;
    if (p.status === "terbit" && kanal.length > 0) await antrekanTiket(tx, baru!, sekarang, "kirim_ulang", kanal);
    return { id: p.id, kirim, kontakBerubah };
  });

  if (hasil.kirim) await kirimSegera(hasil.id, opsi);
  return { pesan: hasil.kirim ? "Kontak disimpan. E-tiket dikirim ke kontak yang baru." : "Kontak disimpan." };
}

// ---------------------------------------------------------------------------
// Ubah: nama penumpang
// ---------------------------------------------------------------------------

const skemaNama = z.object({
  kode: kodePesanan,
  penumpang: z
    .array(z.object({ tiketId: z.uuid("Tiket tidak dikenali."), nama: namaOrang("Nama penumpang") }), { error: "Isi nama penumpang." })
    .min(1, "Isi nama penumpang.")
    .max(20, "Terlalu banyak penumpang."),
  alasan,
});

/** Membetulkan nama penumpang pada tiket yang masih berlaku. QR tidak berubah, jadi e-tiket yang sudah dipegang tetap bisa dipakai. */
export async function ubahNamaPenumpang(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<{ pesan: string }> {
  wajibIzin(aktor, "pesanan:kelola");
  const data = urai(skemaNama, masukan);
  const awal = await pesananDari(data.kode);

  const jumlah = await db.transaction(async (tx) => {
    await kunciPerjalanan(tx, awal.perjalananId);
    const [p] = await tx.select().from(pesanan).where(eq(pesanan.id, awal.id)).for("update");
    if (!p) throw new GalatTidakDitemukan("Pesanan");
    const sekarang = opsi.sekarang ?? (await jamBasisData(tx));
    const halangan = halanganUbah(await muatRincian(tx, p, sekarang), sekarang);
    if (halangan) throw new GalatAturan(`${halangan} Nama penumpangnya tidak bisa diubah lagi.`);

    const milik = await tx.select().from(tiket).where(eq(tiket.pesananId, p.id)).for("update");
    const kolom: GalatKolom = {};
    const ubah: { id: string; kursi: string; dari: string; ke: string }[] = [];
    data.penumpang.forEach((m, i) => {
      const t = milik.find((x) => x.id === m.tiketId);
      if (!t || (t.status !== "terjual" && t.status !== "terkunci")) kolom[`penumpang.${i}.nama`] = ["Tiket ini sudah tidak berlaku."];
      else if (t.namaPenumpang !== m.nama) ubah.push({ id: t.id, kursi: t.nomorKursi, dari: t.namaPenumpang, ke: m.nama });
    });
    if (Object.keys(kolom).length > 0) throw new GalatValidasi(kolom);
    if (ubah.length === 0) throw new GalatValidasi({ _: ["Tidak ada nama yang berubah."] });

    for (const u of ubah) await tx.update(tiket).set({ namaPenumpang: u.ke }).where(eq(tiket.id, u.id));
    const kursi = ubah.map((u) => u.kursi).join(", ");
    await tx.insert(peristiwaPesanan).values({
      pesananId: p.id,
      jenis: "nama_diubah",
      keterangan: `Admin ${aktor.nama} membetulkan nama penumpang kursi ${kursi}. Alasan: ${data.alasan}.`,
      waktu: sekarang,
    });
    await catatAudit(tx, aktor, {
      aksi: "ubah",
      entitas: "pesanan",
      entitasId: p.kodeBooking,
      ringkasan: `Membetulkan nama penumpang kursi ${kursi} pada pesanan ${p.kodeBooking}. Alasan: ${data.alasan}`,
      sebelum: Object.fromEntries(ubah.map((u) => [u.kursi, u.dari])),
      sesudah: Object.fromEntries(ubah.map((u) => [u.kursi, u.ke])),
    });
    return ubah.length;
  });
  return { pesan: `${jumlah} nama penumpang disimpan.` };
}

// ---------------------------------------------------------------------------
// Ubah: jadwal (pindah ke keberangkatan lain)
// ---------------------------------------------------------------------------

export type CalonPindah = PilihanPerjalanan & { hargaSama: boolean; ini: boolean };

export type PilihanPindah = {
  kode: string;
  tanggal: string;
  hargaPerKursi: number;
  jumlahKursi: number;
  kursiKini: string[];
  calon: CalonPindah[];
};

/** Keberangkatan pada satu tanggal untuk pasangan kota yang sama dengan pesanan, dengan sisa kursinya. */
export async function pilihanPindah(aktor: AktorMungkin, kode: unknown, tanggal: string, opsi: Opsi = {}): Promise<PilihanPindah> {
  wajibIzin(aktor, "pesanan:kelola");
  const p = await pesananDari(kode);
  const sekarang = opsi.sekarang ?? new Date();
  const r = await muatRincian(db, p, sekarang);
  const berlaku = r.tiket.filter((t) => t.status === "terjual");
  const hargaPerKursi = berlaku[0]?.harga ?? 0;
  const hasil = await cariPerjalanan({ asalId: r.kotaNaik.id, tujuanId: r.kotaTurun.id, tanggal, penumpang: Math.max(1, berlaku.length) }, { sekarang, kanal: "loket" });
  return {
    kode: r.kode,
    tanggal: hasil.tanggal,
    hargaPerKursi,
    jumlahKursi: berlaku.length,
    kursiKini: berlaku.map((t) => t.nomorKursi),
    calon: hasil.perjalanan.map((c) => ({ ...c, hargaSama: c.harga === hargaPerKursi, ini: c.perjalananId === r.perjalananId })),
  };
}

export type KursiPindah = { perjalananId: number; berangkatPada: Date; tibaPada: Date; kelas: string; nomorPolisi: string; harga: number | null; kosong: string[] };

/** Kursi yang kosong pada keberangkatan tujuan untuk ruas pesanan ini. Null bila keberangkatan itu tidak melewati kedua kotanya. */
export async function kursiUntukPindah(aktor: AktorMungkin, kode: unknown, perjalananId: number, opsi: Opsi = {}): Promise<KursiPindah | null> {
  wajibIzin(aktor, "pesanan:kelola");
  const p = await pesananDari(kode);
  const asal = await muatRuas(db, p.perjalananId, p.urutanNaik, p.urutanTurun);
  if (!asal) return null;
  const tujuan = await ruasSepadan(perjalananId, asal.kotaNaik.id, asal.kotaTurun.id);
  if (!tujuan) return null;
  const r = await rincianRuas({ perjalananId, urutanNaik: tujuan.urutanNaik, urutanTurun: tujuan.urutanTurun }, { sekarang: opsi.sekarang, kanal: "loket" });
  if (!r) return null;
  return {
    perjalananId,
    berangkatPada: r.ruas.berangkatPada,
    tibaPada: r.ruas.tibaPada,
    kelas: r.ruas.kelas,
    nomorPolisi: r.ruas.nomorPolisi,
    harga: r.harga,
    kosong: r.denah.kursi.filter((k) => !k.terisi).map((k) => k.nomor),
  };
}

/** Urutan kota naik dan turun pada perjalanan lain untuk pasangan kota yang sama. */
async function ruasSepadan(perjalananId: number, kotaNaikId: number, kotaTurunId: number): Promise<{ urutanNaik: number; urutanTurun: number } | null> {
  const baris = await db
    .select({ urutan: perjalananKota.urutan, kotaId: perjalananKota.kotaId })
    .from(perjalananKota)
    .where(and(eq(perjalananKota.perjalananId, perjalananId), inArray(perjalananKota.kotaId, [kotaNaikId, kotaTurunId])))
    .orderBy(asc(perjalananKota.urutan));
  const n = baris.find((b) => b.kotaId === kotaNaikId);
  const t = baris.find((b) => b.kotaId === kotaTurunId);
  return n && t && n.urutan < t.urutan ? { urutanNaik: n.urutan, urutanTurun: t.urutan } : null;
}

const skemaPindah = z
  .object({
    kode: kodePesanan,
    perjalananId: z.number({ error: "Pilih keberangkatan tujuan." }).int().positive(),
    kursi: z
      .array(
        z.object({
          tiketId: z.uuid("Tiket tidak dikenali."),
          nomor: z
            .string({ error: "Pilih kursi." })
            .trim()
            .toUpperCase()
            .regex(/^[A-Z0-9]{1,4}$/, "Pilih kursi."),
        }),
        { error: "Pilih kursi untuk tiap penumpang." },
      )
      .min(1, "Pilih kursi untuk tiap penumpang."),
    alasan,
  })
  .superRefine((v, ctx) => {
    const nomor = v.kursi.map((k) => k.nomor);
    if (new Set(nomor).size !== nomor.length) ctx.addIssue({ code: "custom", path: ["kursi"], message: "Satu kursi hanya untuk satu penumpang." });
  });

export type HasilPindah = { pesan: string; kursi: string[] };

/**
 * Memindahkan pesanan yang tiketnya sudah terbit ke keberangkatan lain untuk pasangan kota yang
 * sama. Harga yang sudah dibayar tidak berubah (Aturan 6), jadi keberangkatan tujuan harus
 * bertarif sama. Token QR tidak berubah: e-tiket yang sudah dipegang penumpang tetap berlaku
 * dan menampilkan jam serta kursi yang baru.
 *
 * ATURAN 1: kursi di keberangkatan tujuan dijaga exclusion constraint yang sama dengan penjualan.
 */
export async function pindahkanPesanan(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<HasilPindah> {
  wajibIzin(aktor, "pesanan:kelola");
  const data = urai(skemaPindah, masukan);
  const awal = await pesananDari(data.kode);
  if (awal.perjalananId === data.perjalananId) throw new GalatValidasi({ perjalananId: ["Pesanan ini sudah di keberangkatan itu. Untuk mengganti kursi, pakai halaman perjalanan."] });
  const diminta = data.kursi.map((k) => k.nomor).sort();

  let hasil: HasilPindah & { id: string };
  try {
    hasil = await db.transaction(async (tx) => {
      // Dua perjalanan dikunci berurutan menurut id, supaya dua pemindahan yang berlawanan arah tidak saling menunggu.
      for (const id of [awal.perjalananId, data.perjalananId].sort((a, b) => a - b)) await kunciPerjalanan(tx, id);
      const [p] = await tx.select().from(pesanan).where(eq(pesanan.id, awal.id)).for("update");
      if (!p || p.perjalananId !== awal.perjalananId) throw new GalatAturan("Pesanan ini baru saja berubah. Muat ulang halaman.");
      const sekarang = opsi.sekarang ?? (await jamBasisData(tx));
      if (p.status !== "terbit") throw new GalatAturan("Hanya pesanan yang tiketnya sudah terbit yang bisa dipindahkan.");
      const lama = await muatRincian(tx, p, sekarang);
      const halangan = halanganUbah(lama, sekarang);
      if (halangan) throw new GalatAturan(`${halangan} Pesanan tidak bisa dipindahkan.`);

      const milik = await tx.select().from(tiket).where(eq(tiket.pesananId, p.id)).for("update");
      const berlaku = milik.filter((t) => t.status === "terjual");
      const kolom: GalatKolom = {};
      if (data.kursi.length !== berlaku.length || berlaku.some((t) => !data.kursi.some((k) => k.tiketId === t.id))) kolom.kursi = ["Pilih satu kursi untuk tiap penumpang yang tiketnya masih berlaku."];
      if (Object.keys(kolom).length > 0) throw new GalatValidasi(kolom);

      const sepadan = await ruasSepadan(data.perjalananId, lama.kotaNaik.id, lama.kotaTurun.id);
      if (!sepadan) throw new GalatValidasi({ perjalananId: [`Keberangkatan itu tidak melayani ${lama.kotaNaik.nama} – ${lama.kotaTurun.nama}.`] });
      // Pemeriksaan yang sama dengan menjual di loket: perjalanan jalan, belum berangkat, titik naik aktif, kursi ada di bus, bertarif.
      const siap = await siapkanPenjualan(
        tx,
        { perjalananId: data.perjalananId, urutanNaik: sepadan.urutanNaik, urutanTurun: sepadan.urutanTurun, titikNaikId: p.titikNaikId, titikTurunId: p.titikTurunId, kursi: diminta },
        sekarang,
        "loket",
      );
      const beda = berlaku.find((t) => t.harga !== siap.hargaPerKursi);
      if (beda) {
        throw new GalatAturan(
          `Tarif keberangkatan itu ${formatRupiah(siap.hargaPerKursi)} per kursi, sedangkan pesanan ini dibayar ${formatRupiah(beda.harga)} per kursi. Pesanan hanya bisa dipindahkan ke keberangkatan bertarif sama; untuk tarif berbeda, batalkan pesanan lalu jual lagi.`,
        );
      }

      // ATURAN 2: lepas kunci kedaluwarsa di transaksi yang sama, sebelum kursi tujuan diambil.
      await lepasKunciPerjalanan(tx, data.perjalananId, sekarang);
      const bentrok = await kursiBentrok(tx, { perjalananId: data.perjalananId, urutanNaik: sepadan.urutanNaik, urutanTurun: sepadan.urutanTurun, kursi: diminta });
      if (bentrok.length > 0) throw new GalatKursiDiambil(bentrok);

      // Tiket yang sudah terjual hanya boleh disentuh layanan pembayaran (Aturan 3).
      await pindahkanTiketTerjual(tx, p, { perjalananId: data.perjalananId, urutanNaik: sepadan.urutanNaik, urutanTurun: sepadan.urutanTurun, kursi: data.kursi });

      const dari = `${tulisBerangkat(lama.berangkatPada)}, kursi ${berlaku.map((t) => t.nomorKursi).sort().join(", ")}`;
      const ke = `${tulisBerangkat(siap.ruas.berangkatPada)}, kursi ${diminta.join(", ")}`;
      await tx.insert(peristiwaPesanan).values({
        pesananId: p.id,
        jenis: "jadwal_dipindah",
        keterangan: `Admin ${aktor.nama} memindahkan pesanan dari ${dari} ke ${ke}. Alasan: ${data.alasan}.`,
        data: { dariPerjalananId: lama.perjalananId, kePerjalananId: data.perjalananId },
        waktu: sekarang,
      });
      await antrekanKabar(tx, p, sekarang, "jadwal_dipindah", { dari: tulisBerangkat(lama.berangkatPada), alasan: data.alasan });
      await catatAudit(tx, aktor, {
        aksi: "ubah",
        entitas: "pesanan",
        entitasId: p.kodeBooking,
        ringkasan: `Memindahkan pesanan ${p.kodeBooking} (${lama.kotaNaik.nama} – ${lama.kotaTurun.nama}) dari ${dari} ke ${ke}. Alasan: ${data.alasan}`,
        sebelum: { perjalananId: lama.perjalananId, urutanNaik: lama.urutanNaik, urutanTurun: lama.urutanTurun, kursi: berlaku.map((t) => t.nomorKursi).sort() },
        sesudah: { perjalananId: data.perjalananId, urutanNaik: sepadan.urutanNaik, urutanTurun: sepadan.urutanTurun, kursi: diminta },
      });
      return { id: p.id, kursi: diminta, pesan: `Pesanan dipindahkan ke ${ke}. Penumpang diberi tahu.` };
    });
  } catch (e) {
    const pg = sebagaiGalatPg(e);
    // ATURAN 1: exclusion constraint tetap penjaga terakhir.
    if (pg?.code === KODE_PG.eksklusiDilanggar || pg?.code === KODE_PG.kebuntuan) throw new GalatKursiDiambil(diminta);
    throw e;
  }
  await kirimSegera(hasil.id, opsi);
  return { pesan: hasil.pesan, kursi: hasil.kursi };
}

// ---------------------------------------------------------------------------
// "Hapus": batalkan dengan alasan
// ---------------------------------------------------------------------------

const skemaBatalStaf = z.object({
  kode: kodePesanan,
  /** Nilai refund yang dilihat admin sebelum menyetujui; 0 untuk pesanan yang belum dibayar. */
  nilaiDisetujui: z.number({ error: "Nilai refund tidak terbaca." }).int().nonnegative(),
  alasan,
});

/**
 * Membatalkan pesanan atas nama pemesan, dengan alasan yang tercatat. Aturan refundnya sama
 * dengan pembatalan oleh penumpang (P-09): admin tidak bisa memberi persentase lain dari sini.
 * Dananya dikirim Keuangan lewat daftar refund (O-07).
 */
export async function batalkanPesananStaf(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<HasilBatal & { pesan: string }> {
  wajibIzin(aktor, "pesanan:kelola");
  const data = urai(skemaBatalStaf, masukan);
  const awal = await pesananDari(data.kode);
  await tutupBayarSebelumBatal(awal, opsi);

  const hasil = await db.transaction(async (tx) => {
    const h = await batalkanDalamTx(tx, awal, { nilaiDisetujui: data.nilaiDisetujui, sekarang: opsi.sekarang, staf: { nama: aktor.nama, alasan: data.alasan } });
    await catatAudit(tx, aktor, {
      aksi: "batalkan",
      entitas: "pesanan",
      entitasId: awal.kodeBooking,
      ringkasan: `Membatalkan pesanan ${awal.kodeBooking}${h.nilaiRefund > 0 ? ` dengan refund ${formatRupiah(h.nilaiRefund)}` : " tanpa refund"}. Alasan: ${data.alasan}`,
      sebelum: { status: awal.status },
      sesudah: { status: h.status, nilaiRefund: h.nilaiRefund },
    });
    return h;
  });
  return { ...hasil, pesan: hasil.nilaiRefund > 0 ? `Pesanan dibatalkan. Refund ${formatRupiah(hasil.nilaiRefund)} masuk ke daftar Keuangan.` : "Pesanan dibatalkan." };
}
