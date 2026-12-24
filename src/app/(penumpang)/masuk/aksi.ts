"use server";

import { signIn, signOut } from "@/auth";
import type { HasilAksi } from "@/lib/hasil";
import { tujuanPenumpang } from "@/lib/tujuan";
import { jawabGalat } from "@/server/aksi";
import { akhiriSemuaSesi } from "@/server/auth/masuk";
import { daftarPenumpang, googleAktif, masukPenumpang } from "@/server/auth/penumpang";
import { alamatIp, ambilAktor } from "@/server/sesi";

type Masukan = Record<string, unknown> & { kembali?: string | null };

/**
 * Menukar bukti masuk (dibuat server setelah kata sandi diperiksa) menjadi sesi Auth.js.
 * Bukti berumur 60 detik, jadi kegagalan di sini hampir selalu berarti akunnya baru saja berubah.
 */
async function buatSesi(bukti: string, kembali: string | null | undefined): Promise<HasilAksi<{ tujuan: string }>> {
  try {
    await signIn("penumpang", { bukti, redirect: false });
  } catch {
    return { ok: false, kode: "ATURAN", pesan: "Belum berhasil masuk. Coba sekali lagi." };
  }
  return { ok: true, data: { tujuan: tujuanPenumpang(kembali) } };
}

/** P-04: masuk dengan email dan kata sandi. */
export async function aksiMasukPenumpang(masukan: Masukan): Promise<HasilAksi<{ tujuan: string }>> {
  try {
    const { bukti } = await masukPenumpang(masukan, { ip: await alamatIp() });
    return await buatSesi(bukti, masukan.kembali);
  } catch (e) {
    return jawabGalat(e);
  }
}

/** P-04: mendaftar, lalu langsung masuk. */
export async function aksiDaftarPenumpang(masukan: Masukan): Promise<HasilAksi<{ tujuan: string }>> {
  try {
    const { bukti } = await daftarPenumpang(masukan, { ip: await alamatIp() });
    return await buatSesi(bukti, masukan.kembali);
  } catch (e) {
    return jawabGalat(e);
  }
}

/** P-04: masuk dengan Google. Auth.js mengalihkan ke Google, lalu kembali ke `kembali`. */
export async function aksiMasukGoogle(kembali: string | null): Promise<void> {
  if (!googleAktif()) return;
  await signIn("google", { redirectTo: tujuanPenumpang(kembali) });
}

/**
 * Keluar: versi sesi dinaikkan lebih dulu, sehingga cookie sesi yang tersalin atau masih ada di
 * perangkat lain langsung tidak berlaku. Menghapus cookie di peramban ini saja tidak cukup,
 * karena sesi berupa JWT yang tetap sah sampai umurnya habis.
 */
export async function aksiKeluarPenumpang(): Promise<void> {
  const aktor = await ambilAktor();
  if (aktor) await akhiriSemuaSesi(aktor.id);
  await signOut({ redirect: false });
}
