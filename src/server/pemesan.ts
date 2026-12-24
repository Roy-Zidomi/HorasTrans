import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { hashToken, tokenAcak } from "./auth/token";
import { tandaCocok, tandaTangani, urlAplikasi } from "./konfig";
import type { BuktiAkses, Pemesan } from "./layanan/akses";
import { alamatIp, ambilAktor } from "./sesi";

/**
 * Identitas peramban di alur penjualan: dua cookie httpOnly.
 *
 * - `ht_perangkat`: token acak berumur setahun. Hanya hash-nya yang disimpan di pesanan,
 *   untuk membatasi pesanan belum dibayar per perangkat.
 * - `ht_akses`: daftar kode booking yang kepemilikannya sudah dibuktikan peramban ini,
 *   bertanda tangan HMAC sehingga tidak bisa dikarang. Tiap butir berumur 24 jam; sesudahnya
 *   tamu membuktikan lagi lewat kode booking + email/telepon atau tautan tiket. Butir yang didapat
 *   dari tautan tiket ditandai (`t`), karena tautan tidak cukup untuk membatalkan pesanan.
 */
const KUE_PERANGKAT = "ht_perangkat";
const KUE_AKSES = "ht_akses";
const JAM_AKSES = 24;
const MAKS_AKSES = 12;
const KEGUNAAN = "akses-pesanan";

type Butir = { k: string; v: number; e: number; t?: 1 };

function opsiKue(detik: number) {
  return { httpOnly: true, sameSite: "lax" as const, secure: urlAplikasi().startsWith("https://"), path: "/", maxAge: detik };
}

function bacaAkses(nilai: string | undefined, sekarangDetik: number): Butir[] {
  if (!nilai || nilai.length > 4000) return [];
  const batas = nilai.lastIndexOf(".");
  if (batas < 1) return [];
  const isi = nilai.slice(0, batas);
  if (!tandaCocok(KEGUNAAN, isi, nilai.slice(batas + 1))) return [];
  try {
    const daftar: unknown = JSON.parse(Buffer.from(isi, "base64url").toString("utf8"));
    if (!Array.isArray(daftar)) return [];
    return daftar.filter(
      (b): b is Butir => typeof b === "object" && b !== null && typeof b.k === "string" && typeof b.v === "number" && typeof b.e === "number" && b.e > sekarangDetik && (b.t === undefined || b.t === 1),
    );
  } catch {
    return [];
  }
}

const detikKini = () => Math.floor(Date.now() / 1000);

/** Pemesan untuk permintaan ini. Hanya membaca cookie, jadi aman dipanggil dari halaman. */
export const ambilPemesan = cache(async (): Promise<Pemesan> => {
  const aktor = await ambilAktor();
  const kue = await cookies();
  const perangkat = kue.get(KUE_PERANGKAT)?.value;
  return {
    aktor,
    perangkatHash: perangkat && /^[A-Za-z0-9_-]{20,64}$/.test(perangkat) ? hashToken(perangkat) : null,
    akses: bacaAkses(kue.get(KUE_AKSES)?.value, detikKini()).map((b): BuktiAkses => ({ kode: b.k, versi: b.v, lewatTautan: b.t === 1 })),
    ip: await alamatIp(),
  };
});

/**
 * Pemesan untuk server action dan route handler: sama dengan `ambilPemesan`, tetapi peramban
 * yang belum punya cookie perangkat diberi satu. Halaman tidak bisa menulis cookie.
 */
export async function pemesanAksi(): Promise<Pemesan> {
  const pemesan = await ambilPemesan();
  if (pemesan.perangkatHash) return pemesan;
  const token = tokenAcak(24);
  (await cookies()).set(KUE_PERANGKAT, token, opsiKue(365 * 24 * 3600));
  return { ...pemesan, perangkatHash: hashToken(token) };
}

/** Mencatat di cookie bahwa peramban ini berhak membuka pesanan tersebut. Hanya dari server action atau route handler. */
export async function beriAkses(bukti: BuktiAkses): Promise<void> {
  const kue = await cookies();
  const kini = detikKini();
  const semua = bacaAkses(kue.get(KUE_AKSES)?.value, kini);
  const lama = semua.filter((b) => b.k !== bukti.kode);
  // Membuka tautan tiket tidak menurunkan bukti yang lebih kuat yang sudah dipegang peramban ini.
  const sudahKuat = semua.find((b) => b.k === bukti.kode && b.v === bukti.versi && b.t !== 1);
  const baru: Butir = sudahKuat ?? { k: bukti.kode, v: bukti.versi, e: kini + JAM_AKSES * 3600, ...(bukti.lewatTautan ? { t: 1 as const } : {}) };
  const daftar = [...lama, baru].slice(-MAKS_AKSES);
  const isi = Buffer.from(JSON.stringify(daftar)).toString("base64url");
  kue.set(KUE_AKSES, `${isi}.${tandaTangani(KEGUNAAN, isi)}`, opsiKue(JAM_AKSES * 3600));
}
