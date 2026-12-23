import { Plus, SearchX, Users } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { BilahFilter, KerangkaFilter, type Saringan } from "@/komponen/ui/bilah-filter";
import { Penomoran } from "@/komponen/ui/penomoran";
import { Status, StatusAktif } from "@/komponen/ui/status";
import { Tabel, TautanUbah, Td, TdAksi, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { nomorHalaman, satu } from "@/lib/daftar";
import { formatTanggalJam } from "@/lib/waktu";
import { LABEL_PERAN, PERAN_STAF } from "@/server/izin";
import { daftarAkun } from "@/server/layanan/akun";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Akun staf" };

const SARINGAN: Saringan[] = [
  {
    jenis: "pilihan",
    nama: "peran",
    label: "Peran",
    opsi: [{ nilai: "", label: "Semua peran" }, ...PERAN_STAF.map((p) => ({ nilai: p, label: LABEL_PERAN[p] }))],
  },
  {
    jenis: "pilihan",
    nama: "status",
    label: "Status",
    opsi: [
      { nilai: "", label: "Semua status" },
      { nilai: "aktif", label: "Aktif" },
      { nilai: "nonaktif", label: "Nonaktif" },
    ],
  },
];

const TambahAkun = () => (
  <TautanTombol href="/admin/akun/baru" ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />}>
    Tambah akun
  </TautanTombol>
);

async function Daftar({ searchParams }: Pick<PageProps<"/admin/akun">, "searchParams">) {
  const aktor = await wajibHalaman("akun:kelola", "/admin/akun");
  const sp = await searchParams;
  const saring = { q: satu(sp.q), peran: satu(sp.peran), status: satu(sp.status) };
  const hasil = await daftarAkun(aktor, { ...saring, halaman: nomorHalaman(sp.hal) });

  if (hasil.total === 0) {
    return saring.q || saring.peran || saring.status ? (
      <Kosong ikon={SearchX} judul="Tidak ada akun yang cocok" keterangan="Ubah kata pencarian atau saringan peran dan status." />
    ) : (
      <Kosong ikon={Users} judul="Belum ada akun staf" keterangan="Tambahkan akun untuk admin, petugas loket atau agen, kru bus, atau keuangan." aksi={<TambahAkun />} />
    );
  }

  return (
    <>
      <Tabel keterangan="Daftar akun staf">
        <Thead>
          <tr>
            <Th>Akun</Th>
            <Th className="hidden md:table-cell">Peran</Th>
            <Th className="hidden 2xl:table-cell">Kota tugas</Th>
            <Th className="hidden xl:table-cell">Verifikasi dua langkah</Th>
            <Th className="hidden 2xl:table-cell">Masuk terakhir</Th>
            <Th className="hidden sm:table-cell">Status</Th>
            <Th className="text-right">
              <span className="sr-only">Aksi</span>
            </Th>
          </tr>
        </Thead>
        <tbody>
          {hasil.baris.map((a) => (
            <Tr key={a.id}>
              <Td>
                <span className="font-medium">{a.nama}</span>
                {a.id === aktor.id && <span className="ml-2 text-xs text-tinta-redup">Anda</span>}
                <span className="mt-0.5 block text-xs break-all text-tinta-kedua">{a.email}</span>
                {/*
                  Kolom yang belum muat di layar ini diringkas di sini, dan hilang satu per satu saat kolomnya tampil.
                  Di layar sempit hanya yang perlu untuk memilah: peran, kota tugas, status, dan verifikasi dua langkah yang belum disiapkan.
                */}
                <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-tinta-kedua 2xl:hidden">
                  <span className="md:hidden">
                    {LABEL_PERAN[a.peran]}
                    {a.namaKotaTugas && ` · ${a.namaKotaTugas}`}
                  </span>
                  {a.namaKotaTugas && <span className="max-md:hidden">Bertugas di {a.namaKotaTugas}</span>}
                  <span className="sm:hidden">{a.aktif ? "Aktif" : "Nonaktif"}</span>
                  {!a.duaLangkah && <span className="xl:hidden">Dua langkah belum disiapkan</span>}
                  <span className="max-xl:hidden">
                    {a.masukTerakhirPada ? (
                      <>
                        Masuk <span className="font-mono">{formatTanggalJam(a.masukTerakhirPada)}</span>
                      </>
                    ) : (
                      "Belum pernah masuk"
                    )}
                  </span>
                </span>
              </Td>
              <Td className="hidden whitespace-nowrap md:table-cell">{LABEL_PERAN[a.peran]}</Td>
              <Td className="hidden 2xl:table-cell">
                {a.namaKotaTugas ?? (
                  <>
                    <span aria-hidden className="text-tinta-redup">
                      –
                    </span>
                    <span className="sr-only">Tidak ada</span>
                  </>
                )}
              </Td>
              <Td className="hidden xl:table-cell">{a.duaLangkah ? <Status jenis="aktif">Aktif</Status> : <Status jenis="waspada">Belum disiapkan</Status>}</Td>
              <Td className="hidden 2xl:table-cell">
                {a.masukTerakhirPada ? <span className="font-mono">{formatTanggalJam(a.masukTerakhirPada)}</span> : <span className="text-tinta-kedua">Belum pernah</span>}
              </Td>
              <Td className="hidden sm:table-cell">
                <StatusAktif aktif={a.aktif} />
              </Td>
              <TdAksi>
                <TautanUbah href={`/admin/akun/${a.id}`} nama={a.nama} />
              </TdAksi>
            </Tr>
          ))}
        </tbody>
      </Tabel>
      <Penomoran hasil={hasil} dasar="/admin/akun" kueri={saring} satuan="akun" />
    </>
  );
}

export default function HalamanAkun({ searchParams }: PageProps<"/admin/akun">) {
  return (
    <>
      <KepalaHalaman
        judul="Akun staf"
        keterangan="Akun admin, petugas loket atau agen, kru bus, dan keuangan."
        aksi={<TambahAkun />}
      />
      <Suspense fallback={<KerangkaFilter />}>
        <BilahFilter labelCari="Cari nama atau email" saringan={SARINGAN} />
      </Suspense>
      <Suspense fallback={<KerangkaDaftar />}>
        <Daftar searchParams={searchParams} />
      </Suspense>
    </>
  );
}
