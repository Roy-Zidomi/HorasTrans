import path from "node:path";
import { defineConfig } from "vitest/config";

// Vitest tidak memuat .env ke process.env; muat sendiri bila ada.
try {
  process.loadEnvFile(path.resolve(import.meta.dirname, ".env"));
} catch {
  // .env boleh tidak ada; nilai bawaan di bawah cocok dengan docker-compose.yml.
}

const URL_TES = process.env.DATABASE_URL_TES ?? "postgres://horastrans:horastrans_lokal@127.0.0.1:54329/horastrans_tes";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // Paket server-only sengaja melempar galat di luar Next.js; tes memakai pengganti kosong.
      "server-only": path.resolve(import.meta.dirname, "tests/penunjang/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    env: {
      NODE_ENV: "test",
      DATABASE_URL: URL_TES,
      // Kunci tetap khusus tes; bukan rahasia.
      KUNCI_ENKRIPSI: "dGVzLXRlcy10ZXMtdGVzLXRlcy10ZXMtdGVzLXRlcyE=",
      AUTH_SECRET: "rahasia-khusus-tes-bukan-untuk-produksi",
      // Tes selalu memakai adapter tiruan: tidak ada pembayaran nyata dan tidak ada pesan yang keluar.
      ADAPTER_PEMBAYARAN: "tiruan",
      ADAPTER_EMAIL: "tiruan",
      ADAPTER_WHATSAPP: "tiruan",
      ADAPTER_SMS: "tiruan",
      RAHASIA_WEBHOOK_TIRUAN: "rahasia-webhook-khusus-tes",
      URL_APLIKASI: "http://localhost:3000",
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integrasi",
          include: ["tests/integrasi/**/*.test.ts"],
          globalSetup: ["tests/integrasi/penyiapan-global.ts"],
          // Semua berkas memakai satu basis data tes, jadi dijalankan bergantian.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
