import { CalendarX } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { FormCari } from "@/komponen/penumpang/form-cari";
import { Catatan, Status } from "@/komponen/ui/status";
import { Kosong, Memuat } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { bacaCari } from "@/lib/alur";
import { GalatValidasi } from "@/lib/galat";
import { formatRupiah } from "@/lib/uang";
import { formatDurasi, formatHariTanggal, formatJam, formatTanggal, formatTanggalPanjang, hariIniWib, tambahHari } from "@/lib/waktu";
import { cariUntukLoket, pilihanLoket } from "@/server/layanan/loket";
import type { HasilCari, PilihanPerjalanan } from "@/server/layanan/pencarian";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Jual tiket" };

const alamatLoket = (p: { asal: number; tujuan: number; tanggal: string }) => `/loket?asal=${p.asal}&tujuan=${p.tujuan}&tanggal=${p.tanggal}`;

function alasanTutup(j: PilihanPerjalanan): string {
  if (j.alasan === "sudah_berangkat") return "Bus sudah berangkat dari kota ini";
  if (j.alasan === "belum_dibuka") return j.dibukaPada ? `Dijual mulai ${formatTanggal(j.dibukaPada)}` : "Belum dijual";
  if (j.sisaKursi === 0) return "Kursi habis untuk ruas ini";
  return "Belum bisa dijual";
}

function BarisJadwal({ j }: { j: PilihanPerjalanan }) {
  return (
    <li data-uji="jadwal-loket" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-kartu border border-garis bg-permukaan p-4">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-mono text-xl font-medium text-tinta">
          <span className="sr-only">Berangkat </span>
          {formatJam(j.berangkatPada)}
          <span className="mx-2 font-sans text-sm font-normal text-tinta-redup">sampai</span>
          {formatJam(j.tibaPada)}
          {j.lewatHari > 0 && <span className="ml-1 align-top font-sans text-xs font-normal text-waspada">+{j.lewatHari} hari</span>}
        </p>
        <p className="text-sm text-tinta-kedua">
          {formatDurasi(j.menitTempuh)} · {j.kelas} · sisa <span className="font-mono text-tinta">{j.sisaKursi}</span> dari <span className="font-mono">{j.jumlahKursi}</span> kursi
        </p>
      </div>
      <div className="flex items-center gap-4">
        <p className="font-mono text-lg font-medium text-tinta">{formatRupiah(j.harga)}</p>
        {j.bisaDipesan || (j.alasan === "kursi_kurang" && j.sisaKursi > 0) ? (
          <TautanTombol href={`/loket/jual/${j.perjalananId}?naik=${j.urutanNaik}&turun=${j.urutanTurun}`}>
            Pilih kursi<span className="sr-only"> untuk berangkat {formatJam(j.berangkatPada)}</span>
          </TautanTombol>
        ) : (
          <Status jenis="nonaktif" lipat className="max-w-48">
            {alasanTutup(j)}
          </Status>
        )}
      </div>
    </li>
  );
}

async function Isi({ searchParams }: Pick<PageProps<"/loket">, "searchParams">) {
  const aktor = await wajibHalaman("loket:jual", "/loket");
  const p = bacaCari(await searchParams);
  const hariIni = hariIniWib();
  const pilihan = await pilihanLoket(aktor);
  // Tanpa pilihan, kota tugas petugas menjadi kota asal dan tanggalnya hari ini: loket paling sering menjual untuk keberangkatan berikutnya.
  const form = (
    <FormCari aksi="/loket" kota={pilihan.kota} pasangan={pilihan.pasangan} hariIni={hariIni} awal={{ asal: p.asal ?? pilihan.kotaTugasId, tujuan: p.tujuan, tanggal: p.tanggal ?? hariIni, penumpang: p.penumpang }} />
  );

  let hasil: HasilCari | null = null;
  let galat: string | null = null;
  if (p.asal && p.tujuan && p.tanggal) {
    try {
      hasil = await cariUntukLoket(aktor, { asalId: p.asal, tujuanId: p.tujuan, tanggal: p.tanggal, penumpang: 1 });
    } catch (e) {
      if (!(e instanceof GalatValidasi)) throw e;
      galat = Object.values(e.kolom).flat().join(" ");
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
      <section aria-label="Cari keberangkatan" className="rounded-panel border border-garis bg-permukaan p-5 lg:sticky lg:top-32">
        {form}
      </section>

      <div className="flex min-w-0 flex-col gap-4">
        {galat && (
          <Catatan jenis="bahaya" peran="alert">
            {galat}
          </Catatan>
        )}
        {!hasil && !galat && (
          <Catatan jenis="info" judul="Pilih kota dan tanggal">
            Kursi yang dijual di sini langsung tertutup di web untuk ruas yang sama. Loket menjual sampai bus meninggalkan kota naik.
          </Catatan>
        )}
        {hasil && (
          <>
            <header className="flex flex-col gap-1">
              <h2 className="text-lg font-medium text-tinta">
                <PasanganKota asal={hasil.asal.nama} tujuan={hasil.tujuan.nama} />
              </h2>
              <p className="text-tinta-kedua">{formatTanggalPanjang(hasil.tanggal)}</p>
            </header>
            {hasil.tanggalLewat ? (
              <Kosong ikon={CalendarX} judul="Tanggal itu sudah lewat" keterangan="Pilih hari ini atau tanggal sesudahnya." />
            ) : hasil.perjalanan.length === 0 ? (
              <Kosong
                ikon={CalendarX}
                judul="Tidak ada keberangkatan pada tanggal ini"
                keterangan="Semua bus sudah berangkat atau jadwalnya belum dibuka."
                aksi={
                  <TautanTombol varian="kedua" href={alamatLoket({ asal: hasil.asal.id, tujuan: hasil.tujuan.id, tanggal: tambahHari(hasil.tanggal, 1) })}>
                    Lihat {formatHariTanggal(tambahHari(hasil.tanggal, 1))}
                  </TautanTombol>
                }
              />
            ) : (
              <ul className="flex flex-col gap-3">
                {hasil.perjalanan.map((j) => (
                  <BarisJadwal key={`${j.perjalananId}-${j.urutanNaik}-${j.urutanTurun}`} j={j} />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function HalamanLoket({ searchParams }: PageProps<"/loket">) {
  return (
    <>
      <h1 className="text-judul font-medium text-tinta">Jual tiket</h1>
      <Suspense fallback={<Memuat label="Memuat jadwal" />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </>
  );
}
