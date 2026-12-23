import { jalankanMigrasi } from "../migrasi";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL belum diisi. Jalankan `npm run siapkan` atau salin .env.example ke .env.");
  process.exit(1);
}

try {
  await jalankanMigrasi(url);
  console.log("Migrasi selesai.");
} catch (e) {
  console.error("Migrasi gagal:", e);
  process.exit(1);
}
