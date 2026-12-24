import { CalendarX, Check, ChevronLeft, ChevronRight, SearchX } from "lucide-react";
import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { FormCari } from "@/komponen/penumpang/form-cari";
import { Catatan, Status } from "@/komponen/ui/status";
import { Kosong, Memuat } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { alamatCari, alamatKursi, bacaCari, type ParamCari } from "@/lib/alur";
import { GalatValidasi } from "@/lib/galat";
import { gabung } from "@/lib/kelas";
import { BAGIAN_HARI, LABEL_BAGIAN_HARI, type BagianHari } from "@/lib/penjualan";
import { formatRupiah } from "@/lib/uang";
import { formatDurasi, formatHariTanggal, formatJam, formatTanggal, formatTanggalPanjang, hariIniWib, tambahHari } from "@/lib/waktu";
import { cariPerjalanan, pilihanPencarian, type HasilCari, type PilihanPerjalanan } from "@/server/layanan/pencarian";

export const metadata: Metadata = { title: "Jadwal keberangkatan" };

const KELAS_PILIHAN =
  "inline-flex h-10 items-center gap-1.5 rounded-kontrol border px-3 text-sm whitespace-nowrap transition-colors duration-150 ease-keluar";
const pilihan = (aktif: boolean) =>
  gabung(KELAS_PILIHAN, aktif ? "border-tinta bg-permukaan font-medium text-tinta" : "border-garis-kuat bg-permukaan text-tinta-kedua hover:bg-timbul hover:text-tinta");

