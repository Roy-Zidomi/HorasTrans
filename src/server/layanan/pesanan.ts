/**
 * Pesanan penumpang di web: membuat pesanan dan mengunci kursi (P-03 sampai P-05), membuka
 * pesanan (P-07, P-08), dan membatalkannya (P-09).
 *
 * Yang dijaga di sini:
 * - ATURAN 1 dan 2: kursi dikunci di dalam transaksi yang lebih dulu melepas kunci kedaluwarsa
 *   pada perjalanan itu. Exclusion constraint PostgreSQL tetap menjadi penjaga terakhir.
 * - ATURAN 6: harga dihitung di sini dari tabel tarif dan disalin ke pesanan dan tiket.
 * - ATURAN 8: tamu wajib mengisi email dan nomor telepon; akun memakai data profilnya.
 * - ATURAN 9: tamu membuka pesanan dengan kode booking + email atau telepon, dengan batas percobaan.
 */
import { and, desc, eq, gt, inArray, or, sql } from "drizzle-orm";
import { db, KODE_PG, sebagaiGalatPg, type Tx } from "@/db/klien";
import { pembayaran, pengguna, peristiwaPesanan, pesanan, refund, tiket, type AlasanRefund, type Pesanan, type StatusPesanan } from "@/db/skema";
import { GalatAkses, GalatAksesPesanan, GalatAplikasi, GalatAturan, GalatKursiDiambil, GalatValidasi, type GalatKolom } from "@/lib/galat";
import { MAKS_PENUMPANG } from "@/lib/penjualan";
import { normalKode } from "@/lib/pesanan";
import { hitungRefund, tulisTingkat, type TingkatRefund } from "@/lib/refund";
import { formatRupiah } from "@/lib/uang";
import { tambahMenit } from "@/lib/waktu";
import { gerbangBernama } from "../adapter";
import { catatPercobaan, hapusJatah, periksaJatah, tulisTunggu } from "../auth/batas-laju";
import { hashToken, samaAman, tokenAcak } from "../auth/token";
import { email as skemaEmail, idPilihan, namaOrang, telepon as skemaTelepon, urai, z } from "../validasi";
import { akunPenumpang, hanyaLewatTautan, wajibAksesPesanan, wajibBuktiKontak, type BuktiAkses, type Pemesan } from "./akses";
import { pembayaranPokok, prosesKabar } from "./pembayaran";
import { kodeBookingBaru, siapkanPenjualan } from "./jual";
import { muatRincian, type RincianPesanan } from "./rincian";
import { aturanJual, jamBasisData, kunciPemesan, kunciPerjalanan, kursiBentrok, kursiDipegang, lepasKunciPerjalanan, muatRuas } from "./ruas";
import { tautanCocok, uraiTautan } from "../tiket/tautan";
import { log } from "../log";
import { tandaTangani } from "../konfig";
import { laporkan } from "../pemantauan";

// ---------------------------------------------------------------------------
// Membuat pesanan
// ---------------------------------------------------------------------------

const skemaKontakTamu = z.object({ nama: namaOrang("Nama pemesan"), email: skemaEmail, telepon: skemaTelepon });

const skemaPesan = z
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
    /** Wajib untuk tamu. Untuk akun, hanya `telepon` yang dibaca, dan hanya bila profilnya belum punya nomor. */
    kontak: z.object({ nama: z.unknown().optional(), email: z.unknown().optional(), telepon: z.unknown().optional() }).nullish(),
    /** Total yang dilihat penumpang di ringkasan; ditolak bila tidak sama dengan hitungan server. */
    totalDilihat: z.number({ error: "Total tidak terbaca." }).int().nonnegative(),
    kunciIdempoten: z.uuid("Permintaan tidak dikenali. Muat ulang halaman."),
  })
  .superRefine((v, ctx) => {
    if (v.urutanTurun <= v.urutanNaik) ctx.addIssue({ code: "custom", path: ["urutanTurun"], message: "Kota turun harus setelah kota naik." });
    const nomor = v.penumpang.map((p) => p.kursi);
    if (new Set(nomor).size !== nomor.length) ctx.addIssue({ code: "custom", path: ["penumpang"], message: "Satu kursi hanya untuk satu penumpang." });
  });

export type MasukanPesan = z.input<typeof skemaPesan>;
export type PesananDibuat = { kode: string; versiAkses: number; batasBayarPada: Date; total: number };

type Kontak = { nama: string; email: string; telepon: string };

/**
 * Batas pesanan belum dibayar dari satu alamat IP: satu lebih banyak daripada batas per kontak.
 * Batas per kontak dan per perangkat saja bisa dilewati skrip yang mengarang kontak dan membuang
 * cookie; alamat IP tidak bisa dikarang (lihat src/lib/ip.ts). Satu lebih banyak, supaya dua
 * orang di balik satu jaringan rumah atau kantor tidak saling menghalangi.
 */
export function batasPerAlamat(maksPerKontak: number): number {
  return maksPerKontak + 1;
}

/** Yang disimpan bukan alamatnya, melainkan HMAC-nya: cukup untuk menghitung, tidak bisa dibaca balik. */
export function hashAlamat(ip: string | null): string | null {
  return ip ? tandaTangani("alamat-pemesan", ip, 16) : null;
}

function awali(kolom: GalatKolom, awalan: string): GalatKolom {
  return Object.fromEntries(Object.entries(kolom).map(([k, v]) => [`${awalan}.${k}`, v]));
}

