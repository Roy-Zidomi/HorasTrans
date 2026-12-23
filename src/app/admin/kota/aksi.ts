"use server";

import { jalankanAksi } from "@/server/aksi";
import {
  aktifkanKota,
  buatKota,
  hapusKota,
  hapusTitikNaik,
  rencanaHapusKota,
  rencanaHapusTitikNaik,
  simpanTitikNaik,
  ubahKota,
} from "@/server/layanan/kota";
import { sebagaiId } from "@/server/validasi";

export async function aksiBuatKota(masukan: unknown) {
  return jalankanAksi((aktor) => buatKota(aktor, masukan));
}

export async function aksiUbahKota(masukan: unknown) {
  return jalankanAksi((aktor) => ubahKota(aktor, masukan));
}

export async function aksiRencanaHapusKota(id: number) {
  return jalankanAksi((aktor) => rencanaHapusKota(aktor, sebagaiId(id)));
}

export async function aksiHapusKota(id: number) {
  return jalankanAksi((aktor) => hapusKota(aktor, sebagaiId(id)));
}

export async function aksiAktifkanKota(id: number) {
  return jalankanAksi((aktor) => aktifkanKota(aktor, sebagaiId(id)));
}

export async function aksiSimpanTitikNaik(masukan: unknown) {
  return jalankanAksi((aktor) => simpanTitikNaik(aktor, masukan));
}

export async function aksiRencanaHapusTitikNaik(id: number) {
  return jalankanAksi((aktor) => rencanaHapusTitikNaik(aktor, sebagaiId(id)));
}

export async function aksiHapusTitikNaik(id: number) {
  return jalankanAksi((aktor) => hapusTitikNaik(aktor, sebagaiId(id)));
}
