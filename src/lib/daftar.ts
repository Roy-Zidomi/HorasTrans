/** Pembantu daftar: membaca parameter URL untuk pencarian, saringan, dan halaman. */
export const PER_HALAMAN = 20;

export type ParamUrl = Record<string, string | string[] | undefined>;

export function satu(nilai: string | string[] | undefined): string {
  return (Array.isArray(nilai) ? nilai[0] : nilai)?.trim() ?? "";
}

export function nomorHalaman(nilai: string | string[] | undefined): number {
  const n = Number.parseInt(satu(nilai), 10);
  return Number.isFinite(n) && n >= 1 && n <= 100_000 ? n : 1;
}

/** Id positif dari parameter URL, atau null bila bukan angka. */
export function idDari(nilai: string | string[] | undefined): number | null {
  const teks = satu(nilai);
  if (!/^\d{1,9}$/.test(teks)) return null;
  const n = Number(teks);
  return n > 0 ? n : null;
}

export type HasilDaftar<T> = { baris: T[]; total: number; halaman: number; jumlahHalaman: number; per: number };

export function bungkusDaftar<T>(baris: T[], total: number, halaman: number, per = PER_HALAMAN): HasilDaftar<T> {
  return { baris, total, halaman, jumlahHalaman: Math.max(1, Math.ceil(total / per)), per };
}

/** Membuat alamat dengan parameter yang diperbarui; nilai kosong dibuang. */
export function alamatDengan(dasar: string, kini: Record<string, string>, ubah: Record<string, string | number | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...kini, ...ubah })) {
    if (v !== null && v !== "" && !(k === "hal" && String(v) === "1")) p.set(k, String(v));
  }
  const kueri = p.toString();
  return kueri ? `${dasar}?${kueri}` : dasar;
}

/** Pola ILIKE yang aman: tanda % dan _ dari ketikan pengguna tidak dianggap wildcard. */
export function polaCari(teks: string): string {
  return `%${teks.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
