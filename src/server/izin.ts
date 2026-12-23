import type { Peran } from "@/db/skema";
import { GalatAkses } from "@/lib/galat";

/** Orang yang sedang beraksi, dimuat dari basis data pada setiap permintaan. */
export type Aktor = {
  id: string;
  nama: string;
  email: string;
  peran: Peran;
  kotaTugasId: number | null;
  ip?: string | null;
};

/**
 * Satu-satunya tempat yang memetakan izin ke peran (PRD "Pengguna dan peran").
 * Tahap berikutnya menambah izin loket, kru, dan keuangan di sini.
 */
export const IZIN = {
  /** Masuk ke area staf. */
  "staf:masuk": ["admin", "loket", "kru", "keuangan"],
  /** Melihat data master di panel admin. */
  "master:lihat": ["admin"],
  /** Menambah, mengubah, menghapus data master: kota, rute, jadwal, tarif, bus. */
  "master:ubah": ["admin"],
  /** Mengelola akun staf dan peran. */
  "akun:kelola": ["admin"],
  /** Mengubah aturan layanan. */
  "aturan:ubah": ["admin"],
  /** Melihat log audit. */
  "audit:lihat": ["admin"],
} as const satisfies Record<string, readonly Peran[]>;

export type Izin = keyof typeof IZIN;

export const PERAN_STAF: readonly Peran[] = ["admin", "loket", "kru", "keuangan"];

export const LABEL_PERAN: Record<Peran, string> = {
  penumpang: "Penumpang",
  loket: "Petugas loket atau agen",
  kru: "Kru bus",
  admin: "Admin",
  keuangan: "Keuangan",
};

export function punyaIzin(aktor: Aktor | null | undefined, izin: Izin): boolean {
  if (!aktor) return false;
  return (IZIN[izin] as readonly Peran[]).includes(aktor.peran);
}

/** Melempar GalatAkses bila aktor tidak ada atau perannya tidak punya izin. */
export function wajibIzin(aktor: Aktor | null | undefined, izin: Izin): asserts aktor is Aktor {
  if (!aktor) throw new GalatAkses("BELUM_MASUK");
  if (!punyaIzin(aktor, izin)) throw new GalatAkses("DILARANG");
}
