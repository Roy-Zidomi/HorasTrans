import { MapPin, Tag } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Penjaga } from "@/komponen/admin/penjaga";
import { KepalaHalaman, KerangkaForm, Kosong } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { hariIniWib } from "@/lib/waktu";
import { daftarKelas } from "@/server/layanan/armada";
import { pilihanKota } from "@/server/layanan/kota";
import { TARIF_MAKS, TARIF_MIN } from "@/server/layanan/tarif";
import { wajibHalaman } from "@/server/sesi";
import { FormTarifBaru } from "../form-tarif";

export const metadata: Metadata = { title: "Tambah tarif" };

async function Isi() {
  const aktor = await wajibHalaman("master:ubah", "/admin/tarif/baru");
  const [kota, semuaKelas] = await Promise.all([pilihanKota(aktor), daftarKelas(aktor)]);
  const kelas = semuaKelas.filter((k) => k.aktif);

  if (kota.length < 2) {
    return (
      <Kosong
        ikon={MapPin}
        judul="Kota aktif belum cukup"
        keterangan="Tarif menghubungkan dua kota. Tambahkan minimal dua kota lebih dulu."
        aksi={
          <TautanTombol href="/admin/kota" varian="kedua">
            Buka kota dan titik naik
          </TautanTombol>
        }
      />
    );
  }
  if (kelas.length === 0) {
    return (
      <Kosong
        ikon={Tag}
        judul="Belum ada kelas bus aktif"
        keterangan="Tarif ditetapkan per kelas. Tambahkan kelas bus lebih dulu."
        aksi={
          <TautanTombol href="/admin/kelas" varian="kedua">
            Buka kelas bus
          </TautanTombol>
        }
      />
    );
  }

  return (
    <FormTarifBaru
      kota={kota.map((k) => ({ id: k.id, nama: k.nama }))}
      kelas={kelas.map((k) => ({ id: k.id, nama: k.nama }))}
      hariIni={hariIniWib()}
      batas={{ min: TARIF_MIN, maks: TARIF_MAKS }}
    />
  );
}

export default function HalamanTarifBaru() {
  return (
    <>
      <Penjaga izin="master:ubah" kembali="/admin/tarif/baru" />
      <KepalaHalaman judul="Tambah tarif" kembali={{ href: "/admin/tarif", label: "Tarif" }} />
      <Suspense fallback={<KerangkaForm isian={6} />}>
        <Isi />
      </Suspense>
    </>
  );
}
