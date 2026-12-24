"use client";

import { LogOut } from "lucide-react";
import { useTransition } from "react";
import { aksiKeluar } from "@/app/staf/masuk/aksi";
import { bersihkanSaatKeluar } from "@/komponen/luring/simpanan";
import { Tombol } from "@/komponen/ui/tombol";

/** Keluar memuat halaman penuh, supaya isi form akun ini tidak tertinggal di peramban. */
export function TombolKeluar({ ringkas = false }: { ringkas?: boolean }) {
  const [tunda, mulai] = useTransition();
  return (
    <Tombol
      varian="halus"
      ukuran="kecil"
      tunda={tunda}
      ikon={<LogOut size={16} strokeWidth={1.75} aria-hidden />}
      aria-label={ringkas ? "Keluar" : undefined}
      onClick={() =>
        mulai(async () => {
          // Manifes pindai tanpa sinyal (nama dan kursi penumpang) tidak ditinggalkan di ponsel yang sudah keluar.
          await bersihkanSaatKeluar();
          await aksiKeluar();
          // Sengaja memuat halaman penuh: isi form dan data akun ini tidak boleh tertinggal di memori peramban.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/staf/masuk");
        })
      }
    >
      {ringkas ? <span className="sr-only">Keluar</span> : "Keluar"}
    </Tombol>
  );
}
