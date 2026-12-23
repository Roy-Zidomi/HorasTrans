import { ArrowLeft, LoaderCircle, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { gabung } from "@/lib/kelas";

/** Kepala halaman: judul menamai konteks, keterangan satu kalimat, satu aksi utama di kanan. */
export function KepalaHalaman({
  judul,
  keterangan,
  aksi,
  kembali,
}: {
  judul: string;
  keterangan?: ReactNode;
  aksi?: ReactNode;
  kembali?: { href: string; label: string };
}) {
  return (
    <header className="flex flex-col gap-4">
      {kembali && (
        <Link
          href={kembali.href}
          className="inline-flex h-8 items-center gap-1.5 self-start rounded-kontrol pr-2 text-sm text-tinta-kedua transition-colors duration-150 ease-keluar hover:text-tinta"
        >
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
          {kembali.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 max-w-2xl flex-col gap-1">
          <h1 className="text-judul font-medium text-tinta">{judul}</h1>
          {keterangan && <p className="text-tinta-kedua">{keterangan}</p>}
        </div>
        {aksi && <div className="flex flex-wrap items-center gap-2">{aksi}</div>}
      </div>
    </header>
  );
}

export function Kartu({ className, children, ...lain }: ComponentProps<"section">) {
  return (
    <section className={gabung("rounded-kartu border border-garis bg-permukaan", className)} {...lain}>
      {children}
    </section>
  );
}

/** Bagian form berjudul di dalam kartu. */
export function Bagian({
  judul,
  keterangan,
  children,
  className,
}: {
  judul: string;
  keterangan?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Kartu className={gabung("flex flex-col gap-5 p-5 md:p-6", className)}>
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-medium text-tinta">{judul}</h2>
        {keterangan && <p className="text-sm text-tinta-kedua">{keterangan}</p>}
      </div>
      {children}
    </Kartu>
  );
}

/** Keadaan kosong: belum ada data, atau tidak ada yang cocok dengan saringan. */
export function Kosong({
  ikon: Ikon,
  judul,
  keterangan,
  aksi,
}: {
  ikon: LucideIcon;
  judul: string;
  keterangan?: ReactNode;
  aksi?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-kartu border border-dashed border-garis-kuat px-6 py-12 text-center">
      <Ikon size={24} strokeWidth={1.5} className="text-tinta-redup" aria-hidden />
      <div className="flex max-w-sm flex-col gap-1">
        <p className="font-medium text-tinta">{judul}</p>
        {keterangan && <p className="text-sm text-tinta-kedua">{keterangan}</p>}
      </div>
      {aksi && <div className="mt-1 flex flex-wrap justify-center gap-2">{aksi}</div>}
    </div>
  );
}

/** Penanda memuat yang diumumkan ke pembaca layar. */
export function Memuat({ label = "Memuat data" }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-sm text-tinta-kedua">
      <LoaderCircle size={16} strokeWidth={1.75} className="animate-putar" aria-hidden />
      {label}
    </span>
  );
}

function Balok({ className }: { className?: string }) {
  return <span aria-hidden className={gabung("block rounded bg-timbul", className)} />;
}

/** Kerangka daftar saat data dimuat: bentuknya mengikuti tabel yang akan muncul. */
export function KerangkaDaftar({ baris = 6 }: { baris?: number }) {
  return (
    <div className="flex flex-col gap-3">
      <Memuat />
      <div className="overflow-hidden rounded-kartu border border-garis bg-permukaan" aria-hidden>
        <div className="h-10 border-b border-garis bg-timbul/60" />
        {Array.from({ length: baris }, (_, i) => (
          <div key={i} className="flex h-14 items-center gap-6 border-b border-garis px-4 last:border-b-0">
            <Balok className="h-3 w-40" />
            <Balok className="hidden h-3 w-24 md:block" />
            <Balok className="ml-auto h-3 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function KerangkaForm({ isian = 4 }: { isian?: number }) {
  return (
    <div className="flex flex-col gap-3">
      <Memuat label="Memuat formulir" />
      <div className="flex flex-col gap-5 rounded-kartu border border-garis bg-permukaan p-5 md:p-6" aria-hidden>
        {Array.from({ length: isian }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <Balok className="h-3 w-28" />
            <Balok className="h-10 w-full max-w-md" />
          </div>
        ))}
      </div>
    </div>
  );
}
