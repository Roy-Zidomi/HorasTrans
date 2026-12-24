import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { PilihKursi } from "@/komponen/penumpang/pilih-kursi";
import { RingkasRuas } from "@/komponen/penumpang/ringkas-ruas";
import { Catatan } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { alamatCari, bacaCari, bacaKursi, bacaRuas, bacaTitik } from "@/lib/alur";
import { idDari } from "@/lib/daftar";
import { formatTanggal } from "@/lib/waktu";
import { rincianRuas, type RincianRuas } from "@/server/layanan/pencarian";

export const metadata: Metadata = { title: "Pilih kursi" };

function alasanTutup(r: RincianRuas): string {
  if (r.ruas.statusPerjalanan === "dibatalkan") return "Perjalanan ini dibatalkan. Pilih keberangkatan lain.";
  if (r.hanyaLoket) return "Keberangkatan ini tidak dijual di web. Tiket bisa dibeli di loket.";
  if (!r.jual.bisa) {
    if (r.jual.alasan === "sudah_berangkat") return "Bus sudah berangkat dari kota naik. Pilih keberangkatan lain.";
    if (r.jual.alasan === "tutup_web") return "Penjualan di web untuk keberangkatan ini sudah ditutup. Tiket masih bisa dibeli di loket selama kursi tersedia.";
    return r.jual.dibukaPada ? `Tiket untuk tanggal ini baru dijual mulai ${formatTanggal(r.jual.dibukaPada)}.` : "Tiket untuk tanggal ini belum dijual.";
  }
  return "Ruas ini belum bisa dipesan di web. Pilih keberangkatan lain.";
}

async function Isi({ params, searchParams }: PageProps<"/pesan/[perjalananId]">) {
  const [{ perjalananId }, sp] = await Promise.all([params, searchParams]);
  const id = idDari(perjalananId);
  const ruas = bacaRuas(sp);
  if (!id || !ruas) notFound();
  // Denah dan status jual bergantung pada jam: io() menahan bagian ini di luar prerender, termasuk prerender untuk prefetch.
  await io();
  const r = await rincianRuas({ perjalananId: id, urutanNaik: ruas.naik, urutanTurun: ruas.turun });
  if (!r) notFound();

  const penumpang = bacaCari(sp).penumpang;
  const kembali = alamatCari({ asal: r.ruas.kotaNaik.id, tujuan: r.ruas.kotaTurun.id, tanggal: r.tanggal, penumpang });
  const data = { kotaNaik: r.ruas.kotaNaik.nama, kotaTurun: r.ruas.kotaTurun.nama, berangkatPada: r.ruas.berangkatPada, tibaPada: r.ruas.tibaPada, lewatHari: r.lewatHari, menitTempuh: r.menitTempuh, kelas: r.ruas.kelas };

  return (
    <>
      <Link href={kembali} className="inline-flex h-8 items-center gap-1.5 self-start rounded-kontrol pr-2 text-sm text-tinta-kedua transition-colors duration-150 ease-keluar hover:text-tinta">
        <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
        Jadwal lain
      </Link>
      <RingkasRuas judul ruas={data} />
      {!r.bisaDipesan || r.harga === null ? (
        <Catatan jenis="waspada" judul="Keberangkatan ini tidak bisa dipesan">
          <p>{alasanTutup(r)}</p>
          <p className="mt-3">
            <TautanTombol varian="kedua" ukuran="kecil" href={kembali}>
              Lihat jadwal lain
            </TautanTombol>
          </p>
        </Catatan>
      ) : (
        <PilihKursi
          perjalananId={id}
          naik={ruas.naik}
          turun={ruas.turun}
          kotaNaik={r.ruas.kotaNaik.nama}
          kotaTurun={r.ruas.kotaTurun.nama}
          harga={r.harga}
          denah={r.denah}
          titikNaik={r.titikNaik.map((t) => ({ id: t.id, nama: t.nama, alamat: t.alamat }))}
          titikTurun={r.titikTurun.map((t) => ({ id: t.id, nama: t.nama, alamat: t.alamat }))}
          awal={{ kursi: bacaKursi(sp.kursi), ...bacaTitik(sp) }}
          anjuran={penumpang}
        />
      )}
    </>
  );
}

function Kerangka() {
  return (
    <div className="flex flex-col gap-4">
      <Memuat label="Memuat denah kursi" />
      <div aria-hidden className="flex flex-col gap-4">
        <span className="block h-7 w-56 rounded bg-timbul" />
        <span className="block h-4 w-40 rounded bg-timbul" />
        <div className="flex justify-center rounded-panel border border-garis bg-permukaan py-5">
          <div className="grid grid-cols-5 gap-2">
            {Array.from({ length: 35 }, (_, i) => (
              <span key={i} className={i % 5 === 2 ? "size-11" : "block size-11 rounded-kontrol bg-timbul"} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function HalamanKursi(props: PageProps<"/pesan/[perjalananId]">) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <Suspense fallback={<Kerangka />}>
        <Isi {...props} />
      </Suspense>
    </div>
  );
}
