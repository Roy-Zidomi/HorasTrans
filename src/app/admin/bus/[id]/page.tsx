import { RotateCcw, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TombolAksi, TombolHapus } from "@/komponen/ui/hapus";
import { Catatan, StatusAktif } from "@/komponen/ui/status";
import { Bagian, KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { idDari } from "@/lib/daftar";
import { GalatTidakDitemukan } from "@/lib/galat";
import { ambilBus, daftarKelas, pilihanDenah } from "@/server/layanan/armada";
import { wajibHalaman } from "@/server/sesi";
import { aksiAktifkanBus, aksiHapusBus, aksiRencanaHapusBus } from "../aksi";
import { FormBus } from "../form-bus";

export const metadata: Metadata = { title: "Ubah bus" };

const KEMBALI = { href: "/admin/bus", label: "Bus" };

async function Isi({ params }: Pick<PageProps<"/admin/bus/[id]">, "params">) {
  const id = idDari((await params).id);
  const aktor = await wajibHalaman("master:lihat", `/admin/bus/${id ?? ""}`);
  if (!id) notFound();
  const [rincian, semuaKelas, semuaDenah] = await Promise.all([
    ambilBus(aktor, id).catch((e) => {
      if (e instanceof GalatTidakDitemukan) notFound();
      throw e;
    }),
    daftarKelas(aktor),
    pilihanDenah(aktor),
  ]);
  const { bus, tiketAktif, jadwal } = rincian;
  // Kelas atau denah nonaktif hanya ikut bila itu yang sedang dipakai bus ini.
  const kelas = semuaKelas.filter((k) => k.aktif || k.id === bus.kelasId);
  const denah = semuaDenah.filter((d) => d.aktif || d.id === bus.denahId);

  return (
    <>
      <KepalaHalaman
        judul="Ubah bus"
        kembali={KEMBALI}
        keterangan={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono text-tinta">{bus.nomorPolisi}</span>
            <StatusAktif aktif={bus.aktif} />
          </span>
        }
        aksi={
          bus.aktif ? (
            <TombolHapus
              label="Hapus bus"
              varian="kedua"
              ukuran="sedang"
              ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
              periksa={aksiRencanaHapusBus.bind(null, bus.id)}
              jalankan={aksiHapusBus.bind(null, bus.id)}
              keSetelah="/admin/bus"
            />
          ) : (
            <TombolAksi
              label="Aktifkan lagi"
              varian="kedua"
              ukuran="sedang"
              ikon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden />}
              jalankan={aksiAktifkanBus.bind(null, bus.id)}
            />
          )
        }
      />
      <div className="flex max-w-2xl flex-col gap-6">
        {!bus.aktif && (
          <Catatan jenis="waspada" judul="Bus ini nonaktif">
            Bus nonaktif tidak bisa dipilih untuk jadwal baru. Riwayat perjalanannya tetap tersimpan.
          </Catatan>
        )}
        {tiketAktif > 0 && (
          <Catatan jenis="waspada" judul="Kelas dan denah terkunci">
            Bus ini masih punya <span className="font-mono">{tiketAktif}</span> tiket aktif, jadi kelas dan denahnya belum bisa diganti. Untuk memindahkan
            penumpang ke bus lain, pakai fitur ganti bus.
          </Catatan>
        )}
        <FormBus
          key={bus.diubahPada.toISOString()}
          kelas={kelas.map((k) => ({ id: k.id, nama: k.nama, aktif: k.aktif }))}
          denah={denah.map((d) => ({ id: d.id, nama: d.nama, aktif: d.aktif, jumlahKursi: d.jumlahKursi }))}
          awal={{ id: bus.id, nomorPolisi: bus.nomorPolisi, kelasId: bus.kelasId, denahId: bus.denahId, terkunci: tiketAktif > 0 }}
        />
        <Bagian judul="Dipakai di jadwal" keterangan="Bus yang sudah pernah dijadwalkan tidak dihapus permanen, hanya dinonaktifkan.">
          {jadwal.length === 0 ? (
            <p className="text-sm text-tinta-kedua">Belum ada jadwal yang memakai bus ini</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {jadwal.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center gap-x-3">
                  <Link href={`/admin/jadwal/${j.id}`} className="underline underline-offset-4 hover:text-aksen-tua">
                    {j.nama}
                  </Link>
                  {!j.aktif && <span className="text-tinta-redup">nonaktif</span>}
                </li>
              ))}
            </ul>
          )}
        </Bagian>
      </div>
    </>
  );
}

export default function HalamanUbahBus({ params }: PageProps<"/admin/bus/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <KepalaHalaman judul="Ubah bus" kembali={KEMBALI} />
          <KerangkaForm isian={3} />
        </>
      }
    >
      <Isi params={params} />
    </Suspense>
  );
}
