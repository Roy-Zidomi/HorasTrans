import path from "node:path";

export const PORT = 3100;
export const URL_DASAR = `http://localhost:${PORT}`;

export const URL_E2E = process.env.DATABASE_URL_E2E ?? "postgres://horastrans:horastrans_lokal@127.0.0.1:54329/horastrans_e2e";

/**
 * Lingkungan server aplikasi selama tes end-to-end.
 * Kedua kunci di bawah hanya untuk tes di mesin lokal atau CI; bukan rahasia.
 */
export const ENV_SERVER: Record<string, string> = {
  DATABASE_URL: URL_E2E,
  AUTH_SECRET: "rahasia-khusus-e2e-bukan-untuk-produksi-0123456789",
  KUNCI_ENKRIPSI: "ZTJlLWUyZS1lMmUtZTJlLWUyZS1lMmUtZTJlLWUyZSE=",
  AUTH_TRUST_HOST: "true",
  NEXT_PUBLIC_NAMA_PO: "Horas Trans",
  // Tes memakai adapter tiruan: tidak ada pembayaran nyata dan tidak ada pesan yang keluar.
  URL_APLIKASI: URL_DASAR,
  ADAPTER_PEMBAYARAN: "tiruan",
  ADAPTER_EMAIL: "tiruan",
  ADAPTER_WHATSAPP: "tiruan",
  ADAPTER_SMS: "tiruan",
  RAHASIA_WEBHOOK_TIRUAN: "rahasia-webhook-khusus-e2e-bukan-untuk-produksi",
  // Login Google tidak diuji end-to-end; kosongkan supaya nilai di .env lokal tidak ikut terpakai.
  AUTH_GOOGLE_ID: "",
  AUTH_GOOGLE_SECRET: "",
  MIDTRANS_SERVER_KEY: "",
};

export const FOLDER_AUTH = path.resolve("tests/e2e/.auth");
/** Salinan keluaran server aplikasi selama tes; ditulis tests/e2e/server.mjs, dibaca tes penutup. */
export const BERKAS_LOG_SERVER = path.resolve("tests/e2e/.server.log");
export const BERKAS_AKUN = path.join(FOLDER_AUTH, "akun.json");

export type PeranStaf = "admin" | "loket" | "kru" | "keuangan";
export const PERAN_STAF: PeranStaf[] = ["admin", "loket", "kru", "keuangan"];
export const BUKAN_ADMIN: PeranStaf[] = ["loket", "kru", "keuangan"];

export function berkasSesi(peran: PeranStaf): string {
  return path.join(FOLDER_AUTH, `${peran}.json`);
}

/** Akun yang dibuat penyiapan: kata sandi dan rahasia TOTP acak per kali jalan. */
export type AkunE2e = { email: string; sandi: string; rahasia: string };
