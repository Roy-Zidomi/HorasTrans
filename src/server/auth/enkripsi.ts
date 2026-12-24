import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

/**
 * Enkripsi AES-256-GCM untuk rahasia yang harus bisa dibaca lagi (rahasia TOTP).
 * Kunci berasal dari KUNCI_ENKRIPSI (32 byte, base64). Format: v1.iv.tag.sandi (base64url).
 */
function kunci(): Buffer {
  const mentah = process.env.KUNCI_ENKRIPSI;
  if (!mentah) throw new Error("KUNCI_ENKRIPSI belum diisi. Jalankan `npm run siapkan`.");
  const k = Buffer.from(mentah, "base64");
  if (k.length !== 32) throw new Error("KUNCI_ENKRIPSI harus 32 byte dalam base64 (openssl rand -base64 32).");
  return k;
}

/**
 * Sidik berkunci (HMAC-SHA256) untuk rahasia pendek yang hanya perlu dicocokkan, tidak dibaca lagi.
 * Berbeda dari SHA-256 biasa, sidik ini tidak bisa ditebak-coba dari salinan basis data saja:
 * penebaknya juga harus memegang KUNCI_ENKRIPSI. `tujuan` memisahkan satu pemakaian dari yang lain.
 */
export function sidikBerkunci(tujuan: string, nilai: string): string {
  return `h2:${createHmac("sha256", kunci()).update(`${tujuan}:${nilai}`).digest("hex")}`;
}

export function enkripsi(teks: string): string {
  const iv = randomBytes(12);
  const sandi = createCipheriv("aes-256-gcm", kunci(), iv);
  const isi = Buffer.concat([sandi.update(teks, "utf8"), sandi.final()]);
  return ["v1", iv.toString("base64url"), sandi.getAuthTag().toString("base64url"), isi.toString("base64url")].join(".");
}

export function dekripsi(terenkripsi: string): string {
  const [versi, iv, tag, isi] = terenkripsi.split(".");
  if (versi !== "v1" || !iv || !tag || !isi) throw new Error("Format data terenkripsi tidak dikenali.");
  const pembuka = createDecipheriv("aes-256-gcm", kunci(), Buffer.from(iv, "base64url"));
  pembuka.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([pembuka.update(Buffer.from(isi, "base64url")), pembuka.final()]).toString("utf8");
}
