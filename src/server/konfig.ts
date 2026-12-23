/**
 * Konfigurasi dari environment variable. Semua rahasia dibaca di sini atau di adapter,
 * tidak pernah ditulis di kode (lihat .env.example).
 */
import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/** Alamat dasar aplikasi tanpa garis miring di akhir, untuk tautan di pesan dan alamat kembali gateway. */
export function urlAplikasi(): string {
  return (process.env.URL_APLIKASI || "http://localhost:3000").replace(/\/+$/, "");
}

const kunciTurunan = new Map<string, Buffer>();

/**
 * Kunci turunan dari AUTH_SECRET untuk satu kegunaan (HKDF-SHA256). Tiap kegunaan mendapat
 * kunci sendiri, sehingga tanda tangan untuk satu hal tidak bisa dipakai untuk hal lain.
 */
function kunciUntuk(kegunaan: string): Buffer {
  const rahasia = process.env.AUTH_SECRET;
  if (!rahasia) throw new Error("AUTH_SECRET belum diisi. Jalankan `npm run siapkan`.");
  // Rahasia ikut menjadi kunci tembolok, supaya pergantian AUTH_SECRET langsung berlaku.
  const tembolok = `${kegunaan}\u0000${rahasia}`;
  let kunci = kunciTurunan.get(tembolok);
  if (!kunci) {
    kunci = Buffer.from(hkdfSync("sha256", rahasia, "horastrans", kegunaan, 32));
    kunciTurunan.set(tembolok, kunci);
  }
  return kunci;
}

/** Tanda tangan HMAC-SHA256 (base64url) atas `isi` dengan kunci khusus `kegunaan`. */
export function tandaTangani(kegunaan: string, isi: string, panjangByte = 32): string {
  return createHmac("sha256", kunciUntuk(kegunaan)).update(isi).digest().subarray(0, panjangByte).toString("base64url");
}

export function tandaCocok(kegunaan: string, isi: string, tanda: string, panjangByte = 32): boolean {
  const harapan = Buffer.from(tandaTangani(kegunaan, isi, panjangByte));
  const diberikan = Buffer.from(tanda);
  return harapan.length === diberikan.length && timingSafeEqual(harapan, diberikan);
}
