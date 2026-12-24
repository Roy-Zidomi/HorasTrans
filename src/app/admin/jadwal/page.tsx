import { CalendarClock, Globe, GlobeLock, Plus, RotateCcw, SearchX, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BilahFilter, KerangkaFilter, type Saringan } from "@/komponen/ui/bilah-filter";
import { TombolAksi, TombolHapus } from "@/komponen/ui/hapus";
import { Penomoran } from "@/komponen/ui/penomoran";
import { Status, StatusAktif } from "@/komponen/ui/status";
import { Tabel, TautanUbah, Td, TdAksi, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { alamatDengan, idDari, nomorHalaman, satu } from "@/lib/daftar";
import { formatJamTeks, formatTanggal } from "@/lib/waktu";
import { daftarJadwal, tulisHari } from "@/server/layanan/jadwal";
import { pilihanRute } from "@/server/layanan/rute";
import { wajibHalaman } from "@/server/sesi";
import { aksiAktifkanJadwal, aksiAturJualWeb, aksiHapusJadwal, aksiRencanaHapusJadwal } from "./aksi";

export const metadata: Metadata = { title: "Jadwal" };

const STATUS: Saringan = {
  jenis: "pilihan",
  nama: "status",
  label: "Status",
  opsi: [
    { nilai: "", label: "Semua status" },
    { nilai: "aktif", label: "Aktif" },
    { nilai: "nonaktif", label: "Nonaktif" },
  ],
};

const PENJUALAN: Saringan = {
  jenis: "pilihan",
  nama: "web",
  label: "Penjualan",
  opsi: [
    { nilai: "", label: "Web dan loket, atau hanya loket" },
    { nilai: "ya", label: "Dijual di web" },
    { nilai: "tidak", label: "Hanya loket" },
  ],
};

const TambahJadwal = () => (
  <TautanTombol href="/admin/jadwal/baru" ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />}>
    Tambah jadwal
  </TautanTombol>
);

function Masa({ dari, sampai }: { dari: string; sampai: string | null }) {
  return (
    <span className="font-mono">
      {formatTanggal(dari)}
      <span className="font-sans text-tinta-redup"> sampai </span>
      {sampai ? formatTanggal(sampai) : <span className="font-sans">tanpa batas</span>}
    </span>
  );
}

async function Filter() {
  const aktor = await wajibHalaman("master:lihat", "/admin/jadwal");
  const rute = await pilihanRute(aktor);
  return (
    <BilahFilter
      labelCari="Cari jadwal"
      saringan={[
        { jenis: "pilihan", nama: "rute", label: "Rute", opsi: [{ nilai: "", label: "Semua rute" }, ...rute.map((r) => ({ nilai: String(r.id), label: r.nama }))] },
        STATUS,
        PENJUALAN,
      ]}
    />
  );
}

