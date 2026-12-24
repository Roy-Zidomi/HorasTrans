/**
 * Gerbang Tahap 3: menjalankan simulasi satu hari penuh dan menulis laporannya.
 *
 * Simulasinya sendiri adalah tes integrasi (tests/integrasi/simulasi-hari.test.ts), jadi ikut
 * berjalan pada setiap `npm test`. Skrip ini menjalankan berkas itu saja dengan laporan
 * dinyalakan, lalu mencetak laporannya.
 *
 * Laporan ditulis ke test-results/simulasi-hari/ (tidak ikut git), supaya mencoba simulasi tidak
 * mengubah berkas yang dilacak. Dengan --catat laporan ditulis ke docs/hasil/, yaitu salinan yang
 * dirujuk docs/SIMULASI-HARI.md; pakai hanya bila hasil yang diterbitkan memang mau diganti.
 *
 * Pengaman: sama dengan tes integrasi lain. Basis datanya horastrans_tes (dibuat ulang dari
 * migrasi tiap kali jalan), dan semua adapter memakai versi tiruan, jadi tidak ada pembayaran
 * nyata dan tidak ada pesan yang keluar. Basis data kerja tidak disentuh.
 *
 * Cara pakai: npm run simulasi:hari [-- --catat]
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

const akar = path.resolve(import.meta.dirname, "..");
const folder = process.argv.includes("--catat") ? path.join(akar, "docs", "hasil") : path.join(akar, "test-results", "simulasi-hari");
const laporan = path.join(folder, "simulasi-hari.txt");
const vitest = path.join(akar, "node_modules", "vitest", "vitest.mjs");

// Laporan lama dibuang dulu, supaya yang dicetak di bawah pasti hasil jalan kali ini.
rmSync(laporan, { force: true });

const hasil = spawnSync(process.execPath, [vitest, "run", "--project", "integrasi", "tests/integrasi/simulasi-hari.test.ts"], {
  cwd: akar,
  stdio: "inherit",
  env: { ...process.env, SIMULASI_LAPORAN: folder },
});

if (existsSync(laporan)) {
  console.log(`\n${readFileSync(laporan, "utf8")}`);
  console.log(`Laporan: ${path.relative(akar, laporan)} dan simulasi-hari.json di folder yang sama.`);
}
if (hasil.status !== 0) {
  console.error("\nSIMULASI GAGAL: ada langkah yang tidak sesuai. Laporan di atas (bila ada) tidak lengkap.");
  process.exit(hasil.status ?? 1);
}
console.log("\nSIMULASI LOLOS: hari berakhir dengan uang cocok tanpa selisih.");
