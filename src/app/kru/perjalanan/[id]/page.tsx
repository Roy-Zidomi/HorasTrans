import { Download, ScanLine, Users, WifiOff } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TandaNaik } from "@/komponen/kru/tanda-naik";
import { TombolCetak } from "@/komponen/staf/cetak";
import { Catatan, Status } from "@/komponen/ui/status";
import { KepalaHalaman, Kosong, Memuat } from "@/komponen/ui/tata";
import { kelasTombol, TautanTombol } from "@/komponen/ui/tombol";
import { idDari } from "@/lib/daftar";
import { GalatAkses, GalatTidakDitemukan } from "@/lib/galat";
import { tulisTelepon } from "@/lib/pesanan";
import { formatJam, formatTanggalJam, formatTanggalPanjang } from "@/lib/waktu";
import { ambilManifes, type KotaManifes, type Manifes, type PenumpangManifes } from "@/server/layanan/manifes";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Manifes" };

function StatusNaik({ p }: { p: PenumpangManifes }) {
  if (p.statusNaik === "naik") return <Status jenis="aktif">Naik{p.naikPada ? ` ${formatJam(p.naikPada)}` : ""}</Status>;
  if (p.statusNaik === "tidak_hadir") return <Status jenis="batal">Tidak hadir</Status>;
  return <Status jenis="info">Belum naik</Status>;
}

function Angka({ label, nilai, uji }: { label: string; nilai: number; uji?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-tinta-kedua">{label}</dt>
      <dd data-uji={uji} className="font-mono text-angka font-medium text-tinta">
        {nilai}
      </dd>
    </div>
  );
}

function BarisNaik({ p, m }: { p: PenumpangManifes; m: Manifes }) {
  const bisaTanda = m.bolehPindai && m.pindaiDibuka;
  return (
    <li data-uji="penumpang-naik" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div className="flex min-w-0 items-start gap-3">
        <span className="w-10 shrink-0 font-mono text-base font-medium text-tinta">{p.nomorKursi}</span>
        <div className="flex min-w-0 flex-col">
          <span className="font-medium text-tinta wrap-break-word">{p.nama}</span>
          <span className="text-sm text-tinta-kedua">
            Turun di {p.kotaTurun} · naik di {p.titikNaik}
          </span>
          <span className="text-xs text-tinta-redup">
            <span className="font-mono">{p.kodeBooking}</span> · {p.kanal === "loket" ? "loket" : "web"}
            {p.telepon ? (
              <>
                {" "}
                · <span className="font-mono">{tulisTelepon(p.telepon)}</span>
              </>
            ) : null}
          </span>
          {!p.kursiAda && (
            <Status jenis="waspada" lipat className="mt-1">
              Kursi {p.nomorKursi} tidak ada di bus ini. Menunggu kursi pengganti dari admin
            </Status>
          )}
        </div>
      </div>
      <div className="flex items-center gap-1 pl-13 sm:pl-0">
        <StatusNaik p={p} />
        {bisaTanda && (
          <span className="ml-2 flex items-center gap-1 print:hidden">
            <TandaNaik perjalananId={m.perjalanan.id} tiketId={p.tiketId} status={p.statusNaik} nama={`${p.nama}, kursi ${p.nomorKursi}`} />
          </span>
        )}
      </div>
    </li>
  );
}

