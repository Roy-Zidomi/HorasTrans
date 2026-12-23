"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { aksiKeluarPenumpang } from "@/app/(penumpang)/masuk/aksi";
import { alamatMasuk } from "@/lib/alur";

export const KELAS_TAUTAN_KEPALA =
  "inline-flex h-10 items-center gap-1.5 rounded-kontrol px-2.5 text-sm text-tinta-kedua transition-colors duration-150 ease-keluar hover:bg-timbul hover:text-tinta";

/**
 * Tautan "Masuk" membawa alamat halaman yang sedang dibuka, supaya setelah masuk penumpang
 * kembali ke tempat yang sama dengan pilihan kursinya (P-04).
 */
export function TautanMasuk() {
  const jalur = usePathname();
  const param = useSearchParams();
  const diHalamanAkun = jalur === "/masuk" || jalur === "/daftar";
  const kueri = param.toString();
  const kembali = diHalamanAkun ? (param.get("kembali") ?? "/") : kueri ? `${jalur}?${kueri}` : jalur;
  return (
    <Link href={alamatMasuk(kembali)} className={KELAS_TAUTAN_KEPALA}>
      Masuk
    </Link>
  );
}

/** Keluar memuat halaman penuh, supaya data akun tidak tertinggal di memori peramban. */
export function TombolKeluarPenumpang() {
  const [tunda, mulai] = useTransition();
  return (
    <button
      type="button"
      disabled={tunda}
      aria-busy={tunda || undefined}
      className={`${KELAS_TAUTAN_KEPALA} disabled:opacity-55`}
      onClick={() =>
        mulai(async () => {
          await aksiKeluarPenumpang();
          // Sengaja muat halaman penuh: halaman yang masih tersimpan di memori peramban ikut dibuang.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/");
        })
      }
    >
      <LogOut size={16} strokeWidth={1.75} aria-hidden />
      <span className="max-sm:sr-only">Keluar</span>
    </button>
  );
}
