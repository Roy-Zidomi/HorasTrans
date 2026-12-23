/**
 * Aturan kapan sebuah ruas boleh dijual di web (PRD "Masa jual" dan "Batas penjualan").
 * Fungsi murni; angka aturannya datang dari tabel aturan layanan.
 *
 * Semua hitungan memakai jam berangkat di kota naik penumpang, bukan jam berangkat bus dari
 * kota pertama: pada jadwal Malam bus meninggalkan Sidikalang keesokan harinya.
 */
import { selisihHari, tambahHari, tanggalWib } from "./waktu";

export const MAKS_PENUMPANG = 4;

export type AlasanTutup =
  /** Bus sudah meninggalkan kota naik. */
  | "sudah_berangkat"
  /** Dalam batas menit sebelum berangkat: web tutup, loket masih menjual. */
  | "tutup_web"
  /** Masa jual belum dibuka untuk tanggal itu. */
  | "belum_dibuka";

export type StatusJual = { bisa: true } | { bisa: false; alasan: AlasanTutup; dibukaPada?: string };

export function statusJual(p: { sekarang: Date; berangkatPada: Date; menitTutupWeb: number; hariMasaJual: number }): StatusJual {
  const sisaMs = p.berangkatPada.getTime() - p.sekarang.getTime();
  if (sisaMs <= 0) return { bisa: false, alasan: "sudah_berangkat" };
  // Tepat di batas (misalnya persis 60 menit sebelum berangkat) penjualan web sudah tutup.
  if (sisaMs <= p.menitTutupWeb * 60_000) return { bisa: false, alasan: "tutup_web" };
  // Masa jual dihitung dalam hari kalender WIB: masa jual 1 hari berarti dijual mulai sehari sebelumnya.
  const tanggalBerangkat = tanggalWib(p.berangkatPada);
  if (selisihHari(tanggalWib(p.sekarang), tanggalBerangkat) > p.hariMasaJual) {
    return { bisa: false, alasan: "belum_dibuka", dibukaPada: tambahHari(tanggalBerangkat, -p.hariMasaJual) };
  }
  return { bisa: true };
}

export type BagianHari = "pagi" | "siang" | "sore" | "malam";
export const BAGIAN_HARI: readonly BagianHari[] = ["pagi", "siang", "sore", "malam"];
export const LABEL_BAGIAN_HARI: Record<BagianHari, string> = {
  pagi: "Pagi 04.00–10.59",
  siang: "Siang 11.00–14.59",
  sore: "Sore 15.00–18.59",
  malam: "Malam 19.00–03.59",
};

/** Bagian hari menurut jam berangkat WIB di kota naik. */
export function bagianHari(berangkatPada: Date): BagianHari {
  const jam = (berangkatPada.getUTCHours() + 7) % 24;
  if (jam >= 4 && jam < 11) return "pagi";
  if (jam >= 11 && jam < 15) return "siang";
  if (jam >= 15 && jam < 19) return "sore";
  return "malam";
}
