"use client";

import { useEffect } from "react";
import { Tombol } from "@/komponen/ui/tombol";

export default function Galat({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main id="isi" className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center gap-4 px-5">
      <h1 className="text-judul font-medium">Terjadi gangguan</h1>
      <p className="text-tinta-kedua">Halaman tidak bisa ditampilkan saat ini. Coba muat ulang.</p>
      <div>
        <Tombol onClick={() => retry()}>Coba lagi</Tombol>
      </div>
    </main>
  );
}
