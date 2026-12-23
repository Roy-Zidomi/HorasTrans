"use server";

import { jalankanAksi } from "@/server/aksi";
import { aktifkanDenah, hapusDenah, rencanaHapusDenah, simpanDenah } from "@/server/layanan/armada";
import { sebagaiId } from "@/server/validasi";

export async function aksiSimpanDenah(masukan: unknown) {
  return jalankanAksi((aktor) => simpanDenah(aktor, masukan));
}

export async function aksiRencanaHapusDenah(id: number) {
  return jalankanAksi((aktor) => rencanaHapusDenah(aktor, sebagaiId(id)));
}

export async function aksiHapusDenah(id: number) {
  return jalankanAksi((aktor) => hapusDenah(aktor, sebagaiId(id)));
}

export async function aksiAktifkanDenah(id: number) {
  return jalankanAksi((aktor) => aktifkanDenah(aktor, sebagaiId(id)));
}