/** Lima hari di sekitar tanggal yang dicari; tanggal yang sudah lewat tidak ditawarkan. */
function DeretTanggal({ p, hariIni }: { p: ParamCari & { tanggal: string }; hariIni: string }) {
  const mulai = tambahHari(p.tanggal, -1) < hariIni ? hariIni : tambahHari(p.tanggal, -1);
  const hari = Array.from({ length: 5 }, (_, i) => tambahHari(mulai, i));
  const sebelum = tambahHari(p.tanggal, -1);
  return (
    <nav aria-label="Ganti tanggal" className="flex items-center gap-1">
      {sebelum >= hariIni ? (
        <Link href={alamatCari({ ...p, tanggal: sebelum })} aria-label="Hari sebelumnya" className="inline-flex size-10 shrink-0 items-center justify-center rounded-kontrol text-tinta-kedua transition-colors duration-150 ease-keluar hover:bg-timbul hover:text-tinta">
          <ChevronLeft size={18} strokeWidth={1.75} aria-hidden />
        </Link>
      ) : (
        <span aria-hidden className="size-10 shrink-0" />
      )}
      <ul className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
        {hari.map((t) => {
          const aktif = t === p.tanggal;
          const [namaHari, sisanya] = formatHariTanggal(t).split(", ");
          return (
            <li key={t} className="flex-1">
              <Link
                href={alamatCari({ ...p, tanggal: t })}
                aria-current={aktif ? "date" : undefined}
                className={gabung(
                  "flex h-14 min-w-14 flex-col items-center justify-center rounded-kontrol border text-sm transition-colors duration-150 ease-keluar",
                  aktif ? "border-tinta bg-permukaan text-tinta" : "border-transparent text-tinta-kedua hover:bg-timbul hover:text-tinta",
                )}
              >
                <span className="text-xs">{namaHari}</span>
                <span className={gabung("font-mono", aktif && "font-medium")}>{sisanya}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      <Link href={alamatCari({ ...p, tanggal: tambahHari(p.tanggal, 1) })} aria-label="Hari berikutnya" className="inline-flex size-10 shrink-0 items-center justify-center rounded-kontrol text-tinta-kedua transition-colors duration-150 ease-keluar hover:bg-timbul hover:text-tinta">
        <ChevronRight size={18} strokeWidth={1.75} aria-hidden />
      </Link>
    </nav>
  );
}

/** P-02: urut jam atau harga, saring waktu berangkat dan kelas. Semua pilihan adalah tautan, jadi bisa dibagikan. */
function UrutDanSaring({ p, hasil }: { p: ParamCari; hasil: HasilCari }) {
  const ganti = (waktu: BagianHari) => (p.waktu.includes(waktu) ? p.waktu.filter((w) => w !== waktu) : [...p.waktu, waktu]);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span id="label-urut" className="text-sm text-tinta-kedua">
          Urutkan
        </span>
        <ul aria-labelledby="label-urut" className="flex gap-2">
          {(
            [
              ["jam", "Jam berangkat"],
              ["harga", "Harga termurah"],
            ] as const
          ).map(([nilai, label]) => (
            <li key={nilai}>
              <Link href={alamatCari({ ...p, urut: nilai })} aria-current={p.urut === nilai ? "true" : undefined} className={pilihan(p.urut === nilai)}>
                {p.urut === nilai && <Check size={14} strokeWidth={2} aria-hidden />}
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span id="label-waktu" className="text-sm text-tinta-kedua">
          Waktu berangkat
        </span>
        <ul aria-labelledby="label-waktu" className="flex flex-wrap gap-2">
          {BAGIAN_HARI.map((b) => {
            const aktif = p.waktu.includes(b);
            const [nama, jam] = LABEL_BAGIAN_HARI[b].split(" ");
            return (
              <li key={b}>
                <Link href={alamatCari({ ...p, waktu: ganti(b) })} aria-current={aktif ? "true" : undefined} title={LABEL_BAGIAN_HARI[b]} className={pilihan(aktif)}>
                  {aktif && <Check size={14} strokeWidth={2} aria-hidden />}
                  {nama}
                  <span className="sr-only"> ({jam})</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
      {hasil.kelasTersedia.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span id="label-kelas" className="text-sm text-tinta-kedua">
            Kelas
          </span>
          <ul aria-labelledby="label-kelas" className="flex flex-wrap gap-2">
            {[{ id: null as number | null, nama: "Semua" }, ...hasil.kelasTersedia].map((k) => {
              const aktif = (p.kelas ?? null) === k.id;
              return (
                <li key={k.id ?? "semua"}>
                  <Link href={alamatCari({ ...p, kelas: k.id })} aria-current={aktif ? "true" : undefined} className={pilihan(aktif)}>
                    {aktif && <Check size={14} strokeWidth={2} aria-hidden />}
                    {k.nama}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function alasanTutup(j: PilihanPerjalanan, penumpang: number): string {
  if (j.alasan === "tutup_web") return "Penjualan web sudah tutup. Tiket masih bisa dibeli di loket";
  if (j.alasan === "belum_dibuka") return j.dibukaPada ? `Dijual mulai ${formatTanggal(j.dibukaPada)}` : "Belum dijual";
  if (j.alasan === "kursi_kurang") return j.sisaKursi === 0 ? "Kursi habis untuk ruas ini" : `Sisa ${j.sisaKursi} kursi, kurang untuk ${penumpang} penumpang`;
  return "Bus sudah berangkat";
}

function KartuJadwal({ j, hasil }: { j: PilihanPerjalanan; hasil: HasilCari }) {
  return (
    <li className="flex flex-col gap-4 rounded-kartu border border-garis bg-permukaan p-4 md:p-5">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3">
        <p className="font-mono text-xl font-medium text-tinta">
          <span className="sr-only">Berangkat </span>
          {formatJam(j.berangkatPada)}
        </p>
        {/* Garis rute kecil: titik berlubang di kota naik, titik terisi di kota turun. */}
        <p className="flex items-center gap-2 text-xs text-tinta-kedua">
          <span aria-hidden className="size-2 shrink-0 rounded-full border-[1.5px] border-aksen" />
          <span aria-hidden className="h-px flex-1 bg-aksen/40" />
          <span className="shrink-0">{formatDurasi(j.menitTempuh)}</span>
          <span aria-hidden className="h-px flex-1 bg-aksen/40" />
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-aksen" />
        </p>
        <p className="text-right font-mono text-xl font-medium text-tinta">
          <span className="sr-only">Tiba </span>
          {formatJam(j.tibaPada)}
          {j.lewatHari > 0 && <span className="ml-1 align-top font-sans text-xs font-normal text-waspada">+{j.lewatHari} hari</span>}
        </p>
        <p className="text-sm text-tinta-kedua">{hasil.asal.nama}</p>
        <span />
        <p className="text-right text-sm text-tinta-kedua">{hasil.tujuan.nama}</p>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-t border-garis pt-4">
        <div className="flex flex-col gap-0.5">
          <p className="text-sm text-tinta-kedua">
            {j.kelas} · Sisa <span className="font-mono text-tinta">{j.sisaKursi}</span> dari <span className="font-mono">{j.jumlahKursi}</span> kursi
          </p>
          <p className="font-mono text-lg font-medium text-tinta">
            {formatRupiah(j.harga)} <span className="font-sans text-sm font-normal text-tinta-kedua">per kursi</span>
          </p>
        </div>
        {j.bisaDipesan ? (
          <TautanTombol href={alamatKursi(j.perjalananId, { naik: j.urutanNaik, turun: j.urutanTurun, penumpang: hasil.penumpang })}>
            Pilih kursi<span className="sr-only"> untuk berangkat {formatJam(j.berangkatPada)}</span>
          </TautanTombol>
        ) : (
          <Status jenis="nonaktif" lipat className="max-w-64">
            {alasanTutup(j, hasil.penumpang)}
          </Status>
        )}
      </div>
    </li>
  );
}

async function Hasil({ searchParams }: Pick<PageProps<"/cari">, "searchParams">) {
  const p = bacaCari(await searchParams);
  // Hari ini dan sisa kursi bergantung pada jam: io() menahan bagian ini di luar prerender, termasuk prerender untuk prefetch.
  await io();
  const hariIni = hariIniWib();
  const { kota, pasangan } = await pilihanPencarian();
  const form = <FormCari kota={kota} pasangan={pasangan} hariIni={hariIni} awal={p} />;

  if (!p.asal || !p.tujuan || !p.tanggal) {
    return (
      <>
        <h1 className="text-judul font-medium">Cari jadwal</h1>
        <div className="rounded-panel border border-garis bg-permukaan p-5 md:p-6">{form}</div>
      </>
    );
  }
  const lengkap = { ...p, tanggal: p.tanggal };

  let hasil: HasilCari;
  try {
    hasil = await cariPerjalanan({ asalId: p.asal, tujuanId: p.tujuan, tanggal: p.tanggal, penumpang: p.penumpang, urut: p.urut, waktu: p.waktu, kelasId: p.kelas });
  } catch (e) {
    if (!(e instanceof GalatValidasi)) throw e;
    return (
      <>
        <h1 className="text-judul font-medium">Cari jadwal</h1>
        <Catatan jenis="bahaya" peran="alert">
          {Object.values(e.kolom).flat().join(" ")}
        </Catatan>
        <div className="rounded-panel border border-garis bg-permukaan p-5 md:p-6">{form}</div>
      </>
    );
  }

  const adaSaringan = p.waktu.length > 0 || p.kelas !== null;
  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="text-judul font-medium">
          <PasanganKota asal={hasil.asal.nama || "Kota asal"} tujuan={hasil.tujuan.nama || "Kota tujuan"} />
        </h1>
        <p className="text-tinta-kedua">
          {formatTanggalPanjang(p.tanggal)} · {p.penumpang} penumpang
        </p>
      </header>

      <details className="group rounded-kartu border border-garis bg-permukaan">
        <summary className="flex h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-kartu px-4 text-sm font-medium text-tinta [&::-webkit-details-marker]:hidden">
          Ubah pencarian
          <ChevronRight size={16} strokeWidth={1.75} aria-hidden className="text-tinta-redup transition-transform duration-150 ease-keluar group-open:rotate-90" />
        </summary>
        <div className="border-t border-garis p-4 md:p-5">{form}</div>
      </details>

      {!hasil.tanggalLewat && <DeretTanggal p={lengkap} hariIni={hariIni} />}

      {hasil.tanggalLewat ? (
        <Kosong
          ikon={CalendarX}
          judul="Tanggal itu sudah lewat"
          keterangan="Pilih hari ini atau tanggal sesudahnya."
          aksi={
            <TautanTombol varian="kedua" href={alamatCari({ ...p, tanggal: hariIni })}>
              Lihat jadwal hari ini
            </TautanTombol>
          }
        />
      ) : hasil.jumlahSemua === 0 ? (
        <Kosong
          ikon={CalendarX}
          judul={hasil.hanyaLoket > 0 ? "Tidak ada keberangkatan yang dijual di web pada tanggal ini" : "Tidak ada keberangkatan pada tanggal ini"}
          keterangan={
            hasil.hanyaLoket > 0
              ? `${hasil.hanyaLoket} keberangkatan pada tanggal ini hanya dijual di loket. Beli di loket, atau coba tanggal lain.`
              : "Bus untuk tanggal ini sudah berangkat semua atau jadwalnya belum dibuka. Coba tanggal lain."
          }
          aksi={
            <TautanTombol varian="kedua" href={alamatCari({ ...p, tanggal: tambahHari(p.tanggal, 1) })}>
              Lihat {formatHariTanggal(tambahHari(p.tanggal, 1))}
            </TautanTombol>
          }
        />
      ) : (
        <>
          <UrutDanSaring p={p} hasil={hasil} />
          {hasil.perjalanan.length === 0 ? (
            <Kosong
              ikon={SearchX}
              judul="Tidak ada keberangkatan yang cocok dengan saringan"
              keterangan={`Ada ${hasil.jumlahSemua} keberangkatan pada tanggal ini bila saringan dilepas.`}
              aksi={
                <TautanTombol varian="kedua" href={alamatCari({ ...p, waktu: [], kelas: null })}>
                  Lepas saringan
                </TautanTombol>
              }
            />
          ) : (
            <section aria-label="Keberangkatan" className="flex flex-col gap-3">
              <p className="text-sm text-tinta-kedua" role="status">
                {hasil.perjalanan.length} keberangkatan{adaSaringan ? ` dari ${hasil.jumlahSemua}` : ""}. Sisa kursi dihitung untuk ruas {hasil.asal.nama} ke {hasil.tujuan.nama}
              </p>
              <ul className="flex flex-col gap-3">
                {hasil.perjalanan.map((j) => (
                  <KartuJadwal key={`${j.perjalananId}-${j.urutanNaik}-${j.urutanTurun}`} j={j} hasil={hasil} />
                ))}
              </ul>
              {hasil.hanyaLoket > 0 && (
                <p data-uji="hanya-loket" className="text-sm text-tinta-kedua">
                  {hasil.hanyaLoket} keberangkatan lain pada tanggal ini hanya dijual di loket
                </p>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}

function Kerangka() {
  return (
    <div className="flex flex-col gap-4">
      <Memuat label="Mencari keberangkatan" />
      <div aria-hidden className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-4 rounded-kartu border border-garis bg-permukaan p-4 md:p-5">
            <div className="flex items-center justify-between gap-3">
              <span className="block h-6 w-16 rounded bg-timbul" />
              <span className="block h-px flex-1 bg-garis" />
              <span className="block h-6 w-16 rounded bg-timbul" />
            </div>
            <div className="flex items-end justify-between gap-3 border-t border-garis pt-4">
              <span className="block h-10 w-36 rounded bg-timbul" />
              <span className="block h-11 w-28 rounded-kontrol bg-timbul md:h-10" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function HalamanCari({ searchParams }: PageProps<"/cari">) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <Suspense fallback={<Kerangka />}>
        <Hasil searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
