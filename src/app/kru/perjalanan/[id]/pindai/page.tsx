import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Pemindai } from "@/komponen/kru/pemindai";
import { Catatan } from "@/komponen/ui/status";
import { KepalaHalaman, Memuat } from "@/komponen/ui/tata";
import { idDari } from "@/lib/daftar";
import { GalatAkses, GalatTidakDitemukan } from "@/lib/galat";
import { formatJam, formatTanggalJam, formatTanggalPanjang } from "@/lib/waktu";
import { ambilManifes, type Manifes } from "@/server/layanan/manifes";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Pindai tiket" };

async function Isi({ params }: PageProps<"/kru/perjalanan/[id]/pindai">) {
  const id = idDari((await params).id);
  const aktor = await wajibHalaman("tiket:pindai", id ? `/kru/perjalanan/${id}/pindai` : "/kru");
  if (!id) notFound();
  let m: Manifes;
  try {
    m = await ambilManifes(aktor, id);
  } catch (e) {
    if (e instanceof GalatAkses || e instanceof GalatTidakDitemukan) notFound();
    throw e;
  }
  const p = m.perjalanan;

  return (
    <>
      <KepalaHalaman
        judul="Pindai tiket"
        kembali={{ href: `/kru/perjalanan/${p.id}`, label: "Manifes" }}
        keterangan={
          <>
            {p.namaRute} · {formatTanggalPanjang(p.tanggal)} · <span className="font-mono text-tinta">{formatJam(p.berangkatPada)}</span> WIB · bus <span className="font-mono text-tinta">{p.nomorPolisi}</span>
          </>
        }
      />
      {p.status === "dibatalkan" ? (
        <Catatan jenis="bahaya" judul="Perjalanan ini dibatalkan">
          Tiketnya tidak berlaku, jadi tidak ada yang dipindai.
        </Catatan>
      ) : !m.pindaiDibuka ? (
        <Catatan jenis="info" judul="Pemindaian belum dibuka atau sudah ditutup">
          Pemindaian perjalanan ini dibuka {formatTanggalJam(m.pindaiMulai)} sampai {formatTanggalJam(m.pindaiSampai)}, yaitu 6 jam sebelum berangkat sampai 12 jam setelah tiba.
        </Catatan>
      ) : (
        <Pemindai perjalananId={p.id} awal={{ sudahNaik: m.hitung.naik, total: m.hitung.total }} />
      )}
    </>
  );
}

export default function HalamanPindai(props: PageProps<"/kru/perjalanan/[id]/pindai">) {
  return (
    <Suspense fallback={<Memuat label="Menyiapkan pemindai" />}>
      <Isi {...props} />
    </Suspense>
  );
}
