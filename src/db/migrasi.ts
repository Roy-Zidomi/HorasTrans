import path from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { buatKoneksi } from "./klien";

/** Menjalankan semua migrasi di folder drizzle/ pada basis data yang diberikan. */
export async function jalankanMigrasi(url: string): Promise<void> {
  const { sql, db } = buatKoneksi(url, { maks: 1 });
  try {
    await migrate(db, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
  } finally {
    await sql.end({ timeout: 5 });
  }
}
