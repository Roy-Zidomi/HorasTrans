import type { DbAtauTx } from "@/db/klien";
import { logAudit } from "@/db/skema";
import type { Aktor } from "./izin";

export const AKSI_AUDIT = ["tambah", "ubah", "hapus", "nonaktifkan", "aktifkan", "masuk", "masuk_gagal", "keamanan", "batalkan"] as const;
export type AksiAudit = (typeof AKSI_AUDIT)[number];

export const ENTITAS_AUDIT = [
  "kota",
  "titik_naik",
  "rute",
  "kelas",
  "denah_kursi",
  "bus",
  "jadwal",
  "tarif",
  "akun",
  "aturan_layanan",
  "perjalanan",
  "penugasan_kru",
  "pesanan",
  "tiket",
  "refund",
  "setoran_kas",
  "rekonsiliasi",
  "peringatan",
] as const;
export type EntitasAudit = (typeof ENTITAS_AUDIT)[number];

export const LABEL_AKSI: Record<AksiAudit, string> = {
  tambah: "Tambah",
  ubah: "Ubah",
  hapus: "Hapus",
  nonaktifkan: "Nonaktifkan",
  aktifkan: "Aktifkan",
  masuk: "Masuk",
  masuk_gagal: "Gagal masuk",
  keamanan: "Keamanan akun",
  batalkan: "Batalkan",
};

export const LABEL_ENTITAS: Record<EntitasAudit, string> = {
  kota: "Kota",
  titik_naik: "Titik naik",
  rute: "Rute",
  kelas: "Kelas bus",
  denah_kursi: "Denah kursi",
  bus: "Bus",
  jadwal: "Jadwal",
  tarif: "Tarif",
  akun: "Akun",
  aturan_layanan: "Aturan layanan",
  perjalanan: "Perjalanan",
  penugasan_kru: "Penugasan kru",
  pesanan: "Pesanan",
  tiket: "Tiket",
  refund: "Refund",
  setoran_kas: "Setoran kas",
  rekonsiliasi: "Rekonsiliasi",
  peringatan: "Peringatan",
};

export type EntriAudit = {
  aksi: AksiAudit;
  entitas: EntitasAudit;
  entitasId?: string | number | null;
  /** Kalimat yang bisa dibaca admin, misalnya "Mengubah tarif Medan ke Sidikalang". */
  ringkasan: string;
  sebelum?: Record<string, unknown> | null;
  sesudah?: Record<string, unknown> | null;
};

/** Aksi tanpa orang: worker dan seed. */
export const SISTEM = "sistem" as const;

/**
 * Menulis satu baris log audit. Panggil di dalam transaksi yang sama dengan
 * perubahannya, supaya perubahan tanpa catatan tidak mungkin tersimpan.
 * Jangan pernah memasukkan hash sandi atau rahasia TOTP ke `sebelum`/`sesudah`.
 */
export async function catatAudit(tx: DbAtauTx, pelaku: Aktor | typeof SISTEM, entri: EntriAudit): Promise<void> {
  const orang = pelaku === SISTEM ? null : pelaku;
  await tx.insert(logAudit).values({
    pelakuId: orang?.id ?? null,
    pelakuNama: orang?.nama ?? "Sistem",
    pelakuPeran: orang?.peran ?? "sistem",
    aksi: entri.aksi,
    entitas: entri.entitas,
    entitasId: entri.entitasId == null ? null : String(entri.entitasId),
    ringkasan: entri.ringkasan,
    sebelum: entri.sebelum ?? null,
    sesudah: entri.sesudah ?? null,
    alamatIp: orang?.ip ?? null,
  });
}
