"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Catatan } from "@/komponen/ui/status";
import { kelasTombol, Tombol } from "@/komponen/ui/tombol";

/** Keadaan gagal untuk layar kerja staf. */
export function GalatStaf({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <h1 className="text-judul font-medium">Halaman ini gagal dimuat</h1>
      <Catatan jenis="bahaya" peran="alert">
        Data tidak bisa diambil dari server. Yang sudah tersimpan tidak hilang; coba muat ulang.
        {error.digest && <span className="mt-1 block font-mono text-xs">Kode galat: {error.digest}</span>}
      </Catatan>
      <div>
        <Tombol onClick={() => retry()}>Coba lagi</Tombol>
      </div>
    </div>
  );
}

export function TidakDitemukanStaf({ beranda, label }: { beranda: string; label: string }) {
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <p className="font-mono text-sm text-tinta-redup">404</p>
      <h1 className="text-judul font-medium">Data tidak ditemukan</h1>
      <p className="text-tinta-kedua">Mungkin alamatnya salah ketik, atau data ini bukan untuk akun Anda.</p>
      <div>
        <Link href={beranda} className={kelasTombol("kedua")}>
          {label}
        </Link>
      </div>
    </div>
  );
}
