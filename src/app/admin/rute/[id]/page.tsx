import { RotateCcw, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TombolAksi, TombolHapus } from "@/komponen/ui/hapus";
import { Catatan, StatusAktif } from "@/komponen/ui/status";
import { KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { idDari } from "@/lib/daftar";
import { GalatTidakDitemukan } from "@/lib/galat";
import { pilihanKota } from "@/server/layanan/kota";
import { ambilRute } from "@/server/layanan/rute";
import { wajibHalaman } from "@/server/sesi";
import { aksiAktifkanRute, aksiHapusRute, aksiRencanaHapusRute } from "../aksi";
import { FormRute } from "../form-rute";

export const metadata: Metadata = { title: "Ubah rute" };

const KEMBALI = { href: "/admin/rute", label: "Rute" };

async function Isi({ params }: Pick<PageProps<"/admin/rute/[id]">, "params">) {
  const id = idDari((await params).id);
  const aktor = await wajibHalaman("master:lihat", `/admin/rute/${id ?? ""}`);
  if (!id) notFound();
  const [rincian, kota] = await Promise.all([
    ambilRute(aktor, id).catch((e) => {
      if (e instanceof GalatTidakDitemukan) notFound();
      throw e;
    }),
    pilihanKota(aktor, { termasukNonaktif: true }),
  ]);
  const { rute } = rincian;

  return (
    <>
      <KepalaHalaman
        judul={rute.nama}
        kembali={KEMBALI}
        keterangan={<StatusAktif aktif={rute.aktif} />}
        aksi={
          rute.aktif ? (
            <TombolHapus
              label="Hapus rute"
              varian="kedua"
              ukuran="sedang"
              ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
              periksa={aksiRencanaHapusRute.bind(null, rute.id)}
              jalankan={aksiHapusRute.bind(null, rute.id)}
              keSetelah="/admin/rute"
            />
          ) : (
            <TombolAksi
              label="Aktifkan lagi"
              varian="kedua"
              ukuran="sedang"
              ikon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden />}
              jalankan={aksiAktifkanRute.bind(null, rute.id)}
            />
          )
        }
      />
      {!rute.aktif && (
        <Catatan jenis="waspada" judul="Rute ini nonaktif">
          Rute nonaktif tidak bisa dipilih untuk jadwal baru. Riwayat perjalanannya tetap tersimpan.
        </Catatan>
      )}
      <FormRute
        key={rute.diubahPada.toISOString()}
        kota={kota}
        awal={{ id: rute.id, nama: rute.nama, kota: rincian.kota.map((k) => ({ kotaId: k.kotaId, menitTempuh: k.menitTempuh, menitSinggah: k.menitSinggah })) }}
        dampak={rincian.dampak}
      />
    </>
  );
}

export default function HalamanUbahRute({ params }: PageProps<"/admin/rute/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <KepalaHalaman judul="Rute" kembali={KEMBALI} />
          <KerangkaForm isian={4} />
        </>
      }
    >
      <Isi params={params} />
    </Suspense>
  );
}