/** ATURAN 8: tamu mengisi sendiri; akun memakai data profil, dan melengkapi nomor telepon bila profilnya belum punya. */
async function tentukanKontak(pemesan: Pemesan, kontak: unknown): Promise<{ kontak: Kontak; penggunaId: string | null; teleponBaru: boolean }> {
  const akun = akunPenumpang(pemesan);
  if (!akun) {
    try {
      return { kontak: urai(skemaKontakTamu, kontak ?? {}), penggunaId: null, teleponBaru: false };
    } catch (e) {
      if (e instanceof GalatValidasi) throw new GalatValidasi(awali(e.kolom, "kontak"));
      throw e;
    }
  }
  const [profil] = await db.select({ nama: pengguna.nama, email: pengguna.email, telepon: pengguna.telepon }).from(pengguna).where(eq(pengguna.id, akun.id));
  if (!profil) throw new GalatAkses("BELUM_MASUK");
  if (profil.telepon) return { kontak: { nama: profil.nama, email: profil.email, telepon: profil.telepon }, penggunaId: akun.id, teleponBaru: false };
  const hasil = skemaTelepon.safeParse((kontak as { telepon?: unknown } | null | undefined)?.telepon);
  if (!hasil.success) throw new GalatValidasi({ "kontak.telepon": [hasil.error.issues[0]?.message ?? "Nomor telepon wajib diisi."] });
  return { kontak: { nama: profil.nama, email: profil.email, telepon: hasil.data }, penggunaId: akun.id, teleponBaru: true };
}

