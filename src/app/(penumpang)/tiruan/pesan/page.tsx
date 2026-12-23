import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Status } from "@/komponen/ui/status";
import { Kosong, Memuat } from "@/komponen/ui/tata";
import { formatTanggalJam } from "@/lib/waktu";
import { kotakKeluar } from "@/server/layanan/tiruan";
import { ambilAktor } from "@/server/sesi";

export const metadata: Metadata = { title: "Kotak keluar tiruan", robots: { index: false, follow: false } };

const NAMA_KANAL = { email: "Email", whatsapp: "WhatsApp", sms: "SMS" } as const;

/** Tautan di dalam isi pesan dijadikan bisa diklik, supaya tautan tiket mudah dicoba. */
function IsiPesan({ teks }: { teks: string }) {
  const bagian = teks.split(/(https?:\/\/[^\s<>"]+)/g);
  return (
    <p className="text-sm whitespace-pre-wrap text-tinta wrap-anywhere">
      {bagian.map((b, i) =>
        /^https?:\/\//.test(b) ? (
          <a key={i} href={b} className="font-medium underline underline-offset-4">
            {b}
          </a>
        ) : (
          b
        ),
      )}
    </p>
  );
}

async function Isi() {
  const pesan = await kotakKeluar(await ambilAktor());
  // Pengirim sungguhan aktif, atau (di build produksi) pembukanya bukan admin.
  if (!pesan) notFound();
  if (pesan.length === 0) return <Kosong ikon={Inbox} judul="Belum ada pesan" keterangan="Pesan muncul di sini setelah sebuah pesanan lunas atau tiket dikirim ulang." />;
  return (
    <ul className="flex flex-col gap-3">
      {pesan.map((p) => (
        <li key={p.id} className="flex flex-col gap-3 rounded-kartu border border-garis bg-permukaan p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <p className="text-sm text-tinta-kedua">
              <span className="font-medium text-tinta">{NAMA_KANAL[p.kanal]}</span> ke <span className="font-mono text-tinta">{p.tujuan}</span> · {formatTanggalJam(p.dibuatPada)} WIB
            </p>
            {p.berhasil ? <Status jenis="aktif">Terkirim</Status> : <Status jenis="batal">Gagal (ditiru)</Status>}
          </div>
          {p.subjek && <p className="font-medium text-tinta">{p.subjek}</p>}
          <IsiPesan teks={p.isi} />
          {p.lampiran.length > 0 && (
            <p className="text-sm text-tinta-kedua">
              Lampiran: {p.lampiran.map((l) => `${l.nama} (${Math.max(1, Math.round(l.ukuran / 1024))} KB)`).join(", ")}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function HalamanKotakKeluar() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-judul font-medium text-tinta">Kotak keluar tiruan</h1>
        <p className="text-tinta-kedua">Email, WhatsApp, dan SMS yang dibuat aplikasi selama pengembangan. Tidak ada yang benar-benar terkirim ke orang.</p>
      </header>
      <Suspense fallback={<Memuat label="Memuat pesan" />}>
        <Isi />
      </Suspense>
    </div>
  );
}
