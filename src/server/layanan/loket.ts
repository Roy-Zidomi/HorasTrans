/**
 * Penjualan tunai di loket dan agen (O-03).
 *
 * - Stok kursi sama dengan web: tiket loket masuk ke tabel yang sama dan dijaga exclusion
 *   constraint yang sama (Aturan 1), dengan urutan kunci yang sama (lihat ruas.ts). Kursi yang
 *   terjual di loket langsung tertutup di web untuk ruas yang tumpang tindih.
 * - Loket menjual sampai bus meninggalkan kota naik; batas 60 menit hanya berlaku di web
 *   (PRD "Batas penjualan").
 * - ATURAN 3: tiket terbit setelah petugas mencatat uang tunai. Pesanan, pembayaran tunai, dan
 *   penerbitan tiket ditulis dalam satu transaksi; tidak ada pesanan loket yang "menunggu bayar".
 * - ATURAN 6: harga dihitung di server dari tabel tarif dan disalin ke pesanan.
 * - PRD "Pengguna dan peran": petugas loket hanya melihat penjualannya sendiri.
 */
import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, KODE_PG, sebagaiGalatPg, type Tx } from "@/db/klien";
import { kota, pembayaran, pengguna, peristiwaPesanan, perjalananKota, pesanan, tiket, type StatusPesanan } from "@/db/skema";
import { GalatAplikasi, GalatKursiDiambil, GalatTidakDitemukan, GalatValidasi } from "@/lib/galat";
import { MAKS_PENUMPANG } from "@/lib/penjualan";
import { normalKode } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { hariIniWib, tambahHari, tambahMenit, tanggalSah, wibKeUtc } from "@/lib/waktu";
import { catatAudit } from "../audit";
import { tokenAcak } from "../auth/token";
import { wajibIzin } from "../izin";
import { email as skemaEmail, idPilihan, namaOrang, telepon as skemaTelepon, urai, z } from "../validasi";
import type { AktorMungkin } from "./bersama";
import { kodeBookingBaru, siapkanPenjualan } from "./jual";
import { terbitkanTunai } from "./pembayaran";
import { cariPerjalanan, pilihanPencarian, rincianRuas, type HasilCari, type KotaPilihan, type RincianRuas } from "./pencarian";
import { prosesAntrean } from "./pengiriman";
import { muatRincian, type RincianPesanan } from "./rincian";
import { jamBasisData, kunciPerjalanan, kursiBentrok, lepasKunciPerjalanan } from "./ruas";
import { log } from "../log";

// ---------------------------------------------------------------------------
// Mencari keberangkatan dan kursi
// ---------------------------------------------------------------------------

export type PilihanLoket = { kota: KotaPilihan[]; pasangan: [number, number][]; kotaTugasId: number | null };

/** Kota dan pasangan asal-tujuan untuk form loket. Kota tugas petugas menjadi kota asal bawaan. */
export async function pilihanLoket(aktor: AktorMungkin): Promise<PilihanLoket> {
  wajibIzin(aktor, "loket:jual");
  return { ...(await pilihanPencarian({ kanal: "loket" })), kotaTugasId: aktor.kotaTugasId };
}

/** Keberangkatan yang masih bisa dijual di loket: sampai bus meninggalkan kota naik. */
export async function cariUntukLoket(aktor: AktorMungkin, masukan: unknown, opsi: { sekarang?: Date } = {}): Promise<HasilCari> {
  wajibIzin(aktor, "loket:jual");
  return cariPerjalanan(masukan, { ...opsi, kanal: "loket" });
}

/** Denah kursi dan titik naik untuk satu ruas, dengan batas penjualan loket. */
export async function ruasUntukLoket(aktor: AktorMungkin, masukan: unknown, opsi: { sekarang?: Date } = {}): Promise<RincianRuas | null> {
  wajibIzin(aktor, "loket:jual");
  return rincianRuas(masukan, { ...opsi, kanal: "loket" });
}