async function simpanPesanan(tx: Tx, pemesan: Pemesan, data: z.output<typeof skemaPesan>, siapa: Awaited<ReturnType<typeof tentukanKontak>>, opsi: { sekarang?: Date }): Promise<PesananDibuat> {
  const { kontak, penggunaId } = siapa;
  const alamatHash = hashAlamat(pemesan.ip);

  // Dua permintaan dari kontak atau perangkat yang sama diproses bergantian (batas pesanan belum dibayar).
  await kunciPemesan(tx, [
    `email:${kontak.email}`,
    `telepon:${kontak.telepon}`,
    ...(pemesan.perangkatHash ? [`perangkat:${pemesan.perangkatHash}`] : []),
    ...(penggunaId ? [`akun:${penggunaId}`] : []),
    ...(alamatHash ? [`alamat:${alamatHash}`] : []),
  ]);

  // Tombol yang tertekan dua kali atau permintaan yang diulang jaringan: kembalikan pesanan yang sama.
  const [kembar] = await tx.select().from(pesanan).where(eq(pesanan.kunciIdempoten, data.kunciIdempoten));
  if (kembar) {
    if (kembar.email !== kontak.email || kembar.perjalananId !== data.perjalananId) throw new GalatValidasi({ _: ["Permintaan tidak dikenali. Muat ulang halaman."] });
    return { kode: kembar.kodeBooking, versiAkses: kembar.versiAkses, batasBayarPada: kembar.batasBayarPada, total: kembar.total };
  }

  // Pemeriksaan awal tanpa antre: kursi yang jelas masih dipegang orang lain ditolak saat ini juga.
  // Yang lolos tetap diperiksa lagi di bawah kunci perjalanan; di sanalah keputusan akhirnya.
  const nomor = data.penumpang.map((p) => p.kursi).sort();
  const dipegang = await kursiDipegang(tx, { perjalananId: data.perjalananId, urutanNaik: data.urutanNaik, urutanTurun: data.urutanTurun, kursi: nomor }, opsi.sekarang ?? null);
  if (dipegang.length > 0) throw new GalatKursiDiambil(dipegang);

  await kunciPerjalanan(tx, data.perjalananId);
  const sekarang = opsi.sekarang ?? (await jamBasisData(tx));

  const { aturan, hargaPerKursi } = await siapkanPenjualan(
    tx,
    { perjalananId: data.perjalananId, urutanNaik: data.urutanNaik, urutanTurun: data.urutanTurun, titikNaikId: data.titikNaikId, titikTurunId: data.titikTurunId, kursi: nomor },
    sekarang,
    "web",
  );
  const subtotal = hargaPerKursi * nomor.length;
  const biayaLayanan = 0;
  const total = subtotal + biayaLayanan;
  if (data.totalDilihat !== total) {
    throw new GalatAplikasi("HARGA_BERUBAH", `Harga berubah menjadi ${formatRupiah(total)}. Periksa lagi ringkasan sebelum melanjutkan.`);
  }

  // Batas pesanan belum dibayar per kontak dan per perangkat (PRD "Risiko": kursi dikunci massal).
  const [hitung] = await tx
    .select({
      email: sql<number>`count(*) FILTER (WHERE ${pesanan.email} = ${kontak.email})::int`,
      telepon: sql<number>`count(*) FILTER (WHERE ${pesanan.telepon} = ${kontak.telepon})::int`,
      perangkat: sql<number>`count(*) FILTER (WHERE ${pesanan.perangkatHash} = ${pemesan.perangkatHash})::int`,
      akun: sql<number>`count(*) FILTER (WHERE ${pesanan.penggunaId} = ${penggunaId})::int`,
      alamat: sql<number>`count(*) FILTER (WHERE ${pesanan.alamatHash} = ${alamatHash})::int`,
    })
    .from(pesanan)
    .where(
      and(
        eq(pesanan.status, "menunggu_bayar"),
        gt(pesanan.batasBayarPada, sekarang),
        or(
          eq(pesanan.email, kontak.email),
          eq(pesanan.telepon, kontak.telepon),
          pemesan.perangkatHash ? eq(pesanan.perangkatHash, pemesan.perangkatHash) : undefined,
          penggunaId ? eq(pesanan.penggunaId, penggunaId) : undefined,
          alamatHash ? eq(pesanan.alamatHash, alamatHash) : undefined,
        ),
      ),
    );
  const terbanyak = Math.max(hitung?.email ?? 0, hitung?.telepon ?? 0, hitung?.perangkat ?? 0, hitung?.akun ?? 0);
  if (terbanyak >= aturan.maksPesananBelumBayar) {
    throw new GalatAplikasi(
      "BATAS_BELUM_BAYAR",
      `Masih ada ${terbanyak} pesanan yang belum dibayar dengan kontak atau perangkat ini. Selesaikan pembayarannya atau batalkan dulu, lalu pesan lagi.`,
    );
  }

  if ((hitung?.alamat ?? 0) >= batasPerAlamat(aturan.maksPesananBelumBayar)) {
    throw new GalatAplikasi(
      "BATAS_JARINGAN",
      `Sudah ada ${hitung?.alamat} pesanan yang belum dibayar dari jaringan internet ini. Selesaikan pembayarannya dulu, atau coba lagi dalam ${aturan.menitKunciKursi} menit.`,
    );
  }

  // ATURAN 2: lepas kunci yang sudah habis di transaksi yang sama, sebelum mengunci kursi baru.
  await lepasKunciPerjalanan(tx, data.perjalananId, sekarang);
  const bentrok = await kursiBentrok(tx, { perjalananId: data.perjalananId, urutanNaik: data.urutanNaik, urutanTurun: data.urutanTurun, kursi: nomor });
  if (bentrok.length > 0) throw new GalatKursiDiambil(bentrok);

  const kode = await kodeBookingBaru(tx);
  const batasBayarPada = tambahMenit(sekarang, aturan.menitKunciKursi);

  const [baru] = await tx
    .insert(pesanan)
    .values({
      kodeBooking: kode,
      kanal: "web",
      penggunaId,
      namaPemesan: kontak.nama,
      email: kontak.email,
      telepon: kontak.telepon,
      perjalananId: data.perjalananId,
      urutanNaik: data.urutanNaik,
      urutanTurun: data.urutanTurun,
      titikNaikId: data.titikNaikId,
      titikTurunId: data.titikTurunId,
      subtotal,
      biayaLayanan,
      total,
      batasBayarPada,
      perangkatHash: pemesan.perangkatHash,
      alamatHash,
      kunciIdempoten: data.kunciIdempoten,
      dibuatPada: sekarang,
    })
    .returning({ id: pesanan.id, versiAkses: pesanan.versiAkses });

  // Diurutkan menurut nomor kursi supaya dua transaksi yang berebut beberapa kursi mengambilnya dengan urutan sama.
  const penumpang = [...data.penumpang].sort((a, b) => a.kursi.localeCompare(b.kursi));
  await tx.insert(tiket).values(
    penumpang.map((p) => ({
      pesananId: baru!.id,
      perjalananId: data.perjalananId,
      nomorKursi: p.kursi,
      urutanNaik: data.urutanNaik,
      urutanTurun: data.urutanTurun,
      namaPenumpang: p.nama,
      harga: hargaPerKursi,
      // ATURAN 10: isi QR adalah token acak, tanpa data pribadi.
      tokenQr: tokenAcak(16),
      status: "terkunci" as const,
      kunciKedaluwarsaPada: batasBayarPada,
    })),
  );
  await tx.insert(peristiwaPesanan).values({
    pesananId: baru!.id,
    jenis: "dibuat",
    keterangan: `Pesanan dibuat untuk ${nomor.length} kursi (${nomor.join(", ")}). Kursi dikunci ${aturan.menitKunciKursi} menit.`,
    waktu: sekarang,
  });
  if (siapa.teleponBaru && penggunaId) await tx.update(pengguna).set({ telepon: kontak.telepon }).where(eq(pengguna.id, penggunaId));

  return { kode, versiAkses: baru!.versiAkses, batasBayarPada, total };
}

/**
 * Membuat pesanan dan mengunci kursinya. Dua orang yang memesan kursi yang sama pada ruas
 * yang tumpang tindih: yang pertama tersimpan menang, yang lain menerima GalatKursiDiambil
 * dan diminta memilih ulang.
 */
