"use server";

import { jalankanAksi } from "@/server/aksi";
import { aktifkanKelas, hapusKelas, rencanaHapusKelas, simpanKelas } from "@/server/layanan/armada";
import { sebagaiId } from "@/server/validasi";

export async function aksiSimpanKelas(masukan: unknown) {
  return jalankanAksi((aktor) => simpanKelas(aktor, masukan));
}

export async function aksiRencanaHapusKelas(id: number) {
  return jalankanAksi((aktor) => rencanaHapusKelas(aktor, sebagaiId(id)));
}

export async function aksiHapusKelas(id: number) {
  return jalankanAksi((aktor) => hapusKelas(aktor, sebagaiId(id)));
}

export async function aksiAktifkanKelas(id: number) {
  return jalankanAksi((aktor) => aktifkanKelas(aktor, sebagaiId(id)));
}