// ---------------------------------------------------------------------------
// Menjual
// ---------------------------------------------------------------------------

/** Batas wajar uang yang diterima untuk satu pesanan, supaya salah ketik nol berlebih langsung tertangkap. */
const UANG_MAKS = 50_000_000;

const emailOpsional = z
  .string({ error: "Email harus berupa teks." })
  .trim()
  .toLowerCase()
  .max(254, "Email terlalu panjang.")
  .nullish()
  .transform((v) => (v ? v : null))
  .pipe(z.union([z.null(), skemaEmail]));

const skemaJual = z
  .object({
    perjalananId: z.number({ error: "Perjalanan tidak dikenali." }).int().positive(),
    urutanNaik: z.number({ error: "Kota naik tidak dikenali." }).int().min(0).max(100),
    urutanTurun: z.number({ error: "Kota turun tidak dikenali." }).int().min(1).max(100),
    titikNaikId: idPilihan("titik naik"),
    titikTurunId: idPilihan("titik turun"),
    penumpang: z
      .array(
        z.object({
          kursi: z
            .string({ error: "Kursi tidak dikenali." })
            .trim()
            .toUpperCase()
            .regex(/^[A-Z0-9]{1,4}$/, "Kursi tidak dikenali."),
          nama: namaOrang("Nama penumpang"),
        }),
        { error: "Pilih minimal satu kursi." },
      )
      .min(1, "Pilih minimal satu kursi.")
      .max(MAKS_PENUMPANG, `Satu pesanan maksimal ${MAKS_PENUMPANG} penumpang.`),
    /** Nomor telepon wajib (tiket dikirim lewat WhatsApp dan dipakai membuka pesanan); email boleh kosong. */
    pembeli: z.object({ nama: namaOrang("Nama pembeli"), telepon: skemaTelepon, email: emailOpsional }, { error: "Data pembeli wajib diisi." }),
    /** Total yang dilihat petugas; ditolak bila tidak sama dengan hitungan server. */
    totalDilihat: z.number({ error: "Total tidak terbaca." }).int().nonnegative(),
    /** Uang tunai yang diserahkan pembeli. Kembalian dihitung server. */
    uangDiterima: z.number({ error: "Isi uang yang diterima." }).int("Uang diterima harus rupiah bulat.").min(0, "Isi uang yang diterima.").max(UANG_MAKS, `Uang diterima maksimal ${formatRupiah(UANG_MAKS)}.`),
    kunciIdempoten: z.uuid("Permintaan tidak dikenali. Muat ulang halaman."),
  })
  .superRefine((v, ctx) => {
    if (v.urutanTurun <= v.urutanNaik) ctx.addIssue({ code: "custom", path: ["urutanTurun"], message: "Kota turun harus setelah kota naik." });
    const nomor = v.penumpang.map((p) => p.kursi);
    if (new Set(nomor).size !== nomor.length) ctx.addIssue({ code: "custom", path: ["penumpang"], message: "Satu kursi hanya untuk satu penumpang." });
  });

export type MasukanJualLoket = z.input<typeof skemaJual>;
export type PenjualanLoket = { kode: string; total: number; uangDiterima: number; kembalian: number; kursi: string[] };

