/**
 * Proses worker terpisah untuk pekerjaan berkala. Dijalankan dengan `npm run worker`.
 *
 * Tahap 1:
 * - memperpanjang perjalanan dari jadwal aktif sampai cakrawala (jadwal tanpa batas akhir);
 * - membuang tantangan login dan penghitung laju yang sudah habis.
 *
 * Tahap 2 menambah di berkas yang sama: melepas kunci kursi kedaluwarsa, cek ulang
 * pembayaran, dan pengiriman ulang tiket.
 *
 * `npm run worker -- --sekali` menjalankan semua tugas satu kali lalu keluar
 * (berguna untuk cron atau pemeriksaan manual).
 */
import { sql } from "drizzle-orm";
import { db, tutupKoneksi } from "@/db/klien";
import { bersihkanTantangan } from "@/server/auth/masuk";
import { perpanjangSemuaJadwal } from "@/server/layanan/perjalanan";

type Tugas = { nama: string; tiapMenit: number; jalankan: () => Promise<string> };

const TUGAS: Tugas[] = [
  {
    nama: "perpanjang-perjalanan",
    tiapMenit: 60,
    async jalankan() {
      const hasil = await perpanjangSemuaJadwal();
      for (const g of hasil.gagal) console.error(`[worker] jadwal ${g.id} gagal diperpanjang: ${g.pesan}`);
      return `${hasil.jadwal} jadwal aktif, ${hasil.dibuat} perjalanan baru, ${hasil.gagal.length} gagal`;
    },
  },
  {
    nama: "bersihkan-login",
    tiapMenit: 30,
    async jalankan() {
      const tantangan = await bersihkanTantangan();
      const laju = await db.execute(sql`DELETE FROM batas_laju WHERE mulai_pada < now() - interval '1 day'`);
      return `${tantangan} tantangan login dan ${laju.count} penghitung laju dibuang`;
    },
  },
];

function catat(pesan: string): void {
  console.log(`[worker] ${new Date().toISOString()} ${pesan}`);
}

async function jalankan(tugas: Tugas): Promise<void> {
  const mulai = performance.now();
  try {
    const hasil = await tugas.jalankan();
    catat(`${tugas.nama}: ${hasil} (${Math.round(performance.now() - mulai)} ms)`);
  } catch (e) {
    // Satu tugas gagal tidak menghentikan worker; dicoba lagi pada putaran berikutnya.
    console.error(`[worker] ${tugas.nama} gagal:`, e);
  }
}

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL belum diisi. Jalankan `npm run siapkan` atau salin .env.example ke .env.");
  process.exit(1);
}

if (process.argv.includes("--sekali")) {
  for (const tugas of TUGAS) await jalankan(tugas);
  await tutupKoneksi();
} else {
  catat(`mulai, ${TUGAS.length} tugas: ${TUGAS.map((t) => `${t.nama} tiap ${t.tiapMenit} menit`).join(", ")}`);
  const pewaktu: NodeJS.Timeout[] = [];
  let berjalan = Promise.resolve();
  // Tugas dijalankan bergantian supaya tidak berebut koneksi basis data.
  const antre = (tugas: Tugas) => {
    berjalan = berjalan.then(() => jalankan(tugas));
  };
  for (const tugas of TUGAS) {
    antre(tugas);
    pewaktu.push(setInterval(() => antre(tugas), tugas.tiapMenit * 60_000));
  }

  const berhenti = async (sinyal: string) => {
    catat(`menerima ${sinyal}, menyelesaikan tugas yang berjalan`);
    pewaktu.forEach(clearInterval);
    await berjalan;
    await tutupKoneksi();
    process.exit(0);
  };
  process.on("SIGINT", () => void berhenti("SIGINT"));
  process.on("SIGTERM", () => void berhenti("SIGTERM"));
}
