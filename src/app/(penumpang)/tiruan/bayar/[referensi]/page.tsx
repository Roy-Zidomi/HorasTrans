import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Simulator } from "@/komponen/penumpang/simulator";
import { Catatan } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { formatRupiah } from "@/lib/uang";
import { formatTanggalJam } from "@/lib/waktu";
import { transaksiSimulasi } from "@/server/layanan/tiruan";
import { ambilPemesan } from "@/server/pemesan";

export const metadata: Metadata = { title: "Simulator pembayaran", robots: { index: false, follow: false } };

const LABEL_STATUS: Record<string, string> = { menunggu: "Menunggu pembayaran", lunas: "Lunas", gagal: "Gagal", kedaluwarsa: "Kedaluwarsa", dibatalkan: "Ditutup", dikembalikan: "Dikembalikan" };

async function Isi({ params }: PageProps<"/tiruan/bayar/[referensi]">) {
  const { referensi } = await params;
  await connection();
  const t = await transaksiSimulasi(await ambilPemesan(), referensi);
  // Dengan gateway sungguhan halaman ini tidak ada; begitu juga bagi yang bukan pemegang akses pesanannya.
  if (!t) notFound();
  const lewat = t.lewatWaktu;

  return (
    <>
      <dl className="flex flex-col divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4 md:px-5">
        {(
          [
            ["Referensi", <span key="r" className="font-mono">{t.referensi}</span>],
            ["Nilai", <span key="n" className="font-mono">{formatRupiah(t.nilai)}</span>],
            ["Metode", t.metode],
            ["Status di gateway", LABEL_STATUS[t.status] ?? t.status],
            ["Batas bayar", `${formatTanggalJam(t.kedaluwarsaPada)}${lewat ? " (sudah lewat)" : ""}`],
          ] as const
        ).map(([label, nilai]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 py-2">
            <dt className="shrink-0 text-sm text-tinta-kedua">{label}</dt>
            <dd className="min-w-0 text-right text-tinta">{nilai}</dd>
          </div>
        ))}
      </dl>
      <Simulator referensi={t.referensi} bisaBayar={t.status === "menunggu" && !lewat} />
      {t.kodePesanan && (
        <TautanTombol varian="kedua" href={`/pesanan/${t.kodePesanan}`} className="self-start">
          Kembali ke halaman pesanan
        </TautanTombol>
      )}
    </>
  );
}

export default function HalamanSimulator(props: PageProps<"/tiruan/bayar/[referensi]">) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-judul font-medium text-tinta">Simulator pembayaran</h1>
        <p className="text-tinta-kedua">Halaman ini berperan sebagai gateway pembayaran selama pengembangan. Tidak ada uang sungguhan yang berpindah.</p>
      </header>
      <Catatan jenis="info">
        Simulator hanya mengubah catatan di gateway tiruan lalu mengirim notifikasi bertanda tangan ke webhook aplikasi. Tiket terbit dari webhook itu, bukan dari halaman ini.
      </Catatan>
      <Suspense fallback={<Memuat label="Memuat transaksi" />}>
        <Isi {...props} />
      </Suspense>
    </div>
  );
}
