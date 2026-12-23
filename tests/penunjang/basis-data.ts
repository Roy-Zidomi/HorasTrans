import postgres from "postgres";
import { jalankanMigrasi } from "@/db/migrasi";

/**
 * Membuat ulang basis data dari nol lalu menjalankan semua migrasi.
 * Menolak nama basis data yang tidak berakhiran _tes, _e2e, atau _beban supaya data kerja tidak terhapus.
 */
export async function buatUlangBasisData(url: string): Promise<void> {
  const tujuan = new URL(url);
  const nama = tujuan.pathname.replace(/^\//, "");
  if (!/^[a-z0-9_]+_(tes|e2e|beban)$/.test(nama)) {
    throw new Error(`Menolak mengosongkan basis data "${nama}". Nama harus berakhiran _tes, _e2e, atau _beban.`);
  }
  const pusat = new URL(url);
  pusat.pathname = "/postgres";
  const sql = postgres(pusat.toString(), { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe(`DROP DATABASE IF EXISTS "${nama}" WITH (FORCE)`);
    await sql.unsafe(`CREATE DATABASE "${nama}"`);
  } finally {
    await sql.end({ timeout: 5 });
  }
  await jalankanMigrasi(url);
}
