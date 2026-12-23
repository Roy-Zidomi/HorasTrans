"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { aksiSimulasi } from "@/app/(penumpang)/tiruan/aksi";
import { Catatan } from "@/komponen/ui/status";
import { Tombol } from "@/komponen/ui/tombol";

type Tindakan = "bayar" | "bayar_terlambat" | "gagal" | "notifikasi_ganda";

const TOMBOL: { tindakan: Tindakan; label: string; keterangan: string }[] = [
  { tindakan: "bayar", label: "Bayar sekarang", keterangan: "Dana diterima dan satu notifikasi dikirim ke webhook" },
  { tindakan: "bayar_terlambat", label: "Bayar walau batas waktu lewat", keterangan: "Meniru dana yang masuk setelah kunci kursi habis" },
  { tindakan: "gagal", label: "Gagalkan pembayaran", keterangan: "Pembayaran ditolak gateway" },
  { tindakan: "notifikasi_ganda", label: "Kirim notifikasi dua kali", keterangan: "Notifikasi untuk keadaan sekarang dikirim ulang; tiket tidak boleh menjadi dua" },
];

/** Tombol-tombol simulator gateway tiruan. Hasilnya berupa kode jawaban HTTP webhook aplikasi. */
export function Simulator({ referensi, bisaBayar }: { referensi: string; bisaBayar: boolean }) {
  const router = useRouter();
  const [sedang, setSedang] = useState<Tindakan | null>(null);
  const [hasil, setHasil] = useState<{ baik: boolean; teks: string } | null>(null);
  const [tunda, mulai] = useTransition();

  function jalankan(tindakan: Tindakan) {
    setSedang(tindakan);
    mulai(async () => {
      const jawab = await aksiSimulasi(referensi, { tindakan }).catch(() => null);
      if (!jawab) setHasil({ baik: false, teks: "Tidak tersambung ke server." });
      else if (!jawab.ok) setHasil({ baik: false, teks: jawab.pesan });
      else {
        const kode = jawab.data.notifikasi.map((k) => (k === 0 ? "tidak tersambung" : `HTTP ${k}`)).join(", ");
        setHasil({ baik: jawab.data.notifikasi.every((k) => k === 200), teks: `Status di gateway: ${jawab.data.status}. Jawaban webhook: ${kode}.` });
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3">
        {TOMBOL.map((t) => (
          <li key={t.tindakan} className="flex flex-col gap-1">
            <Tombol
              varian={t.tindakan === "bayar" ? "utama" : "kedua"}
              tunda={tunda && sedang === t.tindakan}
              disabled={tunda || (t.tindakan === "bayar" && !bisaBayar)}
              onClick={() => jalankan(t.tindakan)}
              className="sm:self-start"
            >
              {t.label}
            </Tombol>
            <span className="text-sm text-tinta-kedua">{t.keterangan}</span>
          </li>
        ))}
      </ul>
      {hasil && (
        <Catatan jenis={hasil.baik ? "baik" : "waspada"} peran="status">
          {hasil.teks}
        </Catatan>
      )}
    </div>
  );
}
