"use client";

import { useEffect } from "react";
import { Catatan } from "@/komponen/ui/status";
import { Tombol } from "@/komponen/ui/tombol";

/** Keadaan gagal untuk semua halaman panel admin. */
export default function GalatAdmin({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <h1 className="text-judul font-medium">Halaman ini gagal dimuat</h1>
      <Catatan jenis="bahaya" peran="alert">
        Data tidak bisa diambil dari server. Perubahan yang belum tersimpan tidak hilang dari basis data; coba muat ulang.
        {error.digest && <span className="mt-1 block font-mono text-xs">Kode galat: {error.digest}</span>}
      </Catatan>
      <div>
        <Tombol onClick={() => retry()}>Coba lagi</Tombol>
      </div>
    </div>
  );
}
