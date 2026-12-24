import { Globe, GlobeLock, RotateCcw, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TombolAksi, TombolHapus } from "@/komponen/ui/hapus";
import { Catatan, StatusAktif } from "@/komponen/ui/status";
import { KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { idDari } from "@/lib/daftar";
import { GalatTidakDitemukan } from "@/lib/galat";
import { hariIniWib } from "@/lib/waktu";
import { pilihanBus } from "@/server/layanan/armada";
import { ambilJadwal } from "@/server/layanan/jadwal";
import { pilihanRute } from "@/server/layanan/rute";
import { wajibHalaman } from "@/server/sesi";
import { aksiAktifkanJadwal, aksiAturJualWeb, aksiHapusJadwal, aksiRencanaHapusJadwal } from "../aksi";
import { FormJadwal } from "../form-jadwal";

export const metadata: Metadata = { title: "Ubah jadwal" };

const KEMBALI = { href: "/admin/jadwal", label: "Jadwal" };

async function Isi({ params }: Pick<PageProps<"/admin/jadwal/[id]">, "params">) {
  const id = idDari((await params).id);
  const aktor = await wajibHalaman("master:lihat", `/admin/jadwal/${id ?? ""}`);
  if (!id) notFound();
  const [rincian, rute, bus] = await Promise.all([
    ambilJadwal(aktor, id).catch((e) => {
      if (e instanceof GalatTidakDitemukan) notFound();
      throw e;
    }),
    pilihanRute(aktor),
    pilihanBus(aktor),
  ]);
  const { jadwal } = rincian;

  return (
    <>
      <KepalaHalaman
        judul={jadwal.nama}
        kembali={KEMBALI}
        keterangan={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <StatusAktif aktif={jadwal.aktif} />
            <Link href={`/admin/perjalanan?jadwal=${jadwal.id}`} className="text-sm underline underline-offset-4 hover:text-aksen-tua">
              <span className="font-mono">{rincian.perjalananMendatang}</span> perjalanan mendatang
            </Link>
          </span>
        }
        aksi={
          jadwal.aktif ? (
            <TombolHapus
              label="Hapus jadwal"
              varian="kedua"
              ukuran="sedang"
              ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
              periksa={aksiRencanaHapusJadwal.bind(null, jadwal.id)}
              jalankan={aksiHapusJadwal.bind(null, jadwal.id)}
              keSetelah="/admin/jadwal"
            />
          ) : (
            <TombolAksi
              label="Aktifkan lagi"
              varian="kedua"
              ukuran="sedang"
              ikon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden />}
              jalankan={aksiAktifkanJadwal.bind(null, jadwal.id)}
            />
          )
        }
      />
      {!jadwal.aktif && (
        <Catatan jenis="waspada" judul="Jadwal ini nonaktif">
          Tidak ada perjalanan baru yang dibuat. Aktifkan lagi untuk melanjutkannya.
        </Catatan>
      )}
      {jadwal.aktif && (
        <div className="flex flex-col gap-3 rounded-kartu border border-garis bg-timbul p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="flex min-w-0 flex-col gap-1">
            <p className="font-medium text-tinta">{jadwal.dijualDiWeb ? "Dijual di web dan loket" : "Hanya dijual di loket"}</p>
            <p className="text-sm text-tinta-kedua">
              {jadwal.dijualDiWeb
                ? "Keberangkatan jadwal ini muncul di pencarian web dan bisa dipesan penumpang."
                : "Keberangkatan jadwal ini tidak muncul di pencarian web. Pesanan web yang sudah ada tetap berlaku."}
            </p>
          </div>
          <TombolAksi
            label={jadwal.dijualDiWeb ? "Hentikan penjualan web" : "Jual di web"}
            varian="kedua"
            ukuran="sedang"
            ikon={jadwal.dijualDiWeb ? <GlobeLock size={16} strokeWidth={1.5} aria-hidden /> : <Globe size={16} strokeWidth={1.5} aria-hidden />}
            jalankan={aksiAturJualWeb.bind(null, jadwal.id, !jadwal.dijualDiWeb)}
          />
        </div>
      )}
      {rincian.tiketAktif > 0 && (
        <Catatan jenis="waspada" judul={`${rincian.tiketAktif} tiket aktif di jadwal ini`}>
          Perjalanan yang sudah punya tiket tidak ikut berubah saat jadwal diubah. Jam dan busnya tetap seperti saat tiket dibeli.
        </Catatan>
      )}
      <FormJadwal
        key={jadwal.diubahPada.toISOString()}
        rute={rute.map((r) => ({ id: r.id, nama: r.nama, aktif: r.aktif, kota: r.kota.map((k) => k.namaKota) }))}
        bus={bus}
        hariIni={hariIniWib()}
        awal={{
          id: jadwal.id,
          nama: jadwal.nama,
          ruteId: jadwal.ruteId,
          jamBerangkat: jadwal.jamBerangkat,
          hariOperasi: jadwal.hariOperasi,
          berlakuDari: jadwal.berlakuDari,
          berlakuSampai: jadwal.berlakuSampai,
          busIds: rincian.busIds,
          ruteTerkunci: rincian.jumlahPerjalanan > 0,
        }}
      />
    </>
  );
}

export default function HalamanUbahJadwal({ params }: PageProps<"/admin/jadwal/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <KepalaHalaman judul="Jadwal" kembali={KEMBALI} />
          <KerangkaForm isian={6} />
        </>
      }
    >
      <Isi params={params} />
    </Suspense>
  );
}
