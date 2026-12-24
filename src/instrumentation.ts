/**
 * Pemantauan galat server (Tahap 4). Next.js memanggil `onRequestError` untuk setiap galat yang
 * tidak tertangani saat merender halaman, menjalankan route handler, server action, atau proxy.
 *
 * Yang dicatat: pola rute (misalnya /pesanan/[kode]), bukan alamat yang diminta, karena alamat
 * memuat kode booking dan parameter pencarian. Kepala permintaan tidak dicatat sama sekali.
 */
import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = async (galat, permintaan, konteks) => {
  if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const [{ log }, { laporkan }] = await Promise.all([import("./server/log"), import("./server/pemantauan")]);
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