export async function buatPesanan(pemesan: Pemesan, masukan: unknown, opsi: { sekarang?: Date } = {}): Promise<PesananDibuat> {
  const data = urai(skemaPesan, masukan);
  const siapa = await tentukanKontak(pemesan, data.kontak);
  const diminta = data.penumpang.map((p) => p.kursi).sort();

  for (let percobaan = 1; ; percobaan++) {
    try {
      return await db.transaction((tx) => simpanPesanan(tx, pemesan, data, siapa, opsi));
    } catch (e) {
      const pg = sebagaiGalatPg(e);
      // Penjaga terakhir: exclusion constraint menolak, atau PostgreSQL membatalkan salah satu dari dua transaksi yang saling menunggu.
      if (pg?.code === KODE_PG.eksklusiDilanggar || pg?.code === KODE_PG.kebuntuan) throw new GalatKursiDiambil(diminta);
      // Kode booking atau kunci idempoten bertabrakan dengan transaksi lain yang selesai lebih dulu: ulangi sekali.
      if (pg?.code === KODE_PG.unikDilanggar && percobaan < 3 && (pg.constraint_name === "pesanan_kode_booking_unik" || pg.constraint_name === "pesanan_kunci_idempoten_unik")) continue;
      if (e instanceof GalatAplikasi && e.kode === "BATAS_JARINGAN") {
        // Tanda penguncian kursi massal: admin perlu tahu, walaupun permintaannya sudah ditolak.
        await laporkan({
          jenis: "kursi_dikunci_massal",
          kunci: hashAlamat(pemesan.ip) ?? "tidak-diketahui",
          ringkasan: "Satu alamat internet mencapai batas pesanan belum dibayar dan permintaan berikutnya ditolak. Bila berulang, kemungkinan ada yang sengaja mengunci kursi tanpa membayar.",
          data: { perjalananId: data.perjalananId },
        });
      }
      throw e;
    }
  }
}

// ---------------------------------------------------------------------------
// Membuka pesanan
// ---------------------------------------------------------------------------

/** P-07 dan P-08: rincian pesanan untuk pemiliknya. */
export async function ambilPesanan(pemesan: Pemesan, kode: unknown, opsi: { sekarang?: Date } = {}): Promise<RincianPesanan> {
  const p = await wajibAksesPesanan(pemesan, kode);
  return muatRincian(db, p, opsi.sekarang ?? new Date());
}

export type BarisPesananSaya = {
  kode: string;
  status: StatusPesanan;
  kotaNaik: string;
  kotaTurun: string;
  berangkatPada: Date;
  jumlahKursi: number;
  total: number;
  dibuatPada: Date;
  batasBayarPada: Date;
  /** Batas bayar sudah lewat walaupun worker belum sempat mengubah statusnya. */
  lewatBatas: boolean;
};

/** Riwayat pesanan akun penumpang yang sedang masuk. */
export async function daftarPesananSaya(pemesan: Pemesan): Promise<BarisPesananSaya[]> {
  const akun = akunPenumpang(pemesan);
  if (!akun) throw new GalatAkses("BELUM_MASUK");
  const baris = await db.execute<{
    kode: string;
    status: StatusPesanan;
    kota_naik: string;
    kota_turun: string;
    berangkat_ms: number;
    jumlah_kursi: number;
    total: number;
    dibuat_ms: number;
    batas_ms: number;
    lewat_batas: boolean;
  }>(sql`
    SELECT p.kode_booking AS kode, p.status, kn.nama AS kota_naik, kt.nama AS kota_turun,
           (extract(epoch FROM pn.berangkat_pada) * 1000)::float8 AS berangkat_ms,
           (SELECT count(*)::int FROM tiket t WHERE t.pesanan_id = p.id) AS jumlah_kursi,
           p.total,
           (extract(epoch FROM p.dibuat_pada) * 1000)::float8 AS dibuat_ms,
           (extract(epoch FROM p.batas_bayar_pada) * 1000)::float8 AS batas_ms,
           (p.status = 'menunggu_bayar' AND p.batas_bayar_pada <= now()) AS lewat_batas
    FROM pesanan p
    JOIN perjalanan_kota pn ON pn.perjalanan_id = p.perjalanan_id AND pn.urutan = p.urutan_naik
    JOIN perjalanan_kota pt ON pt.perjalanan_id = p.perjalanan_id AND pt.urutan = p.urutan_turun
    JOIN kota kn ON kn.id = pn.kota_id
    JOIN kota kt ON kt.id = pt.kota_id
    WHERE p.pengguna_id = ${akun.id}
    ORDER BY p.dibuat_pada DESC
    LIMIT 100
  `);
  return baris.map((b) => ({
    kode: b.kode,
    status: b.status,
    kotaNaik: b.kota_naik,
    kotaTurun: b.kota_turun,
    berangkatPada: new Date(b.berangkat_ms),
    jumlahKursi: b.jumlah_kursi,
    total: b.total,
    dibuatPada: new Date(b.dibuat_ms),
    batasBayarPada: new Date(b.batas_ms),
    lewatBatas: b.lewat_batas,
  }));
}

/**
 * ATURAN 9: batas percobaan membuka pesanan.
 * - per alamat: 10 percobaan, kode apa pun;
 * - per kode booking dari satu alamat: 5 kali salah. Dipegang per alamat supaya orang yang hanya
 *   tahu kode booking tidak bisa mengunci pemilik sahnya dengan lima tebakan asal;
 * - per kode booking dari semua alamat: 50 kali salah, supaya tebakan dari banyak alamat tetap berhenti.
 */
const BATAS_CEK_IP = { maks: 10, jendelaDetik: 15 * 60 };
const BATAS_CEK_KODE = { maks: 5, jendelaDetik: 15 * 60 };
const BATAS_CEK_KODE_SEMUA = { maks: 50, jendelaDetik: 15 * 60 };
const PESAN_CEK_SALAH = "Kode booking atau kontak tidak cocok. Periksa lagi keduanya.";

const skemaCek = z.object({
  kode: z.string({ error: "Kode booking wajib diisi." }).trim().min(1, "Kode booking wajib diisi.").max(20, "Kode booking terlalu panjang."),
  kontak: z.string({ error: "Email atau nomor telepon wajib diisi." }).trim().min(1, "Email atau nomor telepon wajib diisi.").max(254, "Terlalu panjang."),
});

