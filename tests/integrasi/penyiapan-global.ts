import type { TestProject } from "vitest/node";
import { buatUlangBasisData } from "../penunjang/basis-data";

/** Dijalankan sekali sebelum semua tes integrasi: basis data tes dibuat ulang dari migrasi. */
export default async function penyiapan(proyek: TestProject): Promise<void> {
  // `test.env` hanya berlaku di proses pekerja, jadi baca langsung dari konfigurasi.
  const url = proyek.config.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL untuk tes belum ada di vitest.config.ts.");
  try {
    await buatUlangBasisData(url);
  } catch (e) {
    const pesan = e instanceof Error ? e.message : String(e);
    throw new Error(`Gagal menyiapkan basis data tes. Pastikan PostgreSQL jalan (npm run db:up). Rincian: ${pesan}`);
  }
}
