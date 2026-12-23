import { Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { TombolHapus } from "@/komponen/ui/hapus";
import { Bagian, KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { idDari } from "@/lib/daftar";
import { GalatTidakDitemukan } from "@/lib/galat";
import { ambilTarif, TARIF_MAKS, TARIF_MIN } from "@/server/layanan/tarif";
import { wajibHalaman } from "@/server/sesi";
import { aksiHapusTarif, aksiRencanaHapusTarif } from "../aksi";
import { FormTarifUbah } from "../form-tarif";
import { StatusMasa } from "../masa";

export const metadata: Metadata = { title: "Ubah tarif" };

const KEMBALI = { href: "/admin/tarif", label: "Tarif" };

async function Isi({ params }: Pick<PageProps<"/admin/tarif/[id]">, "params">) {
  const id = idDari((await params).id);
  const aktor = await wajibHalaman("master:lihat", `/admin/tarif/${id ?? ""}`);
  if (!id) notFound();
  const tarif = await ambilTarif(aktor, id).catch((e) => {
    if (e instanceof GalatTidakDitemukan) notFound();
    throw e;
  });

  return (
    <>
      <KepalaHalaman
        judul="Ubah tarif"
        kembali={KEMBALI}
        keterangan={<StatusMasa masa={tarif.masa} />}
        aksi={
          <TombolHapus
            label="Hapus tarif"
            varian="kedua"
            ukuran="sedang"
            ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
            periksa={aksiRencanaHapusTarif.bind(null, tarif.id)}
            jalankan={aksiHapusTarif.bind(null, tarif.id)}
            keSetelah="/admin/tarif"
          />
        }
      />
      <div className="flex max-w-2xl flex-col gap-6">
        <Bagian judul="Pasangan kota dan kelas" keterangan="Tidak bisa diubah. Untuk pasangan kota atau kelas lain, tambah tarif baru.">
          <dl className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <dt className="text-sm text-tinta-kedua">Asal dan tujuan</dt>
              <dd className="font-medium">
                <PasanganKota asal={tarif.namaAsal} tujuan={tarif.namaTujuan} />
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-sm text-tinta-kedua">Kelas</dt>
              <dd className="font-medium">{tarif.namaKelas}</dd>
            </div>
          </dl>
        </Bagian>
        <FormTarifUbah
          key={tarif.diubahPada.toISOString()}
          tarif={{ id: tarif.id, harga: tarif.harga, berlakuDari: tarif.berlakuDari, berlakuSampai: tarif.berlakuSampai }}
          batas={{ min: TARIF_MIN, maks: TARIF_MAKS }}
        />
      </div>
    </>
  );
}

export default function HalamanUbahTarif({ params }: PageProps<"/admin/tarif/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <KepalaHalaman judul="Ubah tarif" kembali={KEMBALI} />
          <KerangkaForm isian={3} />
        </>
      }
    >
      <Isi params={params} />
    </Suspense>
  );
}
