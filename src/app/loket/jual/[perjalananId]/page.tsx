import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormJualLoket } from "@/komponen/loket/form-jual";
import { RingkasRuas } from "@/komponen/penumpang/ringkas-ruas";
import { Catatan } from "@/komponen/ui/status";
import { KepalaHalaman, Memuat } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { bacaRuas } from "@/lib/alur";
import { idDari } from "@/lib/daftar";
import { formatTanggal } from "@/lib/waktu";
import { ruasUntukLoket } from "@/server/layanan/loket";
import type { RincianRuas } from "@/server/layanan/pencarian";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Jual tiket" };

function alasanTutup(r: RincianRuas): string {
  if (r.ruas.statusPerjalanan === "dibatalkan") return "Perjalanan ini dibatalkan.";
  if (!r.jual.bisa) {
    if (r.jual.alasan === "sudah_berangkat") return "Bus sudah berangkat dari kota naik.";
    return r.jual.dibukaPada ? `Tiket untuk tanggal ini baru dijual mulai ${formatTanggal(r.jual.dibukaPada)}.` : "Tiket untuk tanggal ini belum dijual.";
  }
  if (r.harga === null) return "Ruas ini belum bertarif. Minta admin mengisi tarifnya.";
  return "Ruas ini belum bisa dijual.";
}

async function Isi({ params, searchParams }: PageProps<"/loket/jual/[perjalananId]">) {
  const [{ perjalananId }, sp] = await Promise.all([params, searchParams]);
  const aktor = await wajibHalaman("loket:jual", "/loket");
  const id = idDari(perjalananId);
  const ruas = bacaRuas(sp);
  if (!id || !ruas) notFound();
  const r = await ruasUntukLoket(aktor, { perjalananId: id, urutanNaik: ruas.naik, urutanTurun: ruas.turun });
  if (!r) notFound();

  const kembali = `/loket?asal=${r.ruas.kotaNaik.id}&tujuan=${r.ruas.kotaTurun.id}&tanggal=${r.tanggal}`;
  return (
    <>
      <KepalaHalaman judul="Jual tiket" kembali={{ href: kembali, label: "Jadwal lain" }} />
      <RingkasRuas
        ruas={{ kotaNaik: r.ruas.kotaNaik.nama, kotaTurun: r.ruas.kotaTurun.nama, berangkatPada: r.ruas.berangkatPada, tibaPada: r.ruas.tibaPada, lewatHari: r.lewatHari, menitTempuh: r.menitTempuh, kelas: r.ruas.kelas }}
        tambahan={
          <p className="text-tinta-kedua">
            Bus <span className="font-mono text-tinta">{r.ruas.nomorPolisi}</span>
          </p>
        }
      />
      {!r.bisaDipesan || r.harga === null ? (
        <Catatan jenis="waspada" judul="Keberangkatan ini tidak bisa dijual">
          <p>{alasanTutup(r)}</p>
          <p className="mt-3">
            <TautanTombol varian="kedua" ukuran="kecil" href={kembali}>
              Lihat jadwal lain
            </TautanTombol>
          </p>
        </Catatan>
      ) : (
        <FormJualLoket
          perjalananId={id}
          naik={ruas.naik}
          turun={ruas.turun}
          kotaNaik={r.ruas.kotaNaik.nama}
          kotaTurun={r.ruas.kotaTurun.nama}
          harga={r.harga}
          denah={r.denah}
          titikNaik={r.titikNaik.map((t) => ({ id: t.id, nama: t.nama }))}
          titikTurun={r.titikTurun.map((t) => ({ id: t.id, nama: t.nama }))}
          kembali={kembali}
        />
      )}
    </>
  );
}

export default function HalamanJualLoket(props: PageProps<"/loket/jual/[perjalananId]">) {
  return (
    <Suspense fallback={<Memuat label="Memuat denah kursi" />}>
      <Isi {...props} />
    </Suspense>
  );
}
