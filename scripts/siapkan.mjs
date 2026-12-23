// Menyiapkan .env dari .env.example dengan rahasia acak.
// - .env belum ada: dibuat lengkap.
// - .env sudah ada: nilainya tidak pernah diubah; hanya variabel baru dari .env.example yang ditambahkan
//   di akhir berkas (misalnya setelah memperbarui kode ke tahap berikutnya).
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const akar = path.resolve(import.meta.dirname, "..");
const tujuan = path.join(akar, ".env");
const contoh = readFileSync(path.join(akar, ".env.example"), "utf8");

/** Variabel yang diisi nilai acak, bukan nilai dari .env.example. */
const ACAK = {
  AUTH_SECRET: () => randomBytes(33).toString("base64"),
  KUNCI_ENKRIPSI: () => randomBytes(32).toString("base64"),
  RAHASIA_WEBHOOK_TIRUAN: () => randomBytes(32).toString("hex"),
};
const POLA_BARIS = /^([A-Z][A-Z0-9_]*)=(.*)$/;

if (!existsSync(tujuan)) {
  const isi = contoh
    .split(/\r?\n/)
    .map((baris) => {
      const cocok = POLA_BARIS.exec(baris);
      return cocok && ACAK[cocok[1]] ? `${cocok[1]}=${ACAK[cocok[1]]()}` : baris;
    })
    .join("\n");
  writeFileSync(tujuan, isi, { mode: 0o600 });
  console.log(`.env dibuat dengan ${Object.keys(ACAK).join(", ")} acak. Berkas ini tidak ikut ke git.`);
  process.exit(0);
}

const lama = readFileSync(tujuan, "utf8");
const sudahAda = new Set(lama.split(/\r?\n/).map((baris) => POLA_BARIS.exec(baris)?.[1]).filter(Boolean));
const tambahan = [];
for (const baris of contoh.split(/\r?\n/)) {
  const cocok = POLA_BARIS.exec(baris);
  if (!cocok || sudahAda.has(cocok[1])) continue;
  tambahan.push(`${cocok[1]}=${ACAK[cocok[1]] ? ACAK[cocok[1]]() : cocok[2]}`);
}

if (tambahan.length === 0) {
  console.log(".env sudah lengkap, tidak diubah.");
} else {
  const pembuka = lama.endsWith("\n") ? "" : "\n";
  appendFileSync(tujuan, `${pembuka}\n# --- Ditambahkan oleh npm run siapkan; penjelasannya ada di .env.example ---\n${tambahan.join("\n")}\n`);
  console.log(`.env sudah ada; nilai lama tidak diubah. Variabel baru ditambahkan: ${tambahan.map((t) => t.slice(0, t.indexOf("="))).join(", ")}.`);
}
