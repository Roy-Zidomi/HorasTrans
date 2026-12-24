/**
 * Pemeriksaan yang sama untuk semua kanal penjualan (web dan loket) sebelum kursi dikunci:
 * perjalanan masih jalan, ruasnya masih dijual, titik naik dan turun benar, kursinya ada di
 * bus, dan tarifnya tersedia. Harga selalu dihitung di sini dari tabel tarif (Aturan 6).
 *
 * Pemanggil harus sudah memegang `kunciPerjalanan` dan membaca jam setelah kunci didapat.
 */
import { randomInt } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/db/klien";
import { kursi, pesanan, titikNaik, type AturanLayanan } from "@/db/skema";
import { GalatAturan, GalatValidasi, type GalatKolom } from "@/lib/galat";
import { statusJual } from "@/lib/penjualan";
import { ABJAD_KODE, PANJANG_KODE } from "@/lib/pesanan";
import { formatTanggal, tanggalWib } from "@/lib/waktu";
import { aturanJual, muatRuas, type Ruas } from "./ruas";
import { tarifBerlaku } from "./tarif";

export type KanalJual = "web" | "loket";

export type PermintaanKursi = {
  perjalananId: number;
  urutanNaik: number;
  urutanTurun: number;
  titikNaikId: number;
  titikTurunId: number;
  /** Nomor kursi, sudah huruf besar dan tanpa kembaran. */
  kursi: string[];
};

export type SiapJual = { ruas: Ruas; aturan: AturanLayanan; hargaPerKursi: number; nomor: string[] };

const PESAN_TUTUP = {
  sudah_berangkat: "Bus sudah berangkat dari kota naik. Pilih keberangkatan lain.",
  tutup_web: "Penjualan di web untuk keberangkatan ini sudah ditutup. Tiket masih bisa dibeli di loket selama kursi tersedia.",
} as const;

export const PESAN_HANYA_LOKET = "Keberangkatan ini tidak dijual di web. Tiket bisa dibeli di loket.";

export async function siapkanPenjualan(tx: Tx, data: PermintaanKursi, sekarang: Date, kanal: KanalJual): Promise<SiapJual> {
  const ruas = await muatRuas(tx, data.perjalananId, data.urutanNaik, data.urutanTurun);
  if (!ruas) throw new GalatAturan("Perjalanan ini tidak ditemukan. Cari lagi dari halaman awal.");
  if (ruas.statusPerjalanan !== "terjadwal") throw new GalatAturan("Perjalanan ini dibatalkan. Pilih keberangkatan lain.");
  if (!ruas.kotaNaik.aktif || !ruas.kotaTurun.aktif) throw new GalatAturan("Kota naik atau kota turun ini sedang tidak dilayani.");
  // Admin memilih jadwal yang dijual di web. Diperiksa di sini, bukan hanya disembunyikan dari pencarian (Aturan 11).
  if (kanal === "web" && !ruas.dijualDiWeb) throw new GalatAturan(PESAN_HANYA_LOKET);

  // PRD "Batas penjualan": web tutup beberapa menit sebelum berangkat; loket menjual sampai bus
  // meninggalkan kota naik. Masa jual (berapa hari sebelum berangkat tiket mulai dijual) sama untuk keduanya.
  const { aturan, hariMasaJual } = await aturanJual(tx, ruas.kotaNaik.id, ruas.kotaTurun.id);
  const jual = statusJual({ sekarang, berangkatPada: ruas.berangkatPada, menitTutupWeb: kanal === "loket" ? 0 : aturan.menitTutupPenjualanWeb, hariMasaJual });
  if (!jual.bisa) {
    throw new GalatAturan(
      jual.alasan === "belum_dibuka"
        ? `Tiket untuk tanggal ini baru dijual mulai ${formatTanggal(jual.dibukaPada ?? tanggalWib(ruas.berangkatPada))}.`
        : PESAN_TUTUP[jual.alasan],
    );
  }

  const titik = await tx
    .select({ id: titikNaik.id, kotaId: titikNaik.kotaId, aktif: titikNaik.aktif })
    .from(titikNaik)
    .where(inArray(titikNaik.id, [data.titikNaikId, data.titikTurunId]));
  const naik = titik.find((t) => t.id === data.titikNaikId);
  const turun = titik.find((t) => t.id === data.titikTurunId);
  const kolom: GalatKolom = {};
  if (!naik || !naik.aktif || naik.kotaId !== ruas.kotaNaik.id) kolom.titikNaikId = [`Pilih titik naik di ${ruas.kotaNaik.nama}.`];
  if (!turun || !turun.aktif || turun.kotaId !== ruas.kotaTurun.id) kolom.titikTurunId = [`Pilih titik turun di ${ruas.kotaTurun.nama}.`];
  if (Object.keys(kolom).length > 0) throw new GalatValidasi(kolom);

  const nomor = [...data.kursi].sort();
  const ada = await tx
    .select({ nomor: kursi.nomor })
    .from(kursi)
    .where(and(eq(kursi.denahId, ruas.denahId), inArray(kursi.nomor, nomor)));
  if (ada.length !== nomor.length) throw new GalatValidasi({ penumpang: ["Ada kursi yang tidak ada di bus ini. Pilih ulang kursi."] });

  // ATURAN 6: harga dari tabel tarif pada tanggal berangkat di kota naik, dihitung di server.
  const tarif = await tarifBerlaku(tx, { kotaAsalId: ruas.kotaNaik.id, kotaTujuanId: ruas.kotaTurun.id, kelasId: ruas.kelasId, tanggal: tanggalWib(ruas.berangkatPada) });
  if (!tarif) throw new GalatAturan("Tarif untuk ruas ini belum tersedia. Pilih keberangkatan lain.");

  return { ruas, aturan, hargaPerKursi: tarif.harga, nomor };
}

function kodeAcak(): string {
  let kode = "";
  for (let i = 0; i < PANJANG_KODE; i++) kode += ABJAD_KODE[randomInt(ABJAD_KODE.length)];
  return kode;
}

/** Kode booking yang belum dipakai. Batasan unik di basis data tetap menjadi penjaga terakhir. */
export async function kodeBookingBaru(tx: Tx): Promise<string> {
  let kode = kodeAcak();
  for (let i = 0; i < 5 && (await tx.$count(pesanan, eq(pesanan.kodeBooking, kode))) > 0; i++) kode = kodeAcak();
  return kode;
}
