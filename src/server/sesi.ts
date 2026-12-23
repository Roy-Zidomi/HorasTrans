import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { auth } from "@/auth";
import { db } from "@/db/klien";
import { pengguna } from "@/db/skema";
import { punyaIzin, type Aktor, type Izin } from "./izin";

export async function alamatIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip");
}

/**
 * Aktor untuk permintaan ini, atau null bila belum masuk.
 *
 * Peran dan status tidak dipercaya dari isi cookie: akun dimuat ulang dari basis data
 * pada setiap permintaan. Akun yang dinonaktifkan, diganti perannya, atau diatur ulang
 * sandinya (versi_sesi naik) langsung kehilangan sesinya.
 */
export const ambilAktor = cache(async (): Promise<Aktor | null> => {
  // Sesi hanya ada pada permintaan nyata; jangan dijalankan saat kerangka halaman dirender di muka.
  await connection();
  const sesi = await auth();
  const id = sesi?.user?.id;
  if (!id) return null;
  const [akun] = await db
    .select({
      id: pengguna.id,
      nama: pengguna.nama,
      email: pengguna.email,
      peran: pengguna.peran,
      kotaTugasId: pengguna.kotaTugasId,
      aktif: pengguna.aktif,
      versiSesi: pengguna.versiSesi,
    })
    .from(pengguna)
    .where(eq(pengguna.id, id))
    .limit(1);
  if (!akun || !akun.aktif || akun.versiSesi !== sesi.versiSesi) return null;
  return { id: akun.id, nama: akun.nama, email: akun.email, peran: akun.peran, kotaTugasId: akun.kotaTugasId, ip: await alamatIp() };
});

/**
 * Penjaga halaman. Belum masuk: ke halaman login. Sudah masuk tetapi tidak punya izin:
 * ke halaman "tanpa akses". Dipanggil di setiap halaman, bukan hanya di layout,
 * karena layout tidak dijalankan ulang saat berpindah halaman.
 */
export async function wajibHalaman(izin: Izin, kembali?: string): Promise<Aktor> {
  const aktor = await ambilAktor();
  if (!aktor) {
    redirect(kembali ? `/staf/masuk?kembali=${encodeURIComponent(kembali)}` : "/staf/masuk");
  }
  if (!punyaIzin(aktor, izin)) redirect("/staf/tanpa-akses");
  return aktor;
}

/** Tujuan setelah login harus jalur lokal di area staf; selain itu diabaikan. */
export function tujuanAman(kembali: string | null | undefined): string {
  if (kembali && /^\/(admin|staf)(\/[A-Za-z0-9\-_/]*)?(\?[A-Za-z0-9\-_=&%.]*)?$/.test(kembali) && !kembali.startsWith("/staf/masuk")) {
    return kembali;
  }
  return "/staf";
}
