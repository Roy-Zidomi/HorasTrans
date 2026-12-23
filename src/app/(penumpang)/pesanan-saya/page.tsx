import { ChevronRight, Ticket } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { Status, type JenisStatus } from "@/komponen/ui/status";
import { Kosong, Memuat } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { alamatMasuk } from "@/lib/alur";
import { LABEL_STATUS_PESANAN, type StatusPesananTeks } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatHariTanggal, formatJam, tanggalWib } from "@/lib/waktu";
import { akunPenumpang } from "@/server/layanan/akses";
import { daftarPesananSaya, type BarisPesananSaya } from "@/server/layanan/pesanan";
import { ambilPemesan } from "@/server/pemesan";

export const metadata: Metadata = { title: "Pesanan saya", robots: { index: false, follow: false } };

const JENIS: Record<StatusPesananTeks, JenisStatus> = { menunggu_bayar: "waspada", terbit: "aktif", kedaluwarsa: "nonaktif", dibatalkan: "batal", refund: "batal" };

function Baris({ p }: { p: BarisPesananSaya }) {
  // Pesanan yang batas bayarnya lewat ditampilkan kedaluwarsa walaupun worker belum sempat mengubah statusnya.
  const status: StatusPesananTeks = p.lewatBatas ? "kedaluwarsa" : p.status;
  return (
    <li>
      <Link
        href={`/pesanan/${p.kode}`}
        className="group flex items-center gap-3 rounded-kartu border border-garis bg-permukaan p-4 transition-colors duration-150 ease-keluar hover:border-garis-kuat hover:bg-timbul md:p-5"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-medium text-tinta">
            <PasanganKota asal={p.kotaNaik} tujuan={p.kotaTurun} />
          </span>
          <span className="text-sm text-tinta-kedua">
            {formatHariTanggal(tanggalWib(p.berangkatPada))} · <span className="font-mono text-tinta">{formatJam(p.berangkatPada)}</span> WIB · {p.jumlahKursi} kursi
          </span>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <Status jenis={JENIS[status]}>{LABEL_STATUS_PESANAN[status]}</Status>
            <span className="font-mono text-tinta-kedua">{p.kode}</span>
            <span className="font-mono text-tinta-kedua">{formatRupiah(p.total)}</span>
          </span>
        </span>
        <ChevronRight size={18} strokeWidth={1.75} aria-hidden className="shrink-0 text-tinta-redup transition-transform duration-150 ease-keluar group-hover:translate-x-0.5" />
      </Link>
    </li>
  );
}

async function Isi() {
  const pemesan = await ambilPemesan();
  if (!akunPenumpang(pemesan)) redirect(alamatMasuk("/pesanan-saya"));
  const daftar = await daftarPesananSaya(pemesan);
  if (daftar.length === 0) {
    return (
      <Kosong
        ikon={Ticket}
        judul="Belum ada pesanan"
        keterangan="Pesanan yang Anda buat selagi masuk akun akan muncul di sini."
        aksi={
          <TautanTombol href="/" ukuran="kecil">
            Cari perjalanan
          </TautanTombol>
        }
      />
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {daftar.map((p) => (
        <Baris key={p.kode} p={p} />
      ))}
    </ul>
  );
}

export default function HalamanPesananSaya() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-judul font-medium text-tinta">Pesanan saya</h1>
        <p className="text-tinta-kedua">
          Pesanan yang dibuat tanpa masuk akun dibuka lewat{" "}
          <Link href="/cek-pesanan" className="font-medium text-tinta underline underline-offset-4">
            Cek pesanan
          </Link>
        </p>
      </header>
      <Suspense fallback={<Memuat label="Memuat pesanan" />}>
        <Isi />
      </Suspense>
    </div>
  );
}
