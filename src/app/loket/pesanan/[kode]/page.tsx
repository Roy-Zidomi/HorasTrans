import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { Logo } from "@/komponen/merek/logo";
import { TombolCetak } from "@/komponen/staf/cetak";
import { Catatan, Status, type JenisStatus } from "@/komponen/ui/status";
import { KepalaHalaman, Memuat } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { GalatTidakDitemukan } from "@/lib/galat";
import { LABEL_STATUS_PESANAN, normalKode, tulisTelepon, type StatusPesananTeks } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggalJam, formatTanggalPanjang, tanggalWib } from "@/lib/waktu";
import { ambilPenjualanLoket } from "@/server/layanan/loket";
import type { RincianPesanan } from "@/server/layanan/rincian";
import { wajibHalaman } from "@/server/sesi";
import { qrSvg } from "@/server/tiket/qr";

export const metadata: Metadata = { title: "Cetak tiket" };

const JENIS: Record<StatusPesananTeks, JenisStatus> = { menunggu_bayar: "waspada", terbit: "aktif", kedaluwarsa: "nonaktif", dibatalkan: "batal", refund: "batal" };

/** Satu lembar tiket per penumpang: QR, kursi, nama, dan perjalanannya. Dicetak tanpa bilah atas. */
function Lembar({ r, t }: { r: RincianPesanan; t: RincianPesanan["tiket"][number] }) {
  const qr = qrSvg(t.tokenQr!);
  return (
    <li data-uji="lembar-tiket" className="flex flex-col gap-4 rounded-kartu border border-garis bg-permukaan p-4 break-inside-avoid print:rounded-none print:border-tinta">
      <div className="flex items-center justify-between gap-3 border-b border-garis pb-3">
        <Logo />
        <span className="font-mono text-sm font-medium tracking-wide text-tinta">{r.kode}</span>
      </div>
      <div className="flex items-center gap-4">
        <svg viewBox={`-2 -2 ${qr.ukuran + 4} ${qr.ukuran + 4}`} role="img" aria-label={`Kode QR tiket kursi ${t.nomorKursi} atas nama ${t.namaPenumpang}`} shapeRendering="crispEdges" className="size-32 shrink-0 rounded-kontrol border border-garis bg-white">
          <path d={qr.jalur} fill="#1c1917" />
        </svg>
        <div className="flex min-w-0 flex-col">
          <span className="text-sm text-tinta-kedua">Kursi</span>
          <span className="font-mono text-angka font-medium text-tinta">{t.nomorKursi}</span>
          <span className="mt-1 text-tinta wrap-break-word">{t.namaPenumpang}</span>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-garis pt-3 text-sm">
        <div className="col-span-2 flex flex-col">
          <dt className="text-tinta-kedua">Perjalanan</dt>
          <dd className="font-medium text-tinta">
            <PasanganKota asal={r.kotaNaik.nama} tujuan={r.kotaTurun.nama} />
          </dd>
          <dd className="text-tinta">{formatTanggalPanjang(tanggalWib(r.berangkatPada))}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-tinta-kedua">Berangkat</dt>
          <dd className="font-mono text-tinta">{formatJam(r.berangkatPada)} WIB</dd>
          <dd className="text-tinta-kedua">{r.titikNaik.nama}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-tinta-kedua">Tiba</dt>
          <dd className="font-mono text-tinta">
            <span className="whitespace-nowrap">{formatJam(r.tibaPada)} WIB</span>
            {r.lewatHari > 0 && (
              <>
                {" "}
                <span className="whitespace-nowrap">+{r.lewatHari} hari</span>
              </>
            )}
          </dd>
          <dd className="text-tinta-kedua">{r.titikTurun.nama}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-tinta-kedua">Bus</dt>
          <dd className="text-tinta">
            <span className="whitespace-nowrap font-mono">{r.nomorPolisi}</span> · <span className="whitespace-nowrap">{r.kelas}</span>
          </dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-tinta-kedua">Harga</dt>
          <dd className="font-mono text-tinta">{formatRupiah(t.harga)}</dd>
        </div>
      </dl>
      <p className="text-xs text-tinta-redup">Tunjukkan kode QR ini kepada kru saat naik. Satu kode untuk satu penumpang.</p>
    </li>
  );
}

async function Isi({ params }: PageProps<"/loket/pesanan/[kode]">) {
  const aktor = await wajibHalaman("loket:jual", "/loket/penjualan");
  const kode = normalKode((await params).kode);
  if (!kode) notFound();
  let r: RincianPesanan;
  try {
    r = await ambilPenjualanLoket(aktor, kode);
  } catch (e) {
    // Penjualan petugas lain dijawab sama dengan yang tidak ada.
    if (e instanceof GalatTidakDitemukan) notFound();
    throw e;
  }
  const berlaku = r.tiket.filter((t) => t.tokenQr);

  return (
    <>
      <div className="print:hidden">
        <KepalaHalaman
          judul={`Pesanan ${r.kode}`}
          kembali={{ href: "/loket/penjualan", label: "Penjualan saya" }}
          keterangan={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Status jenis={JENIS[r.status]}>{LABEL_STATUS_PESANAN[r.status]}</Status>
              <span>
                {r.namaPemesan} · <span className="font-mono">{tulisTelepon(r.telepon)}</span>
              </span>
            </span>
          }
          aksi={berlaku.length > 0 ? <TombolCetak label={berlaku.length > 1 ? `Cetak ${berlaku.length} tiket` : "Cetak tiket"} /> : undefined}
        />
      </div>

      {r.statusPerjalanan === "dibatalkan" && (
        <Catatan jenis="bahaya" judul="Perjalanan ini dibatalkan" className="print:hidden">
          Tiketnya tidak berlaku lagi. Dana pembeli dikembalikan oleh bagian keuangan.
        </Catatan>
      )}
      {berlaku.length === 0 ? (
        <Catatan jenis="info" judul="Tidak ada tiket yang bisa dicetak">
          Pesanan ini {LABEL_STATUS_PESANAN[r.status].toLowerCase()}, jadi tiketnya tidak berlaku.
        </Catatan>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 print:block print:space-y-4">
          {berlaku.map((t) => (
            <Lembar key={t.id} r={r} t={t} />
          ))}
        </ul>
      )}

      <dl className="flex flex-wrap gap-x-8 gap-y-3 border-t border-garis pt-5 text-sm print:hidden">
        <div className="flex flex-col">
          <dt className="text-tinta-kedua">Total</dt>
          <dd className="font-mono text-tinta">{formatRupiah(r.total)}</dd>
        </div>
        {r.dibayarPada && (
          <div className="flex flex-col">
            <dt className="text-tinta-kedua">Dibayar tunai</dt>
            <dd className="text-tinta">{formatTanggalJam(r.dibayarPada)}</dd>
          </div>
        )}
        <div className="flex flex-col">
          <dt className="text-tinta-kedua">Pembeli membuka pesanannya di web dengan</dt>
          <dd className="text-tinta">
            kode <span className="font-mono">{r.kode}</span> dan nomor <span className="font-mono">{tulisTelepon(r.telepon)}</span>
          </dd>
        </div>
      </dl>
      <div className="print:hidden">
        <TautanTombol varian="kedua" href="/loket">
          Jual tiket lagi
        </TautanTombol>
      </div>
    </>
  );
}

export default function HalamanCetakTiket(props: PageProps<"/loket/pesanan/[kode]">) {
  return (
    <Suspense fallback={<Memuat label="Memuat tiket" />}>
      <Isi {...props} />
    </Suspense>
  );
}
