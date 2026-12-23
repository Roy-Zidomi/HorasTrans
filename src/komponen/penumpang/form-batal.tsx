"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { aksiBatalkan } from "@/app/(penumpang)/aksi";
import { KotakCentang } from "@/komponen/ui/isian";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Catatan } from "@/komponen/ui/status";
import { TautanTombol, Tombol } from "@/komponen/ui/tombol";
import { formatRupiah } from "@/lib/uang";

/**
 * P-09: persetujuan pembatalan. Nilai refund yang tampil di halaman ikut dikirim; bila server
 * menghitung nilai lain (misalnya batas 48 jam terlewati selagi halaman terbuka), pembatalan
 * ditolak dan halaman memuat nilai yang baru untuk disetujui ulang.
 */
export function FormBatal({ kode, sudahDibayar, nilai }: { kode: string; sudahDibayar: boolean; nilai: number }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [setuju, setSetuju] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tunda, mulai] = useTransition();

  function batalkan() {
    mulai(async () => {
      const hasil = await aksiBatalkan(kode, { nilaiDisetujui: nilai }).catch(() => null);
      if (!hasil) return setPesan("Tidak tersambung ke server. Periksa koneksi lalu coba lagi. Pesanan belum dibatalkan.");
      if (!hasil.ok) {
        setPesan(hasil.pesan);
        setSetuju(false);
        // Nilai refund atau status pesanan berubah: tampilkan keadaan terbaru sebelum disetujui lagi.
        router.refresh();
        return;
      }
      tampil(hasil.data.nilaiRefund > 0 ? `Pesanan dibatalkan. Refund ${formatRupiah(hasil.data.nilaiRefund)} tercatat` : "Pesanan dibatalkan");
      router.replace(`/pesanan/${kode}`);
    });
  }

  const label = !sudahDibayar ? "Batalkan pesanan" : nilai > 0 ? `Batalkan dan terima ${formatRupiah(nilai)}` : "Batalkan tanpa refund";
  return (
    <div className="flex flex-col gap-4">
      {pesan && (
        <Catatan jenis="bahaya" peran="alert">
          {pesan}
        </Catatan>
      )}
      {sudahDibayar && (
        <KotakCentang
          label={nilai > 0 ? `Saya setuju pesanan dibatalkan dengan refund ${formatRupiah(nilai)}` : "Saya setuju pesanan dibatalkan tanpa pengembalian dana"}
          petunjuk="Pembatalan tidak bisa diurungkan. Tiket dan kode QR langsung tidak berlaku."
          checked={setuju}
          onChange={(e) => setSetuju(e.target.checked)}
          disabled={tunda}
        />
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Tombol varian="bahaya" tunda={tunda} disabled={sudahDibayar && !setuju} onClick={batalkan}>
          {label}
        </Tombol>
        <TautanTombol varian="kedua" href={`/pesanan/${kode}`}>
          Tidak jadi
        </TautanTombol>
      </div>
    </div>
  );
}
