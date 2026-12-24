import { ArrowRightLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { Catatan, Status, type JenisStatus } from "@/komponen/ui/status";
import { Bagian, KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { GalatTidakDitemukan } from "@/lib/galat";
import { LABEL_METODE, LABEL_STATUS_PESANAN, normalKode, tulisTelepon, type StatusPesananTeks } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggalJam, formatTanggalPanjang, tanggalWib } from "@/lib/waktu";
import { ambilPesananStaf, type PesananStaf } from "@/server/layanan/pesanan-staf";
import { wajibHalaman } from "@/server/sesi";
import { FormBatalStaf, FormKontak, FormNama } from "./form-pesanan";

export const metadata: Metadata = { title: "Pesanan" };

const KEMBALI = { href: "/admin/pesanan", label: "Pesanan" };
const JENIS: Record<StatusPesananTeks, JenisStatus> = { menunggu_bayar: "waspada", terbit: "aktif", kedaluwarsa: "nonaktif", dibatalkan: "batal", refund: "batal" };
const LABEL_TIKET = { terkunci: "menunggu bayar", terjual: "berlaku", kedaluwarsa: "kedaluwarsa", dibatalkan: "dibatalkan" } as const;
const LABEL_NAIK = { belum: "", naik: "sudah naik", tidak_hadir: "tidak hadir" } as const;
const LABEL_REFUND = { menunggu: "menunggu dikirim", diproses: "sedang diproses", selesai: "sudah dikirim", gagal: "gagal dikirim" } as const;

function Butir({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-sm text-tinta-kedua">{label}</dt>
      <dd className="text-tinta wrap-break-word">{children}</dd>
    </div>
  );
}

async function Isi({ params }: Pick<PageProps<"/admin/pesanan/[kode]">, "params">) {
  const kode = normalKode((await params).kode);
  const aktor = await wajibHalaman("pesanan:kelola", `/admin/pesanan/${kode ?? ""}`);
  if (!kode) notFound();
  let data: PesananStaf;
  try {
    data = await ambilPesananStaf(aktor, kode);
  } catch (e) {
    if (e instanceof GalatTidakDitemukan) notFound();
    throw e;
  }
  const { rincian: r, riwayat, batal } = data;
  const bisaDiisi = r.tiket.filter((t) => t.status === "terjual" || t.status === "terkunci");
  const kursi = bisaDiisi.map((t) => t.nomorKursi).join(", ");

  return (
    <>
      <KepalaHalaman
        judul={`Pesanan ${r.kode}`}
        kembali={KEMBALI}
        keterangan={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Status jenis={JENIS[r.status]}>{LABEL_STATUS_PESANAN[r.status]}</Status>
            <span>
              {r.kanal === "loket" ? "Dijual di loket" : "Dipesan di web"} · {formatTanggalJam(r.dibuatPada)}
            </span>
          </span>
        }
        aksi={
          r.status === "terbit" && data.bisaDiubah ? (
            <TautanTombol href={`/admin/pesanan/${r.kode}/pindah`} varian="kedua" ikon={<ArrowRightLeft size={16} strokeWidth={1.5} aria-hidden />}>
              Pindah jadwal
            </TautanTombol>
          ) : undefined
        }
      />

      {data.jadwalDiubahPada && r.status === "terbit" && (
        <Catatan jenis="info" judul="Jam berangkat perjalanan ini pernah diubah">
          Pemesan sudah diberi tahu dan boleh membatalkan dengan refund penuh sebelum bus berangkat.
        </Catatan>
      )}
      {data.halanganUbah && (r.status === "terbit" || r.status === "menunggu_bayar") && <Catatan jenis="info">{data.halanganUbah} Kontak, nama penumpang, dan jadwalnya tidak bisa diubah lagi.</Catatan>}

      <div className="flex max-w-3xl flex-col gap-6">
        <section aria-label="Ringkasan" className="flex flex-col gap-5 rounded-kartu border border-garis bg-permukaan p-5 md:p-6">
          <div className="flex flex-col gap-1">
            <p className="text-base font-medium text-tinta">
              <PasanganKota asal={r.kotaNaik.nama} tujuan={r.kotaTurun.nama} />
            </p>
            <p className="text-sm text-tinta-kedua">
              {formatTanggalPanjang(tanggalWib(r.berangkatPada))} · <span className="font-mono text-tinta">{formatJam(r.berangkatPada)}–{formatJam(r.tibaPada)}</span> WIB ·{" "}
              <Link href={`/admin/perjalanan/${r.perjalananId}`} className="underline underline-offset-4 hover:text-tinta">
                bus <span className="font-mono">{r.nomorPolisi}</span>
              </Link>
              {r.statusPerjalanan === "dibatalkan" ? " · perjalanan dibatalkan" : ""}
            </p>
          </div>
          <dl className="grid grid-cols-1 gap-x-8 gap-y-4 border-t border-garis pt-5 sm:grid-cols-2">
            <Butir label="Pemesan">{r.namaPemesan}</Butir>
            <Butir label="Total">
              <span className="font-mono">{formatRupiah(r.total)}</span>
              {r.metodeLunas ? <span className="text-tinta-kedua"> · {LABEL_METODE[r.metodeLunas]}</span> : null}
            </Butir>
            <Butir label="Nomor telepon">
              <span className="font-mono">{tulisTelepon(r.telepon)}</span>
            </Butir>
            <Butir label="Email">{r.email ?? <span className="text-tinta-redup">Tidak ada</span>}</Butir>
            <Butir label="Titik naik">{r.titikNaik.nama}</Butir>
            <Butir label="Titik turun">{r.titikTurun.nama}</Butir>
          </dl>
          <ul className="flex flex-col divide-y divide-garis border-t border-garis">
            {r.tiket.map((t) => (
              <li key={t.id} data-uji="tiket-pesanan" className="flex items-baseline gap-3 py-3 last:pb-0">
                <span className="w-10 shrink-0 font-mono font-medium text-tinta">{t.nomorKursi}</span>
                <span className="min-w-0 flex-1 wrap-break-word text-tinta">{t.namaPenumpang}</span>
                <span className="shrink-0 text-right text-sm text-tinta-kedua">
                  {LABEL_TIKET[t.status]}
                  {LABEL_NAIK[t.statusNaik] ? ` · ${LABEL_NAIK[t.statusNaik]}` : ""}
                </span>
              </li>
            ))}
          </ul>
          {r.refund.length > 0 && (
            <ul className="flex flex-col gap-1 border-t border-garis pt-4 text-sm text-tinta-kedua">
              {r.refund.map((f, i) => (
                <li key={i}>
                  Refund <span className="font-mono text-tinta">{formatRupiah(f.nilai)}</span> ({f.persen}% dari <span className="font-mono">{formatRupiah(f.dasar)}</span>), {LABEL_REFUND[f.status]}
                </li>
              ))}
            </ul>
          )}
        </section>

        {data.bisaDiubah && (
          <>
            <Bagian judul="Kontak pemesan" keterangan="Untuk nomor atau email yang salah ketik. E-tiket dan pemberitahuan dikirim ke kontak ini.">
              <FormKontak key={`${r.email}-${r.telepon}-${r.namaPemesan}`} kode={r.kode} awal={{ nama: r.namaPemesan, email: r.email ?? "", telepon: tulisTelepon(r.telepon) }} wajibEmail={r.kanal === "web"} terbit={r.status === "terbit"} />
            </Bagian>
            <Bagian judul="Nama penumpang" keterangan="Nama tercetak di e-tiket dan manifes. Kode QR tidak berubah, jadi tiket yang sudah dipegang tetap berlaku.">
              <FormNama key={bisaDiisi.map((t) => t.namaPenumpang).join("|")} kode={r.kode} tiket={bisaDiisi.map((t) => ({ id: t.id, kursi: t.nomorKursi, nama: t.namaPenumpang }))} />
            </Bagian>
          </>
        )}

        {batal.bisa && (
          <Bagian judul="Batalkan pesanan" keterangan="Pesanan tidak dihapus. Pembatalan mengikuti aturan refund yang sama dengan pembatalan oleh penumpang.">
            <FormBatalStaf
              key={batal.refund?.nilai ?? 0}
              kode={r.kode}
              sudahDibayar={r.status === "terbit"}
              nilai={batal.refund?.nilai ?? 0}
              persen={batal.refund?.persen ?? 0}
              dasar={batal.refund?.dasar ?? 0}
              keterangan={batal.refund?.keterangan ?? ""}
              kursi={kursi}
            />
          </Bagian>
        )}

        <Bagian judul="Riwayat" keterangan="Setiap perubahan status dan perubahan oleh staf, terbaru di atas.">
          <ol className="flex flex-col divide-y divide-garis">
            {riwayat.map((x, i) => (
              <li key={i} data-uji="riwayat-pesanan" className="flex flex-col gap-0.5 py-3 first:pt-0 last:pb-0">
                <span className="font-mono text-xs text-tinta-redup">{formatTanggalJam(x.waktu)}</span>
                <span className="text-sm text-tinta wrap-break-word">{x.keterangan}</span>
              </li>
            ))}
          </ol>
        </Bagian>
      </div>
    </>
  );
}

export default function HalamanPesananStaf({ params }: PageProps<"/admin/pesanan/[kode]">) {
  return (
    <Suspense
      fallback={
        <>
          <KepalaHalaman judul="Pesanan" kembali={KEMBALI} />
          <KerangkaForm isian={5} />
        </>
      }
    >
      <Isi params={params} />
    </Suspense>
  );
}
