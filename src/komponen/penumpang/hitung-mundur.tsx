"use client";

import { useEffect, useRef, useState } from "react";

function tulis(sisaMs: number): string {
  const detik = Math.max(0, Math.ceil(sisaMs / 1000));
  return `${String(Math.floor(detik / 60)).padStart(2, "0")}.${String(detik % 60).padStart(2, "0")}`;
}

/**
 * Sisa waktu sampai batas bayar. Angkanya hanya penunjuk: yang menentukan habis atau belum
 * adalah jam server. Saat habis, `onHabis` dipanggil sekali supaya halaman mengambil keadaan terbaru.
 * Pembaca layar diberi kabar pada sisa 5 menit dan 1 menit, bukan tiap detik.
 */
export function HitungMundur({ sampai, onHabis, className }: { sampai: Date; onHabis?: () => void; className?: string }) {
  const batas = sampai.getTime();
  const [sisa, setSisa] = useState<number | null>(null);
  const [kabar, setKabar] = useState("");
  const sudahHabis = useRef(false);
  const refHabis = useRef(onHabis);

  useEffect(() => {
    refHabis.current = onHabis;
  }, [onHabis]);

  useEffect(() => {
    let lalu = Number.POSITIVE_INFINITY;
    const detak = () => {
      const kini = batas - Date.now();
      setSisa(kini);
      for (const menit of [5, 1]) {
        if (lalu > menit * 60_000 && kini <= menit * 60_000 && kini > 0) setKabar(`Sisa waktu bayar ${menit} menit.`);
      }
      lalu = kini;
      if (kini <= 0 && !sudahHabis.current) {
        sudahHabis.current = true;
        setKabar("Batas bayar sudah lewat.");
        refHabis.current?.();
      }
    };
    detak();
    const id = window.setInterval(detak, 1000);
    return () => window.clearInterval(id);
  }, [batas]);

  return (
    <>
      <span role="timer" aria-live="off" className={className}>
        {sisa === null ? "--.--" : tulis(sisa)}
      </span>
      <span aria-live="polite" className="sr-only">
        {kabar}
      </span>
    </>
  );
}
