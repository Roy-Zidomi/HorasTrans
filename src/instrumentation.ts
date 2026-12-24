/**
 * Pemantauan galat server (Tahap 4). Next.js memanggil `onRequestError` untuk setiap galat yang
 * tidak tertangani saat merender halaman, menjalankan route handler, server action, atau proxy.
 *
 * Yang dicatat: pola rute (misalnya /pesanan/[kode]), bukan alamat yang diminta, karena alamat
 * memuat kode booking dan parameter pencarian. Kepala permintaan tidak dicatat sama sekali.
 */
import type { Instrumentation } from "next";

/**
 * Dipanggil sekali saat server mulai, sebelum permintaan pertama. Di produksi, semua yang dicetak
 * lewat `console` (galat Next.js, pustaka) dialihkan ke log terstruktur yang menyaring data pribadi.
 * Saat pengembangan keluaran `next dev` dibiarkan apa adanya supaya tetap terbaca.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { pasangPenjagaKonsol } = await import("./server/log");
  pasangPenjagaKonsol();
}

/** Pesan galat Next.js untuk server action yang Origin-nya tidak cocok dengan Host (node_modules/next/dist/server/app-render/action-handler.js). */
export const PESAN_AKSI_ASAL_LAIN = "Invalid Server Actions request.";

export const onRequestError: Instrumentation.onRequestError = async (galat, permintaan, konteks) => {
  if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const [{ log }, { laporkan }] = await Promise.all([import("./server/log"), import("./server/pemantauan")]);
    // POST server action dari asal lain (Origin tidak cocok) ditolak Next.js dengan galat ini. Itu ulah
    // pengirimnya, bukan gangguan server: dicatat, tetapi tidak membunyikan peringatan "galat server"
    // yang bisa dipicu siapa saja dari luar.
    if (galat instanceof Error && galat.message === PESAN_AKSI_ASAL_LAIN) {
      log.waspada("permintaan.asal_ditolak", "permintaan server action dari asal lain ditolak", { rute: konteks.routePath, metode: permintaan.method });
      return;
    }
    const nama = galat instanceof Error ? galat.name : typeof galat;
    const digest = typeof galat === "object" && galat !== null && "digest" in galat ? String(galat.digest) : undefined;
    log.galat("permintaan.galat", "galat tak terduga saat melayani permintaan", { rute: konteks.routePath, jenisRute: konteks.routeType, metode: permintaan.method, digest }, galat);
    await laporkan({
      jenis: "galat_server",
      kunci: `${konteks.routeType}:${konteks.routePath}:${nama}`,
      ringkasan: `Galat server di ${konteks.routePath} (${konteks.routeType}): ${galat instanceof Error ? galat.message.slice(0, 200) : nama}`,
      data: { rute: konteks.routePath, jenisRute: konteks.routeType, digest: digest ?? null },
    });
  } catch {
    // Pemantauan tidak boleh menambah galat baru pada permintaan yang sudah gagal.
  }
};
