import { Plus, RotateCcw, Route, SearchX, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { UrutanKota } from "@/komponen/merek/garis-rute";
import { BilahFilter, KerangkaFilter } from "@/komponen/ui/bilah-filter";
import { TombolAksi, TombolHapus } from "@/komponen/ui/hapus";
import { Penomoran } from "@/komponen/ui/penomoran";
import { StatusAktif } from "@/komponen/ui/status";
import { Tabel, TautanUbah, Td, TdAksi, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { alamatDengan, nomorHalaman, satu } from "@/lib/daftar";
import { formatDurasi } from "@/lib/waktu";
import { daftarRute } from "@/server/layanan/rute";
import { wajibHalaman } from "@/server/sesi";
import { aksiAktifkanRute, aksiHapusRute, aksiRencanaHapusRute } from "./aksi";

export const metadata: Metadata = { title: "Rute" };

const TambahRute = () => (
  <TautanTombol href="/admin/rute/baru" ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />}>
    Tambah rute
  </TautanTombol>
);

async function Daftar({ searchParams }: Pick<PageProps<"/admin/rute">, "searchParams">) {
  const aktor = await wajibHalaman("master:lihat", "/admin/rute");
  const sp = await searchParams;
  const saring = { q: satu(sp.q), status: satu(sp.status) };
  const hasil = await daftarRute(aktor, { ...saring, halaman: nomorHalaman(sp.hal) });

  // Halaman di luar jangkauan (misalnya setelah baris terakhirnya dihapus): ke halaman terakhir yang berisi.
  if (hasil.total > 0 && hasil.baris.length === 0) redirect(alamatDengan("/admin/rute", saring, { hal: hasil.jumlahHalaman }));

  if (hasil.total === 0) {
    return saring.q || saring.status ? (
      <Kosong ikon={SearchX} judul="Tidak ada rute yang cocok" keterangan="Ubah kata pencarian atau saringan status." />
    ) : (
      <Kosong ikon={Route} judul="Belum ada rute" keterangan="Rute menyusun kota pemberhentian beserta waktu tempuh dan lama singgahnya." aksi={<TambahRute />} />
    );
  }

  return (
    <>
      <Tabel keterangan="Daftar rute">
        <Thead>
          <tr>
            <Th>Rute</Th>
            <Th className="hidden lg:table-cell">Lama perjalanan</Th>
            <Th className="hidden md:table-cell">Jadwal aktif</Th>
            <Th className="hidden sm:table-cell">Status</Th>
            <Th className="text-right">
              <span className="sr-only">Aksi</span>
            </Th>
          </tr>
        </Thead>
        <tbody>
          {hasil.baris.map((r) => (
            <Tr key={r.id}>
              <Td>
                <span className="font-medium">{r.nama}</span>
                <UrutanKota kota={r.kota.map((k) => k.namaKota)} className="mt-1 flex text-xs text-tinta-kedua" />
                <span className="mt-1 flex flex-wrap gap-x-3 text-xs text-tinta-kedua lg:hidden">
                  <span className="font-mono">{formatDurasi(r.menitTotal)}</span>
                  <span className="md:hidden">{r.jadwalAktif} jadwal aktif</span>
                  <span className="sm:hidden">{r.aktif ? "Aktif" : "Nonaktif"}</span>
                </span>
              </Td>
              <Td className="hidden font-mono lg:table-cell">{formatDurasi(r.menitTotal)}</Td>
              <Td className="hidden font-mono md:table-cell">{r.jadwalAktif}</Td>
              <Td className="hidden sm:table-cell">
                <StatusAktif aktif={r.aktif} />
              </Td>
              <TdAksi>
                <TautanUbah href={`/admin/rute/${r.id}`} nama={r.nama} />
                {r.aktif ? (
                  <TombolHapus
                    ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
                    nama={r.nama}
                    periksa={aksiRencanaHapusRute.bind(null, r.id)}
                    jalankan={aksiHapusRute.bind(null, r.id)}
                  />
                ) : (
                  <TombolAksi label="Aktifkan" ikon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden />} nama={r.nama} jalankan={aksiAktifkanRute.bind(null, r.id)} />
                )}
              </TdAksi>
            </Tr>
          ))}
        </tbody>
      </Tabel>
      <Penomoran hasil={hasil} dasar="/admin/rute" kueri={saring} satuan="rute" />
    </>
  );
}

export default function HalamanRute({ searchParams }: PageProps<"/admin/rute">) {
  return (
    <>
      <KepalaHalaman judul="Rute" keterangan="Urutan kota yang dilalui bus, waktu tempuh antarkota, dan lama singgah." aksi={<TambahRute />} />
      <Suspense fallback={<KerangkaFilter />}>
        <BilahFilter
          labelCari="Cari rute atau kota"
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