async function Daftar({ searchParams }: Pick<PageProps<"/admin/jadwal">, "searchParams">) {
  const aktor = await wajibHalaman("master:lihat", "/admin/jadwal");
  const sp = await searchParams;
  const saring = { q: satu(sp.q), status: satu(sp.status), rute: satu(sp.rute), web: satu(sp.web) };
  const hasil = await daftarJadwal(aktor, { q: saring.q, status: saring.status, ruteId: idDari(sp.rute), web: saring.web, halaman: nomorHalaman(sp.hal) });

  // Halaman di luar jangkauan (misalnya setelah baris terakhirnya dihapus): ke halaman terakhir yang berisi.
  if (hasil.total > 0 && hasil.baris.length === 0) redirect(alamatDengan("/admin/jadwal", saring, { hal: hasil.jumlahHalaman }));

  if (hasil.total === 0) {
    return saring.q || saring.status || saring.rute || saring.web ? (
      <Kosong ikon={SearchX} judul="Tidak ada jadwal yang cocok" keterangan="Ubah kata pencarian atau saringan." />
    ) : (
      <Kosong
        ikon={CalendarClock}
        judul="Belum ada jadwal"
        keterangan="Jadwal berulang menentukan jam, hari operasi, masa berlaku, dan bus. Perjalanan harian dibuat otomatis dari jadwal."
        aksi={<TambahJadwal />}
      />
    );
  }

  return (
    <>
      <Tabel keterangan="Daftar jadwal">
        <Thead>
          <tr>
            <Th>Jadwal</Th>
            <Th className="hidden md:table-cell">Jam</Th>
            <Th className="hidden lg:table-cell">Hari dan masa berlaku</Th>
            <Th className="hidden xl:table-cell">Bus</Th>
            <Th className="hidden md:table-cell">Perjalanan mendatang</Th>
            <Th className="hidden sm:table-cell">Status</Th>
            <Th className="text-right">
              <span className="sr-only">Aksi</span>
            </Th>
          </tr>
        </Thead>
        <tbody>
          {hasil.baris.map((j) => (
            <Tr key={j.id}>
              <Td>
                <span className="font-medium">{j.nama}</span>
                <span className="mt-0.5 block text-xs text-tinta-kedua">{j.namaRute}</span>
                <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-tinta-kedua lg:hidden">
                  <span className="font-mono md:hidden">{formatJamTeks(j.jamBerangkat)}</span>
                  <span>{tulisHari(j.hariOperasi)}</span>
                  <Masa dari={j.berlakuDari} sampai={j.berlakuSampai} />
                  <span className="md:hidden">{j.perjalananMendatang} perjalanan</span>
                  <span className="sm:hidden">{j.aktif ? "Aktif" : "Nonaktif"}</span>
                  {j.aktif && <span className="sm:hidden">{j.dijualDiWeb ? "Dijual di web" : "Hanya loket"}</span>}
                </span>
                {j.tanpaTarif > 0 && (
                  <Status jenis="waspada" lipat className="mt-1 text-xs">
                    {j.tanpaTarif} pasangan kota belum bertarif
                  </Status>
                )}
              </Td>
              <Td className="hidden font-mono md:table-cell">{formatJamTeks(j.jamBerangkat)}</Td>
              <Td className="hidden lg:table-cell">
                <span className="block">{tulisHari(j.hariOperasi)}</span>
                <span className="block text-xs text-tinta-kedua">
                  <Masa dari={j.berlakuDari} sampai={j.berlakuSampai} />
                </span>
              </Td>
              <Td className="hidden xl:table-cell">
                <span className="block font-mono">{j.bus.join(", ")}</span>
                {j.bus.length > 1 && <span className="block text-xs text-tinta-kedua">bergilir tiap hari</span>}
              </Td>
              <Td className="hidden md:table-cell">
                <Link href={`/admin/perjalanan?jadwal=${j.id}`} className="font-mono underline underline-offset-4 hover:text-aksen-tua">
                  {j.perjalananMendatang}
                  <span className="sr-only"> perjalanan mendatang {j.nama}, lihat daftarnya</span>
                </Link>
              </Td>
              <Td className="hidden sm:table-cell">
                <StatusAktif aktif={j.aktif} />
                {j.aktif && (
                  <span data-uji={`jual-web-${j.id}`} className="mt-0.5 block text-xs text-tinta-kedua">
                    {j.dijualDiWeb ? "Dijual di web" : "Hanya loket"}
                  </span>
                )}
              </Td>
              <TdAksi>
                <TautanUbah href={`/admin/jadwal/${j.id}`} nama={j.nama} />
                {j.aktif && (
                  <TombolAksi
                    label={j.dijualDiWeb ? "Hentikan jual web" : "Jual di web"}
                    ikon={j.dijualDiWeb ? <GlobeLock size={16} strokeWidth={1.5} aria-hidden /> : <Globe size={16} strokeWidth={1.5} aria-hidden />}
                    nama={j.nama}
                    jalankan={aksiAturJualWeb.bind(null, j.id, !j.dijualDiWeb)}
                  />
                )}
                {j.aktif ? (
                  <TombolHapus
                    ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
                    nama={j.nama}
                    periksa={aksiRencanaHapusJadwal.bind(null, j.id)}
                    jalankan={aksiHapusJadwal.bind(null, j.id)}
                  />
                ) : (
                  <TombolAksi label="Aktifkan" ikon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden />} nama={j.nama} jalankan={aksiAktifkanJadwal.bind(null, j.id)} />
                )}
              </TdAksi>
            </Tr>
          ))}
        </tbody>
      </Tabel>
      <Penomoran hasil={hasil} dasar="/admin/jadwal" kueri={saring} satuan="jadwal" />
    </>
  );
}

export default function HalamanJadwal({ searchParams }: PageProps<"/admin/jadwal">) {
  return (
    <>
      <KepalaHalaman judul="Jadwal" keterangan="Jadwal berulang. Perjalanan harian dibuat otomatis dari jam, hari operasi, masa berlaku, dan bus di sini. Tiap jadwal bisa dijual di web dan loket, atau di loket saja." aksi={<TambahJadwal />} />
      <Suspense fallback={<KerangkaFilter />}>
        <Filter />
      </Suspense>
      <Suspense fallback={<KerangkaDaftar />}>
        <Daftar searchParams={searchParams} />
      </Suspense>
    </>
  );
}
