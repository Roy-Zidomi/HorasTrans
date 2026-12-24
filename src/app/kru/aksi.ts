"use server";

import { jalankanAksi } from "@/server/aksi";
import { pindaiTiket, tandaiPenumpang } from "@/server/layanan/manifes";

/** O-04: memindai QR tiket. Izin dan penugasan kru diperiksa di layanan. */
export async function aksiPindaiTiket(masukan: unknown) {
  return jalankanAksi((aktor) => pindaiTiket(aktor, masukan));
}

/** O-04: menandai penumpang naik, tidak hadir, atau membatalkan tanda. */
export async function aksiTandaiPenumpang(masukan: unknown) {
  return jalankanAksi((aktor) => tandaiPenumpang(aktor, masukan));
}
