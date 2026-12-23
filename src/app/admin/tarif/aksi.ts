"use server";

import { jalankanAksi } from "@/server/aksi";
import { buatTarif, hapusTarif, rencanaHapusTarif, ubahTarif } from "@/server/layanan/tarif";
import { sebagaiId } from "@/server/validasi";

export async function aksiBuatTarif(masukan: unknown) {
  return jalankanAksi((aktor) => buatTarif(aktor, masukan));
}

export async function aksiUbahTarif(masukan: unknown) {
  return jalankanAksi((aktor) => ubahTarif(aktor, masukan));
}

export async function aksiRencanaHapusTarif(id: number) {
  return jalankanAksi((aktor) => rencanaHapusTarif(aktor, sebagaiId(id)));
}

export async function aksiHapusTarif(id: number) {
  return jalankanAksi((aktor) => hapusTarif(aktor, sebagaiId(id)));
}