/**
 * P-08: tamu membuka pesanannya dengan kode booking ditambah email atau nomor telepon yang
 * dipakai saat memesan. Kode yang tidak ada dan kontak yang salah dijawab sama.
 */
export async function bukaPesananTamu(masukan: unknown, konteks: { ip: string | null }): Promise<BuktiAkses> {
  const data = urai(skemaCek, masukan);
  const kode = normalKode(data.kode);
  if (!kode) throw new GalatValidasi({ kode: ["Kode booking terdiri dari 7 huruf dan angka, misalnya K7M3Q9X."] });
  const pakaiEmail = data.kontak.includes("@");
  const kontak = (pakaiEmail ? skemaEmail : skemaTelepon).safeParse(data.kontak);
  if (!kontak.success) throw new GalatValidasi({ kontak: [kontak.error.issues[0]?.message ?? "Isi email atau nomor telepon pemesan."] });

  const kunciIp = `cek-pesanan:ip:${konteks.ip ?? "tidak-diketahui"}`;
  const kunciKode = `cek-pesanan:kode:${hashToken(kode)}:${konteks.ip ?? "tidak-diketahui"}`;
  const kunciKodeSemua = `cek-pesanan:kode-semua:${hashToken(kode)}`;
  const jatahIp = await periksaJatah(db, kunciIp, BATAS_CEK_IP);
  if (!jatahIp.boleh) throw new GalatAturan(`Terlalu banyak percobaan. Coba lagi dalam ${tulisTunggu(jatahIp.cobaLagiDetik)}.`);
  const jatahKode = await periksaJatah(db, kunciKode, BATAS_CEK_KODE);
  if (!jatahKode.boleh) throw new GalatAturan(`Terlalu banyak percobaan untuk kode ini dari jaringan Anda. Coba lagi dalam ${tulisTunggu(jatahKode.cobaLagiDetik)}.`);
  const jatahSemua = await periksaJatah(db, kunciKodeSemua, BATAS_CEK_KODE_SEMUA);
  if (!jatahSemua.boleh) throw new GalatAturan(`Terlalu banyak percobaan untuk kode ini. Coba lagi dalam ${tulisTunggu(jatahSemua.cobaLagiDetik)}.`);
  await catatPercobaan(db, kunciIp, BATAS_CEK_IP);

  const [p] = await db.select().from(pesanan).where(eq(pesanan.kodeBooking, kode));
  // Pesanan loket boleh tanpa email; pesanan seperti itu hanya bisa dibuka dengan nomor teleponnya.
  const tercatat = p ? (pakaiEmail ? p.email : p.telepon) : null;
  const cocok = tercatat ? samaAman(tercatat, kontak.data) : false;
  if (!p || !cocok) {
    // Dihitung juga untuk kode yang tidak ada, supaya jawabannya tidak membedakan keduanya.
    await catatPercobaan(db, kunciKode, BATAS_CEK_KODE);
    await catatPercobaan(db, kunciKodeSemua, BATAS_CEK_KODE_SEMUA);
    throw new GalatAturan(PESAN_CEK_SALAH, { kontak: [PESAN_CEK_SALAH] });
  }
  await hapusJatah(db, kunciKode);
  return { kode: p.kodeBooking, versi: p.versiAkses };
}

/**
 * Tautan tiket dari email, WhatsApp, atau SMS (/t/<KODE>-<batas>-<tanda>). Tandanya HMAC 128 bit
 * atas kode booking, versi akses, dan batas berlakunya, jadi tidak bisa ditebak dan tidak butuh
 * batas percobaan. Null bila tautan rusak, palsu, sudah lewat batasnya, atau sudah dimatikan
 * dengan menaikkan versi akses. Akses yang didapat ditandai `lewatTautan`.
 */
export async function bukaDenganTautan(token: unknown, opsi: { sekarang?: Date } = {}): Promise<BuktiAkses | null> {
  const terurai = typeof token === "string" ? uraiTautan(token) : null;
  if (!terurai) return null;
  const [p] = await db.select({ kode: pesanan.kodeBooking, versi: pesanan.versiAkses }).from(pesanan).where(eq(pesanan.kodeBooking, terurai.kode));
  if (!p || !tautanCocok(p.kode, p.versi, terurai.batasDetik, terurai.tanda, opsi.sekarang)) return null;
  return { kode: p.kode, versi: p.versi, lewatTautan: true };
}

/** Untuk halaman: apakah peminta membuka pesanan ini hanya dengan tautan tiket (tindakan penting disembunyikan). */
export async function aksesHanyaTautan(pemesan: Pemesan, kode: unknown): Promise<boolean> {
  const p = await wajibAksesPesanan(pemesan, kode);
  return hanyaLewatTautan(pemesan, p);
}

/**
 * Mematikan semua tautan tiket yang sudah beredar untuk pesanan ini, misalnya setelah pesannya
 * terlanjur diteruskan ke orang lain. Versi akses dinaikkan: tautan lama dan akses peramban lain
 * langsung tidak berlaku. Peminta menerima bukti baru; tautan baru didapat dengan kirim ulang tiket.
 */