async function simpanPenjualan(tx: Tx, aktor: NonNullable<AktorMungkin>, data: z.output<typeof skemaJual>, opsi: { sekarang?: Date }): Promise<PenjualanLoket> {
  await kunciPerjalanan(tx, data.perjalananId);
  const sekarang = opsi.sekarang ?? (await jamBasisData(tx));

  // Tombol yang tertekan dua kali: kembalikan penjualan yang sama, jangan menjual dua kali.
  const [kembar] = await tx.select().from(pesanan).where(eq(pesanan.kunciIdempoten, data.kunciIdempoten));
  if (kembar) {
    if (kembar.petugasId !== aktor.id || kembar.perjalananId !== data.perjalananId) throw new GalatValidasi({ _: ["Permintaan tidak dikenali. Muat ulang halaman."] });
    const kursi = await tx.select({ nomor: tiket.nomorKursi }).from(tiket).where(eq(tiket.pesananId, kembar.id)).orderBy(asc(tiket.nomorKursi));
    return { kode: kembar.kodeBooking, total: kembar.total, uangDiterima: data.uangDiterima, kembalian: Math.max(0, data.uangDiterima - kembar.total), kursi: kursi.map((k) => k.nomor) };
  }

  const { ruas, aturan, hargaPerKursi, nomor } = await siapkanPenjualan(
    tx,
    {
      perjalananId: data.perjalananId,
      urutanNaik: data.urutanNaik,
      urutanTurun: data.urutanTurun,
      titikNaikId: data.titikNaikId,
      titikTurunId: data.titikTurunId,
      kursi: data.penumpang.map((p) => p.kursi),
    },
    sekarang,
    "loket",
  );
  const subtotal = hargaPerKursi * nomor.length;
  const biayaLayanan = 0;
  const total = subtotal + biayaLayanan;
  if (data.totalDilihat !== total) {
    throw new GalatAplikasi("HARGA_BERUBAH", `Harga berubah menjadi ${formatRupiah(total)}. Sampaikan ke pembeli sebelum menerima uangnya.`);
  }
  if (data.uangDiterima < total) {
    throw new GalatValidasi({ uangDiterima: [`Uang diterima kurang ${formatRupiah(total - data.uangDiterima)} dari total ${formatRupiah(total)}.`] });
  }

  // ATURAN 2: lepas kunci yang sudah habis di transaksi yang sama, sebelum mengambil kursi.
  await lepasKunciPerjalanan(tx, data.perjalananId, sekarang);
  const bentrok = await kursiBentrok(tx, { perjalananId: data.perjalananId, urutanNaik: data.urutanNaik, urutanTurun: data.urutanTurun, kursi: nomor });
  if (bentrok.length > 0) throw new GalatKursiDiambil(bentrok);

  const kode = await kodeBookingBaru(tx);
  const batas = tambahMenit(sekarang, aturan.menitKunciKursi);
  const [baru] = await tx
    .insert(pesanan)
    .values({
      kodeBooking: kode,
      kanal: "loket",
      petugasId: aktor.id,
      namaPemesan: data.pembeli.nama,
      email: data.pembeli.email,
      telepon: data.pembeli.telepon,
      perjalananId: data.perjalananId,
      urutanNaik: data.urutanNaik,
      urutanTurun: data.urutanTurun,
      titikNaikId: data.titikNaikId,
      titikTurunId: data.titikTurunId,
      subtotal,
      biayaLayanan,
      total,
      batasBayarPada: batas,
      kunciIdempoten: data.kunciIdempoten,
      dibuatPada: sekarang,
    })
    .returning();
  if (!baru) throw new Error("Pesanan loket gagal disimpan.");

  const penumpang = [...data.penumpang].sort((a, b) => a.kursi.localeCompare(b.kursi));
  await tx.insert(tiket).values(
    penumpang.map((p) => ({
      pesananId: baru.id,
      perjalananId: data.perjalananId,
      nomorKursi: p.kursi,
      urutanNaik: data.urutanNaik,
      urutanTurun: data.urutanTurun,
      namaPenumpang: p.nama,
      harga: hargaPerKursi,
      // ATURAN 10: isi QR adalah token acak, tanpa data pribadi.
      tokenQr: tokenAcak(16),
      status: "terkunci" as const,
      kunciKedaluwarsaPada: batas,
    })),
  );
  const kembalian = data.uangDiterima - total;
  await tx.insert(peristiwaPesanan).values({
    pesananId: baru.id,
    jenis: "dibuat",
    keterangan: `Dijual di loket oleh ${aktor.nama} untuk ${nomor.length} kursi (${nomor.join(", ")}). Uang diterima ${formatRupiah(data.uangDiterima)}, kembalian ${formatRupiah(kembalian)}.`,
    data: { petugasId: aktor.id, uangDiterima: data.uangDiterima, kembalian },
    waktu: sekarang,
  });

  // ATURAN 3: uang tunai dicatat atas nama petugas, lalu tiket terbit, di transaksi yang sama.
  await terbitkanTunai(tx, baru, aktor, sekarang);

  await catatAudit(tx, aktor, {
    aksi: "tambah",
    entitas: "pesanan",
    entitasId: kode,
    ringkasan: `Menjual ${nomor.length} tiket ${ruas.kotaNaik.nama} – ${ruas.kotaTurun.nama} di loket, tunai ${formatRupiah(total)}`,
    sesudah: { kode, perjalananId: data.perjalananId, urutanNaik: data.urutanNaik, urutanTurun: data.urutanTurun, kursi: nomor, total },
  });

  return { kode, total, uangDiterima: data.uangDiterima, kembalian, kursi: nomor };
}

