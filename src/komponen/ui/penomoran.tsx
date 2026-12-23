import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { alamatDengan, type HasilDaftar } from "@/lib/daftar";
import { gabung } from "@/lib/kelas";

const KELAS = "inline-flex h-9 items-center gap-1 rounded-kontrol border border-garis-kuat px-3 text-sm font-medium transition-colors duration-150 ease-keluar";

/** Navigasi halaman daftar. Parameter pencarian dan saringan ikut terbawa. */
export function Penomoran({
  hasil,
  dasar,
  kueri,
  satuan = "data",
}: {
  hasil: Pick<HasilDaftar<unknown>, "total" | "halaman" | "jumlahHalaman" | "per">;
  dasar: string;
  kueri: Record<string, string>;
  satuan?: string;
}) {
  const { total, halaman, jumlahHalaman, per } = hasil;
  if (total === 0) return null;
  const awal = (halaman - 1) * per + 1;
  const akhir = Math.min(total, halaman * per);
  const adaSebelum = halaman > 1;
  const adaSesudah = halaman < jumlahHalaman;

  return (
    <nav aria-label="Halaman daftar" className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-tinta-kedua">
        <span className="font-mono">
          {awal}–{akhir}
        </span>{" "}
        dari <span className="font-mono">{total}</span> {satuan}
      </p>
      {jumlahHalaman > 1 && (
        <div className="flex items-center gap-2">
          {adaSebelum ? (
            <Link href={alamatDengan(dasar, kueri, { hal: halaman - 1 })} className={gabung(KELAS, "bg-permukaan text-tinta hover:bg-timbul")} rel="prev">
              <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
              Sebelumnya
            </Link>
          ) : (
            <span aria-disabled className={gabung(KELAS, "text-tinta-redup opacity-60")}>
              <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
              Sebelumnya
            </span>
          )}
          <span className="px-1 text-sm text-tinta-kedua">
            Halaman <span className="font-mono">{halaman}</span> dari <span className="font-mono">{jumlahHalaman}</span>
          </span>
          {adaSesudah ? (
            <Link href={alamatDengan(dasar, kueri, { hal: halaman + 1 })} className={gabung(KELAS, "bg-permukaan text-tinta hover:bg-timbul")} rel="next">
              Berikutnya
              <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
            </Link>
          ) : (
            <span aria-disabled className={gabung(KELAS, "text-tinta-redup opacity-60")}>
              Berikutnya
              <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
            </span>
          )}
        </div>
      )}
    </nav>
  );
}
