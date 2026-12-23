import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { gabung } from "@/lib/kelas";

export type VarianTombol = "utama" | "kedua" | "halus" | "bahaya" | "bahaya-halus";
export type UkuranTombol = "sedang" | "kecil" | "baris";

const DASAR =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-kontrol font-medium whitespace-nowrap select-none " +
  "transition-[color,background-color,border-color,transform] duration-150 ease-keluar active:scale-98 " +
  "disabled:pointer-events-none disabled:opacity-55 aria-disabled:pointer-events-none aria-disabled:opacity-55";

const VARIAN: Record<VarianTombol, string> = {
  utama: "bg-tinta text-white hover:bg-tinta-lunak",
  kedua: "border border-garis-kuat bg-permukaan text-tinta hover:bg-timbul",
  halus: "text-tinta-kedua hover:bg-timbul hover:text-tinta",
  bahaya: "bg-bahaya text-white hover:bg-bahaya-tua",
  // Aksi hapus di baris daftar: tenang sampai disentuh, supaya warna bahaya tidak memenuhi tabel.
  "bahaya-halus": "text-tinta-kedua hover:bg-bahaya-lembut hover:text-bahaya",
};

// 44px di ponsel untuk sasaran sentuh, 40px di layar lebar.
const UKURAN: Record<UkuranTombol, string> = {
  sedang: "h-11 px-4 text-badan md:h-10",
  kecil: "h-9 px-3 text-sm",
  // Aksi di baris daftar: 40px di ponsel (ikon saja), 36px di layar lebar.
  baris: "h-10 min-w-10 px-2.5 text-sm sm:h-9",
};

export function kelasTombol(varian: VarianTombol = "utama", ukuran: UkuranTombol = "sedang", tambahan?: string): string {
  return gabung(DASAR, VARIAN[varian], UKURAN[ukuran], tambahan);
}

type PropsTombol = Omit<ComponentProps<"button">, "children"> & {
  varian?: VarianTombol;
  ukuran?: UkuranTombol;
  /** Sedang menunggu jawaban server: tombol terkunci dan menampilkan penanda. */
  tunda?: boolean;
  ikon?: ReactNode;
  children: ReactNode;
};

export function Tombol({ varian, ukuran, tunda = false, ikon, className, children, disabled, type = "button", ...lain }: PropsTombol) {
  return (
    <button
      type={type}
      className={kelasTombol(varian, ukuran, className)}
      disabled={disabled || tunda}
      aria-busy={tunda || undefined}
      {...lain}
    >
      {tunda ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-putar" aria-hidden /> : ikon}
      {children}
    </button>
  );
}

type PropsTautan = Omit<ComponentProps<typeof Link>, "children"> & {
  varian?: VarianTombol;
  ukuran?: UkuranTombol;
  ikon?: ReactNode;
  children: ReactNode;
};

/** Tautan yang tampil sebagai tombol. */
export function TautanTombol({ varian, ukuran, ikon, className, children, ...lain }: PropsTautan) {
  return (
    <Link className={kelasTombol(varian, ukuran, className)} {...lain}>
      {ikon}
      {children}
    </Link>
  );
}

/** Label yang di ponsel hanya terbaca pembaca layar; ikonnya tetap terlihat. */
export function LabelRingkas({ children }: { children: ReactNode }) {
  return <span className="max-sm:sr-only">{children}</span>;
}
