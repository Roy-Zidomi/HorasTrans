"use server";

import { cookies } from "next/headers";
import { signIn, signOut } from "@/auth";
import type { HasilAksi } from "@/lib/hasil";
import { jawabGalat } from "@/server/aksi";
import { akhiriSemuaSesi, gantiSandiAwal, konfirmasiDaftarTotp, MENIT_TANTANGAN, mulaiMasuk, verifikasiKode, type Tahap } from "@/server/auth/masuk";
import { tujuanAman } from "@/lib/tujuan";
import { alamatIp, ambilAktor } from "@/server/sesi";

const COOKIE = "ht_tantangan";

async function simpanToken(token: string): Promise<void> {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/staf/masuk",
    maxAge: MENIT_TANTANGAN * 60,
  });
}

async function ambilToken(): Promise<string> {
  return (await cookies()).get(COOKIE)?.value ?? "";
}

/** Menukar tantangan yang lulus menjadi sesi Auth.js, lalu membuang cookie tantangan. */
async function buatSesi(kembali: string | undefined): Promise<{ tujuan: string }> {
  await signIn("tantangan", { token: await ambilToken(), redirect: false });
  (await cookies()).delete({ name: COOKIE, path: "/staf/masuk" });
  return { tujuan: tujuanAman(kembali) };
}

/** Langkah 1: email dan kata sandi. */
export async function aksiMulaiMasuk(masukan: unknown): Promise<HasilAksi<{ tahap: Tahap }>> {
  try {
    const { token, tahap } = await mulaiMasuk(masukan, { ip: await alamatIp() });
    await simpanToken(token);
    return { ok: true, data: { tahap } };
  } catch (e) {
    return jawabGalat(e);
  }
}

export async function aksiGantiSandiAwal(masukan: unknown): Promise<HasilAksi<{ tahap: Tahap }>> {
  try {
    return { ok: true, data: await gantiSandiAwal(await ambilToken(), masukan, { ip: await alamatIp() }) };
  } catch (e) {
    return jawabGalat(e);
  }
}

/** Mengaktifkan verifikasi dua langkah. Kode pemulihan ditampilkan sekali; sesi dibuat setelah pengguna melanjutkan. */
export async function aksiDaftarTotp(masukan: unknown): Promise<HasilAksi<{ kodePemulihan: string[] }>> {
  try {
    return { ok: true, data: await konfirmasiDaftarTotp(await ambilToken(), masukan, { ip: await alamatIp() }) };
  } catch (e) {
    return jawabGalat(e);
  }
}

/** Langkah 2: kode verifikasi benar, sesi langsung dibuat. */
export async function aksiVerifikasi(masukan: { kode?: unknown; kembali?: string }): Promise<HasilAksi<{ tujuan: string }>> {
  try {
    await verifikasiKode(await ambilToken(), { kode: masukan.kode }, { ip: await alamatIp() });
    return { ok: true, data: await buatSesi(masukan.kembali) };
  } catch (e) {
    return jawabGalat(e);
  }
}

/** Setelah kode pemulihan dicatat. */
export async function aksiSelesaikanMasuk(masukan: { kembali?: string }): Promise<HasilAksi<{ tujuan: string }>> {
  try {
    return { ok: true, data: await buatSesi(masukan.kembali) };
  } catch (e) {
    const jawab = jawabGalat(e);
    return jawab.kode === "GALAT" ? { ok: false, kode: "ATURAN", pesan: "Sesi masuk sudah habis. Ulangi dari email dan kata sandi." } : jawab;
  }
}

export async function aksiBatalMasuk(): Promise<void> {
  (await cookies()).delete({ name: COOKIE, path: "/staf/masuk" });
}

export async function aksiKeluar(): Promise<void> {
  const aktor = await ambilAktor();
  if (aktor) await akhiriSemuaSesi(aktor.id);
  await signOut({ redirect: false });
}
