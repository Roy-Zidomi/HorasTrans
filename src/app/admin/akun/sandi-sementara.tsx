"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Catatan } from "@/komponen/ui/status";
import { Tombol } from "@/komponen/ui/tombol";

export type SandiSementara = { nama: string; email: string; sandiSementara: string };

const LAMA_TANDA_SALIN_MS = 2400;

/**
 * Kata sandi sementara yang baru dibuat server, ditampilkan sekali kepada admin.
 * Nilainya hanya hidup di state komponen pemanggil: tidak ditulis ke alamat halaman,
 * penyimpanan peramban, atau pemberitahuan. Pemanggil membungkusnya dengan
 * `SegarSaatKembali`, jadi nilainya ikut dibuang begitu halaman ditinggalkan.
 */
export function PanelSandiSementara({
  data,
  lanjutan,
  tingkat = 2,
}: {
  data: SandiSementara;
  /** Apa yang harus dilakukan staf saat masuk, misalnya mengganti kata sandi. */
  lanjutan: string;
  /** Tingkat judul, mengikuti tempat panel ini dipasang. */
  tingkat?: 2 | 4;
}) {
  const Judul = tingkat === 2 ? "h2" : "h4";
  const refJudul = useRef<HTMLHeadingElement>(null);
  const [salin, setSalin] = useState<"belum" | "tersalin" | "gagal">("belum");
  const jeda = useRef<number | undefined>(undefined);

  // Panel muncul menggantikan form atau setelah dialog ditutup. Fokus dipindah ke judulnya
  // supaya pembaca layar tahu kata sandinya sudah ada. Ditunda satu bingkai karena dialog
  // yang baru ditutup mengembalikan fokus ke tombol pembukanya.
  useEffect(() => {
    const bingkai = requestAnimationFrame(() => refJudul.current?.focus());
    return () => {
      cancelAnimationFrame(bingkai);
      window.clearTimeout(jeda.current);
    };
  }, []);

  async function salinSandi() {
    window.clearTimeout(jeda.current);
    try {
      await navigator.clipboard.writeText(data.sandiSementara);
      setSalin("tersalin");
      jeda.current = window.setTimeout(() => setSalin("belum"), LAMA_TANDA_SALIN_MS);
    } catch {
      // Papan klip hanya ada di halaman HTTPS dan bisa ditolak peramban.
      // Kata sandinya tetap bisa dipilih lalu disalin dengan tangan.
      setSalin("gagal");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Judul ref={refJudul} tabIndex={-1} className={tingkat === 2 ? "text-base font-medium text-tinta outline-none" : "text-sm font-medium text-tinta outline-none"}>
          Kata sandi sementara
        </Judul>
        <p className="text-sm text-tinta-kedua">{data.nama} masuk dengan email dan kata sandi ini</p>
      </div>

      <dl className="flex flex-col gap-3 rounded-kontrol border border-garis bg-latar p-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
          <dt className="text-sm text-tinta-kedua sm:w-24 sm:shrink-0">Email</dt>
          <dd className="min-w-0 font-mono text-sm break-all text-tinta select-all">{data.email}</dd>
        </div>
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
          <dt className="text-sm text-tinta-kedua sm:w-24 sm:shrink-0">Kata sandi</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            <span data-uji="sandi-sementara" className="font-mono text-base text-tinta select-all">{data.sandiSementara}</span>
            <Tombol
              varian="kedua"
              ukuran="kecil"
              ikon={salin === "tersalin" ? <Check size={16} strokeWidth={1.75} aria-hidden /> : <Copy size={16} strokeWidth={1.75} aria-hidden />}
              onClick={salinSandi}
            >
              {salin === "tersalin" ? "Tersalin" : "Salin"}
              <span className="sr-only"> kata sandi</span>
            </Tombol>
          </dd>
        </div>
      </dl>
      <span role="status" className="sr-only">
        {salin === "tersalin" ? "Kata sandi tersalin" : ""}
      </span>

      {salin === "gagal" && (
        <Catatan jenis="bahaya" peran="alert">
          Peramban ini tidak mengizinkan penyalinan otomatis. Pilih kata sandi di atas, lalu salin sendiri.
        </Catatan>
      )}
      <Catatan jenis="waspada" judul="Kata sandi ini hanya ditampilkan sekali">
        Berikan ke staf lewat jalur yang aman. {lanjutan}
      </Catatan>
    </div>
  );
}
