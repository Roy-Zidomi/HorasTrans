/**
 * Siapa yang boleh membuka sebuah pesanan (Aturan 9 dan 11).
 *
 * Penumpang tidak punya "izin" seperti staf; yang diperiksa adalah kepemilikan:
 * - pesanan itu dibuat oleh akun penumpang yang sedang masuk, atau
 * - peramban ini sudah membuktikan kepemilikannya (membuat pesanan itu, lulus cek kode
 *   booking + email/telepon, atau membuka tautan tiket) dan menyimpan buktinya di cookie
 *   bertanda tangan (lihat src/server/pemesan.ts).
 *
 * Tautan tiket adalah bukti yang lebih lemah: pesannya bisa diteruskan ke orang lain. Ia cukup
 * untuk melihat dan mengunduh tiket, tetapi tidak untuk tindakan yang tidak bisa diurungkan
 * (membatalkan, mematikan tautan); untuk itu `wajibBuktiKontak` meminta kode booking + kontak.
 *
 * Setiap layanan yang menerima kode booking memanggil `wajibAksesPesanan` lebih dulu;
 * tests/unit/struktur.test.ts menjaganya.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db/klien";
import { pesanan, type Pesanan } from "@/db/skema";
import { GalatAksesPesanan, GalatAplikasi } from "@/lib/galat";
import { normalKode } from "@/lib/pesanan";
import type { Aktor } from "../izin";

export type BuktiAkses = {
  kode: string;
  versi: number;
  /** Benar bila buktinya hanya tautan tiket dari pesan, bukan kode booking + kontak. */
  lewatTautan?: boolean;
};

export type Pemesan = {
  /** Akun yang sedang masuk, peran apa pun; null bila tamu. */
  aktor: Aktor | null;
  /** SHA-256 cookie perangkat; null bila peramban belum punya. */
  perangkatHash: string | null;
  /** Pesanan yang kepemilikannya sudah dibuktikan peramban ini. */
  akses: BuktiAkses[];
  ip: string | null;
};

export const TAMU: Pemesan = { aktor: null, perangkatHash: null, akses: [], ip: null };

/**
 * Akun penumpang yang sedang masuk. Akun staf tidak membeli tiket atas namanya di web:
 * di alur penjualan ia diperlakukan sebagai tamu, supaya hak staf tidak ikut terbawa.
 */
export function akunPenumpang(pemesan: Pemesan): Aktor | null {
  return pemesan.aktor?.peran === "penumpang" ? pemesan.aktor : null;
}

export function milikAkun(pemesan: Pemesan, p: Pick<Pesanan, "penggunaId">): boolean {
  const akun = akunPenumpang(pemesan);
  return akun !== null && p.penggunaId === akun.id;
}

/**
 * Memuat pesanan bila peminta berhak. Pesanan yang tidak ada dan pesanan milik orang lain
 * dijawab dengan galat yang sama, supaya kode booking tidak bisa ditebak-tebak.
 */
export async function wajibAksesPesanan(pemesan: Pemesan, kode: unknown): Promise<Pesanan> {
  const normal = typeof kode === "string" ? normalKode(kode) : null;
  if (!normal) throw new GalatAksesPesanan();
  const [p] = await db.select().from(pesanan).where(eq(pesanan.kodeBooking, normal));
  if (!p) throw new GalatAksesPesanan();
  const dibuktikan = pemesan.akses.some((a) => a.kode === p.kodeBooking && a.versi === p.versiAkses);
  if (!milikAkun(pemesan, p) && !dibuktikan) throw new GalatAksesPesanan();
  return p;
}

type Kepemilikan = Pick<Pesanan, "penggunaId" | "kodeBooking" | "versiAkses">;

/** Benar bila satu-satunya dasar akses peminta ke pesanan ini adalah tautan tiket. */
export function hanyaLewatTautan(pemesan: Pemesan, p: Kepemilikan): boolean {
  if (milikAkun(pemesan, p)) return false;
  return pemesan.akses.some((a) => a.kode === p.kodeBooking && a.versi === p.versiAkses && a.lewatTautan === true);
}

/**
 * Untuk tindakan yang tidak bisa diurungkan. Dipanggil setelah `wajibAksesPesanan`.
 * Pemegang tautan tiket saja ditolak dan diminta membuktikan diri dengan kode booking + kontak.
 */
export function wajibBuktiKontak(pemesan: Pemesan, p: Kepemilikan): void {
  if (hanyaLewatTautan(pemesan, p)) {
    throw new GalatAplikasi("PERLU_KONTAK", "Untuk melanjutkan, buka pesanan ini lewat Cek pesanan dengan kode booking dan email atau nomor telepon pemesan.");
  }
}
