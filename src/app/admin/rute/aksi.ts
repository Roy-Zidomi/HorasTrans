"use server";

import { jalankanAksi } from "@/server/aksi";
import { aktifkanRute, hapusRute, rencanaHapusRute, simpanRute } from "@/server/layanan/rute";
import { sebagaiId } from "@/server/validasi";

export async function aksiSimpanRute(masukan: unknown) {
  return jalankanAksi((aktor) => simpanRute(aktor, masukan));
}

export async function aksiRencanaHapusRute(id: number) {
  return jalankanAksi((aktor) => rencanaHapusRute(aktor, sebagaiId(id)));
}

export async function aksiHapusRute(id: number) {
  return jalankanAksi((aktor) => hapusRute(aktor, sebagaiId(id)));
}

export async function aksiAktifkanRute(id: number) {
  return jalankanAksi((aktor) => aktifkanRute(aktor, sebagaiId(id)));
}
