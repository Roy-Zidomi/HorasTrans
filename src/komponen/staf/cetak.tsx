"use client";

import { Printer } from "lucide-react";
import { Tombol, type VarianTombol } from "@/komponen/ui/tombol";

/** Membuka dialog cetak peramban. Bagian yang tidak perlu dicetak diberi kelas `print:hidden`. */
export function TombolCetak({ label = "Cetak", varian = "utama" }: { label?: string; varian?: VarianTombol }) {
  return (
    <Tombol varian={varian} onClick={() => window.print()} ikon={<Printer size={16} strokeWidth={1.75} aria-hidden />}>
      {label}
    </Tombol>
  );
}
