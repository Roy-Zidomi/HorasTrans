"use server";

import { jalankanAksi } from "@/server/aksi";
import { aktifkanJadwal, aturJualWeb, hapusJadwal, pratinjauJadwal, rencanaHapusJadwal, simpanJadwal } from "@/server/layanan/jadwal";
import { sebagaiId } from "@/server/validasi";

export async function aksiSimpanJadwal(masukan: unknown) {
  return jalankanAksi((aktor) => simpanJadwal(aktor, masukan));
}

/** Menghitung akibat menyimpan tanpa menulis apa pun; dipakai pratinjau di form. */
export async function aksiPratinjauJadwal(masukan: unknown) {
  return jalankanAksi((aktor) => pratinjauJadwal(aktor, masukan));
}

export async function aksiRencanaHapusJadwal(id: number) {
  return jalankanAksi((aktor) => rencanaHapusJadwal(aktor, sebagaiId(id)));
}

export async function aksiHapusJadwal(id: number) {
  return jalankanAksi((aktor) => hapusJadwal(aktor, sebagaiId(id)));
}

export async function aksiAktifkanJadwal(id: number) {
  return jalankanAksi((aktor) => aktifkanJadwal(aktor, sebagaiId(id)));
}

/** Membuka atau menghentikan penjualan web satu jadwal; loket tidak terpengaruh. */
export async function aksiAturJualWeb(id: number, dijual: boolean) {
  return jalankanAksi((aktor) => aturJualWeb(aktor, sebagaiId(id), dijual === true));
}
