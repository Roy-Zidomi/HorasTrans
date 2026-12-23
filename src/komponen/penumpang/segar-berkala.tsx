"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Mengambil ulang data halaman dari server beberapa kali, misalnya selagi e-tiket masih dalam
 * antrean kirim. Berhenti sendiri setelah `maks` kali atau saat tab disembunyikan.
 */
export function SegarBerkala({ tiapDetik = 4, maks = 8 }: { tiapDetik?: number; maks?: number }) {
  const router = useRouter();
  useEffect(() => {
    let hitung = 0;
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      hitung += 1;
      router.refresh();
      if (hitung >= maks) window.clearInterval(id);
    }, tiapDetik * 1000);
    return () => window.clearInterval(id);
  }, [router, tiapDetik, maks]);
  return null;
}
