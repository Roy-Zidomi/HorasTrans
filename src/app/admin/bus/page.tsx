import { BusFront, Plus, RotateCcw, SearchX, Trash2 } from "lucide-react";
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
import { alamatDengan, idDari, nomorHalaman, satu } from "@/lib/daftar";
import { daftarBus, daftarKelas } from "@/server/layanan/armada";
import { wajibHalaman } from "@/server/sesi";
import { aksiAktifkanBus, aksiHapusBus, aksiRencanaHapusBus } from "./aksi";

export const metadata: Metadata = { title: "Bus" };

const DASAR = "/admin/bus";
const JUMLAH_PILIHAN = 2;

const TambahBus = () => (
  <TautanTombol href={`${DASAR}/baru`} ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />}>
    Tambah bus
  </TautanTombol>
);

/** Bentuknya mengikuti bilah saringan yang akan muncul, supaya daftar di bawahnya tidak melompat. */
function KerangkaSaringan() {
  return (
    <div aria-hidden className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end">
      <KerangkaFilter />
      {Array.from({ length: JUMLAH_PILIHAN }, (_, i) => (
        <div key={i} className="h-11 w-full rounded-kontrol bg-timbul md:h-10 md:w-52" />
      ))}
    </div>
  );
}

/** Pilihan kelas dimuat di server. Kelas nonaktif tetap ada: busnya masih tercatat. */
async function Saringan() {
  const aktor = await wajibHalaman("master:lihat", DASAR);
  const kelas = await daftarKelas(aktor);

  return (
    <BilahFilter
      labelCari="Cari nomor polisi"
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
        {
          jenis: "pilihan",
          nama: "kelas",
          label: "Kelas",
          opsi: [{ nilai: "", label: "Semua kelas" }, ...kelas.map((k) => ({ nilai: String(k.id), label: k.aktif ? k.nama : `${k.nama} (nonaktif)` }))],
        },
      ]}
    />
  );
}

async function Daftar({ searchParams }: Pick<PageProps<"/admin/bus">, "searchParams">) {
  const aktor = await wajibHalaman("master:lihat", DASAR);
  const sp = await searchParams;
  const status = satu(sp.status);
  const kelasId = idDari(sp.kelas);
  // Nilai yang tidak dikenali dibuang, supaya saringan di alamat sama dengan yang benar-benar dipakai.
  const saring = { q: satu(sp.q), status: status === "aktif" || status === "nonaktif" ? status : "", kelas: kelasId ? String(kelasId) : "" };
  const hasil = await daftarBus(aktor, { q: saring.q, status: saring.status, kelasId, halaman: nomorHalaman(sp.hal) });

  if (hasil.total === 0) {
    return Object.values(saring).some(Boolean) ? (
      <Kosong ikon={SearchX} judul="Tidak ada bus yang cocok" keterangan="Ubah kata pencarian atau saringan." />
    ) : (
      <Kosong ikon={BusFront} judul="Belum ada bus" keterangan="Tambahkan bus dengan nomor polisi, kelas, dan denah kursinya." aksi={<TambahBus />} />
    );
  }
  // Baris terakhir di halaman terakhir baru saja dihapus: mundur ke halaman terakhir yang masih berisi.
  if (hasil.baris.length === 0) redirect(alamatDengan(DASAR, saring, { hal: hasil.jumlahHalaman }));

  return (
    <>
      <Tabel keterangan="Daftar bus">
        <Thead>
          <tr>
            <Th>Nomor polisi</Th>
            <Th className="hidden md:table-cell">Kelas</Th>
            <Th className="hidden xl:table-cell">Denah kursi</Th>
            <Th className="hidden xl:table-cell">Jadwal aktif</Th>
            <Th className="hidden sm:table-cell">Status</Th>
            <Th className="text-right">
              <span className="sr-only">Aksi</span>
            </Th>
          </tr>
        </Thead>
        <tbody>
          {hasil.baris.map((b) => (
            <Tr key={b.id}>
              <Td>
                <span className="font-mono font-medium whitespace-nowrap">{b.nomorPolisi}</span>
                <span className="mt-1 flex flex-wrap gap-x-3 text-xs text-tinta-kedua xl:hidden">
                  <span className="md:hidden">{b.namaKelas}</span>
                  <span>
                    {b.namaDenah}, {b.jumlahKursi} kursi
                  </span>
                  <span>{b.jadwalAktif} jadwal aktif</span>
                  <span className="sm:hidden">{b.aktif ? "Aktif" : "Nonaktif"}</span>
                </span>
              </Td>
              <Td className="hidden md:table-cell">{b.namaKelas}</Td>
              <Td className="hidden xl:table-cell">
                {b.namaDenah}
                <span className="ml-3 text-tinta-kedua">
                  <span className="font-mono">{b.jumlahKursi}</span> kursi
                </span>
              </Td>
              <Td className="hidden font-mono xl:table-cell">{b.jadwalAktif}</Td>
              <Td className="hidden sm:table-cell">
                <span className="flex">
                  <StatusAktif aktif={b.aktif} />
                </span>
              </Td>
              <TdAksi>
                <TautanUbah href={`${DASAR}/${b.id}`} nama={b.nomorPolisi} />
                {b.aktif ? (
                  <TombolHapus
                    ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
                    nama={b.nomorPolisi}
                    periksa={aksiRencanaHapusBus.bind(null, b.id)}
                    jalankan={aksiHapusBus.bind(null, b.id)}
                  />
                ) : (
                  <TombolAksi label="Aktifkan" ikon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden />} nama={b.nomorPolisi} jalankan={aksiAktifkanBus.bind(null, b.id)} />
                )}
              </TdAksi>
            </Tr>
          ))}
        </tbody>
      </Tabel>
      <Penomoran hasil={hasil} dasar={DASAR} kueri={saring} satuan="bus" />
    </>
  );
}

export default function HalamanBus({ searchParams }: PageProps<"/admin/bus">) {
  return (
    <>
      <KepalaHalaman judul="Bus" keterangan="Armada beserta kelas dan denah kursi tiap bus." aksi={<TambahBus />} />
      <Suspense fallback={<KerangkaSaringan />}>
        <Saringan />
      </Suspense>
      <Suspense fallback={<KerangkaDaftar />}>
        <Daftar searchParams={searchParams} />
      </Suspense>
    </>
  );
}
