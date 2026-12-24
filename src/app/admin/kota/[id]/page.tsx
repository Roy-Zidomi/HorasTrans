import { ExternalLink, MapPin, RotateCcw, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TombolAksi, TombolHapus } from "@/komponen/ui/hapus";
import { Catatan, StatusAktif } from "@/komponen/ui/status";
import { Bagian, KepalaHalaman, KerangkaForm, Kosong } from "@/komponen/ui/tata";
import { idDari } from "@/lib/daftar";
import { GalatTidakDitemukan } from "@/lib/galat";
import { ambilKota } from "@/server/layanan/kota";
import { wajibHalaman } from "@/server/sesi";
import { aksiAktifkanKota, aksiHapusKota, aksiHapusTitikNaik, aksiRencanaHapusKota, aksiRencanaHapusTitikNaik } from "../aksi";
import { FormNamaKota, TombolTitikNaik } from "../form-kota";

export const metadata: Metadata = { title: "Ubah kota" };

const KEMBALI = { href: "/admin/kota", label: "Kota dan titik naik" };

function tautanPeta(lintang: string, bujur: string): string {
  return `https://www.openstreetmap.org/?mlat=${lintang}&mlon=${bujur}#map=17/${lintang}/${bujur}`;
}

async function Isi({ params }: Pick<PageProps<"/admin/kota/[id]">, "params">) {
  const id = idDari((await params).id);
  const aktor = await wajibHalaman("master:lihat", `/admin/kota/${id ?? ""}`);
  if (!id) notFound();
  const rincian = await ambilKota(aktor, id).catch((e) => {
    if (e instanceof GalatTidakDitemukan) notFound();
    throw e;
  });
  const { kota, titik, rute } = rincian;

  return (
    <>
      <KepalaHalaman
        judul={kota.nama}
        kembali={KEMBALI}
        keterangan={<StatusAktif aktif={kota.aktif} />}
        aksi={
          kota.aktif ? (
            <TombolHapus
              label="Hapus kota"
              varian="kedua"
              ukuran="sedang"
              ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
              periksa={aksiRencanaHapusKota.bind(null, kota.id)}
              jalankan={aksiHapusKota.bind(null, kota.id)}
              keSetelah="/admin/kota"
            />
          ) : (
            <TombolAksi
              label="Aktifkan lagi"
              varian="kedua"
              ukuran="sedang"
              ikon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden />}
              jalankan={aksiAktifkanKota.bind(null, kota.id)}
            />
          )
        }
      />
      {!kota.aktif && (
        <Catatan jenis="waspada" judul="Kota ini nonaktif">
          Kota nonaktif tidak bisa dipilih untuk rute, tarif, atau pesanan baru. Riwayatnya tetap tersimpan.
        </Catatan>
      )}
      <div className="flex max-w-3xl flex-col gap-6">
        <Bagian judul="Nama">
          <FormNamaKota id={kota.id} nama={kota.nama} />
        </Bagian>

        <Bagian judul="Titik naik" keterangan="Tempat penumpang naik dan turun. Kota di rute aktif harus punya minimal satu titik yang dipakai.">
          {titik.length === 0 ? (
            <Kosong ikon={MapPin} judul="Belum ada titik naik" keterangan="Tanpa titik naik, penumpang tidak bisa memilih kota ini." />
          ) : (
            <ul className="flex flex-col divide-y divide-garis">
              {titik.map((t) => {
                const peta = t.lintang && t.bujur ? `${Number(t.lintang)}, ${Number(t.bujur)}` : "";
                return (
                  <li key={t.id} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                    <div className="flex min-w-0 flex-col gap-1">
                      <p className="font-medium">
                        {t.nama}
                        {!t.aktif && <span className="ml-2 text-sm font-normal text-tinta-redup">tidak dipakai</span>}
                      </p>
                      <p className="text-sm text-tinta-kedua">{t.alamat}</p>
                      {t.lintang && t.bujur ? (
                        <a
                          href={tautanPeta(t.lintang, t.bujur)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 self-start font-mono text-xs text-tinta-kedua underline underline-offset-4 hover:text-tinta"
                        >
                          {peta}
                          <ExternalLink size={12} strokeWidth={1.75} aria-hidden />
                          <span className="sr-only">, buka di peta (tab baru)</span>
                        </a>
                      ) : (
                        <p className="text-xs text-tinta-redup">Titik peta belum diisi</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <TombolTitikNaik kotaId={kota.id} namaKota={kota.nama} titik={{ id: t.id, nama: t.nama, alamat: t.alamat, titikPeta: peta, aktif: t.aktif, pesananMendatang: t.pesananMendatang }} />
                      <TombolHapus
                        label="Hapus"
                        ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
                        nama={t.nama}
                        periksa={aksiRencanaHapusTitikNaik.bind(null, t.id)}
                        jalankan={aksiHapusTitikNaik.bind(null, t.id)}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div>
            <TombolTitikNaik kotaId={kota.id} namaKota={kota.nama} />
          </div>
        </Bagian>

        <Bagian judul="Dipakai di rute" keterangan="Kota yang sudah dipakai rute tidak dihapus permanen, hanya dinonaktifkan.">
          {rute.length === 0 ? (
            <p className="text-sm text-tinta-kedua">Belum ada rute yang melewati kota ini</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {rute.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3">
                  <Link href={`/admin/rute/${r.id}`} className="underline underline-offset-4 hover:text-aksen-tua">
                    {r.nama}
                  </Link>
                  {!r.aktif && <span className="text-tinta-redup">nonaktif</span>}
                </li>
              ))}
            </ul>
          )}
        </Bagian>
      </div>
    </>
  );
}

export default function HalamanUbahKota({ params }: PageProps<"/admin/kota/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <KepalaHalaman judul="Kota" kembali={KEMBALI} />
          <KerangkaForm isian={3} />
        </>
      }
    >
      <Isi params={params} />
    </Suspense>
  );
}
