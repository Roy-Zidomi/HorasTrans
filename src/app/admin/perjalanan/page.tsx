import { Bus, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BilahFilter, KerangkaFilter } from "@/komponen/ui/bilah-filter";
import { Penomoran } from "@/komponen/ui/penomoran";
import { Status } from "@/komponen/ui/status";
import { Tabel, Td, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { alamatDengan, idDari, nomorHalaman, satu } from "@/lib/daftar";
import { formatHariTanggal, formatJam, hariIniWib, lewatHari, tanggalSah } from "@/lib/waktu";
import { pilihanBus } from "@/server/layanan/armada";
import { pilihanJadwal } from "@/server/layanan/jadwal";
import { daftarPerjalanan, type BarisPerjalanan } from "@/server/layanan/perjalanan";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Perjalanan" };

async function Filter() {
  const aktor = await wajibHalaman("master:lihat", "/admin/perjalanan");
  const [jadwal, bus] = await Promise.all([pilihanJadwal(aktor), pilihanBus(aktor)]);
  return (
    <BilahFilter
      labelCari="Cari jadwal, rute, atau nomor polisi"
      saringan={[
        { jenis: "tanggal", nama: "dari", label: "Dari tanggal" },
        { jenis: "tanggal", nama: "sampai", label: "Sampai tanggal" },
        {
          jenis: "pilihan",
          nama: "jadwal",
          label: "Jadwal",
          opsi: [{ nilai: "", label: "Semua jadwal" }, ...jadwal.map((j) => ({ nilai: String(j.id), label: `${j.nama}${j.aktif ? "" : " (nonaktif)"}` }))],
        },
        { jenis: "pilihan", nama: "bus", label: "Bus", opsi: [{ nilai: "", label: "Semua bus" }, ...bus.map((b) => ({ nilai: String(b.id), label: b.nomorPolisi }))] },
        {
          jenis: "pilihan",
          nama: "status",
          label: "Status",
          opsi: [
            { nilai: "", label: "Semua status" },
            { nilai: "terjadwal", label: "Terjadwal" },
            { nilai: "dibatalkan", label: "Dibatalkan" },
          ],
        },
      ]}
    />
  );
}

/** Jam berangkat dan tiba dengan penanda hari berikutnya. */
function Jam({ p }: { p: BarisPerjalanan }) {
  const lewat = lewatHari(p.berangkat, p.tiba);
  return (
    <span className="font-mono whitespace-nowrap">
      {formatJam(p.berangkat)}
      <span className="text-tinta-redup"> – </span>
      {formatJam(p.tiba)}
      {lewat > 0 && <span className="ml-1 font-sans text-xs text-waspada">+{lewat} hari</span>}
    </span>
  );
}

/** Jam di tiap kota dalam satu baris ringkas. */
function JamKota({ p }: { p: BarisPerjalanan }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-tinta-kedua">
      {p.kota.map((k) => (
        <span key={k.urutan} className="whitespace-nowrap">
          {k.nama} <span className="font-mono text-tinta">{formatJam((k.berangkat ?? k.tiba)!)}</span>
        </span>
      ))}
    </span>
  );
}

