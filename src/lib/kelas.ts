/** Menggabungkan nama kelas CSS, membuang nilai kosong. */
export function gabung(...bagian: Array<string | false | null | undefined>): string {
  return bagian.filter(Boolean).join(" ");
}
