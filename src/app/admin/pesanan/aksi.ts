"use server";

import { jalankanAksi } from "@/server/aksi";
import { batalkanPesananStaf, pindahkanPesanan, ubahKontakPesanan, ubahNamaPenumpang } from "@/server/layanan/pesanan-staf";

/** PRD "Panel admin", baris Pesanan › Ubah: kontak pemesan. */
export async function aksiUbahKontak(masukan: unknown) {
  return jalankanAksi((aktor) => ubahKontakPesanan(aktor, masukan));
}

/** PRD "Panel admin", baris Pesanan › Ubah: nama penumpang. */
export async function aksiUbahNama(masukan: unknown) {
  return jalankanAksi((aktor) => ubahNamaPenumpang(aktor, masukan));
}

/** PRD "Panel admin", baris Pesanan › Ubah: jadwal. */
export async function aksiPindahkan(masukan: unknown) {
  return jalankanAksi((aktor) => pindahkanPesanan(aktor, masukan));
}

/** PRD "Panel admin", baris Pesanan › Hapus: tidak ada; pesanan dibatalkan dengan alasan. */
export async function aksiBatalkanPesanan(masukan: unknown) {
  return jalankanAksi((aktor) => batalkanPesananStaf(aktor, masukan));
}
