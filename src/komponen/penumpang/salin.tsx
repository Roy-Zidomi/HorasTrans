"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { kelasTombol } from "@/komponen/ui/tombol";

/**
 * Tombol salin ke papan klip dengan kabar "Tersalin" yang juga terbaca pembaca layar.
 * `keterangan` melengkapi label untuk pembaca layar bila ada beberapa tombol "Salin" berdekatan.
 */
export function Salin({ teks, label, keterangan }: { teks: string; label: string; keterangan?: string }) {
  const [tersalin, setTersalin] = useState(false);
  return (
    <button
      type="button"
      className={kelasTombol("halus", "kecil", "-my-1")}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(teks);
          setTersalin(true);
          window.setTimeout(() => setTersalin(false), 2500);
        } catch {
          // Papan klip tidak tersedia (misalnya bukan https): teksnya tetap bisa disalin dengan tangan.
        }
      }}
    >
      {tersalin ? <Check size={16} strokeWidth={1.75} aria-hidden className="text-aksen" /> : <Copy size={16} strokeWidth={1.75} aria-hidden />}
      <span aria-live="polite">{tersalin ? "Tersalin" : label}</span>
      {keterangan && <span className="sr-only"> {keterangan}</span>}
    </button>
  );
}
