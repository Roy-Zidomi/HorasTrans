"use client";

import {
  Activity,
  Armchair,
  Banknote,
  Bus,
  BusFront,
  CalendarClock,
  LayoutGrid,
  MapPin,
  Menu,
  ReceiptText,
  Route,
  ScrollText,
  SlidersHorizontal,
  Tag,
  Ticket,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Logo } from "@/komponen/merek/logo";
import { gabung } from "@/lib/kelas";

type Butir = { href: string; label: string; ikon: LucideIcon };
type Kelompok = { judul: string | null; butir: Butir[] };

const MENU: Kelompok[] = [
  {
    judul: null,
    butir: [
      { href: "/admin", label: "Ringkasan", ikon: LayoutGrid },
      // PRD "Panel admin": pesanan ditambah lewat layar loket.
      { href: "/loket", label: "Jual di loket", ikon: Ticket },
      { href: "/admin/pesanan", label: "Pesanan", ikon: ReceiptText },
    ],
  },
  {
    judul: "Layanan",
    butir: [
      { href: "/admin/kota", label: "Kota dan titik naik", ikon: MapPin },
      { href: "/admin/rute", label: "Rute", ikon: Route },
      { href: "/admin/jadwal", label: "Jadwal", ikon: CalendarClock },
      { href: "/admin/perjalanan", label: "Perjalanan", ikon: Bus },
      { href: "/admin/tarif", label: "Tarif", ikon: Banknote },
    ],
  },
  {
    judul: "Armada",
    butir: [
      { href: "/admin/bus", label: "Bus", ikon: BusFront },
      { href: "/admin/denah", label: "Denah kursi", ikon: Armchair },
      { href: "/admin/kelas", label: "Kelas bus", ikon: Tag },
    ],
  },
  {
    judul: "Pengaturan",
    butir: [
      { href: "/admin/akun", label: "Akun staf", ikon: Users },
      { href: "/admin/aturan", label: "Aturan layanan", ikon: SlidersHorizontal },
      { href: "/admin/audit", label: "Log audit", ikon: ScrollText },
      { href: "/admin/pemantauan", label: "Pemantauan", ikon: Activity },
    ],
  },
];

function aktif(jalur: string, href: string): boolean {
  return href === "/admin" ? jalur === "/admin" : jalur === href || jalur.startsWith(`${href}/`);
}

function DaftarMenu({ jalur, onPilih }: { jalur: string; onPilih?: () => void }) {
  return (
    <nav aria-label="Menu admin" className="flex flex-col">
      {MENU.map((kelompok, i) => (
        <div key={kelompok.judul ?? i} className={gabung("flex flex-col gap-0.5", i > 0 && "mt-6")}>
          {kelompok.judul && <p className="mb-1.5 px-3 text-xs font-medium text-tinta-redup">{kelompok.judul}</p>}
          {kelompok.butir.map(({ href, label, ikon: Ikon }) => {
            const dipilih = aktif(jalur, href);
            return (
              <Link
                key={href}
                href={href}
                onClick={onPilih}
                aria-current={dipilih ? "page" : undefined}
                className={gabung(
                  "flex h-11 items-center gap-2.5 rounded-kontrol px-3 text-sm transition-colors duration-150 ease-keluar lg:h-9",
                  dipilih ? "bg-timbul font-medium text-tinta" : "text-tinta-kedua hover:bg-timbul/60 hover:text-tinta",
                )}
              >
                <Ikon size={18} strokeWidth={1.5} className={gabung("shrink-0", dipilih ? "text-aksen" : "text-tinta-redup")} aria-hidden />
                {label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/**
 * Navigasi panel admin: bilah sisi tetap di layar lebar, laci di ponsel.
 * `akun` dirender di server dan diselipkan ke sini, supaya nama dan peran tidak ikut ke bundel klien.
 */
export function Navigasi({ akun }: { akun: ReactNode }) {
  const jalur = usePathname();
  const laci = useRef<HTMLDialogElement>(null);
  const tutup = () => laci.current?.close();

  // Laci tertutup setiap kali halaman berganti atau disembunyikan.
  useEffect(() => {
    if (laci.current?.open) laci.current.close();
  }, [jalur]);
  useLayoutEffect(() => {
    const el = laci.current;
    return () => {
      if (el?.open) el.close();
    };
  }, []);

  return (
    <>
      {/* Ponsel dan tablet: bilah atas dengan tombol menu */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-garis bg-latar/95 px-4 backdrop-blur-sm lg:hidden">
        <Link href="/admin" className="rounded-kontrol">
          <Logo />
        </Link>
        <button
          type="button"
          onClick={() => laci.current?.showModal()}
          aria-label="Buka menu"
          className="inline-flex size-11 items-center justify-center rounded-kontrol text-tinta-kedua transition-colors duration-150 ease-keluar hover:bg-timbul hover:text-tinta"
        >
          <Menu size={20} strokeWidth={1.5} aria-hidden />
        </button>
      </header>
      <dialog
        ref={laci}
        aria-label="Menu admin"
        onClick={(e) => {
          if (e.target === laci.current) tutup();
        }}
        className="m-0 h-dvh max-h-none w-72 max-w-[85vw] border-r border-garis bg-latar p-0 lg:hidden"
      >
        <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
          <div className="flex items-center justify-between">
            <Logo />
            <button
              type="button"
              onClick={tutup}
              aria-label="Tutup menu"
              className="inline-flex size-11 items-center justify-center rounded-kontrol text-tinta-kedua transition-colors duration-150 ease-keluar hover:bg-timbul hover:text-tinta"
            >
              <X size={20} strokeWidth={1.5} aria-hidden />
            </button>
          </div>
          <DaftarMenu jalur={jalur} onPilih={tutup} />
          <div className="mt-auto border-t border-garis pt-4">{akun}</div>
        </div>
      </dialog>

      {/* Layar lebar: bilah sisi tetap */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 overflow-y-auto border-r border-garis px-3 py-5 lg:flex">
        <Link href="/admin" className="self-start rounded-kontrol px-3">
          <Logo />
        </Link>
        <DaftarMenu jalur={jalur} />
        <div className="mt-auto border-t border-garis pt-4">{akun}</div>
      </aside>
    </>
  );
}
