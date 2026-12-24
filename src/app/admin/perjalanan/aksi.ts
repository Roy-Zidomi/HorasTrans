"use server";

import { jalankanAksi } from "@/server/aksi";
import { aturKru, batalkanPerjalanan, gantiBus, pindahKursi, refundTiketPo } from "@/server/layanan/operasi";

/** O-04: menetapkan kru satu perjalanan. */
export async function aksiAturKru(masukan: unknown) {
  return jalankanAksi((aktor) => aturKru(aktor, masukan));
}

/** O-05: mengganti bus satu perjalanan. */
export async function aksiGantiBus(masukan: unknown) {
  return jalankanAksi((aktor) => gantiBus(aktor, masukan));
}

/** O-05: kursi pengganti untuk satu tiket. */
export async function aksiPindahKursi(masukan: unknown) {
  return jalankanAksi((aktor) => pindahKursi(aktor, masukan));
}

/** O-05: refund satu tiket yang kursinya tidak ada di bus pengganti. */
export async function aksiRefundTiketPo(masukan: unknown) {
  return jalankanAksi((aktor) => refundTiketPo(aktor, masukan));
}

/** O-05: membatalkan satu perjalanan. */
export async function aksiBatalkanPerjalanan(masukan: unknown) {
  return jalankanAksi((aktor) => batalkanPerjalanan(aktor, masukan));
}