async function Daftar({ searchParams }: Pick<PageProps<"/admin/perjalanan">, "searchParams">) {
  const aktor = await wajibHalaman("master:lihat", "/admin/perjalanan");
  const sp = await searchParams;
  const saring = { q: satu(sp.q), dari: satu(sp.dari), sampai: satu(sp.sampai), jadwal: satu(sp.jadwal), bus: satu(sp.bus), status: satu(sp.status) };
  const adaSaringan = Object.values(saring).some(Boolean);
  // Tanpa saringan tanggal, daftar dimulai dari hari ini supaya perjalanan mendatang tampil lebih dulu.
  const dari = tanggalSah(saring.dari) ? saring.dari : saring.sampai ? undefined : hariIniWib();
  const hasil = await daftarPerjalanan(aktor, {
    q: saring.q,
    dari,
    sampai: tanggalSah(saring.sampai) ? saring.sampai : undefined,
    jadwalId: idDari(sp.jadwal),
    busId: idDari(sp.bus),
    status: saring.status,
    halaman: nomorHalaman(sp.hal),
  });

  // Halaman di luar jangkauan (misalnya setelah baris terakhirnya dihapus): ke halaman terakhir yang berisi.
  if (hasil.total > 0 && hasil.baris.length === 0) redirect(alamatDengan("/admin/perjalanan", saring, { hal: hasil.jumlahHalaman }));

  if (hasil.total === 0) {
    return adaSaringan ? (
      <Kosong ikon={SearchX} judul="Tidak ada perjalanan yang cocok" keterangan="Ubah tanggal atau saringan." />
    ) : (
      <Kosong
        ikon={Bus}
        judul="Belum ada perjalanan mendatang"
        keterangan="Perjalanan dibuat otomatis begitu ada jadwal aktif."
        aksi={
          <TautanTombol href="/admin/jadwal/baru" varian="kedua">
            Tambah jadwal
          </TautanTombol>
        }
      />
    );
  }

  return (
    <>
      <Tabel keterangan="Daftar perjalanan">
        <Thead>
          <tr>
            <Th>Tanggal dan jam</Th>
            <Th className="hidden md:table-cell">Jadwal dan rute</Th>
            <Th className="hidden lg:table-cell">Bus</Th>
            <Th className="hidden lg:table-cell">Kursi terisi</Th>
            <Th className="hidden sm:table-cell">Status</Th>
          </tr>
        </Thead>
        <tbody>
          {hasil.baris.map((p) => (
            <Tr key={p.id} data-uji="baris-perjalanan">
              <Td>
                <Link href={`/admin/perjalanan/${p.id}`} className="block font-medium underline-offset-4 hover:underline">
                  {formatHariTanggal(p.tanggal)}
                  <span className="sr-only">, kelola perjalanan {p.namaJadwal}</span>
                </Link>
                <Jam p={p} />
                <span className="mt-1 flex flex-col gap-0.5 text-xs text-tinta-kedua md:hidden">
                  <span>
                    {p.namaJadwal} · <span className="font-mono">{p.nomorPolisi}</span>
                  </span>
                  <span className="sm:hidden">{p.status === "terjadwal" ? "Terjadwal" : "Dibatalkan"}</span>
                </span>
              </Td>
              <Td className="hidden md:table-cell">
                <Link href={`/admin/jadwal/${p.jadwalId}`} className="font-medium underline-offset-4 hover:underline">
                  {p.namaJadwal}
                </Link>
                <span className="mt-0.5 block text-xs text-tinta-kedua">{p.namaRute}</span>
                <span className="mt-1 block">
                  <JamKota p={p} />
                </span>
              </Td>
              <Td className="hidden lg:table-cell">
                <span className="block font-mono">{p.nomorPolisi}</span>
                <span className="block text-xs text-tinta-kedua">{p.namaKelas}</span>
              </Td>
              <Td className="hidden font-mono lg:table-cell">
                {p.terisi}
                <span className="text-tinta-redup">/{p.kursi}</span>
              </Td>
              <Td className="hidden sm:table-cell">
                {p.status === "terjadwal" ? <Status jenis="aktif">Terjadwal</Status> : <Status jenis="batal">Dibatalkan</Status>}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Tabel>
      <Penomoran hasil={hasil} dasar="/admin/perjalanan" kueri={saring} satuan="perjalanan" />
    </>
  );
}

export default function HalamanPerjalanan({ searchParams }: PageProps<"/admin/perjalanan">) {
  return (
    <>
      <KepalaHalaman
        judul="Perjalanan"
        keterangan="Keberangkatan bertanggal yang dibuat otomatis dari jadwal. Buka satu perjalanan untuk mengganti bus, membatalkannya, atau menugaskan kru."
        aksi={
          <TautanTombol href="/admin/jadwal" varian="kedua">
            Kelola jadwal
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
