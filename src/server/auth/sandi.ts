import { randomBytes, randomInt, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * Hash kata sandi dengan scrypt bawaan Node (tanpa dependensi native).
 * Parameter mengikuti rekomendasi OWASP: N=2^15, r=8, p=3.
 * Format tersimpan: scrypt$N$r$p$garam$hash (base64url), jadi parameter bisa dinaikkan nanti.
 */
const PARAMETER = process.env.NODE_ENV === "test" ? { N: 2 ** 10, r: 8, p: 1 } : { N: 2 ** 15, r: 8, p: 3 };
const PANJANG_KUNCI = 32;
const MEMORI_MAKS = 128 * 1024 * 1024;

export const PANJANG_SANDI_MIN = 10;
export const PANJANG_SANDI_MAKS = 128;

function turunkan(sandi: string, garam: Buffer, opsi: ScryptOptions): Promise<Buffer> {
  return new Promise((selesai, gagal) => {
    scrypt(sandi.normalize("NFKC"), garam, PANJANG_KUNCI, { ...opsi, maxmem: MEMORI_MAKS }, (galat, kunci) =>
      galat ? gagal(galat) : selesai(kunci),
    );
  });
}

export async function hashSandi(sandi: string): Promise<string> {
  const garam = randomBytes(16);
  const kunci = await turunkan(sandi, garam, PARAMETER);
  return ["scrypt", PARAMETER.N, PARAMETER.r, PARAMETER.p, garam.toString("base64url"), kunci.toString("base64url")].join("$");
}

let hashPalsu: Promise<string> | undefined;

/**
 * Membandingkan sandi dengan hash tersimpan. Bila hash kosong (akun tidak ada),
 * tetap menghitung hash palsu supaya lama respons tidak membocorkan email mana yang terdaftar.
 */
export async function cocokSandi(sandi: string, tersimpan: string | null | undefined): Promise<boolean> {
  const target = tersimpan ?? (await (hashPalsu ??= hashSandi(randomBytes(18).toString("base64url"))));
  const bagian = target.split("$");
  if (bagian.length !== 6 || bagian[0] !== "scrypt") return false;
  const [, n, r, p, garam, hash] = bagian as [string, string, string, string, string, string];
  const harapan = Buffer.from(hash, "base64url");
  const hasil = await turunkan(sandi, Buffer.from(garam, "base64url"), { N: Number(n), r: Number(r), p: Number(p) });
  const sama = hasil.length === harapan.length && timingSafeEqual(hasil, harapan);
  return sama && tersimpan != null;
}

// Tanpa huruf dan angka yang mudah tertukar (0/O, 1/l/I).
const ABJAD = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

/** Sandi sementara untuk akun baru; wajib diganti saat login pertama. */
export function buatSandiSementara(panjang = 14): string {
  let hasil = "";
  for (let i = 0; i < panjang; i++) hasil += ABJAD[randomInt(ABJAD.length)];
  return hasil;
}
