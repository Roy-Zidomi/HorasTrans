"use server";

import { jalankanAksi } from "@/server/aksi";
import { jualDiLoket } from "@/server/layanan/loket";

/** O-03: penjualan tunai di loket. Izin diperiksa di layanan. */
export async function aksiJualLoket(masukan: unknown) {
  return jalankanAksi((aktor) => jualDiLoket(aktor, masukan));
}
