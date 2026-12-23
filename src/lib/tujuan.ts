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

const POLA_PENUMPANG = /^\/[A-Za-z0-9\-_/]*(\?[A-Za-z0-9\-_=&%.,+]*)?$/;
const AREA_LAIN = /^\/(admin|staf|api|masuk|daftar|tiruan|_next)(\/|\?|$)/;

/**
 * Tujuan setelah penumpang masuk atau mendaftar: jalur lokal di area penumpang, lengkap dengan
 * pilihan kursinya (P-04). Nilai lain diabaikan dan diganti halaman awal.
 */
export function tujuanPenumpang(kembali: string | null | undefined): string {
  if (kembali && kembali.length <= 500 && POLA_PENUMPANG.test(kembali) && !kembali.includes("//") && !AREA_LAIN.test(kembali)) {
    return kembali;
  }
  return "/";
}
