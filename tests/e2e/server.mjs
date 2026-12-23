/**
 * Menjalankan `next start` untuk tes end-to-end dan menyalin keluarannya ke berkas log.
 *
 * Tes di peramban tidak melihat galat yang hanya tercatat di server (misalnya galat prerender
 * saat prefetch: halamannya tetap tampil). Dengan log ini, tes penutup (log-server.akhir.ts)
 * bisa memastikan server tidak mencatat galat semacam itu selama seluruh tes berjalan.
 *
 * Pemakaian: node tests/e2e/server.mjs <port>
 */
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import path from "node:path";

const port = process.argv[2] ?? "3100";
// Sama dengan BERKAS_LOG_SERVER di lingkungan.ts.
const berkas = path.resolve("tests/e2e/.server.log");
const log = createWriteStream(berkas, { flags: "w" });
// Baris pertama: tes penutup memakainya untuk memastikan log ini milik server yang sedang berjalan.
log.write(`[server-e2e] pid=${process.pid} mulai=${new Date().toISOString()}\n`);

const anak = spawn(process.execPath, [path.resolve("node_modules/next/dist/bin/next"), "start", "-p", port], {
  env: process.env,
  stdio: ["ignore", "pipe", "pipe"],
});
anak.stdout.on("data", (potong) => {
  log.write(potong);
  process.stdout.write(potong);
});
anak.stderr.on("data", (potong) => {
  log.write(potong);
  process.stderr.write(potong);
});
anak.on("exit", (kode) => {
  log.end(() => process.exit(kode ?? 0));
});
for (const sinyal of ["SIGINT", "SIGTERM"]) process.on(sinyal, () => anak.kill());
