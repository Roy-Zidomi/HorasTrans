"use client";

import { Link2Off } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { aksiMatikanTautan } from "@/app/(penumpang)/aksi";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Tombol } from "@/komponen/ui/tombol";

/**
 * Untuk pemesan yang pesannya terlanjur diteruskan ke orang lain: semua tautan tiket yang sudah
 * beredar dimatikan. Diminta menekan dua kali, karena orang yang memang diberi tautan ikut kehilangan akses.
 */
export function MatikanTautan({ kode }: { kode: string }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [yakin, setYakin] = useState(false);
  const [tunda, mulai] = useTransition();

  function matikan() {
    mulai(async () => {
      const hasil = await aksiMatikanTautan(kode).catch(() => null);
      if (!hasil) tampil("Tidak tersambung ke server. Periksa koneksi lalu coba lagi.", "gagal");
      else if (!hasil.ok) tampil(hasil.pesan, "gagal");
      else tampil("Tautan lama sudah dimatikan. Kirim ulang tiket untuk mendapat tautan baru");
      setYakin(false);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2 border-t border-garis pt-4">
      <p className="text-sm text-tinta-kedua">
        Pesan berisi tautan tiket terlanjur diteruskan ke orang lain? Matikan tautan yang sudah beredar. Tiket dan kode QR tetap berlaku.
      </p>
      {yakin ? (
        <div className="flex flex-wrap gap-2">
          <Tombol varian="bahaya" ukuran="kecil" tunda={tunda} onClick={matikan}>
            Ya, matikan tautan lama
          </Tombol>
          <Tombol varian="kedua" ukuran="kecil" disabled={tunda} onClick={() => setYakin(false)}>
            Tidak jadi
          </Tombol>
        </div>
      ) : (
        <Tombol varian="kedua" ukuran="kecil" className="self-start" onClick={() => setYakin(true)} ikon={<Link2Off size={16} strokeWidth={1.75} aria-hidden />}>
          Matikan tautan lama
        </Tombol>
      )}
    </div>
  );
}
