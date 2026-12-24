/**
 * Tautan tiket yang dikirim lewat email, WhatsApp, dan SMS: /t/<KODE>-<batas>-<tanda>.
 *
 * - `batas`: detik sejak 1970 (basis 36) sampai kapan tautan berlaku. Pesan yang diteruskan atau
 *   tercatat di log tidak menjadi kunci seumur hidup.
 * - `tanda`: HMAC 128 bit atas kode booking, versi akses, dan batas itu. Tautan tidak bisa
 *   ditebak dari kode booking, batasnya tidak bisa diundur, dan semua tautan yang sudah beredar
 *   mati begitu `versi_akses` pesanan dinaikkan.
 * Tautan tidak memuat data pribadi.
 */
import { normalKode } from "@/lib/pesanan";
import { tandaCocok, tandaTangani, urlAplikasi } from "../konfig";

const KEGUNAAN = "tautan-tiket";
const BYTE_TANDA = 16;
const JAM = 3600_000;
/** Tautan berlaku sampai sehari sesudah bus tiba, supaya tiket masih bisa dibuka sepanjang perjalanan. */
export const JAM_SESUDAH_TIBA = 24;
/** Pesan yang dikirim menjelang atau sesudah perjalanan (misalnya kabar refund) tetap bisa dibuka selama tiga hari. */
export const JAM_PALING_SINGKAT = 72;

/** Sampai kapan tautan yang dikirim `sekarang` berlaku. */
export function batasTautan(tibaPada: Date, sekarang: Date = new Date()): Date {
  return new Date(Math.max(tibaPada.getTime() + JAM_SESUDAH_TIBA * JAM, sekarang.getTime() + JAM_PALING_SINGKAT * JAM));
}

const detik = (saat: Date) => Math.floor(saat.getTime() / 1000);

export function tandaTautan(kode: string, versiAkses: number, batasDetik: number): string {
  return tandaTangani(KEGUNAAN, `${kode}.${versiAkses}.${batasDetik}`, BYTE_TANDA);
}

export function tautanTiket(kode: string, versiAkses: number, berlakuSampai: Date): string {
  const batas = detik(berlakuSampai);
  return `${urlAplikasi()}/t/${kode}-${batas.toString(36)}-${tandaTautan(kode, versiAkses, batas)}`;
}

/**
 * Memecah "<KODE>-<batas>-<tanda>". Kode booking dan batas tidak pernah memuat tanda hubung,
 * sedangkan tanda (base64url) bisa, jadi pemisahnya dua tanda hubung pertama.
 */
export function uraiTautan(teks: string): { kode: string; batasDetik: number; tanda: string } | null {
  if (teks.length > 90) return null;
  const pertama = teks.indexOf("-");
  const kedua = teks.indexOf("-", pertama + 1);
  if (pertama < 1 || kedua < 0) return null;
  const kode = normalKode(teks.slice(0, pertama));
  const batas = teks.slice(pertama + 1, kedua);
  const tanda = teks.slice(kedua + 1);
  if (!kode || !/^[0-9a-z]{5,9}$/.test(batas) || !/^[A-Za-z0-9_-]{16,32}$/.test(tanda)) return null;
  return { kode, batasDetik: parseInt(batas, 36), tanda };
}

/** Tanda cocok DAN batasnya belum lewat. */
export function tautanCocok(kode: string, versiAkses: number, batasDetik: number, tanda: string, sekarang: Date = new Date()): boolean {
  return tandaCocok(KEGUNAAN, `${kode}.${versiAkses}.${batasDetik}`, tanda, BYTE_TANDA) && batasDetik > detik(sekarang);
}
