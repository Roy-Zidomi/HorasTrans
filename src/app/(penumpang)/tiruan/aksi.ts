"use server";

import type { HasilAksi } from "@/lib/hasil";
import { jalankanAksiPemesan } from "@/server/aksi";
import { simulasikan, type HasilSimulasi } from "@/server/layanan/tiruan";

/**
 * Tindakan di simulator gateway tiruan. Simulator berperan sebagai gateway (pihak ketiga): tiket
 * tetap hanya terbit lewat webhook bertanda tangan yang dikirimnya. Yang boleh menekan tombolnya
 * hanya pemegang akses pesanan itu atau admin; layanannya yang memeriksa, dan menolak semua
 * tindakan bila gateway tiruan tidak aktif.
 */
export async function aksiSimulasi(referensi: string, masukan: unknown): Promise<HasilAksi<HasilSimulasi>> {
  return jalankanAksiPemesan((pemesan) => simulasikan(pemesan, referensi, masukan));
}