export async function matikanTautan(pemesan: Pemesan, kode: unknown): Promise<BuktiAkses> {
  const p = await wajibAksesPesanan(pemesan, kode);
  wajibBuktiKontak(pemesan, p);
  const [baru] = await db.transaction(async (tx) => {
    const hasil = await tx
      .update(pesanan)
      .set({ versiAkses: sql`${pesanan.versiAkses} + 1` })
      .where(eq(pesanan.id, p.id))
      .returning({ versi: pesanan.versiAkses });
    await tx.insert(peristiwaPesanan).values({ pesananId: p.id, jenis: "tautan_dimatikan", keterangan: "Tautan tiket yang sudah beredar dimatikan oleh pemesan." });
    return hasil;
  });
  return { kode: p.kodeBooking, versi: baru!.versi };
}

export type ProfilPemesan = { nama: string; email: string; telepon: string | null };

/** P-04: data profil akun penumpang yang sedang masuk, untuk mengisi data pemesan. Null untuk tamu dan staf. */
export async function profilPemesan(pemesan: Pemesan): Promise<ProfilPemesan | null> {
  const akun = akunPenumpang(pemesan);
  if (!akun) return null;
  const [profil] = await db.select({ nama: pengguna.nama, email: pengguna.email, telepon: pengguna.telepon }).from(pengguna).where(eq(pengguna.id, akun.id));
  return profil ?? null;
}

/**
 * Pesanan aktif milik peminta yang memegang salah satu kursi itu pada ruas tersebut; null bila tidak ada.
 * Dipakai halaman data penumpang: bila kursi yang dipilih ternyata sudah ada di pesanannya sendiri
 * (misalnya setelah menekan tombol kembali), ia ditunjukkan pesanan itu, bukan "kursi sudah diambil".
 * Hanya pesanan yang memang boleh dibuka peminta yang dikembalikan (aturan yang sama dengan `wajibAksesPesanan`).
 */
export async function pesananPemegangKursi(pemesan: Pemesan, p: { perjalananId: number; urutanNaik: number; urutanTurun: number; kursi: string[] }): Promise<string | null> {
  const akun = akunPenumpang(pemesan);
  const kode = pemesan.akses.map((a) => a.kode);
  if (p.kursi.length === 0 || (!akun && kode.length === 0)) return null;
  const calon = await db
    .selectDistinct({ kode: pesanan.kodeBooking, versi: pesanan.versiAkses, penggunaId: pesanan.penggunaId, dibuatPada: pesanan.dibuatPada })
    .from(tiket)
    .innerJoin(pesanan, eq(pesanan.id, tiket.pesananId))
    .where(
      and(
        eq(tiket.perjalananId, p.perjalananId),
        inArray(tiket.nomorKursi, p.kursi),
        inArray(tiket.status, ["terkunci", "terjual"]),
        sql`${tiket.ruas} && int4range(${p.urutanNaik}, ${p.urutanTurun})`,
        inArray(pesanan.status, ["menunggu_bayar", "terbit"]),
        or(akun ? eq(pesanan.penggunaId, akun.id) : undefined, kode.length > 0 ? inArray(pesanan.kodeBooking, kode) : undefined),
      ),
    )
    .orderBy(desc(pesanan.dibuatPada));
  const milik = calon.find((c) => (akun !== null && c.penggunaId === akun.id) || pemesan.akses.some((a) => a.kode === c.kode && a.versi === c.versi));
  return milik?.kode ?? null;
}

// ---------------------------------------------------------------------------
// Membatalkan (P-09)
// ---------------------------------------------------------------------------

export type PratinjauBatal = {
  kode: string;
  status: StatusPesanan;
  bisa: boolean;
  /** Mengapa tidak bisa; null bila bisa. */
  halangan: string | null;
  /** Null untuk pesanan yang belum dibayar: tidak ada dana yang perlu dikembalikan. */
  refund: {
    alasan: AlasanRefund;
    tingkat: TingkatRefund | "dibatalkan_po" | "jadwal_diubah";
    keterangan: string;
    persen: number;
    dasar: number;
    nilai: number;
    /** Selisih antara yang dibayar dan yang kembali. */
    dipotong: number;
  } | null;
  dibayar: number;
  berangkatPada: Date;
  tingkatan: { keterangan: string; persen: number; berlaku: boolean }[];
};

export type DataBatal = Omit<PratinjauBatal, "kode" | "status">;

