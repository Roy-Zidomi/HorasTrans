import { UserX } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { TombolHapus } from "@/komponen/ui/hapus";
import { Catatan, StatusAktif } from "@/komponen/ui/status";
import { Bagian, KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { GalatTidakDitemukan, GalatValidasi } from "@/lib/galat";
import { formatTanggalJam } from "@/lib/waktu";
import { LABEL_PERAN, PERAN_STAF } from "@/server/izin";
import { ambilAkun } from "@/server/layanan/akun";
import { pilihanKota } from "@/server/layanan/kota";
import { wajibHalaman } from "@/server/sesi";
import { aksiHapusAkun, aksiRencanaHapusAkun } from "../aksi";
import { FormUbahAkun } from "../form-akun";
import { KeamananAkun } from "../keamanan-akun";

export const metadata: Metadata = { title: "Ubah akun" };

const KEMBALI = { href: "/admin/akun", label: "Akun staf" };

function Butir({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-tinta-kedua">{label}</dt>
      <dd className="wrap-anywhere text-tinta">{children}</dd>
    </div>
  );
}

async function Isi({ params }: Pick<PageProps<"/admin/akun/[id]">, "params">) {
  const { id } = await params;
  const aktor = await wajibHalaman("akun:kelola", `/admin/akun/${id}`);
  const [akun, kotaAktif] = await Promise.all([
    // Id akun adalah UUID. Id yang rusak ditolak layanan sebagai galat validasi; bagi pengunjung itu sama dengan tidak ada.
    ambilAkun(aktor, id).catch((e) => {
      if (e instanceof GalatTidakDitemukan || e instanceof GalatValidasi) notFound();
      throw e;
    }),
    pilihanKota(aktor),
  ]);
  const sendiri = akun.id === aktor.id;

  // Kota tugas yang sudah dinonaktifkan tetap ada di pilihan, supaya form menunjukkan keadaan sebenarnya.
  const kota = kotaAktif.map((k) => ({ id: k.id, nama: k.nama }));
  if (akun.kotaTugasId !== null && !kota.some((k) => k.id === akun.kotaTugasId)) {
    kota.push({ id: akun.kotaTugasId, nama: `${akun.namaKotaTugas ?? "Kota"} (nonaktif)` });
  }

  return (
    <>
      <KepalaHalaman
        judul={akun.nama}
        kembali={KEMBALI}
        keterangan={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <StatusAktif aktif={akun.aktif} />
            <span className="text-sm">{LABEL_PERAN[akun.peran]}</span>
          </span>
        }
        aksi={
          akun.aktif ? (
            <TombolHapus
              label="Nonaktifkan akun"
              varian="kedua"
              ukuran="sedang"
              ikon={<UserX size={16} strokeWidth={1.5} aria-hidden />}
              periksa={aksiRencanaHapusAkun.bind(null, akun.id)}
              jalankan={aksiHapusAkun.bind(null, akun.id)}
              keSetelah="/admin/akun"
            />
          ) : undefined
        }
      />
      <div className="flex max-w-3xl flex-col gap-6">
        {!akun.aktif && (
          <Catatan jenis="waspada" judul="Akun ini nonaktif">
            Akun nonaktif tidak bisa masuk. Untuk mengaktifkannya lagi, centang Akun aktif di bawah lalu simpan.
          </Catatan>
        )}
        {sendiri && (
          <Catatan jenis="info" judul="Ini akun Anda sendiri">
            Anda tidak bisa menurunkan peran atau menonaktifkan akun sendiri. Minta admin lain melakukannya.
          </Catatan>
        )}

        <Bagian judul="Identitas" keterangan="Nama dan email tidak bisa diubah setelah akun dibuat.">
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <Butir label="Nama">{akun.nama}</Butir>
            <Butir label="Email">{akun.email}</Butir>
            <Butir label="Masuk terakhir">
              {akun.masukTerakhirPada ? <span className="font-mono text-sm">{formatTanggalJam(akun.masukTerakhirPada)}</span> : "Belum pernah"}
            </Butir>
          </dl>
        </Bagian>

        <Bagian judul="Peran dan status" keterangan="Setelah perubahan disimpan, sesi akun ini berakhir dan staf diminta masuk lagi.">
          <FormUbahAkun
            akun={{ id: akun.id, peran: akun.peran, kotaTugasId: akun.kotaTugasId, aktif: akun.aktif }}
            peran={PERAN_STAF.map((p) => ({ nilai: p, label: LABEL_PERAN[p] }))}
            kota={kota}
          />
        </Bagian>

        <Bagian judul="Keamanan">
          <KeamananAkun akun={{ id: akun.id, nama: akun.nama, duaLangkah: akun.duaLangkah, wajibGantiSandi: akun.wajibGantiSandi }} sendiri={sendiri} />
        </Bagian>
      </div>
    </>
  );
}

export default function HalamanUbahAkun({ params }: PageProps<"/admin/akun/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <KepalaHalaman judul="Akun" kembali={KEMBALI} />
          <KerangkaForm isian={4} />
        </>
      }
    >
      <Isi params={params} />
    </Suspense>
  );
}
