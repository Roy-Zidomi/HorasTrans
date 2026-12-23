/**
 * Hitungan rentang tanggal (teks "YYYY-MM-DD", kedua ujung termasuk).
 * Dipakai untuk memeriksa apakah sebuah masa masih tertutup tarif.
 */
import { tambahHari } from "./waktu";

export type Rentang = { dari: string; sampai: string };

/** Pengganti "tanpa batas akhir" supaya bisa dibandingkan sebagai teks. */
export const TANPA_AKHIR = "9999-12-31";

export function rentang(dari: string, sampai: string | null): Rentang {
  return { dari, sampai: sampai ?? TANPA_AKHIR };
}

/** Bagian yang sama dari dua rentang, atau null bila tidak bersinggungan. */
export function irisan(a: Rentang, b: Rentang): Rentang | null {
  const dari = a.dari > b.dari ? a.dari : b.dari;
  const sampai = a.sampai < b.sampai ? a.sampai : b.sampai;
  return dari <= sampai ? { dari, sampai } : null;
}

/** Bagian `target` yang tidak tertutup satu pun `penutup`. */
export function sisaTakTertutup(target: Rentang, penutup: Rentang[]): Rentang[] {
  let sisa: Rentang[] = [target];
  for (const p of penutup) {
    const baru: Rentang[] = [];
    for (const s of sisa) {
      const kena = irisan(s, p);
      if (!kena) {
        baru.push(s);
        continue;
      }
      if (s.dari < kena.dari) baru.push({ dari: s.dari, sampai: tambahHari(kena.dari, -1) });
      if (kena.sampai < s.sampai && kena.sampai !== TANPA_AKHIR) baru.push({ dari: tambahHari(kena.sampai, 1), sampai: s.sampai });
    }
    sisa = baru;
    if (sisa.length === 0) break;
  }
  return sisa;
}

/** `a` dikurangi `b`: bagian `a` yang berada di luar `b`. */
export function kurangi(a: Rentang, b: Rentang | null): Rentang[] {
  return b ? sisaTakTertutup(a, [b]) : [a];
}
