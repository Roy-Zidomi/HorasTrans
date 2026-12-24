"use server";

import { jalankanAksi } from "@/server/aksi";
import { tanganiPeringatan } from "@/server/layanan/pemantauan";

/** Menandai satu peringatan sudah ditangani. Izin diperiksa di layanan. */
export async function aksiTanganiPeringatan(id: number) {
  return jalankanAksi((aktor) => tanganiPeringatan(aktor, { id }));
}
