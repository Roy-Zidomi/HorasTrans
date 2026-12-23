import { LABEL_AKSI, LABEL_ENTITAS } from "@/server/audit";
import { LABEL_PERAN } from "@/server/izin";

// Log menyimpan aksi, data, dan peran sebagai teks biasa. Nilai yang belum punya label
// (misalnya dari tahap berikutnya) ditulis apa adanya daripada disembunyikan.

export function labelAksi(aksi: string): string {
  return (LABEL_AKSI as Record<string, string | undefined>)[aksi] ?? aksi;
}

export function labelEntitas(entitas: string): string {
  return (LABEL_ENTITAS as Record<string, string | undefined>)[entitas] ?? entitas;
}

/** Peran pelaku saat kejadian. Aksi tanpa orang (worker, seed) tercatat dengan peran "sistem". */
export function labelPeranPelaku(peran: string): string {
  if (peran === "sistem") return "Sistem";
  return (LABEL_PERAN as Record<string, string | undefined>)[peran] ?? peran;
}