/**
 * O-03: menjual tiket tunai di loket. Loket dan web yang berebut kursi yang sama pada ruas yang
 * tumpang tindih: yang pertama tersimpan menang, yang lain menerima GalatKursiDiambil.
 */
export async function jualDiLoket(aktor: AktorMungkin, masukan: unknown, opsi: { sekarang?: Date } = {}): Promise<PenjualanLoket> {
  wajibIzin(aktor, "loket:jual");
  const data = urai(skemaJual, masukan);
  const diminta = data.penumpang.map((p) => p.kursi).sort();

  let hasil: PenjualanLoket;
  for (let percobaan = 1; ; percobaan++) {
    try {
      hasil = await db.transaction((tx) => simpanPenjualan(tx, aktor, data, opsi));
      break;
    } catch (e) {
      const pg = sebagaiGalatPg(e);
      // Penjaga terakhir: exclusion constraint menolak, atau PostgreSQL membatalkan salah satu dari dua transaksi yang saling menunggu.
      if (pg?.code === KODE_PG.eksklusiDilanggar || pg?.code === KODE_PG.kebuntuan) throw new GalatKursiDiambil(diminta);
      if (pg?.code === KODE_PG.unikDilanggar && percobaan < 3 && (pg.constraint_name === "pesanan_kode_booking_unik" || pg.constraint_name === "pesanan_kunci_idempoten_unik")) continue;
      throw e;
    }
  }

  // E-tiket dikirim setelah transaksi selesai; gangguan penyedia pesan tidak membatalkan penjualan.
  try {
    const [p] = await db.select({ id: pesanan.id }).from(pesanan).where(eq(pesanan.kodeBooking, hasil.kode));
    if (p) await prosesAntrean({ pesananId: p.id });
  } catch (e) {
    log.waspada("pengiriman.ditunda", "e-tiket loket belum terkirim; worker akan mencobanya lagi", { kode: hasil.kode }, e);
  }
  return hasil;
}

// ---------------------------------------------------------------------------
// Melihat penjualan sendiri dan mencetak tiket
// ---------------------------------------------------------------------------

export type BarisPenjualanLoket = {
  kode: string;
  status: StatusPesanan;
  namaPemesan: string;
  kotaNaik: string;
  kotaTurun: string;
  berangkatPada: Date;
  kursi: string[];
  total: number;
  dibuatPada: Date;
  petugas: string;
};

export type PenjualanHarian = {
  tanggal: string;
  /** Benar bila yang tampil penjualan semua petugas (admin). */
  semuaPetugas: boolean;
  baris: BarisPenjualanLoket[];
  jumlahTiket: number;
  /** Uang tunai yang dicatat pada tanggal itu: yang harus disetor ke Keuangan. */
  tunai: number;
};

const naik = alias(perjalananKota, "naik");
const turun = alias(perjalananKota, "turun");
const kotaNaik = alias(kota, "kota_naik");
const kotaTurun = alias(kota, "kota_turun");

