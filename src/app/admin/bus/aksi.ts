"use server";

import { jalankanAksi } from "@/server/aksi";
import { aktifkanBus, hapusBus, rencanaHapusBus, simpanBus } from "@/server/layanan/armada";
import { sebagaiId } from "@/server/validasi";

export async function aksiSimpanBus(masukan: unknown) {
  return jalankanAksi((aktor) => simpanBus(aktor, masukan));
}

export async function aksiRencanaHapusBus(id: number) {
  return jalankanAksi((aktor) => rencanaHapusBus(aktor, sebagaiId(id)));
}

export async function aksiHapusBus(id: number) {
  return jalankanAksi((aktor) => hapusBus(aktor, sebagaiId(id)));
}

export async function aksiAktifkanBus(id: number) {
  return jalankanAksi((aktor) => aktifkanBus(aktor, sebagaiId(id)));
}
