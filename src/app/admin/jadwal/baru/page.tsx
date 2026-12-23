import type { Metadata } from "next";
import { Suspense } from "react";
import { Catatan } from "@/komponen/ui/status";
import { KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { hariIniWib } from "@/lib/waktu";
import { pilihanBus } from "@/server/layanan/armada";
import { pilihanRute } from "@/server/layanan/rute";
import { wajibHalaman } from "@/server/sesi";
import { FormJadwal } from "../form-jadwal";

export const metadata: Metadata = { title: "Tambah jadwal" };

async function Isi() {
  const aktor = await wajibHalaman("master:ubah", "/admin/jadwal/baru");
  const [rute, bus] = await Promise.all([pilihanRute(aktor), pilihanBus(aktor)]);
  const ruteAktif = rute.filter((r) => r.aktif);
  const busAktif = bus.filter((b) => b.aktif);

  if (ruteAktif.length === 0 || busAktif.length === 0) {
    return (
      <div className="flex max-w-xl flex-col gap-4">
        <Catatan jenis="waspada" judul="Jadwal memerlukan rute dan bus">
          {ruteAktif.length === 0 ? "Belum ada rute aktif. " : ""}
          {busAktif.length === 0 ? "Belum ada bus aktif. " : ""}
          Tambahkan dulu, lalu kembali ke halaman ini.
        </Catatan>
        <div className="flex flex-wrap gap-2">
          {ruteAktif.length === 0 && (
            <TautanTombol href="/admin/rute/baru" varian="kedua">
              Tambah rute
            </TautanTombol>
          )}
          {busAktif.length === 0 && (
            <TautanTombol href="/admin/bus/baru" varian="kedua">
              Tambah bus
            </TautanTombol>
          )}
        </div>
      </div>
    );
  }

  return (
    <FormJadwal
      rute={ruteAktif.map((r) => ({ id: r.id, nama: r.nama, aktif: r.aktif, kota: r.kota.map((k) => k.namaKota) }))}
      bus={busAktif}
      hariIni={hariIniWib()}
    />
  );
}

export default function HalamanJadwalBaru() {
  return (
    <>
      <KepalaHalaman judul="Tambah jadwal" kembali={{ href: "/admin/jadwal", label: "Jadwal" }} />
      <Suspense fallback={<KerangkaForm isian={6} />}>
        <Isi />
      </Suspense>
    </>
  );
}
