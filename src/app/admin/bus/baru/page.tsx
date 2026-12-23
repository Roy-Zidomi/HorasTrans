import { Armchair, Tag } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Penjaga } from "@/komponen/admin/penjaga";
import { KepalaHalaman, KerangkaForm, Kosong } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { daftarKelas, pilihanDenah } from "@/server/layanan/armada";
import { wajibHalaman } from "@/server/sesi";
import { FormBus } from "../form-bus";

export const metadata: Metadata = { title: "Tambah bus" };

async function Isi() {
  const aktor = await wajibHalaman("master:ubah", "/admin/bus/baru");
  const [semuaKelas, semuaDenah] = await Promise.all([daftarKelas(aktor), pilihanDenah(aktor)]);
  // Bus baru hanya boleh memakai kelas dan denah yang aktif.
  const kelas = semuaKelas.filter((k) => k.aktif);
  const denah = semuaDenah.filter((d) => d.aktif);

  if (kelas.length === 0) {
    return (
      <Kosong
        ikon={Tag}
        judul="Belum ada kelas bus aktif"
        keterangan="Setiap bus punya kelas. Tambahkan kelas bus lebih dulu."
        aksi={
          <TautanTombol href="/admin/kelas" varian="kedua">
            Buka kelas bus
          </TautanTombol>
        }
      />
    );
  }
  if (denah.length === 0) {
    return (
      <Kosong
        ikon={Armchair}
        judul="Belum ada denah kursi aktif"
        keterangan="Setiap bus punya denah kursi. Tambahkan denah lebih dulu."
        aksi={
          <TautanTombol href="/admin/denah" varian="kedua">
            Buka denah kursi
          </TautanTombol>
        }
      />
    );
  }

  return (
    <FormBus
      kelas={kelas.map((k) => ({ id: k.id, nama: k.nama, aktif: k.aktif }))}
      denah={denah.map((d) => ({ id: d.id, nama: d.nama, aktif: d.aktif, jumlahKursi: d.jumlahKursi }))}
    />
  );
}

export default function HalamanBusBaru() {
  return (
    <>
      <Penjaga izin="master:ubah" kembali="/admin/bus/baru" />
      <KepalaHalaman judul="Tambah bus" kembali={{ href: "/admin/bus", label: "Bus" }} />
      <Suspense fallback={<KerangkaForm isian={3} />}>
        <Isi />
      </Suspense>
    </>
  );
}
