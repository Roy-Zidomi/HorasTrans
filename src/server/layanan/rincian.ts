/**
 * Rincian satu pesanan untuk ditampilkan: halaman pesanan, e-tiket, PDF, dan isi pesan.
 * Modul ini tidak memeriksa hak akses; pemanggilnya sudah memegang baris pesanan yang
 * didapat lewat `wajibAksesPesanan`, atau berjalan sebagai sistem (pengiriman tiket).
 */
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { DbAtauTx } from "@/db/klien";
import {
  kursi,
  pembayaran,
  pengiriman,
  refund,
  tiket,
  titikNaik,
  type AlasanRefund,
  type InstruksiBayar,
  type KanalPengiriman,
  type MetodePembayaran,
  type Pesanan,
  type StatusNaik,
  type StatusPesanan,
  type StatusTiket,
} from "@/db/skema";
import { samarkanEmail, samarkanTelepon } from "@/lib/pesanan";
import { lewatHari } from "@/lib/waktu";
import { muatRuas } from "./ruas";

export type TitikRinci = { nama: string; alamat: string; lintang: string | null; bujur: string | null };

export type TiketRinci = {
  id: string;
  nomorKursi: string;
  namaPenumpang: string;
  harga: number;
  status: StatusTiket;
  /** Isi QR. Hanya ada selama tiket terjual; tiket batal atau belum lunas tidak punya QR yang berlaku. */
  tokenQr: string | null;
  statusNaik: StatusNaik;
  /** Salah bila bus diganti dan nomor kursi ini tidak ada di bus pengganti (O-05): menunggu kursi pengganti atau refund. */
  kursiAda: boolean;
};

export type BayarBerjalan = {
  referensi: string;
  penyedia: string;
  metode: MetodePembayaran;
  nilai: number;
  instruksi: InstruksiBayar | null;
  kedaluwarsaPada: Date;
};

export type RefundRinci = { alasan: AlasanRefund; dasar: number; persen: number; nilai: number; status: "menunggu" | "diproses" | "selesai" | "gagal" };

export type KirimRinci = {
  kanal: KanalPengiriman;
  status: "antre" | "terkirim" | "gagal";
  pemicu: string;
  /** Tujuan disamarkan: cukup untuk dikenali pemiliknya. */
  tujuan: string;
  terkirimPada: Date | null;
};

export type RincianPesanan = {
  id: string;
  kode: string;
  versiAkses: number;
  status: StatusPesanan;
  kanal: "web" | "loket";
  namaPemesan: string;
  /** Null untuk pesanan loket yang pembelinya tidak memberi email. */
  email: string | null;
  telepon: string;
  perjalananId: number;
  urutanNaik: number;
  urutanTurun: number;
  statusPerjalanan: "terjadwal" | "dibatalkan";
  kotaNaik: { id: number; nama: string };
  kotaTurun: { id: number; nama: string };
  titikNaik: TitikRinci;
  titikTurun: TitikRinci;
  /** Jam berangkat di kota naik dan jam tiba di kota turun. */
  berangkatPada: Date;
  tibaPada: Date;
  lewatHari: number;
  menitTempuh: number;
  kelas: string;
  nomorPolisi: string;
  subtotal: number;
  biayaLayanan: number;
  total: number;
  dibuatPada: Date;
  batasBayarPada: Date;
  dibayarPada: Date | null;
  terbitPada: Date | null;
  dibatalkanPada: Date | null;
  /** Terisi bila Horas Trans mengubah jam berangkat setelah pesanan dibuat: pemesan boleh refund penuh. */
  jadwalDiubahPada: Date | null;
  tiket: TiketRinci[];
  /** Percobaan bayar yang masih menunggu; hanya ada selama pesanan menunggu bayar. */
  bayarBerjalan: BayarBerjalan | null;
  /** Metode pembayaran yang lunas. */
  metodeLunas: MetodePembayaran | null;
  refund: RefundRinci[];
  pengiriman: KirimRinci[];
  /** Batas bayar sudah lewat walaupun worker belum sempat melepas kursinya. */
  lewatBatas: boolean;
  bisaDibatalkan: boolean;
};

