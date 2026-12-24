import { Bus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Catatan, Status } from "@/komponen/ui/status";
import { KepalaHalaman, Kosong, Memuat } from "@/komponen/ui/tata";
import { formatHariTanggal, formatJam, hariIniWib, lewatHari } from "@/lib/waktu";
import { perjalananKru, type PerjalananKru } from "@/server/layanan/manifes";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Perjalanan saya" };

function Kartu({ p, hariIni }: { p: PerjalananKru; hariIni: string }) {
  const lewat = lewatHari(p.berangkatPada, p.tibaPada);
  return (
    <li>
      <Link
        href={`/kru/perjalanan/${p.id}`}
        data-uji="perjalanan-kru"
        className="flex flex-col gap-3 rounded-kartu border border-garis bg-permukaan p-4 transition-colors duration-150 ease-keluar hover:border-garis-kuat hover:bg-timbul/50"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="font-medium text-tinta">
            {p.tanggal === hariIni ? "Hari ini" : formatHariTanggal(p.tanggal)}
            <span className="ml-2 font-mono font-normal">
              {formatJam(p.berangkatPada)}–{formatJam(p.tibaPada)}
            </span>
            {lewat > 0 && <span className="ml-1 text-xs font-normal text-waspada">+{lewat} hari</span>}
          </p>
          {p.status === "dibatalkan" && <Status jenis="batal">Dibatalkan</Status>}
        </div>
        <p className="text-sm text-tinta-kedua">
          {p.namaRute} · bus <span className="font-mono text-tinta">{p.nomorPolisi}</span>
        </p>
        <p className="border-t border-garis pt-3 text-sm text-tinta-kedua">
          <span className="font-mono text-tinta">{p.penumpang}</span> penumpang · <span className="font-mono text-tinta">{p.sudahNaik}</span> sudah naik
        </p>
      </Link>
    </li>
  );
}

async function Isi() {
  const aktor = await wajibHalaman("manifes:lihat", "/kru");
  const daftar = await perjalananKru(aktor);
  const hariIni = hariIniWib();

  if (aktor.peran === "admin") {
    return (
      <Catatan jenis="info" judul="Halaman ini untuk kru bus">
        Admin membuka manifes dari <Link href="/admin/perjalanan">Panel admin, Perjalanan</Link>, lalu memilih perjalanannya.
      </Catatan>
    );
  }
  if (daftar.length === 0) {
    return <Kosong ikon={Bus} judul="Belum ada perjalanan yang ditugaskan" keterangan="Perjalanan muncul di sini setelah admin menugaskan Anda. Yang tampil: dari kemarin sampai dua minggu ke depan." />;
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {daftar.map((p) => (
        <Kartu key={p.id} p={p} hariIni={hariIni} />
      ))}
    </ul>
  );
}

export default function HalamanKru() {
  return (
    <>
      <KepalaHalaman judul="Perjalanan saya" keterangan="Buka perjalanan untuk melihat manifes dan memindai tiket." />
      <Suspense fallback={<Memuat label="Memuat perjalanan" />}>
        <Isi />
      </Suspense>
    </>
  );
}
