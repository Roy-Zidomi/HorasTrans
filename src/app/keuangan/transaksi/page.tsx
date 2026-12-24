import { ArrowLeftRight } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PilihTanggal } from "@/komponen/staf/pilih-tanggal";
import { BilahFilter, KerangkaFilter } from "@/komponen/ui/bilah-filter";
import { Penomoran } from "@/komponen/ui/penomoran";
import { Tabel, Td, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { alamatDengan, nomorHalaman, satu } from "@/lib/daftar";
import { LABEL_METODE, LABEL_STATUS_PESANAN } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggal, hariIniWib, tanggalSah } from "@/lib/waktu";
import { daftarTransaksi, type BarisTransaksi } from "@/server/layanan/keuangan";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Transaksi" };

const LABEL_SUMBER: Record<string, string> = { webhook: "Notifikasi gateway", cek_status: "Cek status ke gateway", loket: "Dicatat petugas loket" };

function sumber(b: BarisTransaksi): string {
  if (b.petugas) return `Dicatat ${b.petugas}`;
  return b.sumberKonfirmasi ? (LABEL_SUMBER[b.sumberKonfirmasi] ?? b.sumberKonfirmasi) : "";
}

async function Daftar({ searchParams }: Pick<PageProps<"/keuangan/transaksi">, "searchParams">) {
  const aktor = await wajibHalaman("keuangan:kelola", "/keuangan/transaksi");
  const sp = await searchParams;
  const hariIni = hariIniWib();
  const diminta = satu(sp.tanggal);
  const tanggal = tanggalSah(diminta) && diminta <= hariIni ? diminta : hariIni;
  const saring = { tanggal: tanggal === hariIni ? "" : tanggal, jalur: satu(sp.jalur) };
  const hasil = await daftarTransaksi(aktor, { tanggal, jalur: saring.jalur, halaman: nomorHalaman(sp.hal) });
  if (hasil.total > 0 && hasil.baris.length === 0) redirect(alamatDengan("/keuangan/transaksi", saring, { hal: hasil.jumlahHalaman }));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <PilihTanggal tanggal={tanggal} hariIni={hariIni} />
        <dl className="flex gap-8">
          <div className="flex flex-col gap-0.5">
            <dt className="text-sm text-tinta-kedua">Transaksi lunas</dt>
            <dd className="font-mono text-angka font-medium text-tinta">{hasil.total}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-sm text-tinta-kedua">Jumlah</dt>
            <dd data-uji="jumlah-transaksi" className="font-mono text-angka font-medium text-tinta">
              {formatRupiah(hasil.jumlahNilai)}
            </dd>
          </div>
        </dl>
      </div>
      {hasil.total === 0 ? (
        <Kosong ikon={ArrowLeftRight} judul={`Tidak ada transaksi lunas pada ${formatTanggal(tanggal)}`} keterangan={saring.jalur ? "Lepas saringan jalur untuk melihat semuanya." : "Transaksi muncul di sini begitu pembayarannya terkonfirmasi."} />
      ) : (
        <>
          <Tabel keterangan={`Transaksi lunas ${formatTanggal(tanggal)}`}>
            <Thead>
              <tr>
                <Th>Jam dan pesanan</Th>
                <Th className="hidden md:table-cell">Cara bayar</Th>
                <Th className="hidden lg:table-cell">Konfirmasi</Th>
                <Th className="text-right">Nilai</Th>
                <Th className="hidden sm:table-cell">Status pesanan</Th>
              </tr>
            </Thead>
            <tbody>
              {hasil.baris.map((b) => (
                <Tr key={b.referensi} data-uji="baris-transaksi">
                  <Td>
                    <span className="font-mono">{formatJam(b.lunasPada)}</span>
                    <span className="ml-3 font-mono font-medium tracking-wide">{b.kode}</span>
                    <span className="mt-0.5 block text-xs break-all text-tinta-redup">{b.referensi}</span>
                    <span className="mt-1 flex flex-col gap-0.5 text-xs text-tinta-kedua md:hidden">
                      <span>
                        {LABEL_METODE[b.metode]} · {sumber(b)}
                      </span>
                      <span className="sm:hidden">{LABEL_STATUS_PESANAN[b.statusPesanan]}</span>
                    </span>
                  </Td>
                  <Td className="hidden md:table-cell">
                    {LABEL_METODE[b.metode]}
                    {b.kanal === "web" && <span className="block font-mono text-xs text-tinta-kedua">{b.penyedia}</span>}
                    <span className="block text-xs text-tinta-kedua lg:hidden">{sumber(b)}</span>
                  </Td>
                  <Td className="hidden text-tinta-kedua lg:table-cell">{sumber(b)}</Td>
                  <Td className="text-right font-mono">{formatRupiah(b.nilai)}</Td>
                  <Td className="hidden text-tinta-kedua sm:table-cell">{LABEL_STATUS_PESANAN[b.statusPesanan]}</Td>
                </Tr>
              ))}
            </tbody>
          </Tabel>
          <Penomoran hasil={hasil} dasar="/keuangan/transaksi" kueri={saring} satuan="transaksi" />
        </>
      )}
    </>
  );
}

export default function HalamanTransaksi({ searchParams }: PageProps<"/keuangan/transaksi">) {
  return (
    <>
      <KepalaHalaman judul="Transaksi" keterangan="Pembayaran yang lunas pada satu hari (WIB), lewat gateway maupun tunai di loket." />
      <Suspense fallback={<KerangkaFilter />}>
        <BilahFilter
          saringan={[
            {
              jenis: "pilihan",
              nama: "jalur",
              label: "Jalur",
              opsi: [
                { nilai: "", label: "Semua jalur" },
                { nilai: "gateway", label: "Gateway" },
                { nilai: "loket", label: "Tunai di loket" },
              ],
            },
          ]}
        />
      </Suspense>
      <Suspense fallback={<KerangkaDaftar baris={6} />}>
        <Daftar searchParams={searchParams} />
      </Suspense>
    </>
  );
}
