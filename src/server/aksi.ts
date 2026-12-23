import "server-only";
import { KODE_PG, sebagaiGalatPg } from "@/db/klien";
import { GalatAkses, GalatAplikasi, GalatAturan, GalatValidasi } from "@/lib/galat";
import type { GagalAksi, HasilAksi } from "@/lib/hasil";
import type { Aktor } from "./izin";
import { ambilAktor } from "./sesi";

/**
 * Pembungkus semua server action.
 * - Memuat aktor dari sesi dan basis data; layanan yang dipanggil memeriksa izinnya.
 * - Mengubah galat yang dikenal menjadi jawaban yang bisa ditampilkan.
 * - Galat lain dicatat di server dan dijawab dengan pesan umum, tanpa membocorkan rincian.
 */
export async function jalankanAksi<T>(kerja: (aktor: Aktor | null) => Promise<T>, pesanBerhasil?: string): Promise<HasilAksi<T>> {
  try {
    const aktor = await ambilAktor();
    const data = await kerja(aktor);
    return { ok: true, data, pesan: pesanBerhasil };
  } catch (e) {
    return jawabGalat(e);
  }
}

export function jawabGalat(e: unknown): GagalAksi {
  if (e instanceof GalatValidasi || e instanceof GalatAturan) {
    return { ok: false, kode: e.kode, pesan: e.message, kolom: e.kolom };
  }
  if (e instanceof GalatAkses || e instanceof GalatAplikasi) {
    return { ok: false, kode: e.kode, pesan: e.message };
  }
  // redirect() dan notFound() bekerja dengan melempar; biarkan Next.js menanganinya.
  if (e && typeof e === "object" && "digest" in e && typeof e.digest === "string" && e.digest.startsWith("NEXT_")) throw e;

  const pg = sebagaiGalatPg(e);
  if (pg?.code === KODE_PG.eksklusiDilanggar && pg.constraint_name === "perjalanan_bus_tidak_bentrok") {
    return { ok: false, kode: "ATURAN", pesan: "Bus itu sudah dipakai perjalanan lain pada jam yang bertabrakan." };
  }
  if (pg?.constraint_name === "pengguna_admin_terakhir") {
    return { ok: false, kode: "ATURAN", pesan: "Admin aktif terakhir tidak bisa dihapus, dinonaktifkan, atau diubah perannya." };
  }
  console.error("[aksi] galat tak terduga:", e);
  return { ok: false, kode: "GALAT", pesan: "Terjadi gangguan di server. Coba lagi; bila masih gagal, hubungi pengembang." };
}