export async function muatRincian(dbx: DbAtauTx, p: Pesanan, sekarang: Date): Promise<RincianPesanan> {
  const [ruas, titik, daftarTiket, daftarBayar, daftarRefund, daftarKirim] = await Promise.all([
    muatRuas(dbx, p.perjalananId, p.urutanNaik, p.urutanTurun),
    dbx
      .select({ id: titikNaik.id, nama: titikNaik.nama, alamat: titikNaik.alamat, lintang: titikNaik.lintang, bujur: titikNaik.bujur })
      .from(titikNaik)
      .where(inArray(titikNaik.id, [p.titikNaikId, p.titikTurunId])),
    dbx.select().from(tiket).where(eq(tiket.pesananId, p.id)).orderBy(asc(tiket.nomorKursi)),
    dbx
      .select()
      .from(pembayaran)
      .where(and(eq(pembayaran.pesananId, p.id), inArray(pembayaran.status, ["menunggu", "lunas"])))
      .orderBy(desc(pembayaran.dibuatPada)),
    dbx.select().from(refund).where(eq(refund.pesananId, p.id)).orderBy(asc(refund.dibuatPada)),
    dbx.select().from(pengiriman).where(eq(pengiriman.pesananId, p.id)).orderBy(asc(pengiriman.id)),
  ]);
  // Foreign key menjamin ruas dan titiknya ada; bila tidak, datanya rusak dan lebih baik gagal keras.
  const naik = titik.find((t) => t.id === p.titikNaikId);
  const turun = titik.find((t) => t.id === p.titikTurunId);
  if (!ruas || !naik || !turun) throw new Error(`Data pesanan ${p.kodeBooking} tidak lengkap.`);

  const adaDiBus = new Set((await dbx.select({ nomor: kursi.nomor }).from(kursi).where(eq(kursi.denahId, ruas.denahId))).map((k) => k.nomor));
  const berjalan = p.status === "menunggu_bayar" ? daftarBayar.find((b) => b.status === "menunggu") : undefined;
  const lunas = daftarBayar.find((b) => b.status === "lunas");
  const belumBerangkat = sekarang < ruas.berangkatPada;

  return {
    id: p.id,
    kode: p.kodeBooking,
    versiAkses: p.versiAkses,
    status: p.status,
    kanal: p.kanal,
    namaPemesan: p.namaPemesan,
    email: p.email,
    telepon: p.telepon,
    perjalananId: p.perjalananId,
    urutanNaik: p.urutanNaik,
    urutanTurun: p.urutanTurun,
    statusPerjalanan: ruas.statusPerjalanan,
    kotaNaik: { id: ruas.kotaNaik.id, nama: ruas.kotaNaik.nama },
    kotaTurun: { id: ruas.kotaTurun.id, nama: ruas.kotaTurun.nama },
    titikNaik: { nama: naik.nama, alamat: naik.alamat, lintang: naik.lintang, bujur: naik.bujur },
    titikTurun: { nama: turun.nama, alamat: turun.alamat, lintang: turun.lintang, bujur: turun.bujur },
    berangkatPada: ruas.berangkatPada,
    tibaPada: ruas.tibaPada,
    lewatHari: lewatHari(ruas.berangkatPada, ruas.tibaPada),
    menitTempuh: Math.round((ruas.tibaPada.getTime() - ruas.berangkatPada.getTime()) / 60_000),
    kelas: ruas.kelas,
    nomorPolisi: ruas.nomorPolisi,
    subtotal: p.subtotal,
    biayaLayanan: p.biayaLayanan,
    total: p.total,
    dibuatPada: p.dibuatPada,
    batasBayarPada: p.batasBayarPada,
    dibayarPada: p.dibayarPada,
    terbitPada: p.terbitPada,
    dibatalkanPada: p.dibatalkanPada,
    jadwalDiubahPada: p.jadwalDiubahPada,
    tiket: daftarTiket.map((t) => ({
      id: t.id,
      nomorKursi: t.nomorKursi,
      namaPenumpang: t.namaPenumpang,
      harga: t.harga,
      status: t.status,
      tokenQr: t.status === "terjual" && p.status === "terbit" ? t.tokenQr : null,
      statusNaik: t.statusNaik,
      kursiAda: adaDiBus.has(t.nomorKursi),
    })),
    bayarBerjalan: berjalan
      ? {
          referensi: berjalan.referensi,
          penyedia: berjalan.penyedia,
          metode: berjalan.metode,
          nilai: berjalan.nilai,
          instruksi: berjalan.instruksi,
          kedaluwarsaPada: berjalan.kedaluwarsaPada,
        }
      : null,
    metodeLunas: lunas?.metode ?? null,
    refund: daftarRefund.map((r) => ({ alasan: r.alasan, dasar: r.dasar, persen: r.persen, nilai: r.nilai, status: r.status })),
    pengiriman: daftarKirim.map((k) => ({
      kanal: k.kanal,
      status: k.status,
      pemicu: k.pemicu,
      tujuan: k.kanal === "email" ? samarkanEmail(k.tujuan) : samarkanTelepon(k.tujuan),
      terkirimPada: k.terkirimPada,
    })),
    lewatBatas: p.status === "menunggu_bayar" && p.batasBayarPada <= sekarang,
    bisaDibatalkan: p.status === "menunggu_bayar" || (p.status === "terbit" && (belumBerangkat || ruas.statusPerjalanan === "dibatalkan")),
  };
}