/** Satu kota: siapa yang naik dan siapa yang turun di sini, dan berapa orang di dalam bus saat berangkat lagi. */
function Kota({ k, m, akhir }: { k: KotaManifes; m: Manifes; akhir: boolean }) {
  const jam = k.berangkatPada ?? k.tibaPada;
  return (
    <section data-uji="kota-manifes" aria-labelledby={`kota-${k.urutan}`} className="relative flex gap-3 pb-8 last:pb-0 break-inside-avoid">
      {/* Garis rute: kota ujung terisi, kota singgah berlubang. */}
      {!akhir && <span aria-hidden className="absolute top-4 bottom-0 left-1.25 w-0.5 bg-aksen/30" />}
      <span aria-hidden className={`relative z-10 mt-1.5 block size-3 shrink-0 rounded-full border-2 border-aksen ${k.urutan === 0 || akhir ? "bg-aksen" : "bg-latar"}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-baseline sm:justify-between sm:gap-x-4">
          <h2 id={`kota-${k.urutan}`} className="text-base font-medium text-tinta">
            {k.nama}
            {jam && <span className="ml-2 font-mono text-sm font-normal text-tinta-kedua">{formatJam(jam)}</span>}
          </h2>
          <p className="text-sm text-tinta-kedua">
            Naik <span className="font-mono text-tinta">{k.naik.length}</span> · turun <span className="font-mono text-tinta">{k.turun.length}</span>
            {!akhir && (
              <>
                {" "}
                · di dalam bus <span className="font-mono text-tinta">{k.diDalam}</span>
              </>
            )}
          </p>
        </div>

        {k.naik.length > 0 && (
          <div className="rounded-kartu border border-garis bg-permukaan px-4">
            <h3 className="border-b border-garis py-2.5 text-sm font-medium text-tinta-kedua">Naik di {k.nama}</h3>
            <ul className="divide-y divide-garis">
              {k.naik.map((p) => (
                <BarisNaik key={p.tiketId} p={p} m={m} />
              ))}
            </ul>
          </div>
        )}
        {k.turun.length > 0 && (
          <div className="rounded-kartu border border-garis bg-permukaan px-4">
            <h3 className="border-b border-garis py-2.5 text-sm font-medium text-tinta-kedua">Turun di {k.nama}</h3>
            <ul className="divide-y divide-garis">
              {k.turun.map((p) => (
                <li key={p.tiketId} data-uji="penumpang-turun" className="flex items-start gap-3 py-2.5">
                  <span className="w-10 shrink-0 font-mono text-base font-medium text-tinta">{p.nomorKursi}</span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-tinta wrap-break-word">{p.nama}</span>
                    <span className="text-sm text-tinta-kedua">Naik dari {p.kotaNaik}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {k.naik.length === 0 && k.turun.length === 0 && <p className="text-sm text-tinta-redup">Tidak ada penumpang naik atau turun di sini</p>}
      </div>
    </section>
  );
}

async function Isi({ params }: PageProps<"/kru/perjalanan/[id]">) {
  const id = idDari((await params).id);
  const aktor = await wajibHalaman("manifes:lihat", id ? `/kru/perjalanan/${id}` : "/kru");
  if (!id) notFound();
  let m: Manifes;
  try {
    m = await ambilManifes(aktor, id);
  } catch (e) {
    // Perjalanan yang tidak ditugaskan kepada kru ini dijawab sama dengan perjalanan yang tidak ada.
    if (e instanceof GalatAkses || e instanceof GalatTidakDitemukan) notFound();
    throw e;
  }
  const p = m.perjalanan;
  const admin = aktor.peran === "admin";

  return (
    <>
      <KepalaHalaman
        judul={`Manifes ${p.namaRute}`}
        kembali={admin ? { href: `/admin/perjalanan/${p.id}`, label: "Perjalanan" } : { href: "/kru", label: "Perjalanan saya" }}
        keterangan={
          <>
            {formatTanggalPanjang(p.tanggal)} ·{" "}
            <span className="font-mono text-tinta">
              {formatJam(p.berangkatPada)}–{formatJam(p.tibaPada)}
            </span>{" "}
            WIB · bus <span className="font-mono text-tinta">{p.nomorPolisi}</span> · {p.kelas}
          </>
        }
        aksi={
          <span className="flex flex-wrap items-center gap-2 print:hidden">
            {m.bolehPindai && m.pindaiDibuka && (
              <TautanTombol href={`/kru/perjalanan/${p.id}/pindai`} ikon={<ScanLine size={16} strokeWidth={1.75} aria-hidden />}>
                Pindai tiket
              </TautanTombol>
            )}
            {/* Tautan biasa: halaman tanpa sinyal dimuat utuh supaya bisa disimpan di ponsel (O-06). */}
            {m.bolehPindai && p.status === "terjadwal" && (
              <a href={`/luring?perjalanan=${p.id}`} data-uji="simpan-luring" className={kelasTombol("kedua")}>
                <WifiOff size={16} strokeWidth={1.75} aria-hidden />
                Simpan untuk tanpa sinyal
              </a>
            )}
            <a href={`/kru/perjalanan/${p.id}/unduh`} className={kelasTombol("kedua")}>
              <Download size={16} strokeWidth={1.75} aria-hidden />
              Unduh CSV
            </a>
            <TombolCetak varian="kedua" />
          </span>
        }
      />

      {p.status === "dibatalkan" && (
        <Catatan jenis="bahaya" judul="Perjalanan ini dibatalkan">
          {p.alasanBatal ? `Alasan: ${p.alasanBatal}. ` : ""}Tiketnya tidak berlaku dan dana penumpang dikembalikan.
        </Catatan>
      )}
      {m.bolehPindai && !m.pindaiDibuka && p.status === "terjadwal" && (
        <Catatan jenis="info" className="print:hidden">
          Pemindaian dan tanda naik dibuka {formatTanggalJam(m.pindaiMulai)} sampai {formatTanggalJam(m.pindaiSampai)}, yaitu 6 jam sebelum berangkat sampai 12 jam setelah tiba.
        </Catatan>
      )}
      {m.hitung.tanpaKursi > 0 && (
        <Catatan jenis="waspada" judul={`${m.hitung.tanpaKursi} penumpang belum mendapat kursi di bus ini`}>
          Bus diganti dan nomor kursi mereka tidak ada di bus ini. Tiketnya tetap berlaku; admin menetapkan kursi pengganti atau refund.
        </Catatan>
      )}

      <dl className="grid grid-cols-2 gap-x-8 gap-y-4 rounded-kartu border border-garis bg-permukaan p-4 sm:grid-cols-4 md:p-5">
        <Angka label="Penumpang" nilai={m.hitung.total} uji="hitung-total" />
        <Angka label="Sudah naik" nilai={m.hitung.naik} uji="hitung-naik" />
        <Angka label="Belum naik" nilai={m.hitung.belum} uji="hitung-belum" />
        <Angka label="Tidak hadir" nilai={m.hitung.tidakHadir} uji="hitung-tidak-hadir" />
      </dl>

      {m.hitung.total === 0 ? (
        <Kosong ikon={Users} judul="Belum ada penumpang" keterangan="Penumpang muncul di sini setelah tiketnya lunas." />
      ) : (
        <div className="flex flex-col">
          {m.kota.map((k, i) => (
            <Kota key={k.urutan} k={k} m={m} akhir={i === m.kota.length - 1} />
          ))}
        </div>
      )}

      <p className="text-sm text-tinta-kedua">
        Kru: {m.kru.length > 0 ? m.kru.map((k) => k.nama).join(", ") : "belum ditugaskan"} · <span className="font-mono">{p.jumlahKursi}</span> kursi di bus ini
      </p>
    </>
  );
}

export default function HalamanManifes(props: PageProps<"/kru/perjalanan/[id]">) {
  return (
    <Suspense fallback={<Memuat label="Memuat manifes" />}>
      <Isi {...props} />
    </Suspense>
  );
}
