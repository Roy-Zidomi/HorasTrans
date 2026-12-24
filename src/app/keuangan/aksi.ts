"use server";

import { jalankanAksi } from "@/server/aksi";
import { bukaHari, catatSetoran, gagalkanRefund, hapusSetoran, selesaikanRefund, tutupHari } from "@/server/layanan/keuangan";
import { sebagaiId } from "@/server/validasi";

/** O-07: mencatat dana refund sudah dikirim ke penumpang. */
export async function aksiSelesaikanRefund(masukan: unknown) {
  return jalankanAksi((aktor) => selesaikanRefund(aktor, masukan));
}

/** O-07: menandai pengiriman dana refund gagal. */
export async function aksiGagalkanRefund(masukan: unknown) {
  return jalankanAksi((aktor) => gagalkanRefund(aktor, masukan));
}

/** O-07: mencatat setoran kas dari petugas loket. */
export async function aksiCatatSetoran(masukan: unknown) {
  return jalankanAksi((aktor) => catatSetoran(aktor, masukan));
}

/** O-07: menghapus setoran yang salah catat. */
export async function aksiHapusSetoran(id: number) {
  return jalankanAksi((aktor) => hapusSetoran(aktor, sebagaiId(id)));
}

/** O-07: menutup rekonsiliasi satu hari. */
export async function aksiTutupHari(masukan: unknown) {
  return jalankanAksi((aktor) => tutupHari(aktor, masukan));
}

/** O-07: membuka lagi rekonsiliasi yang sudah ditutup. */
export async function aksiBukaHari(masukan: unknown) {
  return jalankanAksi((aktor) => bukaHari(aktor, masukan));
}
