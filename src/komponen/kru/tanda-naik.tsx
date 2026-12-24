"use client";

import { Check, Undo2, UserX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { aksiTandaiPenumpang } from "@/app/kru/aksi";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { LabelRingkas, Tombol } from "@/komponen/ui/tombol";

type Tanda = "naik" | "tidak_hadir" | "belum";

/**
 * O-04: tanda dengan tangan dari manifes, untuk QR yang tidak bisa dipindai dan penumpang yang
 * tidak hadir. Nama penumpang ikut dibacakan pembaca layar supaya tiap tombol berbeda.
 */
export function TandaNaik({ perjalananId, tiketId, status, nama }: { perjalananId: number; tiketId: string; status: Tanda; nama: string }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [tunda, mulai] = useTransition();

  function tandai(tanda: Tanda) {
    mulai(async () => {
      const hasil = await aksiTandaiPenumpang({ perjalananId, tiketId, tanda }).catch(() => null);
      if (!hasil) return tampil("Tidak tersambung ke server. Coba lagi.", "gagal");
      if (!hasil.ok) return tampil(hasil.pesan, "gagal");
      router.refresh();
    });
  }

  if (status !== "belum") {
    return (
      <Tombol varian="halus" ukuran="baris" tunda={tunda} onClick={() => tandai("belum")} ikon={<Undo2 size={16} strokeWidth={1.5} aria-hidden />}>
        <LabelRingkas>Batalkan tanda</LabelRingkas>
        <span className="sr-only"> {nama}</span>
      </Tombol>
    );
  }
  return (
    <>
      <Tombol varian="kedua" ukuran="baris" tunda={tunda} onClick={() => tandai("naik")} ikon={<Check size={16} strokeWidth={1.75} aria-hidden />}>
        Naik<span className="sr-only">: {nama}</span>
      </Tombol>
      <Tombol varian="halus" ukuran="baris" disabled={tunda} onClick={() => tandai("tidak_hadir")} ikon={<UserX size={16} strokeWidth={1.5} aria-hidden />}>
        <LabelRingkas>Tidak hadir</LabelRingkas>
        <span className="sr-only">: {nama}</span>
      </Tombol>
    </>
  );
}
