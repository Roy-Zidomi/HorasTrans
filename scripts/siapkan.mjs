// Membuat .env dari .env.example dengan rahasia acak. Tidak menimpa .env yang sudah ada.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const akar = path.resolve(import.meta.dirname, "..");
const tujuan = path.join(akar, ".env");

if (existsSync(tujuan)) {
  console.log(".env sudah ada, tidak diubah.");
  process.exit(0);
}

const isi = readFileSync(path.join(akar, ".env.example"), "utf8")
  .replace(/^AUTH_SECRET=.*$/m, `AUTH_SECRET=${randomBytes(33).toString("base64")}`)
  .replace(/^KUNCI_ENKRIPSI=.*$/m, `KUNCI_ENKRIPSI=${randomBytes(32).toString("base64")}`);

writeFileSync(tujuan, isi, { mode: 0o600 });
console.log(".env dibuat dengan AUTH_SECRET dan KUNCI_ENKRIPSI acak. Berkas ini tidak ikut ke git.");
