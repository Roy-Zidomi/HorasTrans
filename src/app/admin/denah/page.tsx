import { Armchair, Plus, RotateCcw, SearchX, Trash2 } from "lucide-react";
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
import { daftarDenah } from "@/server/layanan/armada";
import { wajibHalaman } from "@/server/sesi";
import { aksiAktifkanDenah, aksiHapusDenah, aksiRencanaHapusDenah } from "./aksi";

export const metadata: Metadata = { title: "Denah kursi" };

const TambahDenah = () => (
  <TautanTombol href="/admin/denah/baru" ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />}>
    Tambah denah
  </TautanTombol>
);

async function Daftar({ searchParams }: Pick<PageProps<"/admin/denah">, "searchParams">) {
  const aktor = await wajibHalaman("master:lihat", "/admin/denah");
  const sp = await searchParams;
  const saring = { q: satu(sp.q), status: satu(sp.status) };
  const hasil = await daftarDenah(aktor, { ...saring, halaman: nomorHalaman(sp.hal) });

  // Halaman di luar jangkauan (misalnya setelah baris terakhirnya dihapus): ke halaman terakhir yang berisi.
  if (hasil.total > 0 && hasil.baris.length === 0) redirect(alamatDengan("/admin/denah", saring, { hal: hasil.jumlahHalaman }));

  if (hasil.total === 0) {
    return saring.q || saring.status ? (
      <Kosong ikon={SearchX} judul="Tidak ada denah yang cocok" keterangan="Ubah kata pencarian atau saringan status." />
    ) : (
      <Kosong ikon={Armchair} judul="Belum ada denah kursi" keterangan="Denah menentukan letak dan nomor kursi. Satu denah bisa dipakai banyak bus bertipe sama." aksi={<TambahDenah />} />
    );
  }

  return (
    <>
      <Tabel keterangan="Daftar denah kursi">
        <Thead>
          <tr>
            <Th>Denah</Th>
            <Th className="hidden md:table-cell">Kursi</Th>
            <Th className="hidden lg:table-cell">Ukuran</Th>
            <Th className="hidden md:table-cell">Dipakai bus</Th>
            <Th className="hidden sm:table-cell">Status</Th>
            <Th className="text-right">
              <span className="sr-only">Aksi</span>
            </Th>
          </tr>
        </Thead>
        <tbody>
          {hasil.baris.map((d) => (
            <Tr key={d.id}>
              <Td>
                <span className="font-medium">{d.nama}</span>
                <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-tinta-kedua md:hidden">
                  <span>{d.jumlahKursi} kursi</span>
                  <span>{d.jumlahBus} bus</span>
                  <span className="sm:hidden">{d.aktif ? "Aktif" : "Nonaktif"}</span>
                </span>
              </Td>
              <Td className="hidden font-mono md:table-cell">{d.jumlahKursi}</Td>
              <Td className="hidden lg:table-cell">
                <span className="font-mono">{d.jumlahBaris}</span> baris, <span className="font-mono">{d.jumlahKolom}</span> kolom
              </Td>
              <Td className="hidden font-mono md:table-cell">{d.jumlahBus}</Td>
              <Td className="hidden sm:table-cell">
                <StatusAktif aktif={d.aktif} />
              </Td>
              <TdAksi>
                <TautanUbah href={`/admin/denah/${d.id}`} nama={d.nama} />
                {d.aktif ? (
                  <TombolHapus
                    ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
                    nama={d.nama}
                    periksa={aksiRencanaHapusDenah.bind(null, d.id)}
                    jalankan={aksiHapusDenah.bind(null, d.id)}
                  />
                ) : (
                  <TombolAksi label="Aktifkan" ikon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden />} nama={d.nama} jalankan={aksiAktifkanDenah.bind(null, d.id)} />
                )}
              </TdAksi>
            </Tr>
          ))}
        </tbody>
      </Tabel>
      <Penomoran hasil={hasil} dasar="/admin/denah" kueri={saring} satuan="denah" />
    </>
  );
}

export default function HalamanDenah({ searchParams }: PageProps<"/admin/denah">) {
  return (
    <>
      <KepalaHalaman judul="Denah kursi" keterangan="Letak dan nomor kursi. Satu denah dipakai ulang oleh semua bus bertipe sama." aksi={<TambahDenah />} />
      <Suspense fallback={<KerangkaFilter />}>
        <BilahFilter
          labelCari="Cari denah"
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
