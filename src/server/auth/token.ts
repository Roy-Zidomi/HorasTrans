import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Token acak yang aman ditaruh di URL atau cookie. */
export function tokenAcak(byte = 32): string {
  return randomBytes(byte).toString("base64url");
}

/** Token berentropi tinggi cukup di-hash SHA-256 sebelum disimpan. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function samaAman(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
