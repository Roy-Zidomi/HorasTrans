import { Status, type JenisStatus } from "@/komponen/ui/status";
import { formatTanggal } from "@/lib/waktu";
import type { BarisTarif } from "@/server/layanan/tarif";

type Masa = BarisTarif["masa"];

/** Keadaan masa berlaku tarif terhadap hari ini (WIB), dihitung di layanan. */
export const MASA_TARIF: Record<Masa, { jenis: JenisStatus; teks: string }> = {
  berlaku: { jenis: "aktif", teks: "Berlaku" },
  mendatang: { jenis: "info", teks: "Mendatang" },
  lewat: { jenis: "nonaktif", teks: "Sudah lewat" },
};

export function StatusMasa({ masa }: { masa: Masa }) {
  const { jenis, teks } = MASA_TARIF[masa];
  return <Status jenis={jenis}>{teks}</Status>;
}

/** "23 Des 2026 – 5 Jan 2027", atau "23 Des 2026 – tanpa batas akhir". */
export function RentangMasa({ dari, sampai, className }: { dari: string; sampai: string | null; className?: string }) {
  return (
    <span className={className}>
      <span className="font-mono">{formatTanggal(dari)}</span>
      {/* Tanda pisah hanya untuk mata; pembaca layar mendapat kata penghubungnya. */}
      <span aria-hidden className="text-tinta-redup">
        {" – "}
      </span>
      <span className="sr-only">{sampai ? " sampai " : ", "}</span>
      {sampai ? <span className="font-mono">{formatTanggal(sampai)}</span> : <span className="text-tinta-kedua">tanpa batas akhir</span>}
    </span>
  );
}
