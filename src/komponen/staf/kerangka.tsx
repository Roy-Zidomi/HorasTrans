import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { TombolKeluar } from "@/komponen/admin/tombol-keluar";
import { Logo } from "@/komponen/merek/logo";
import { PenyediaPemberitahuan } from "@/komponen/ui/pemberitahuan";
import { LABEL_PERAN } from "@/server/izin";
import { ambilAktor } from "@/server/sesi";
import { MenuStaf, type AreaStaf } from "./menu";

async function Akun() {
  const aktor = await ambilAktor();
  if (!aktor) return null;
  return (
    <div className="flex min-w-0 items-center gap-1">
      {aktor.peran === "admin" && (
        <Link href="/admin" className="mr-1 inline-flex h-9 items-center rounded-kontrol px-3 text-sm text-tinta-kedua transition-colors duration-150 ease-keluar hover:bg-timbul hover:text-tinta">
          Panel admin
        </Link>
      )}
      <div className="flex min-w-0 flex-col items-end">
        <span className="max-w-40 truncate text-sm font-medium text-tinta">{aktor.nama}</span>
        <span className="max-w-40 truncate text-xs text-tinta-redup">{LABEL_PERAN[aktor.peran]}</span>
      </div>
      <TombolKeluar ringkas />
    </div>
  );
}

/**
 * Kerangka layar kerja loket, kru, dan keuangan: bilah atas tipis dan tab, lalu isi.
 * Seperti layout admin, hak akses TIDAK diperiksa di sini; setiap halaman memanggil
 * `wajibHalaman` dan setiap layanan memanggil `wajibIzin`.
 */
export function KerangkaStaf({ area, beranda, children }: { area: AreaStaf; beranda: string; children: ReactNode }) {
  return (
    <PenyediaPemberitahuan>
      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-30 border-b border-garis bg-latar/95 backdrop-blur-sm print:hidden">
          <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4 md:px-6">
            <Link href={beranda} className="rounded-kontrol">
              <Logo />
            </Link>
            <Suspense fallback={<span aria-hidden className="block h-3 w-28 rounded bg-timbul" />}>
              <Akun />
            </Suspense>
          </div>
          <Suspense fallback={null}>
            <MenuStaf area={area} />
          </Suspense>
        </header>
        <main id="isi" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 md:px-6 md:py-8 print:max-w-none print:p-0">
          {children}
        </main>
      </div>
    </PenyediaPemberitahuan>
  );
}
