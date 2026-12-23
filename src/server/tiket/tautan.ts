/**
 * Tautan tiket yang dikirim lewat email, WhatsApp, dan SMS: /t/<KODE>-<tanda>.
 *
 * Tanda adalah HMAC atas kode booking dan versi aksesnya (128 bit), jadi tautan tidak bisa
 * ditebak dari kode booking saja dan bisa dimatikan dengan menaikkan `versi_akses` pesanan.
 * Tautan tidak memuat data pribadi.
 */
import { normalKode } from "@/lib/pesanan";
import { tandaCocok, tandaTangani, urlAplikasi } from "../konfig";

const KEGUNAAN = "tautan-tiket";
const BYTE_TANDA = 16;

export function tandaTautan(kode: string, versiAkses: number): string {
  return tandaTangani(KEGUNAAN, `${kode}.${versiAkses}`, BYTE_TANDA);
}

export function tautanTiket(kode: string, versiAkses: number): string {
  return `${urlAplikasi()}/t/${kode}-${tandaTautan(kode, versiAkses)}`;
}

/** Memecah "<KODE>-<tanda>". Kode booking tidak pernah memuat tanda hubung, jadi pemisahnya yang pertama. */
export function uraiTautan(teks: string): { kode: string; tanda: string } | null {
  const batas = teks.indexOf("-");
  if (batas < 1 || teks.length > 80) return null;
  const kode = normalKode(teks.slice(0, batas));
  const tanda = teks.slice(batas + 1);
  if (!kode || !/^[A-Za-z0-9_-]{16,32}$/.test(tanda)) return null;
  return { kode, tanda };
}

export function tautanCocok(kode: string, versiAkses: number, tanda: string): boolean {
  return tandaCocok(KEGUNAAN, `${kode}.${versiAkses}`, tanda, BYTE_TANDA);
}
