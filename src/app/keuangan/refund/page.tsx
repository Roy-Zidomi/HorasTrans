import { SearchX, Undo2 } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AksiRefund } from "@/komponen/keuangan/aksi-refund";
import { BilahFilter, KerangkaFilter } from "@/komponen/ui/bilah-filter";
import { Penomoran } from "@/komponen/ui/penomoran";
import { Status, type JenisStatus } from "@/komponen/ui/status";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { alamatDengan, nomorHalaman, satu } from "@/lib/daftar";
import { LABEL_ALASAN_REFUND, LABEL_SALURAN_REFUND, LABEL_STATUS_REFUND } from "@/lib/keuangan";
import { LABEL_METODE, tulisTelepon } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatTanggalJam } from "@/lib/waktu";
import { daftarRefund, type BarisRefund } from "@/server/layanan/keuangan";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Refund" };

const JENIS: Record<BarisRefund["status"], JenisStatus> = { menunggu: "waspada", diproses: "info", selesai: "aktif", gagal: "batal" };

function Baris({ r }: { r: BarisRefund }) {
  return (
    <li data-uji="baris-refund" className="flex flex-col gap-3 py-4 md:flex-row md:items-start md:justify-between md:gap-6">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-mono text-lg font-medium text-tinta">{formatRupiah(r.nilai)}</span>
          <Status jenis={JENIS[r.status]}>{LABEL_STATUS_REFUND[r.status]}</Status>
        </p>
        <p className="text-sm text-tinta">
          <span className="font-mono font-medium tracking-wide">{r.kode}</span> · {r.namaPemesan} · <span className="font-mono">{tulisTelepon(r.telepon)}</span>
          {r.email ? <span className="break-all"> · {r.email}</span> : null}
        </p>
        <p className="text-sm text-tinta-kedua">
          {LABEL_ALASAN_REFUND[r.alasan]}
          {r.kursi ? `, kursi ${r.kursi}` : ""} · {r.persen}% · ditandai {formatTanggalJam(r.dibuatPada)}
        </p>
        <p className="text-sm text-tinta-kedua">
          Dibayar lewat {LABEL_METODE[r.metodeAsal]}
          {r.kanal === "loket" ? "" : <> · <span className="font-mono break-all">{r.referensiAsal}</span></>}
        </p>
        {r.tanpaUang && (
          <p className="text-sm font-medium text-waspada">Pembayaran tiruan (uji coba): tidak ada uang yang masuk, jadi jangan mengirim dana untuk refund ini</p>
        )}
        {r.sudahDikembalikanGateway && r.status !== "selesai" && (
          <p className="text-sm font-medium text-waspada">Gateway sudah melaporkan dana transaksi ini dikembalikan. Periksa dasbor gateway sebelum mengirim, supaya dana tidak keluar dua kali</p>
        )}
        {r.status === "selesai" && r.saluran && (
          <p className="text-sm text-tinta-kedua">
            Dikirim lewat {LABEL_SALURAN_REFUND[r.saluran].toLowerCase()}
            {r.referensiBukti ? <> · bukti <span className="font-mono text-tinta">{r.referensiBukti}</span></> : null}
            {r.diselesaikanPada ? ` · ${formatTanggalJam(r.diselesaikanPada)}` : ""}
            {r.diprosesOleh ? ` · ${r.diprosesOleh}` : ""}
          </p>
        )}
        {r.catatan && <p className="text-sm text-tinta-kedua">Catatan: {r.catatan}</p>}
      </div>
      {r.status !== "selesai" && (
        <div className="flex shrink-0 items-center gap-2">
          <AksiRefund id={r.id} kode={r.kode} nilai={r.nilai} nama={r.namaPemesan} kanal={r.kanal} />
        </div>
      )}
    </li>
  );
}

async function Daftar({ searchParams }: Pick<PageProps<"/keuangan/refund">, "searchParams">) {
  const aktor = await wajibHalaman("keuangan:kelola", "/keuangan/refund");
  const sp = await searchParams;
  const saring = { q: satu(sp.q), status: satu(sp.status) };
  const hasil = await daftarRefund(aktor, { q: saring.q, status: saring.status, halaman: nomorHalaman(sp.hal) });
  if (hasil.total > 0 && hasil.baris.length === 0) redirect(alamatDengan("/keuangan/refund", saring, { hal: hasil.jumlahHalaman }));

  return (
    <>
      <p className="text-tinta-kedua">
        Belum dikirim: <span data-uji="refund-belum" className="font-mono text-tinta">{hasil.belumDikirim.jumlah}</span> refund senilai <span className="font-mono font-medium text-tinta">{formatRupiah(hasil.belumDikirim.nilai)}</span>
      </p>
      {hasil.total === 0 ? (
        saring.q ? (
          <Kosong ikon={SearchX} judul="Tidak ada refund yang cocok" keterangan="Periksa lagi kode booking atau nama pemesannya." />
        ) : hasil.saring === "belum" ? (
          <Kosong ikon={Undo2} judul="Tidak ada refund yang menunggu" keterangan="Semua dana refund sudah dikirim." />
        ) : (
          <Kosong ikon={Undo2} judul="Belum ada refund" />
        )
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4 md:px-5">
            {hasil.baris.map((r) => (
              <Baris key={r.id} r={r} />
            ))}
          </ul>
          <Penomoran hasil={hasil} dasar="/keuangan/refund" kueri={saring} satuan="refund" />
        </>
      )}
    </>
  );
}

export default function HalamanRefund({ searchParams }: PageProps<"/keuangan/refund">) {
  return (
    <>
      <KepalaHalaman judul="Refund" keterangan="Dana dikirim di luar aplikasi (transfer, tunai, atau dasbor gateway), lalu dicatat di sini beserta nomor buktinya." />
      <Suspense fallback={<KerangkaFilter />}>
        <BilahFilter
          labelCari="Cari kode booking atau nama pemesan"
          saringan={[
            {
              jenis: "pilihan",
              nama: "status",
              label: "Status",
              opsi: [
                { nilai: "", label: "Belum dikirim" },
                { nilai: "selesai", label: "Sudah dikirim" },
                { nilai: "semua", label: "Semua" },
              ],
            },
          ]}
        />
      </Suspense>
      <Suspense fallback={<KerangkaDaftar baris={4} />}>
        <Daftar searchParams={searchParams} />
      </Suspense>
    </>
  );
}
