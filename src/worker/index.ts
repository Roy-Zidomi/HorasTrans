/**
 * Proses worker terpisah untuk pekerjaan berkala. Dijalankan dengan `npm run worker`.
 *
 * Tahap 1:
 * - memperpanjang perjalanan dari jadwal aktif sampai cakrawala (jadwal tanpa batas akhir);
 * - membuang tantangan login dan penghitung laju yang sudah habis.
 *
 * Tahap 2:
 * - melepas kunci kursi pesanan yang batas bayarnya lewat (Aturan 2), setelah bertanya sekali
 *   lagi ke gateway;
 * - cek ulang pembayaran yang notifikasinya mungkin tidak sampai, termasuk dana terlambat (Aturan 5);
 * - mengirim e-tiket yang masih antre dan mengulang yang gagal sementara (Aturan 8).
 *
 * Tahap 4:
 * - mengantrekan pengingat keberangkatan 24 jam dan 3 jam sebelum berangkat (P-10);
 * - meneruskan peringatan ke saluran jaga, memeriksa arsip cadangan basis data, dan mencatat
 *   detak tiap tugas supaya worker yang mati atau macet ketahuan (/api/sehat/worker).
 *
 * Log berupa satu baris JSON per kejadian, tanpa data pribadi (src/server/log.ts).
 *
 * Web tidak bergantung pada worker untuk benar: kunci kedaluwarsa juga dilepas di transaksi
 * pemesanan, dan e-tiket dikirim langsung setelah pembayaran terkonfirmasi. Worker menangani
 * yang tertinggal ketika tidak ada permintaan web yang memicunya.
 *
 * `npm run worker -- --sekali` menjalankan semua tugas satu kali lalu keluar
 * (berguna untuk cron atau pemeriksaan manual).
 */
import { sql } from "drizzle-orm";
import { db, tutupKoneksi } from "@/db/klien";
import { bersihkanTantangan } from "@/server/auth/masuk";
import { cekPembayaranTertunda, lepasKunciKedaluwarsa } from "@/server/layanan/pembayaran";
import { antrekanPengingat, prosesAntrean } from "@/server/layanan/pengiriman";
import { perpanjangSemuaJadwal } from "@/server/layanan/perjalanan";
import { aturSumberLog, log, pasangPenjagaKonsol } from "@/server/log";
import { catatDetak, laporkan, periksaArsipWal, rapikanDetak, teruskanPeringatan } from "@/server/pemantauan";

aturSumberLog("worker");
// Apa pun yang dicetak pustaka lewat console ikut disaring (src/server/log.ts).
pasangPenjagaKonsol();

/** `jalankan` mengembalikan ringkasan untuk dicatat, atau null bila tidak ada yang dikerjakan. */
type Tugas = { nama: string; tiapDetik: number; jalankan: () => Promise<string | null> };

/** E-tiket yang baru terbit dikirim saat itu juga, tidak menunggu giliran tugas kirim-tiket. */
async function kirimYangBaruTerbit(jumlahTerbit: number): Promise<string> {
  if (jumlahTerbit === 0) return "";
  const kirim = await prosesAntrean();
  return `; e-tiket: ${kirim.terkirim} terkirim, ${kirim.gagal} gagal, ${kirim.ditunda} dicoba lagi nanti`;
}