export async function hitungBatal(dbx: Tx | typeof db, p: Pesanan, sekarang: Date): Promise<DataBatal> {
  const ruas = await muatRuas(dbx, p.perjalananId, p.urutanNaik, p.urutanTurun);
  if (!ruas) throw new Error(`Ruas pesanan ${p.kodeBooking} tidak ditemukan.`);
  const { aturan } = await aturanJual(dbx, ruas.kotaNaik.id, ruas.kotaTurun.id);
  const dasarKosong = { dibayar: 0, berangkatPada: ruas.berangkatPada, tingkatan: [], refund: null };

  if (p.status === "menunggu_bayar") return { ...dasarKosong, bisa: true, halangan: null };
  if (p.status !== "terbit") return { ...dasarKosong, bisa: false, halangan: "Pesanan ini sudah tidak bisa dibatalkan." };

  const berlaku = await dbx.select({ harga: tiket.harga, statusNaik: tiket.statusNaik }).from(tiket).where(and(eq(tiket.pesananId, p.id), eq(tiket.status, "terjual")));
  const harga = berlaku.map((t) => t.harga);

  // Perjalanan dibatalkan PO: 100% termasuk biaya layanan, kapan pun.
  if (ruas.statusPerjalanan === "dibatalkan") {
    const nilai = Math.floor((p.total * aturan.persenRefundDibatalkanPo) / 100);
    return {
      bisa: true,
      halangan: null,
      dibayar: p.total,
      berangkatPada: ruas.berangkatPada,
      tingkatan: [],
      refund: {
        alasan: "dibatalkan_po",
        tingkat: "dibatalkan_po",
        keterangan: "Perjalanan dibatalkan Horas Trans",
        persen: aturan.persenRefundDibatalkanPo,
        dasar: p.total,
        nilai,
        dipotong: p.total - nilai,
      },
    };
  }

  // Kru boleh memindai sebelum jam berangkat. Penumpang yang sudah duduk di bus tidak bisa lagi
  // membatalkan untuk mengambil refund, berapa pun sisa waktunya.
  if (berlaku.some((t) => t.statusNaik === "naik")) {
    return { ...dasarKosong, dibayar: p.total, bisa: false, halangan: "Penumpang pesanan ini sudah naik bus, jadi pesanan tidak bisa dibatalkan lagi." };
  }

  // PRD "Panel admin", baris Jadwal: jam berangkat diubah setelah tiket terbit, penumpang boleh refund penuh.
  if (p.jadwalDiubahPada && sekarang < ruas.berangkatPada) {
    const nilai = Math.floor((p.total * aturan.persenRefundDibatalkanPo) / 100);
    return {
      bisa: true,
      halangan: null,
      dibayar: p.total,
      berangkatPada: ruas.berangkatPada,
      tingkatan: [],
      refund: {
        alasan: "dibatalkan_po",
        tingkat: "jadwal_diubah",
        keterangan: "Jam berangkat diubah Horas Trans",
        persen: aturan.persenRefundDibatalkanPo,
        dasar: p.total,
        nilai,
        dipotong: p.total - nilai,
      },
    };
  }

  // ATURAN refund: batas waktu dihitung dari jam berangkat di kota naik penumpang, persentase dari harga ruas.
  const h = hitungRefund(aturan, { berangkatPada: ruas.berangkatPada, sekarang, hargaTiket: harga });
  const tingkatan = (["atas", "tengah", "bawah"] as const).map((t) => ({
    keterangan: tulisTingkat(aturan, t),
    persen: t === "atas" ? aturan.persenRefundAtas : t === "tengah" ? aturan.persenRefundTengah : aturan.persenRefundBawah,
    berlaku: t === h.tingkat,
  }));
  const sudahBerangkat = h.msSebelumBerangkat <= 0;
  return {
    bisa: !sudahBerangkat,
    halangan: sudahBerangkat ? "Bus sudah berangkat dari kota naik, jadi pesanan tidak bisa dibatalkan lagi." : null,
    dibayar: p.total,
    berangkatPada: ruas.berangkatPada,
    tingkatan,
    refund: sudahBerangkat
      ? null
      : { alasan: "dibatalkan_penumpang", tingkat: h.tingkat, keterangan: tulisTingkat(aturan, h.tingkat), persen: h.persen, dasar: h.dasar, nilai: h.nilai, dipotong: p.total - h.nilai },
  };
}

/** P-09: nilai refund yang akan diterima bila pesanan dibatalkan sekarang. Tidak mengubah apa pun. */
export async function pratinjauBatal(pemesan: Pemesan, kode: unknown, opsi: { sekarang?: Date } = {}): Promise<PratinjauBatal> {
  const p = await wajibAksesPesanan(pemesan, kode);
  return { kode: p.kodeBooking, status: p.status, ...(await hitungBatal(db, p, opsi.sekarang ?? new Date())) };
}

const skemaBatal = z.object({
  /** Nilai refund yang dilihat dan disetujui penumpang; 0 untuk pesanan yang belum dibayar. */
  nilaiDisetujui: z.number({ error: "Nilai refund tidak terbaca." }).int().nonnegative(),
});

export type HasilBatal = { status: StatusPesanan; nilaiRefund: number };

/**
 * P-09: membatalkan seluruh pesanan. Nilai refund dihitung ulang di server pada saat itu juga;
 * bila berbeda dari yang disetujui penumpang (misalnya karena melewati batas 48 jam selagi
 * halaman terbuka), pembatalan ditolak dan penumpang diminta melihat nilai yang baru.
 */
export async function batalkanPesanan(pemesan: Pemesan, kode: unknown, masukan: unknown, opsi: { sekarang?: Date } = {}): Promise<HasilBatal> {
  const awal = await wajibAksesPesanan(pemesan, kode);
  // Pesan berisi tautan tiket bisa diteruskan; pemegang tautan saja tidak boleh membatalkan.
  wajibBuktiKontak(pemesan, awal);
  const { nilaiDisetujui } = urai(skemaBatal, masukan);
  await tutupBayarSebelumBatal(awal, opsi);
  return db.transaction((tx) => batalkanDalamTx(tx, awal, { nilaiDisetujui, sekarang: opsi.sekarang }));
}

/**
 * Pesanan belum dibayar dengan pembayaran yang sedang berjalan: tutup dulu di gateway dan pastikan
 * dananya memang belum masuk. Bila ternyata sudah, tiket terbit dan pembatalan mengikuti aturan refund.
 */
