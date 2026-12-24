import type { ReactNode } from "react";
import { Catatan } from "@/komponen/ui/status";

/**
 * Kerangka dokumen kebijakan (kebijakan privasi, syarat layanan). Selama masih draf, tiap halaman
 * membawa catatan bahwa isinya belum berlaku, dan bagian yang menunggu isian PO ditandai jelas
 * supaya tidak terbaca sebagai ketentuan yang sudah diputuskan.
 */

/** Versi draf: diganti tanggal berlaku setelah PO dan penasihat hukumnya menyetujui isi dokumen. */
export const VERSI_DRAF = "24 Desember 2026";

/** Bagian yang hanya bisa diisi PO. Tampil sebagai teks bertanda, bukan warna saja. */
export function IsianPo({ children }: { children: ReactNode }) {
  return (
    <mark data-uji="isian-po" className="rounded border border-dashed border-waspada/50 bg-waspada-lembut px-1 py-0.5 text-waspada">
      [diisi PO: {children}]
    </mark>
  );
}

export function Dokumen({ judul, pengantar, children }: { judul: string; pengantar: ReactNode; children: ReactNode }) {
  return (
    <article className="mx-auto flex w-full max-w-2xl animate-masuk flex-col gap-8">
      <header className="flex flex-col gap-3">
        <p className="text-sm text-tinta-kedua">Draf {VERSI_DRAF}</p>
        <h1 className="text-judul font-medium text-tinta">{judul}</h1>
        <p className="text-tinta-kedua">{pengantar}</p>
      </header>
      <Catatan jenis="waspada" judul="Draf untuk ditinjau, belum berlaku">
        Dokumen ini disiapkan untuk diperiksa pengelola dan penasihat hukumnya. Bagian bertanda kurung siku menunggu isian dari pengelola. Isinya bisa berubah sebelum penjualan tiket dibuka.
      </Catatan>
      <div className="flex flex-col gap-8">{children}</div>
    </article>
  );
}

export function Pasal({ nomor, judul, children }: { nomor: number; judul: string; children: ReactNode }) {
  const id = `pasal-${nomor}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t border-garis pt-6">
      <h2 id={id} className="flex items-baseline gap-3 text-lg font-medium text-tinta">
        <span aria-hidden className="font-mono text-sm font-normal text-tinta-redup">
          {String(nomor).padStart(2, "0")}
        </span>
        {judul}
      </h2>
      <div className="flex flex-col gap-3 text-tinta-lunak [&_a]:font-medium [&_a]:text-tinta [&_a]:underline [&_a]:underline-offset-4 [&_li]:pl-1 [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1.5 [&_ul]:pl-5">{children}</div>
    </section>
  );
}