const TUGAS: Tugas[] = [
  {
    nama: "lepas-kunci",
    tiapDetik: 30,
    async jalankan() {
      const h = await lepasKunciKedaluwarsa();
      if (h.dilepas + h.terbit + h.ditunda === 0) return null;
      return `${h.dilepas} pesanan dilepas kursinya, ${h.terbit} ternyata sudah dibayar dan terbit, ${h.ditunda} ditunda karena gateway tidak menjawab${await kirimYangBaruTerbit(h.terbit)}`;
    },
  },
  {
    nama: "cek-pembayaran",
    tiapDetik: 60,
    async jalankan() {
      const h = await cekPembayaranTertunda();
      if (h.gagal > 0) {
        await laporkan({ jenis: "gateway_gagal", kunci: "cek-pembayaran", ringkasan: `Gateway pembayaran tidak menjawab ${h.gagal} cek status. Pembayaran yang sudah masuk belum bisa dipastikan; worker mencoba lagi.`, data: { gagal: h.gagal } });
      }
      if (h.diperiksa + h.gagal === 0) return null;
      return `${h.diperiksa} pembayaran ditanyakan ke gateway, ${h.terbit} tiket terbit, ${h.refund} ditandai refund, ${h.gagal} gagal ditanyakan${await kirimYangBaruTerbit(h.terbit)}`;
    },
  },
  {
    nama: "kirim-tiket",
    tiapDetik: 20,
    async jalankan() {
      const h = await prosesAntrean();
      if (h.terkirim + h.gagal + h.ditunda === 0) return null;
      return `${h.terkirim} pesan terkirim, ${h.gagal} gagal, ${h.ditunda} dicoba lagi nanti`;
    },
  },
  {
    nama: "perpanjang-perjalanan",
    tiapDetik: 60 * 60,
    async jalankan() {
      const hasil = await perpanjangSemuaJadwal();
      for (const g of hasil.gagal) {
        await laporkan({ jenis: "worker_gagal", kunci: `perpanjang-perjalanan:jadwal-${g.id}`, ringkasan: `Perjalanan baru untuk jadwal ${g.id} gagal dibuat: ${g.pesan}`, data: { jadwalId: g.id } });
      }
      return `${hasil.jadwal} jadwal aktif, ${hasil.dibuat} perjalanan baru, ${hasil.gagal.length} gagal`;
    },
  },
  {
    nama: "pengingat",
    tiapDetik: 5 * 60,
    async jalankan() {
      const h = await antrekanPengingat();
      if (h.pengingat_24 + h.pengingat_3 === 0) return null;
      const kirim = await prosesAntrean();
      return `${h.pengingat_24} pengingat 24 jam dan ${h.pengingat_3} pengingat 3 jam diantrekan; ${kirim.terkirim} pesan terkirim, ${kirim.gagal} gagal, ${kirim.ditunda} dicoba lagi nanti`;
    },
  },
  {
    nama: "teruskan-peringatan",
    tiapDetik: 60,
    async jalankan() {
      const h = await teruskanPeringatan();
      if (h.diteruskan + h.gagal === 0) return null;
      return `${h.diteruskan} peringatan diteruskan ke saluran jaga, ${h.gagal} gagal diteruskan`;
    },
  },
  {
    nama: "periksa-arsip",
    tiapDetik: 5 * 60,
    async jalankan() {
      const a = await periksaArsipWal();
      if (!a || !a.gagal) return null;
      await laporkan({
        jenis: "arsip_wal_gagal",
        kunci: "arsip",
        ringkasan: `Arsip WAL basis data tidak berjalan. Arsip terakhir: ${a.terakhirArsipPada?.toISOString() ?? "belum pernah"}. Selama ini berlangsung, batas kehilangan data 15 menit tidak terjamin.`,
        data: { terakhirArsip: a.terakhirArsipPada?.toISOString() ?? null, terakhirGagal: a.terakhirGagalPada?.toISOString() ?? null },
      });
      return "arsip WAL gagal atau terlambat; peringatan dicatat";
    },
  },
  {
    nama: "bersihkan-login",
    tiapDetik: 30 * 60,
    async jalankan() {
      const tantangan = await bersihkanTantangan();
      const laju = await db.execute(sql`DELETE FROM batas_laju WHERE mulai_pada < now() - interval '1 day'`);
      return `${tantangan} tantangan login dan ${laju.count} penghitung laju dibuang`;
    },
  },
];

function catat(pesan: string, data: Record<string, unknown> = {}): void {
  log.info("worker", pesan, data);
}

function tulisJeda(detik: number): string {
  return detik % 60 === 0 ? `${detik / 60} menit` : `${detik} detik`;
}

async function jalankan(tugas: Tugas, catatYangKosong = false): Promise<void> {
  const mulai = performance.now();
  const lama = () => Math.round(performance.now() - mulai);
  try {
    const hasil = await tugas.jalankan();
    // Tugas yang sering jalan dan tidak menemukan apa-apa tidak dicatat, supaya log tetap terbaca.
    if (hasil !== null || catatYangKosong) log.info("worker.tugas", `${tugas.nama}: ${hasil ?? "tidak ada yang perlu dikerjakan"}`, { tugas: tugas.nama, lamaMs: lama() });
    await catatDetak({ tugas: tugas.nama, tiapDetik: tugas.tiapDetik, berhasil: true, lamaMs: lama() });
  } catch (e) {
    // Satu tugas gagal tidak menghentikan worker; dicoba lagi pada putaran berikutnya.
    const inti = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    log.galat("worker.tugas_gagal", `tugas ${tugas.nama} gagal`, { tugas: tugas.nama, lamaMs: lama() }, e);
    await catatDetak({ tugas: tugas.nama, tiapDetik: tugas.tiapDetik, berhasil: false, lamaMs: lama(), galat: inti });
    await laporkan({ jenis: "worker_gagal", kunci: tugas.nama, ringkasan: `Tugas worker ${tugas.nama} gagal: ${inti.slice(0, 200)}`, data: { tugas: tugas.nama } });
  }
}

if (!process.env.DATABASE_URL) {
  log.galat("worker.konfigurasi", "DATABASE_URL belum diisi. Jalankan `npm run siapkan` atau salin .env.example ke .env.");
  process.exit(1);
}

// "cadangan-dasar" ditulis deploy/cadangan/cadangkan.sh, bukan worker ini, supaya cadangan yang macet ikut tampil di /admin/pemantauan.
await rapikanDetak([...TUGAS.map((t) => t.nama), "cadangan-dasar"]);

if (process.argv.includes("--sekali")) {
  for (const tugas of TUGAS) await jalankan(tugas, true);
  await tutupKoneksi();
} else {
  catat(`mulai, ${TUGAS.length} tugas: ${TUGAS.map((t) => `${t.nama} tiap ${tulisJeda(t.tiapDetik)}`).join(", ")}`);
  const pewaktu: NodeJS.Timeout[] = [];
  const menunggu = new Set<string>();
  let berjalan = Promise.resolve();
  // Tugas dijalankan bergantian supaya tidak berebut koneksi basis data. Tugas yang masih antre
  // atau sedang jalan tidak diantrekan lagi, supaya tugas yang lambat tidak menumpuk.
  const antre = (tugas: Tugas) => {
    if (menunggu.has(tugas.nama)) return;
    menunggu.add(tugas.nama);
    berjalan = berjalan.then(() => jalankan(tugas)).finally(() => menunggu.delete(tugas.nama));
  };
  for (const tugas of TUGAS) {
    antre(tugas);
    pewaktu.push(setInterval(() => antre(tugas), tugas.tiapDetik * 1000));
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