export async function tutupBayarSebelumBatal(awal: Pesanan, opsi: { sekarang?: Date } = {}): Promise<void> {
  if (awal.status === "menunggu_bayar") {
    const [berjalan] = await db
      .select()
      .from(pembayaran)
      .where(and(eq(pembayaran.pesananId, awal.id), eq(pembayaran.status, "menunggu")));
    const gerbang = berjalan ? gerbangBernama(berjalan.penyedia) : null;
    if (berjalan && gerbang) {
      try {
        await gerbang.tutup(berjalan.referensi);
        const kabar = await gerbang.cekStatus(berjalan.referensi);
        if (kabar?.status === "lunas") {
          await prosesKabar(kabar, "cek_status", { penyedia: berjalan.penyedia, sekarang: opsi.sekarang });
          throw new GalatAplikasi("SUDAH_DIBAYAR", "Pembayaran untuk pesanan ini ternyata sudah diterima. Periksa lagi halaman pesanan sebelum membatalkan.");
        }
      } catch (e) {
        if (e instanceof GalatAplikasi) throw e;
        log.waspada("gateway.gagal_menutup", "transaksi tidak bisa ditutup di gateway sebelum pesanan dibatalkan", { referensi: berjalan.referensi, penyedia: berjalan.penyedia }, e);
      }
    }
  }
}

/**
 * Inti pembatalan, dipakai penumpang (P-09) dan admin (PRD "Panel admin", baris Pesanan). Aturan
 * refundnya satu: siapa pun yang menekan tombolnya, nilainya dihitung dari jam berangkat dan
 * harus sama dengan yang dilihat sebelum disetujui.
 */
export async function batalkanDalamTx(
  tx: Tx,
  awal: Pick<Pesanan, "id" | "perjalananId">,
  opsi: { nilaiDisetujui: number; sekarang?: Date; staf?: { nama: string; alasan: string } },
): Promise<HasilBatal> {
  const { nilaiDisetujui } = opsi;
  const oleh = opsi.staf ? `admin ${opsi.staf.nama}` : "pemesan";
  const sebab = opsi.staf ? ` Alasan: ${opsi.staf.alasan}.` : "";
  await kunciPerjalanan(tx, awal.perjalananId);
  const [p] = await tx.select().from(pesanan).where(eq(pesanan.id, awal.id)).for("update");
  if (!p) throw new GalatAksesPesanan();
  // Admin bisa memindahkan pesanan ke keberangkatan lain di antara pembacaan awal dan kunci ini.
  if (p.perjalananId !== awal.perjalananId) throw new GalatAturan("Pesanan ini baru saja dipindahkan ke jadwal lain. Muat ulang halaman.");
  const sekarang = opsi.sekarang ?? (await jamBasisData(tx));
  const hitung = await hitungBatal(tx, p, sekarang);
  if (!hitung.bisa) throw new GalatAturan(hitung.halangan ?? "Pesanan ini sudah tidak bisa dibatalkan.");

  if (p.status === "menunggu_bayar") {
    await tx.update(tiket).set({ status: "dibatalkan" }).where(and(eq(tiket.pesananId, p.id), eq(tiket.status, "terkunci")));
    await tx.update(pembayaran).set({ status: "dibatalkan" }).where(and(eq(pembayaran.pesananId, p.id), eq(pembayaran.status, "menunggu")));
    await tx.update(pesanan).set({ status: "dibatalkan", dibatalkanPada: sekarang }).where(eq(pesanan.id, p.id));
    await tx.insert(peristiwaPesanan).values({ pesananId: p.id, jenis: "dibatalkan", keterangan: `Dibatalkan ${oleh} sebelum dibayar. Kursi dilepas.${sebab}`, waktu: sekarang });
    return { status: "dibatalkan" as const, nilaiRefund: 0 };
  }

  const r = hitung.refund!;
  if (r.nilai !== nilaiDisetujui) {
    throw new GalatAplikasi("REFUND_BERUBAH", `Nilai refund sekarang ${formatRupiah(r.nilai)} (${r.persen}%). Periksa lagi sebelum menyetujui pembatalan.`);
  }
  const lunas = await pembayaranPokok(tx, p.id);
  if (!lunas) throw new Error(`Pesanan ${p.kodeBooking} berstatus terbit tanpa pembayaran lunas.`);

  // Kursi dijual lagi dan QR tidak berlaku (diagram PRD "Dibatalkan").
  await tx.update(tiket).set({ status: "dibatalkan" }).where(and(eq(tiket.pesananId, p.id), eq(tiket.status, "terjual")));
  const status = r.nilai > 0 ? ("refund" as const) : ("dibatalkan" as const);
  if (r.nilai > 0) {
    await tx.insert(refund).values({ pesananId: p.id, pembayaranId: lunas.id, alasan: r.alasan, dasar: r.dasar, persen: r.persen, nilai: r.nilai });
  }
  await tx.update(pesanan).set({ status, dibatalkanPada: sekarang }).where(eq(pesanan.id, p.id));
  await tx.insert(peristiwaPesanan).values({
    pesananId: p.id,
    jenis: "dibatalkan",
    keterangan: `Dibatalkan ${oleh}. ${r.keterangan}: refund ${r.persen}% = ${formatRupiah(r.nilai)}.${sebab}`,
    data: { alasan: r.alasan, tingkat: r.tingkat, persen: r.persen, dasar: r.dasar, nilai: r.nilai },
    waktu: sekarang,
  });
  return { status, nilaiRefund: r.nilai };
}
