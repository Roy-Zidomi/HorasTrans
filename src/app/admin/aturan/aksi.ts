"use server";

import { jalankanAksi } from "@/server/aksi";
import { ubahAturan } from "@/server/layanan/aturan";

export async function aksiUbahAturan(masukan: unknown) {
  return jalankanAksi((aktor) => ubahAturan(aktor, masukan));
}
