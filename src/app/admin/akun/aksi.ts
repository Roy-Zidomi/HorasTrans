"use server";

import { jalankanAksi } from "@/server/aksi";
import { aturUlangDuaLangkah, aturUlangSandi, buatAkun, hapusAkun, rencanaHapusAkun, ubahAkun } from "@/server/layanan/akun";

// Id akun adalah UUID teks. Bentuknya diperiksa di layanan, jadi diteruskan apa adanya.

export async function aksiBuatAkun(masukan: unknown) {
  return jalankanAksi((aktor) => buatAkun(aktor, masukan));
}

export async function aksiUbahAkun(masukan: unknown) {
  return jalankanAksi((aktor) => ubahAkun(aktor, masukan));
}

export async function aksiRencanaHapusAkun(id: string) {
  return jalankanAksi((aktor) => rencanaHapusAkun(aktor, id));
}

export async function aksiHapusAkun(id: string) {
  return jalankanAksi((aktor) => hapusAkun(aktor, id));
}

export async function aksiAturUlangSandi(id: string) {
  return jalankanAksi((aktor) => aturUlangSandi(aktor, id));
}

export async function aksiAturUlangDuaLangkah(id: string) {
  return jalankanAksi((aktor) => aturUlangDuaLangkah(aktor, id));
}
