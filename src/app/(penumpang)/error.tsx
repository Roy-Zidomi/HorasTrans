"use client";

import { useEffect } from "react";
import { Tombol } from "@/komponen/ui/tombol";

/** Keadaan gagal untuk semua halaman penumpang: kepala halaman tetap ada, isi diganti pesan ini. */
export default function GalatPenumpang({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 py-12">
      <h1 className="text-judul font-medium">Halaman tidak bisa dimuat</h1>
      <p className="text-tinta-kedua">Ada gangguan saat mengambil data. Pesanan yang sudah dibuat tidak terpengaruh. Coba muat lagi.</p>
      <div>
        <Tombol onClick={() => retry()}>Coba lagi</Tombol>
      </div>
    </div>
  );
}
