"use server";

import type { HasilAksi } from "@/lib/hasil";
import { jawabGalat } from "@/server/aksi";
import { simulasikan, type HasilSimulasi } from "@/server/layanan/tiruan";

/**
 * Tindakan di simulator gateway tiruan. Tidak ada pemeriksaan pemilik pesanan di sini, dengan sengaja:
 * simulator berperan sebagai gateway (pihak ketiga), bukan sebagai penumpang. Layanannya menolak
 * semua tindakan bila gateway tiruan tidak aktif, dan tiket tetap hanya terbit lewat webhook
 * bertanda tangan yang dikirim simulator ini.
 */
export async function aksiSimulasi(referensi: string, masukan: unknown): Promise<HasilAksi<HasilSimulasi>> {
  try {
    return { ok: true, data: await simulasikan(referensi, masukan) };
  } catch (e) {
    return jawabGalat(e);
  }
}
