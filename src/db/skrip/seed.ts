import { buatKoneksi } from "../klien";
import { isiDataContoh, kosongkanSemua, sudahBerisi } from "../seed";
import { LABEL_PERAN } from "@/server/izin";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL belum diisi. Jalankan `npm run siapkan` atau salin .env.example ke .env.");
  process.exit(1);
}
if (!process.env.KUNCI_ENKRIPSI) {
  console.error("KUNCI_ENKRIPSI belum diisi. Jalankan `npm run siapkan`.");
  process.exit(1);
}

const ulang = process.argv.includes("--ulang");
const { sql, db } = buatKoneksi(url, { maks: 1 });

try {
  if (await sudahBerisi(db)) {
    if (!ulang) {
      console.error("Basis data sudah berisi data. Tidak ada yang diubah.\nUntuk mengosongkan lalu mengisi ulang: npm run db:seed -- --ulang");
      process.exit(1);
    }
    if (process.env.NODE_ENV === "production") {
      console.error("Menolak mengosongkan basis data pada NODE_ENV=production.");
      process.exit(1);
    }
    await kosongkanSemua(db);
    console.log("Semua tabel dikosongkan.");
  }

  const hasil = await isiDataContoh(db);
  const lebar = Math.max(...hasil.akun.map((a) => LABEL_PERAN[a.peran].length));

  console.log(`\nData contoh terisi: 4 kota, 2 rute, 6 bus, 12 tarif, 6 jadwal, ${hasil.perjalanan} perjalanan.\n`);
  console.log("Akun contoh. Kata sandi acak ini hanya ditampilkan sekali:\n");
  for (const a of hasil.akun) {
    console.log(`  ${LABEL_PERAN[a.peran].padEnd(lebar)}  ${a.email.padEnd(28)}  ${a.sandi}`);
  }
  console.log("\nStaf masuk di /staf/masuk dan menyiapkan verifikasi dua langkah pada login pertama.");
  console.log("Akun penumpang dipakai mulai Tahap 2.\n");
} catch (e) {
  console.error("Seed gagal:", e);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
