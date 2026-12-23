import { RotateCcw, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TombolAksi, TombolHapus } from "@/komponen/ui/hapus";
import { Catatan, StatusAktif } from "@/komponen/ui/status";
import { KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { idDari } from "@/lib/daftar";
import { GalatTidakDitemukan } from "@/lib/galat";
import { ambilDenah } from "@/server/layanan/armada";
import { wajibHalaman } from "@/server/sesi";
import { aksiAktifkanDenah, aksiHapusDenah, aksiRencanaHapusDenah } from "../aksi";
import { EditorDenah } from "../editor-denah";

export const metadata: Metadata = { title: "Ubah denah kursi" };

const KEMBALI = { href: "/admin/denah", label: "Denah kursi" };

async function Isi({ params }: Pick<PageProps<"/admin/denah/[id]">, "params">) {
  const id = idDari((await params).id);
  const aktor = await wajibHalaman("master:lihat", `/admin/denah/${id ?? ""}`);
  if (!id) notFound();
  const rincian = await ambilDenah(aktor, id).catch((e) => {
    if (e instanceof GalatTidakDitemukan) notFound();
    throw e;
  });
  const { denah } = rincian;

  return (
    <>
      <KepalaHalaman
        judul={denah.nama}
        kembali={KEMBALI}
        keterangan={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <StatusAktif aktif={denah.aktif} />
            {rincian.bus.length > 0 && (
              <span className="text-sm">
                Dipakai{" "}
                {rincian.bus.map((b, i) => (
                  <span key={b.id}>
                    {i > 0 && ", "}
                    <Link href={`/admin/bus/${b.id}`} className="font-mono underline underline-offset-4 hover:text-aksen-tua">
                      {b.nomorPolisi}
                    </Link>
                  </span>
                ))}
              </span>
            )}
          </span>
        }
        aksi={
          denah.aktif ? (
            <TombolHapus
              label="Hapus denah"
              varian="kedua"
              ukuran="sedang"
              ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
              periksa={aksiRencanaHapusDenah.bind(null, denah.id)}
              jalankan={aksiHapusDenah.bind(null, denah.id)}
              keSetelah="/admin/denah"
            />
          ) : (
            <TombolAksi
              label="Aktifkan lagi"
              varian="kedua"
              ukuran="sedang"
              ikon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden />}
              jalankan={aksiAktifkanDenah.bind(null, denah.id)}
            />
          )
        }
      />
      {!denah.aktif && (
        <Catatan jenis="waspada" judul="Denah ini nonaktif">
          Denah nonaktif tidak bisa dipilih untuk bus baru.
        </Catatan>
      )}
      <EditorDenah
        key={denah.diubahPada.toISOString()}
        awal={{ id: denah.id, nama: denah.nama, jumlahBaris: denah.jumlahBaris, jumlahKolom: denah.jumlahKolom, kursi: rincian.kursi }}
        terkunci={rincian.tiketAktif > 0}
        tiketAktif={rincian.tiketAktif}
      />
    </>
  );
}

export default function HalamanUbahDenah({ params }: PageProps<"/admin/denah/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <KepalaHalaman judul="Denah kursi" kembali={KEMBALI} />
          <KerangkaForm isian={3} />
        </>
      }
    >
      <Isi params={params} />
    </Suspense>
  );
}
