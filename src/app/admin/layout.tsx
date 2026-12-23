import type { Metadata } from "next";
import { Suspense } from "react";
import { Navigasi } from "@/komponen/admin/navigasi";
import { TombolKeluar } from "@/komponen/admin/tombol-keluar";
import { PenyediaPemberitahuan } from "@/komponen/ui/pemberitahuan";
import { LABEL_PERAN } from "@/server/izin";
import { ambilAktor } from "@/server/sesi";

export const metadata: Metadata = { title: { default: "Panel admin", template: "%s · Panel admin" } };

async function Akun() {
  const aktor = await ambilAktor();
  if (!aktor) return null;
  return (
    <div className="flex items-center justify-between gap-2 px-3">
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium text-tinta">{aktor.nama}</span>
        <span className="truncate text-xs text-tinta-redup">{LABEL_PERAN[aktor.peran]}</span>
      </div>
      <TombolKeluar ringkas />
    </div>
  );
}

function KerangkaAkun() {
  return (
    <div aria-hidden className="flex flex-col gap-2 px-3">
      <span className="block h-3 w-28 rounded bg-timbul" />
      <span className="block h-3 w-16 rounded bg-timbul" />
    </div>
  );
}

/**
 * Kerangka panel admin. Layout tidak dijalankan ulang saat berpindah halaman,
 * jadi hak akses TIDAK diperiksa di sini: setiap halaman memanggil `wajibHalaman`
 * dan setiap layanan memanggil `wajibIzin`.
 */
export default function TataLetakAdmin({ children }: { children: React.ReactNode }) {
  return (
    <PenyediaPemberitahuan>
      <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15.5rem_minmax(0,1fr)]">
        <Suspense fallback={<div className="hidden border-r border-garis lg:block" />}>
          <Navigasi
            akun={
              <Suspense fallback={<KerangkaAkun />}>
                <Akun />
              </Suspense>
            }
          />
        </Suspense>
        <main id="isi" className="mx-auto flex w-full max-w-360 min-w-0 flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
          {children}
        </main>
      </div>
    </PenyediaPemberitahuan>
  );
}
