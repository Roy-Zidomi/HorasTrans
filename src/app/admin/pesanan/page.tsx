import { SearchX, Ticket } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { BilahFilter, KerangkaFilter } from "@/komponen/ui/bilah-filter";
import { Penomoran } from "@/komponen/ui/penomoran";
import { Status, type JenisStatus } from "@/komponen/ui/status";
import { Tabel, Td, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { alamatDengan, nomorHalaman, satu } from "@/lib/daftar";
import { LABEL_STATUS_PESANAN, STATUS_PESANAN, tulisTelepon, type StatusPesananTeks } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggal, tanggalSah, tanggalWib } from "@/lib/waktu";
import { daftarPesanan } from "@/server/layanan/pesanan-staf";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Pesanan" };

const JENIS: Record<StatusPesananTeks, JenisStatus> = { menunggu_bayar: "waspada", terbit: "aktif", kedaluwarsa: "nonaktif", dibatalkan: "batal", refund: "batal" };

function Filter() {
  return (
    <BilahFilter
      labelCari="Cari kode booking, nama, email, atau nomor telepon"
      saringan={[
        { jenis: "tanggal", nama: "tanggal", label: "Tanggal berangkat" },
        {
          jenis: "pilihan",
          nama: "status",
          label: "Status",
          opsi: [{ nilai: "", label: "Semua status" }, ...STATUS_PESANAN.map((s) => ({ nilai: s, label: LABEL_STATUS_PESANAN[s] }))],
        },
        {
          jenis: "pilihan",
          nama: "kanal",
          label: "Kanal",
          opsi: [
            { nilai: "", label: "Web dan loket" },
            { nilai: "web", label: "Web" },
            { nilai: "loket", label: "Loket" },
          ],
        },
      ]}
    />
  );
}

async function Daftar({ searchParams }: Pick<PageProps<"/admin/pesanan">, "searchParams">) {
  const aktor = await wajibHalaman("pesanan:kelola", "/admin/pesanan");
  const sp = await searchParams;
  const saring = { q: satu(sp.q), tanggal: satu(sp.tanggal), status: satu(sp.status), kanal: satu(sp.kanal) };
  const adaSaringan = Object.values(saring).some(Boolean);
  const hasil = await daftarPesanan(aktor, { ...saring, tanggal: tanggalSah(saring.tanggal) ? saring.tanggal : undefined, halaman: nomorHalaman(sp.hal) });

  // Halaman di luar jangkauan: ke halaman terakhir yang berisi.
  if (hasil.total > 0 && hasil.baris.length === 0) redirect(alamatDengan("/admin/pesanan", saring, { hal: hasil.jumlahHalaman }));

  if (hasil.total === 0) {
    return adaSaringan ? (
      <Kosong ikon={SearchX} judul="Tidak ada pesanan yang cocok" keterangan="Periksa ejaan, atau longgarkan saringannya." />
    ) : (
      <Kosong
        ikon={Ticket}
        judul="Belum ada pesanan"
        keterangan="Pesanan dari web dan loket tampil di sini begitu dibuat."
        aksi={
          <TautanTombol href="/loket" varian="kedua">
            Jual di loket
          </TautanTombol>
        }
      />
    );
  }

  return (
    <>
      <Tabel keterangan="Daftar pesanan">
        <Thead>
          <tr>
            <Th>Kode dan pemesan</Th>
            <Th className="hidden md:table-cell">Perjalanan</Th>
            <Th className="hidden lg:table-cell">Tiket</Th>
            <Th className="hidden lg:table-cell">Total</Th>
            <Th className="hidden sm:table-cell">Status</Th>
          </tr>
        </Thead>
        <tbody>
          {hasil.baris.map((p) => (
            <Tr key={p.kode} data-uji="baris-pesanan">
              <Td>
                <Link href={`/admin/pesanan/${p.kode}`} className="block font-mono font-medium tracking-wide underline-offset-4 hover:underline">
                  {p.kode}
                  <span className="sr-only">, buka pesanan {p.namaPemesan}</span>
                </Link>
                <span className="block wrap-break-word">{p.namaPemesan}</span>
                <span className="block font-mono text-xs text-tinta-kedua">{tulisTelepon(p.telepon)}</span>
                <span className="mt-1 flex flex-col gap-0.5 text-xs text-tinta-kedua md:hidden">
                  <span>
                    {p.kotaNaik} ke {p.kotaTurun} · {formatTanggal(tanggalWib(p.berangkatPada))} <span className="font-mono">{formatJam(p.berangkatPada)}</span>
                  </span>
                  <span className="sm:hidden">{LABEL_STATUS_PESANAN[p.status]}</span>
                </span>
              </Td>
              <Td className="hidden md:table-cell">
                <span className="block font-medium">
                  <PasanganKota asal={p.kotaNaik} tujuan={p.kotaTurun} />
                </span>
                <span className="block text-xs text-tinta-kedua">
                  {formatTanggal(tanggalWib(p.berangkatPada))} · <span className="font-mono">{formatJam(p.berangkatPada)}</span> · {p.kanal === "loket" ? "Loket" : "Web"}
                </span>
              </Td>
              <Td className="hidden font-mono lg:table-cell">{p.jumlahTiket}</Td>
              <Td className="hidden font-mono lg:table-cell">{formatRupiah(p.total)}</Td>
              <Td className="hidden sm:table-cell">
                <Status jenis={JENIS[p.status]}>{LABEL_STATUS_PESANAN[p.status]}</Status>
              </Td>
            </Tr>
          ))}
        </tbody>
      </Tabel>
      <Penomoran hasil={hasil} dasar="/admin/pesanan" kueri={saring} satuan="pesanan" />
    </>
  );
}

export default function HalamanPesanan({ searchParams }: PageProps<"/admin/pesanan">) {
  return (
    <>
      <KepalaHalaman
        judul="Pesanan"
        keterangan="Semua pesanan dari web dan loket. Buka satu pesanan untuk membetulkan kontak atau nama penumpang, memindahkan jadwalnya, atau membatalkannya dengan alasan."
        aksi={
          <TautanTombol href="/loket" varian="kedua">
            Jual di loket
          </TautanTombol>
        }
      />
      <Suspense fallback={<KerangkaFilter />}>
        <Filter />
      </Suspense>
      <Suspense fallback={<KerangkaDaftar baris={8} />}>
        <Daftar searchParams={searchParams} />
      </Suspense>
    </>
  );
}
