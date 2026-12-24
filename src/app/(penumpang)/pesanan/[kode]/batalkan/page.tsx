import { ArrowLeft, Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { FormBatal } from "@/komponen/penumpang/form-batal";
import { Catatan } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { GalatAplikasi } from "@/lib/galat";
import { gabung } from "@/lib/kelas";
import { NAMA_PO } from "@/lib/merek";
import { normalKode } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatTanggalJam } from "@/lib/waktu";
import { aksesHanyaTautan, ambilPesanan, pratinjauBatal, type PratinjauBatal } from "@/server/layanan/pesanan";
import type { RincianPesanan } from "@/server/layanan/rincian";
import { ambilPemesan } from "@/server/pemesan";

export const metadata: Metadata = { title: "Batalkan pesanan", robots: { index: false, follow: false } };

function NilaiRefund({ p }: { p: PratinjauBatal }) {
  const f = p.refund!;
  return (
    <section aria-labelledby="judul-nilai" className="flex flex-col gap-4 rounded-kartu border border-tinta bg-permukaan p-4 md:p-5">
      <div className="flex flex-col gap-1">
        <h2 id="judul-nilai" className="text-sm text-tinta-kedua">
          Dana yang kembali bila dibatalkan sekarang
        </h2>
        <p className="font-mono text-angka font-medium text-tinta">{formatRupiah(f.nilai)}</p>
        <p className="text-sm text-tinta-kedua">
          {f.persen}% dari {formatRupiah(f.dasar)} · {f.keterangan}
        </p>
      </div>
      <dl className="flex flex-col divide-y divide-garis border-t border-garis text-sm">
        <div className="flex items-baseline justify-between gap-4 py-2">
          <dt className="text-tinta-kedua">Sudah dibayar</dt>
          <dd className="font-mono text-tinta">{formatRupiah(p.dibayar)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 py-2">
          <dt className="text-tinta-kedua">Tidak dikembalikan</dt>
          <dd className="font-mono text-tinta">{formatRupiah(f.dipotong)}</dd>
        </div>
      </dl>
    </section>
  );
}

function Tingkatan({ p, r }: { p: PratinjauBatal; r: RincianPesanan }) {
  if (p.tingkatan.length === 0) return null;
  return (
    <section aria-labelledby="judul-aturan" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="judul-aturan" className="text-base font-medium text-tinta">
          Aturan refund
        </h2>
        <p className="text-sm text-tinta-kedua">
          Batas waktu dihitung dari jam berangkat di {r.kotaNaik.nama}: <span className="font-mono text-tinta">{formatTanggalJam(p.berangkatPada)}</span>. Persentase dihitung dari harga tiket.
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-garis rounded-kartu border border-garis bg-permukaan">
        {p.tingkatan.map((t) => (
          <li key={t.keterangan} className={gabung("flex items-center justify-between gap-4 px-4 py-3 md:px-5", t.berlaku && "bg-aksen-lembut")}>
            <span className="flex min-w-0 flex-col">
              <span className={t.berlaku ? "font-medium text-tinta" : "text-tinta-kedua"}>{t.keterangan}</span>
              {t.berlaku && (
                <span className="flex items-center gap-1.5 text-sm text-aksen-tua">
                  <Check size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
                  Berlaku sekarang
                </span>
              )}
            </span>
            <span className={gabung("font-mono", t.berlaku ? "font-medium text-tinta" : "text-tinta-kedua")}>{t.persen}%</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Isi({ params }: PageProps<"/pesanan/[kode]/batalkan">) {
  const kode = normalKode((await params).kode);
  if (!kode) notFound();
  const pemesan = await ambilPemesan();

  let p: PratinjauBatal;
  let r: RincianPesanan;
  let hanyaTautan: boolean;
  try {
    [p, r, hanyaTautan] = await Promise.all([pratinjauBatal(pemesan, kode), ambilPesanan(pemesan, kode), aksesHanyaTautan(pemesan, kode)]);
  } catch (e) {
    // Belum membuktikan kepemilikan: halaman pesanan yang meminta buktinya.
    if (e instanceof GalatAplikasi && e.kode === "PERLU_BUKTI") redirect(`/pesanan/${kode}`);
    throw e;
  }
  const kursi = r.tiket.map((t) => t.nomorKursi).join(", ");
  const sudahDibayar = p.status !== "menunggu_bayar";

  return (
    <>
      <header className="flex flex-col gap-4">
        <Link href={`/pesanan/${kode}`} className="inline-flex h-8 items-center gap-1.5 self-start rounded-kontrol pr-2 text-sm text-tinta-kedua transition-colors duration-150 ease-keluar hover:text-tinta">
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
          Kembali ke pesanan
        </Link>
        <div className="flex flex-col gap-1">
          <h1 className="text-judul font-medium text-tinta">Batalkan pesanan</h1>
          <p className="text-tinta-kedua">
            <span className="font-mono text-tinta">{kode}</span> · <PasanganKota asal={r.kotaNaik.nama} tujuan={r.kotaTurun.nama} className="align-bottom" /> · kursi <span className="font-mono text-tinta">{kursi}</span>
          </p>
        </div>
      </header>

      {p.bisa && hanyaTautan ? (
        <Catatan jenis="info" judul="Buktikan dulu bahwa Anda pemesannya">
          <p>
            Halaman ini dibuka dari tautan tiket di pesan, dan pesan seperti itu bisa diteruskan ke siapa saja. Untuk membatalkan, buka pesanan dengan kode booking dan email atau nomor telepon pemesan.
          </p>
          <p className="mt-3">
            <TautanTombol varian="kedua" ukuran="kecil" href={`/cek-pesanan?kode=${kode}`}>
              Buka lewat Cek pesanan
            </TautanTombol>
          </p>
        </Catatan>
      ) : !p.bisa ? (
        <Catatan jenis="waspada" judul="Pesanan ini tidak bisa dibatalkan">
          <p>{p.halangan}</p>
          <p className="mt-3">
            <TautanTombol varian="kedua" ukuran="kecil" href={`/pesanan/${kode}`}>
              Kembali ke pesanan
            </TautanTombol>
          </p>
        </Catatan>
      ) : !sudahDibayar ? (
        <>
          <Catatan jenis="info" judul="Pesanan ini belum dibayar">
            Bila dibatalkan, kursi {kursi} langsung dilepas dan tidak ada dana yang ditagih.
          </Catatan>
          <FormBatal kode={kode} sudahDibayar={false} nilai={0} />
        </>
      ) : (
        <>
          {p.refund!.alasan === "dibatalkan_po" && (
            <Catatan jenis="info" judul={p.refund!.tingkat === "jadwal_diubah" ? `Jam berangkat perjalanan ini diubah ${NAMA_PO}` : `Perjalanan ini dibatalkan ${NAMA_PO}`}>
              Seluruh pembayaran dikembalikan, termasuk biaya layanan.
            </Catatan>
          )}
          <NilaiRefund p={p} />
          {p.refund!.nilai === 0 && (
            <Catatan jenis="waspada" judul="Pembatalan sekarang tidak mengembalikan dana">
              Kursi tetap dilepas dan tiket tidak berlaku lagi.
            </Catatan>
          )}
          <Tingkatan p={p} r={r} />
          <FormBatal kode={kode} sudahDibayar nilai={p.refund!.nilai} />
        </>
      )}
    </>
  );
}

export default function HalamanBatal(props: PageProps<"/pesanan/[kode]/batalkan">) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <Suspense fallback={<Memuat label="Menghitung nilai refund" />}>
        <Isi {...props} />
      </Suspense>
    </div>
  );
}
