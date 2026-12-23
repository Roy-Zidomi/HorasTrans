import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * TOTP (RFC 6238) untuk verifikasi dua langkah: HMAC-SHA1, 6 digit, langkah 30 detik.
 * Cocok dengan Google Authenticator, Microsoft Authenticator, Authy, dan sejenisnya.
 */
export const LANGKAH_DETIK = 30;
export const JUMLAH_DIGIT = 6;

const ABJAD_BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Enkode(data: Uint8Array): string {
  let bit = 0;
  let nilai = 0;
  let hasil = "";
  for (const byte of data) {
    nilai = (nilai << 8) | byte;
    bit += 8;
    while (bit >= 5) {
      hasil += ABJAD_BASE32[(nilai >>> (bit - 5)) & 31];
      bit -= 5;
    }
  }
  if (bit > 0) hasil += ABJAD_BASE32[(nilai << (5 - bit)) & 31];
  return hasil;
}

export function base32Dekode(teks: string): Buffer {
  const bersih = teks.toUpperCase().replace(/[\s=-]/g, "");
  const byte: number[] = [];
  let bit = 0;
  let nilai = 0;
  for (const huruf of bersih) {
    const indeks = ABJAD_BASE32.indexOf(huruf);
    if (indeks < 0) throw new Error("Rahasia TOTP bukan base32 yang sah.");
    nilai = (nilai << 5) | indeks;
    bit += 5;
    if (bit >= 8) {
      byte.push((nilai >>> (bit - 8)) & 255);
      bit -= 8;
    }
  }
  return Buffer.from(byte);
}

/** Rahasia baru 160 bit dalam base32. */
export function buatRahasiaTotp(): string {
  return base32Enkode(randomBytes(20));
}

export function langkahTotp(saat: Date = new Date()): number {
  return Math.floor(saat.getTime() / 1000 / LANGKAH_DETIK);
}

export function kodeTotpPadaLangkah(rahasia: string, langkah: number): string {
  const penghitung = Buffer.alloc(8);
  penghitung.writeBigUInt64BE(BigInt(langkah));
  const hmac = createHmac("sha1", base32Dekode(rahasia)).update(penghitung).digest();
  const geser = hmac[hmac.length - 1]! & 0x0f;
  const biner =
    ((hmac[geser]! & 0x7f) << 24) | ((hmac[geser + 1]! & 0xff) << 16) | ((hmac[geser + 2]! & 0xff) << 8) | (hmac[geser + 3]! & 0xff);
  return String(biner % 10 ** JUMLAH_DIGIT).padStart(JUMLAH_DIGIT, "0");
}

export function kodeTotp(rahasia: string, saat: Date = new Date()): string {
  return kodeTotpPadaLangkah(rahasia, langkahTotp(saat));
}

/**
 * Memeriksa kode dengan toleransi satu langkah ke belakang dan ke depan (jam ponsel meleset).
 * Mengembalikan langkah yang cocok, atau null. Langkah yang tidak lebih baru dari
 * `langkahTerakhir` ditolak supaya kode yang sama tidak bisa dipakai dua kali.
 */
export function cocokTotp(
  rahasia: string,
  kode: string,
  opsi: { saat?: Date; langkahTerakhir?: number | null } = {},
): number | null {
  const bersih = kode.replace(/\s/g, "");
  if (!/^\d{6}$/.test(bersih)) return null;
  const kini = langkahTotp(opsi.saat);
  for (const geser of [0, -1, 1]) {
    const langkah = kini + geser;
    if (opsi.langkahTerakhir != null && langkah <= opsi.langkahTerakhir) continue;
    const harapan = Buffer.from(kodeTotpPadaLangkah(rahasia, langkah));
    if (timingSafeEqual(harapan, Buffer.from(bersih))) return langkah;
  }
  return null;
}

/** URI otpauth:// yang dipindai aplikasi autentikator. */
export function uriTotp(opsi: { rahasia: string; akun: string; penerbit: string }): string {
  const label = `${encodeURIComponent(opsi.penerbit)}:${encodeURIComponent(opsi.akun)}`;
  const kueri = new URLSearchParams({
    secret: opsi.rahasia,
    issuer: opsi.penerbit,
    algorithm: "SHA1",
    digits: String(JUMLAH_DIGIT),
    period: String(LANGKAH_DETIK),
  });
  return `otpauth://totp/${label}?${kueri.toString()}`;
}

/** "JBSWY3DPEHPK3PXP" menjadi "JBSW Y3DP EHPK 3PXP" supaya mudah diketik. */
export function formatRahasia(rahasia: string): string {
  return rahasia.replace(/(.{4})/g, "$1 ").trim();
}
