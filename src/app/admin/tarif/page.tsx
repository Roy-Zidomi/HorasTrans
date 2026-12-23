import { Banknote, Plus, SearchX, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { BilahFilter, KerangkaFilter } from "@/komponen/ui/bilah-filter";
import { TombolHapus } from "@/komponen/ui/hapus";
import { Penomoran } from "@/komponen/ui/penomoran";
import { Tabel, TautanUbah, Td, TdAksi, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { alamatDengan, idDari, nomorHalaman, satu } from "@/lib/daftar";
import { formatRupiah } from "@/lib/uang";
import { formatTanggal } from "@/lib/waktu";
import { daftarKelas } from "@/server/layanan/armada";
import { pilihanKota } from "@/server/layanan/kota";
import { daftarTarif } from "@/server/layanan/tarif";
import { wajibHalaman } from "@/server/sesi";
import { aksiHapusTarif, aksiRencanaHapusTarif } from "./aksi";
import { MASA_TARIF, RentangMasa, StatusMasa } from "./masa";

export const metadata: Metadata = { title: "Tarif" };

const DASAR = "/admin/tarif";
const JUMLAH_PILIHAN = 4;

const TambahTarif = () => (
  <TautanTombol href={`${DASAR}/baru`} ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />}>
    Tambah tarif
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

/** Pilihan kota dan kelas dimuat di server. Yang nonaktif tetap ada: tarifnya masih tersimpan. */
async function Saringan() {
  const aktor = await wajibHalaman("master:lihat", DASAR);
  const [kota, kelas] = await Promise.all([pilihanKota(aktor, { termasukNonaktif: true }), daftarKelas(aktor)]);
  const tanda = (aktif: boolean) => (aktif ? "" : " (nonaktif)");

  return (
    <BilahFilter
      labelCari="Cari kota"
      saringan={[
        {
          jenis: "pilihan",
          nama: "asal",
          label: "Kota asal",
          // Arah ikut ditulis: dua pilihan kota bersebelahan tetap terbaca bedanya setelah dipilih.
          opsi: [{ nilai: "", label: "Semua kota asal" }, ...kota.map((k) => ({ nilai: String(k.id), label: `Dari ${k.nama}${tanda(k.aktif)}` }))],
        },
        {
          jenis: "pilihan",
          nama: "tujuan",
          label: "Kota tujuan",
          opsi: [{ nilai: "", label: "Semua kota tujuan" }, ...kota.map((k) => ({ nilai: String(k.id), label: `Ke ${k.nama}${tanda(k.aktif)}` }))],
        },
        {
          jenis: "pilihan",
          nama: "kelas",
          label: "Kelas",
          opsi: [{ nilai: "", label: "Semua kelas" }, ...kelas.map((k) => ({ nilai: String(k.id), label: `${k.nama}${tanda(k.aktif)}` }))],
        },
        {
          jenis: "pilihan",
          nama: "masa",
          label: "Status",
          opsi: [{ nilai: "", label: "Semua status" }, ...Object.entries(MASA_TARIF).map(([nilai, m]) => ({ nilai, label: m.teks }))],
        },
      ]}
    />
  );
}

async function Daftar({ searchParams }: Pick<PageProps<"/admin/tarif">, "searchParams">) {
  const aktor = await wajibHalaman("master:lihat", DASAR);
  const sp = await searchParams;
  const asalId = idDari(sp.asal);
  const tujuanId = idDari(sp.tujuan);
  const kelasId = idDari(sp.kelas);
  const masa = satu(sp.masa);
  // Nilai yang tidak dikenali dibuang, supaya saringan di alamat sama dengan yang benar-benar dipakai.
  const saring = {
    q: satu(sp.q),
    asal: asalId ? String(asalId) : "",
    tujuan: tujuanId ? String(tujuanId) : "",
    kelas: kelasId ? String(kelasId) : "",
    masa: Object.hasOwn(MASA_TARIF, masa) ? masa : "",
  };
  const hasil = await daftarTarif(aktor, { q: saring.q, asalId, tujuanId, kelasId, masa: saring.masa, halaman: nomorHalaman(sp.hal) });

  if (hasil.total === 0) {
    return Object.values(saring).some(Boolean) ? (
      <Kosong ikon={SearchX} judul="Tidak ada tarif yang cocok" keterangan="Ubah kata pencarian atau saringan." />
    ) : (
      <Kosong ikon={Banknote} judul="Belum ada tarif" keterangan="Tambahkan tarif untuk tiap pasangan kota dan kelas yang dilayani jadwal." aksi={<TambahTarif />} />
    );
  }
  // Baris terakhir di halaman terakhir baru saja dihapus: mundur ke halaman terakhir yang masih berisi.
  if (hasil.baris.length === 0) redirect(alamatDengan(DASAR, saring, { hal: hasil.jumlahHalaman }));

  return (
    <>
      <Tabel keterangan="Daftar tarif">
        <Thead>
          <tr>
            <Th>Asal dan tujuan</Th>
            <Th className="hidden 2xl:table-cell">Kelas</Th>
            <Th className="hidden text-right sm:table-cell">Tarif</Th>
            <Th className="hidden xl:table-cell">Masa berlaku</Th>
            <Th className="hidden md:table-cell">Status</Th>
            <Th className="text-right">
              <span className="sr-only">Aksi</span>
            </Th>
          </tr>
        </Thead>
        <tbody>
          {hasil.baris.map((t) => (
            <Tr key={t.id}>
              <Td>
                <PasanganKota asal={t.namaAsal} tujuan={t.namaTujuan} className="font-medium" />
                <span className="mt-1 block font-mono sm:hidden">{formatRupiah(t.harga)}</span>
                {/* Kolom yang belum muat diringkas di sini, tiap jenis di barisnya sendiri supaya tinggi baris seragam. */}
                <span className="mt-1 flex flex-wrap gap-x-3 text-xs text-tinta-kedua 2xl:hidden">
                  <span>{t.namaKelas}</span>
                  <span className="md:hidden">{MASA_TARIF[t.masa].teks}</span>
                </span>
                <RentangMasa dari={t.berlakuDari} sampai={t.berlakuSampai} className="block text-xs text-tinta-kedua xl:hidden" />
              </Td>
              <Td className="hidden 2xl:table-cell">{t.namaKelas}</Td>
              <Td className="hidden text-right font-mono whitespace-nowrap sm:table-cell">{formatRupiah(t.harga)}</Td>
              <Td className="hidden whitespace-nowrap xl:table-cell">
                <RentangMasa dari={t.berlakuDari} sampai={t.berlakuSampai} />
              </Td>
              <Td className="hidden md:table-cell">
                <span className="flex">
                  <StatusMasa masa={t.masa} />
                </span>
              </Td>
              <TdAksi>
                <TautanUbah
                  href={`${DASAR}/${t.id}`}
                  nama={`tarif ${t.namaAsal} ke ${t.namaTujuan}, ${t.namaKelas}, mulai ${formatTanggal(t.berlakuDari)}`}
                />
                <TombolHapus
                  ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
                  nama={`tarif ${t.namaAsal} ke ${t.namaTujuan}`}
                  periksa={aksiRencanaHapusTarif.bind(null, t.id)}
                  jalankan={aksiHapusTarif.bind(null, t.id)}
                />
              </TdAksi>
            </Tr>
          ))}
        </tbody>
      </Tabel>
      <Penomoran hasil={hasil} dasar={DASAR} kueri={saring} satuan="tarif" />
    </>
  );
}

export default function HalamanTarif({ searchParams }: PageProps<"/admin/tarif">) {
  return (
    <>
      <KepalaHalaman
        judul="Tarif"
        keterangan="Harga per kursi untuk tiap pasangan kota dan kelas, berikut masa berlakunya."
        aksi={<TambahTarif />}
      />
      <Suspense fallback={<KerangkaSaringan />}>
        <Saringan />
      </Suspense>
      <Suspense fallback={<KerangkaDaftar />}>
        <Daftar searchParams={searchParams} />
      </Suspense>
    </>
  );
}
