"use client";

import { ArrowLeftRight, Bus, ReceiptText, Scale, Search, Undo2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { gabung } from "@/lib/kelas";

export type AreaStaf = "loket" | "kru" | "keuangan";

type Butir = { href: string; label: string; ikon: LucideIcon; /** Awalan alamat lain yang juga menandai butir ini aktif. */ juga?: string[] };

// Menu ditulis di sini, bukan dikirim dari server: ikon adalah fungsi dan tidak bisa melewati batas server ke klien.
const MENU: Record<AreaStaf, { label: string; butir: Butir[] }> = {
  loket: {
    label: "Menu loket",
    butir: [
      { href: "/loket", label: "Jual tiket", ikon: Search, juga: ["/loket/jual"] },
      { href: "/loket/penjualan", label: "Penjualan saya", ikon: ReceiptText, juga: ["/loket/pesanan"] },
    ],
  },
  kru: {
    label: "Menu kru",
    butir: [{ href: "/kru", label: "Perjalanan saya", ikon: Bus, juga: ["/kru/perjalanan"] }],
  },
  keuangan: {
    label: "Menu keuangan",
    butir: [
      { href: "/keuangan", label: "Rekonsiliasi", ikon: Scale },
      { href: "/keuangan/refund", label: "Refund", ikon: Undo2 },
      { href: "/keuangan/transaksi", label: "Transaksi", ikon: ArrowLeftRight },
    ],
  },
};

function aktif(jalur: string, b: Butir): boolean {
  if (jalur === b.href) return true;
  return (b.juga ?? []).some((awalan) => jalur === awalan || jalur.startsWith(`${awalan}/`));
}

/** Tab area kerja staf. Area dengan satu halaman tidak menampilkan tab. */
export function MenuStaf({ area }: { area: AreaStaf }) {
  const jalur = usePathname();
  const { label, butir } = MENU[area];
  if (butir.length < 2) return null;
  return (
    <nav aria-label={label} className="mx-auto flex w-full max-w-5xl gap-1 overflow-x-auto px-2 md:px-4">
      {butir.map((b) => {
        const dipilih = aktif(jalur, b);
        const Ikon = b.ikon;
        return (
          <Link
            key={b.href}
            href={b.href}
            aria-current={dipilih ? "page" : undefined}
            className={gabung(
              "relative flex h-11 shrink-0 items-center gap-2 px-3 text-sm whitespace-nowrap transition-colors duration-150 ease-keluar",
              dipilih ? "font-medium text-tinta" : "text-tinta-kedua hover:text-tinta",
            )}
          >
            <Ikon size={16} strokeWidth={1.75} className={dipilih ? "text-aksen" : "text-tinta-redup"} aria-hidden />
            {b.label}
            {dipilih && <span aria-hidden className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-aksen" />}
          </Link>
        );
      })}
    </nav>
  );
}

