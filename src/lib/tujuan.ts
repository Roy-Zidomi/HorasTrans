/**
 * Tujuan setelah login harus jalur lokal di area staf. Nilai lain diabaikan supaya
 * tautan login tidak bisa dipakai untuk mengalihkan staf ke situs luar.
 */
const POLA = /^\/(admin|staf)(\/[A-Za-z0-9\-_/]*)?(\?[A-Za-z0-9\-_=&%.]*)?$/;

export function tujuanAman(kembali: string | null | undefined): string {
  if (kembali && kembali.length <= 300 && POLA.test(kembali) && !kembali.includes("//") && !kembali.startsWith("/staf/masuk")) {
    return kembali;
  }
  return "/staf";
}
