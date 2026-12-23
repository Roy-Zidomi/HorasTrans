import { MapPin, Plus, RotateCcw, SearchX, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BilahFilter, KerangkaFilter } from "@/komponen/ui/bilah-filter";
import { TombolAksi, TombolHapus } from "@/komponen/ui/hapus";
import { Penomoran } from "@/komponen/ui/penomoran";
import { StatusAktif } from "@/komponen/ui/status";
import { Tabel, TautanUbah, Td, TdAksi, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { alamatDengan, nomorHalaman, satu } from "@/lib/daftar";
import { daftarKota } from "@/server/layanan/kota";
import { wajibHalaman } from "@/server/sesi";
import { aksiAktifkanKota, aksiHapusKota, aksiRencanaHapusKota } from "./aksi";

export const metadata: Metadata = { title: "Kota dan titik naik" };

const TambahKota = () => (
  <TautanTombol href="/admin/kota/baru" ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />}>
    Tambah kota
  </TautanTombol>
);

async function Daftar({ searchParams }: Pick<PageProps<"/admin/kota">, "searchParams">) {
  const aktor = await wajibHalaman("master:lihat", "/admin/kota");
  const sp = await searchParams;
  const saring = { q: satu(sp.q), status: satu(sp.status) };
  const hasil = await daftarKota(aktor, { ...saring, halaman: nomorHalaman(sp.hal) });

  // Halaman di luar jangkauan (misalnya setelah baris terakhirnya dihapus): ke halaman terakhir yang berisi.
  if (hasil.total > 0 && hasil.baris.length === 0) redirect(alamatDengan("/admin/kota", saring, { hal: hasil.jumlahHalaman }));

  if (hasil.total === 0) {
    return saring.q || saring.status ? (
      <Kosong ikon={SearchX} judul="Tidak ada kota yang cocok" keterangan="Ubah kata pencarian atau saringan status." />
    ) : (
      <Kosong ikon={MapPin} judul="Belum ada kota" keterangan="Tambahkan kota pemberhentian pertama beserta titik naiknya." aksi={<TambahKota />} />
    );
  }

  return (
    <>
      <Tabel keterangan="Daftar kota">
        <Thead>
          <tr>
            <Th>Kota</Th>
            <Th className="hidden md:table-cell">Titik naik aktif</Th>
            <Th className="hidden md:table-cell">Dipakai rute</Th>
            <Th className="hidden sm:table-cell">Status</Th>
            <Th className="text-right">
              <span className="sr-only">Aksi</span>
            </Th>
          </tr>
        </Thead>
        <tbody>
          {hasil.baris.map((k) => (
            <Tr key={k.id}>
              <Td>
                <span className="font-medium">{k.nama}</span>
                <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-tinta-kedua md:hidden">
                  <span>{k.jumlahTitik} titik naik</span>
                  <span>{k.jumlahRute} rute</span>
                  <span className="sm:hidden">{k.aktif ? "Aktif" : "Nonaktif"}</span>
                </span>
              </Td>
              <Td className="hidden font-mono md:table-cell">{k.jumlahTitik}</Td>
              <Td className="hidden font-mono md:table-cell">{k.jumlahRute}</Td>
              <Td className="hidden sm:table-cell">
                <StatusAktif aktif={k.aktif} />
              </Td>
              <TdAksi>
                <TautanUbah href={`/admin/kota/${k.id}`} nama={k.nama} />
                {k.aktif ? (
                  <TombolHapus
                    label="Hapus"
                    ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
                    nama={k.nama}
                    periksa={aksiRencanaHapusKota.bind(null, k.id)}
                    jalankan={aksiHapusKota.bind(null, k.id)}
                  />
                ) : (
                  <TombolAksi label="Aktifkan" ikon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden />} nama={k.nama} jalankan={aksiAktifkanKota.bind(null, k.id)} />
                )}
              </TdAksi>
            </Tr>
          ))}
        </tbody>
      </Tabel>
      <Penomoran hasil={hasil} dasar="/admin/kota" kueri={saring} satuan="kota" />
    </>
  );
}

export default function HalamanKota({ searchParams }: PageProps<"/admin/kota">) {
  return (
    <>
      <KepalaHalaman
        judul="Kota dan titik naik"
        keterangan="Kota pemberhentian bus dan tempat penumpang naik atau turun di tiap kota."
        aksi={<TambahKota />}
      />
      <Suspense fallback={<KerangkaFilter />}>
        <BilahFilter
          labelCari="Cari kota"
          saringan={[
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
          ]}
        />
      </Suspense>
      <Suspense fallback={<KerangkaDaftar />}>
        <Daftar searchParams={searchParams} />
      </Suspense>
    </>
  );
}
