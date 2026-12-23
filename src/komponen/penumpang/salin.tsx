"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { kelasTombol } from "@/komponen/ui/tombol";

/** Tombol salin ke papan klip dengan kabar "Tersalin" yang juga terbaca pembaca layar. */
export function Salin({ teks, label }: { teks: string; label: string }) {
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
    </button>
  );
}
