"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Isian } from "@/komponen/ui/isian";
import { tambahHari } from "@/lib/waktu";

const PANAH = "inline-flex size-11 shrink-0 items-center justify-center rounded-kontrol border border-garis-kuat bg-permukaan text-tinta-kedua transition-colors duration-150 ease-keluar hover:bg-timbul hover:text-tinta md:size-10";

/**
 * Pemilih tanggal untuk laporan harian. Tanggalnya disimpan di alamat halaman (`?tanggal=`),
 * jadi bisa dibagikan dan tombol kembali peramban tetap bekerja.
 */
export function PilihTanggal({ tanggal, hariIni, label = "Tanggal" }: { tanggal: string; hariIni: string; label?: string }) {
  const router = useRouter();
  const jalur = usePathname();
  const param = useSearchParams();
  const [, mulai] = useTransition();

  function alamat(baru: string): string {
    const p = new URLSearchParams(param.toString());
    if (baru === hariIni) p.delete("tanggal");
    else p.set("tanggal", baru);
    p.delete("hal");
    const kueri = p.toString();
    return kueri ? `${jalur}?${kueri}` : jalur;
  }
  const besok = tambahHari(tanggal, 1);

  return (
    <div className="flex items-end gap-2 print:hidden">
      <Link href={alamat(tambahHari(tanggal, -1))} aria-label="Hari sebelumnya" className={PANAH}>
        <ChevronLeft size={18} strokeWidth={1.75} aria-hidden />
      </Link>
      <Isian
        label={label}
        type="date"
        name="tanggal"
        max={hariIni}
        value={tanggal}
        kelasBungkus="w-44"
        onChange={(e) => {
          const baru = e.target.value;
          if (/^\d{4}-\d{2}-\d{2}$/.test(baru) && baru <= hariIni) mulai(() => router.replace(alamat(baru), { scroll: false }));
        }}
      />
      {besok <= hariIni ? (
        <Link href={alamat(besok)} aria-label="Hari berikutnya" className={PANAH}>
          <ChevronRight size={18} strokeWidth={1.75} aria-hidden />
        </Link>
      ) : (
        <span aria-hidden className="size-11 shrink-0 md:size-10" />
      )}
    </div>
  );
}
