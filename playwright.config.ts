import { defineConfig } from "@playwright/test";
import { ENV_SERVER, PORT, URL_DASAR } from "./tests/e2e/lingkungan";

/**
 * Tes end-to-end memakai aplikasi hasil `next build` yang tersambung ke basis data
 * khusus (horastrans_e2e). Basis data itu dibuat ulang dari migrasi dan seed pada
 * setiap kali dijalankan (tests/e2e/penyiapan-global.ts).
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // Semua tes berbagi satu basis data, jadi dijalankan berurutan.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [["list"]],
  globalSetup: "./tests/e2e/penyiapan-global.ts",
  use: {
    baseURL: URL_DASAR,
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    viewport: { width: 1280, height: 800 },
    testIdAttribute: "data-uji",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    // Login nyata (kata sandi + kode verifikasi) untuk tiap peran; sesinya dipakai tes lain.
    { name: "penyiapan", testMatch: /.*\.setup\.ts/ },
    // Penjualan web tidak butuh sesi staf dan berjalan lebih dulu, di atas data seed yang belum
    // diubah tes panel (jadwal tambahan, titik naik baru, tarif yang diganti).
    { name: "penjualan", testMatch: /penjualan\.spec\.ts/ },
    // Loket, kru, operasional, dan keuangan (Tahap 3): juga di atas data seed, sebelum tes panel mengubahnya.
    // Perjalanan yang diubahnya dikembalikan ke keadaan semula di akhir berkas.
    { name: "operasional", testMatch: /operasional\.spec\.ts/, dependencies: ["penyiapan"] },
    { name: "panel", testMatch: /.*\.spec\.ts/, testIgnore: /(penjualan|operasional)\.spec\.ts/, dependencies: ["penyiapan"] },
    // Paling akhir: log server tidak boleh memuat galat yang tidak terlihat dari peramban.
    { name: "penutup", testMatch: /.*\.akhir\.ts/, dependencies: ["penjualan", "operasional", "panel"] },
  ],
  webServer: {
    // server.mjs menjalankan `next start` dan menyalin keluarannya ke berkas log untuk tes penutup.
    command: `npm run build && node tests/e2e/server.mjs ${PORT}`,
    // Halaman statis: server dianggap siap tanpa menunggu basis data e2e dibuat.
    url: `${URL_DASAR}/staf/tanpa-akses`,
    env: ENV_SERVER,
    reuseExistingServer: !process.env.CI,
    timeout: 600_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
