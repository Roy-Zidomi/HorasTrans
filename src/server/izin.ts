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
 *
 * Izin kru (manifes dan pindai) masih disempitkan lagi di layanan: kru hanya untuk perjalanan
 * yang ditugaskan kepadanya, dan petugas loket hanya melihat penjualannya sendiri.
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
  /** Tahap 4: melihat peringatan, detak worker, dan antrean pesan. */
  "pemantauan:lihat": ["admin"],
  /** Tahap 4: menandai peringatan sudah ditangani. */
  "pemantauan:kelola": ["admin"],
  /** PRD "Panel admin", baris Pesanan: mencari semua pesanan, membetulkan kontak dan nama penumpang, memindahkan jadwal, dan membatalkan dengan alasan. */
  "pesanan:kelola": ["admin"],
  /** O-03: menjual tiket tunai di loket dan mencetaknya. Admin menambah pesanan lewat layar yang sama (PRD "Panel admin"). */
  "loket:jual": ["loket", "admin"],
  /** O-04: membuka manifes. Kru: hanya perjalanan yang ditugaskan kepadanya. */
  "manifes:lihat": ["kru", "admin"],
  /** O-04: memindai tiket dan menandai penumpang naik atau tidak hadir, pada perjalanan yang ditugaskan. */
  "tiket:pindai": ["kru"],
  /** O-05: ganti bus, batalkan perjalanan, tetapkan kursi pengganti, dan tugaskan kru. */
  "perjalanan:kelola": ["admin"],
  /** O-07: transaksi, refund, setoran kas, dan rekonsiliasi harian. */
  "keuangan:kelola": ["keuangan"],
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
