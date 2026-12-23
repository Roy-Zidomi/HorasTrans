/**
 * Hitungan refund (PRD "Refund", P-09). Fungsi murni supaya batasnya bisa diuji tepat.
 *
 * Batas waktu dihitung dari jam berangkat di kota naik penumpang, dan persentasenya dari
 * harga ruas yang dibeli:
 * - lebih dari `jamRefundAtas` jam sebelum berangkat   : persenRefundAtas   (usulan PRD 90%)
 * - dari `jamRefundBawah` sampai `jamRefundAtas` jam   : persenRefundTengah (75%), kedua batas termasuk
 * - kurang dari `jamRefundBawah` jam                   : persenRefundBawah  (0%)
 *
 * Tepat 48 jam sebelum berangkat bukan "lebih dari 48 jam", jadi masuk tingkat tengah.
 * Tepat 24 jam masih "24 sampai 48 jam", jadi juga tingkat tengah.
 */
const MS_PER_JAM = 3_600_000;

export type AturanRefund = {
  jamRefundAtas: number;
  jamRefundBawah: number;
  persenRefundAtas: number;
  persenRefundTengah: number;
  persenRefundBawah: number;
};

export type TingkatRefund = "atas" | "tengah" | "bawah";

export type HitunganRefund = {
  tingkat: TingkatRefund;
  persen: number;
  /** Jumlah harga tiket: dasar persentase. Biaya layanan tidak ikut, kecuali perjalanan dibatalkan PO. */
  dasar: number;
  /** Dana kembali, rupiah bulat. */
  nilai: number;
  perTiket: { harga: number; nilai: number }[];
  /** Selisih waktu ke jam berangkat di kota naik; negatif bila bus sudah berangkat. */
  msSebelumBerangkat: number;
};

export function tingkatRefund(aturan: AturanRefund, berangkatPada: Date, sekarang: Date): TingkatRefund {
  const ms = berangkatPada.getTime() - sekarang.getTime();
  if (ms > aturan.jamRefundAtas * MS_PER_JAM) return "atas";
  if (ms >= aturan.jamRefundBawah * MS_PER_JAM) return "tengah";
  return "bawah";
}

export function persenTingkat(aturan: AturanRefund, tingkat: TingkatRefund): number {
  if (tingkat === "atas") return aturan.persenRefundAtas;
  if (tingkat === "tengah") return aturan.persenRefundTengah;
  return aturan.persenRefundBawah;
}

/** Refund per tiket dibulatkan ke bawah ke rupiah penuh, lalu dijumlahkan. */
export function hitungRefund(aturan: AturanRefund, p: { berangkatPada: Date; sekarang: Date; hargaTiket: number[] }): HitunganRefund {
  const tingkat = tingkatRefund(aturan, p.berangkatPada, p.sekarang);
  const persen = persenTingkat(aturan, tingkat);
  const perTiket = p.hargaTiket.map((harga) => {
    if (!Number.isInteger(harga) || harga < 0) throw new Error(`Harga tiket harus rupiah bulat: ${harga}`);
    return { harga, nilai: Math.floor((harga * persen) / 100) };
  });
  return {
    tingkat,
    persen,
    dasar: perTiket.reduce((jumlah, t) => jumlah + t.harga, 0),
    nilai: perTiket.reduce((jumlah, t) => jumlah + t.nilai, 0),
    perTiket,
    msSebelumBerangkat: p.berangkatPada.getTime() - p.sekarang.getTime(),
  };
}

/** Kalimat penjelas tingkat, memakai angka aturan yang berlaku. */
export function tulisTingkat(aturan: AturanRefund, tingkat: TingkatRefund): string {
  if (tingkat === "atas") return `Lebih dari ${aturan.jamRefundAtas} jam sebelum berangkat`;
  if (tingkat === "tengah") return `${aturan.jamRefundBawah} sampai ${aturan.jamRefundAtas} jam sebelum berangkat`;
  return `Kurang dari ${aturan.jamRefundBawah} jam sebelum berangkat`;
}
