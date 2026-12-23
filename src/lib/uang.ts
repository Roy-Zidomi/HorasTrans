/** Uang selalu bilangan bulat rupiah. */
const fmt = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });

/** 50000 menjadi "Rp50.000". */
export function formatRupiah(rupiah: number): string {
  if (!Number.isInteger(rupiah)) throw new Error(`Rupiah harus bilangan bulat: ${rupiah}`);
  const tanda = rupiah < 0 ? "-" : "";
  return `${tanda}Rp${fmt.format(Math.abs(rupiah))}`;
}

/** "150.000", "Rp 150.000", atau "150000" menjadi 150000. Mengembalikan null bila bukan angka bulat. */
export function uraiRupiah(teks: string): number | null {
  const bersih = teks.replace(/rp/i, "").replace(/[.\s]/g, "");
  if (!/^\d{1,9}$/.test(bersih)) return null;
  return Number(bersih);
}
