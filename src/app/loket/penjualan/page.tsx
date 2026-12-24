import { ReceiptText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { PilihTanggal } from "@/komponen/staf/pilih-tanggal";
import { Status, type JenisStatus } from "@/komponen/ui/status";
import { Tabel, Td, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { satu } from "@/lib/daftar";
import { LABEL_STATUS_PESANAN, type StatusPesananTeks } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggal, formatTanggalJam, hariIniWib, tanggalSah } from "@/lib/waktu";
import { daftarPenjualanLoket } from "@/server/layanan/loket";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Penjualan saya" };

const JENIS: Record<StatusPesananTeks, JenisStatus> = { menunggu_bayar: "waspada", terbit: "aktif", kedaluwarsa: "nonaktif", dibatalkan: "batal", refund: "batal" };

async function Isi({ searchParams }: Pick<PageProps<"/loket/penjualan">, "searchParams">) {
  const aktor = await wajibHalaman("loket:jual", "/loket/penjualan");
  const hariIni = hariIniWib();
  const diminta = satu((await searchParams).tanggal);
  const tanggal = tanggalSah(diminta) && diminta <= hariIni ? diminta : hariIni;
  const hasil = await daftarPenjualanLoket(aktor, { tanggal });

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <PilihTanggal tanggal={tanggal} hariIni={hariIni} label="Tanggal penjualan" />
        <dl className="flex gap-8">
          <div className="flex flex-col gap-0.5">
            <dt className="text-sm text-tinta-kedua">Tiket terjual</dt>
            <dd className="font-mono text-angka font-medium text-tinta">{hasil.jumlahTiket}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-sm text-tinta-kedua">Tunai untuk disetor</dt>
            <dd data-uji="tunai-loket" className="font-mono text-angka font-medium text-tinta">
              {formatRupiah(hasil.tunai)}
            </dd>
          </div>
        </dl>
      </div>

      {hasil.baris.length === 0 ? (
        <Kosong
          ikon={ReceiptText}
          judul={tanggal === hariIni ? "Belum ada penjualan hari ini" : `Tidak ada penjualan pada ${formatTanggal(tanggal)}`}
          keterangan={hasil.semuaPetugas ? "Penjualan semua petugas loket tampil di sini." : "Hanya penjualan yang Anda catat yang tampil di sini."}
          aksi={
            <TautanTombol varian="kedua" href="/loket">
              Jual tiket
            </TautanTombol>
          }
        />
      ) : (
        <Tabel keterangan={`Penjualan loket ${formatTanggal(tanggal)}`}>
          <Thead>
            <tr>
              <Th>Kode dan pembeli</Th>
              <Th className="hidden md:table-cell">Perjalanan</Th>
              <Th className="hidden sm:table-cell">Kursi</Th>
              <Th className="text-right">Total</Th>
              <Th className="hidden sm:table-cell">Status</Th>
            </tr>
          </Thead>
          <tbody>
            {hasil.baris.map((b) => (
              <Tr key={b.kode} data-uji="baris-penjualan">
                <Td>
                  <Link href={`/loket/pesanan/${b.kode}`} className="font-mono font-medium tracking-wide underline-offset-4 hover:underline">
                    {b.kode}
                  </Link>
                  <span className="block text-tinta-kedua">{b.namaPemesan}</span>
                  <span className="block text-xs text-tinta-redup">
                    Dijual {formatJam(b.dibuatPada)}
                    {hasil.semuaPetugas ? ` · ${b.petugas}` : ""}
                  </span>
                  <span className="mt-1 flex flex-col gap-0.5 text-xs text-tinta-kedua md:hidden">
                    <span>
                      {b.kotaNaik} ke {b.kotaTurun}, {formatTanggalJam(b.berangkatPada)}
                    </span>
                    <span className="sm:hidden">
                      Kursi <span className="font-mono">{b.kursi.join(", ")}</span> · {LABEL_STATUS_PESANAN[b.status]}
                    </span>
                  </span>
                </Td>
                <Td className="hidden md:table-cell">
                  <PasanganKota asal={b.kotaNaik} tujuan={b.kotaTurun} />
                  <span className="block text-xs text-tinta-kedua">{formatTanggalJam(b.berangkatPada)}</span>
                </Td>
                <Td className="hidden font-mono sm:table-cell">{b.kursi.join(", ")}</Td>
                <Td className="text-right font-mono">{formatRupiah(b.total)}</Td>
                <Td className="hidden sm:table-cell">
                  <Status jenis={JENIS[b.status]}>{LABEL_STATUS_PESANAN[b.status]}</Status>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Tabel>
      )}
    </>
  );
}

export default function HalamanPenjualanLoket({ searchParams }: PageProps<"/loket/penjualan">) {
  return (
    <>
      <KepalaHalaman judul="Penjualan saya" keterangan="Uang tunai dari penjualan satu hari disetor ke bagian keuangan." />
      <Suspense fallback={<KerangkaDaftar baris={5} />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </>
  );
}