/** Penjualan loket pada satu tanggal (WIB). Petugas melihat miliknya sendiri; admin melihat semua petugas. */
export async function daftarPenjualanLoket(aktor: AktorMungkin, saring: { tanggal?: string } = {}): Promise<PenjualanHarian> {
  wajibIzin(aktor, "loket:jual");
  const tanggal = saring.tanggal && tanggalSah(saring.tanggal) ? saring.tanggal : hariIniWib();
  const awal = wibKeUtc(tanggal, "00:00");
  const akhir = wibKeUtc(tambahHari(tanggal, 1), "00:00");
  const semuaPetugas = aktor.peran === "admin";
  const milik = semuaPetugas ? undefined : eq(pesanan.petugasId, aktor.id);

  const [baris, [uang]] = await Promise.all([
    db
      .select({
        id: pesanan.id,
        kode: pesanan.kodeBooking,
        status: pesanan.status,
        namaPemesan: pesanan.namaPemesan,
        kotaNaik: kotaNaik.nama,
        kotaTurun: kotaTurun.nama,
        berangkatPada: naik.berangkatPada,
        total: pesanan.total,
        dibuatPada: pesanan.dibuatPada,
        petugas: pengguna.nama,
      })
      .from(pesanan)
      .innerJoin(naik, and(eq(naik.perjalananId, pesanan.perjalananId), eq(naik.urutan, pesanan.urutanNaik)))
      .innerJoin(turun, and(eq(turun.perjalananId, pesanan.perjalananId), eq(turun.urutan, pesanan.urutanTurun)))
      .innerJoin(kotaNaik, eq(kotaNaik.id, naik.kotaId))
      .innerJoin(kotaTurun, eq(kotaTurun.id, turun.kotaId))
      .innerJoin(pengguna, eq(pengguna.id, pesanan.petugasId))
      .where(and(eq(pesanan.kanal, "loket"), gte(pesanan.dibuatPada, awal), lt(pesanan.dibuatPada, akhir), milik))
      .orderBy(desc(pesanan.dibuatPada))
      .limit(500),
    db
      .select({ tunai: sql<number>`coalesce(sum(${pembayaran.nilai}), 0)::int` })
      .from(pembayaran)
      .where(
        and(
          eq(pembayaran.penyedia, "loket"),
          eq(pembayaran.status, "lunas"),
          gte(pembayaran.lunasPada, awal),
          lt(pembayaran.lunasPada, akhir),
          semuaPetugas ? undefined : eq(pembayaran.petugasId, aktor.id),
        ),
      ),
  ]);
  const idPesanan = baris.map((b) => b.id);
  const kursi = idPesanan.length
    ? await db.select({ pesananId: tiket.pesananId, nomor: tiket.nomorKursi }).from(tiket).where(inArray(tiket.pesananId, idPesanan)).orderBy(asc(tiket.nomorKursi))
    : [];

  return {
    tanggal,
    semuaPetugas,
    baris: baris.map(({ id, berangkatPada, ...b }) => ({ ...b, berangkatPada: berangkatPada!, kursi: kursi.filter((k) => k.pesananId === id).map((k) => k.nomor) })),
    jumlahTiket: kursi.length,
    tunai: uang?.tunai ?? 0,
  };
}

/**
 * Rincian satu penjualan loket, untuk dicetak. Petugas hanya bisa membuka penjualannya sendiri;
 * penjualan orang lain dijawab sama dengan kode yang tidak ada.
 */
export async function ambilPenjualanLoket(aktor: AktorMungkin, kode: unknown): Promise<RincianPesanan> {
  wajibIzin(aktor, "loket:jual");
  const normal = typeof kode === "string" ? normalKode(kode) : null;
  if (!normal) throw new GalatTidakDitemukan("Pesanan");
  const [p] = await db
    .select()
    .from(pesanan)
    .where(and(eq(pesanan.kodeBooking, normal), eq(pesanan.kanal, "loket")));
  if (!p || (aktor.peran !== "admin" && p.petugasId !== aktor.id)) throw new GalatTidakDitemukan("Pesanan");
  return muatRincian(db, p, new Date());
}
