"use client";

import { Check, ExternalLink, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { aksiMulaiBayar, aksiPeriksaBayar } from "@/app/(penumpang)/aksi";
import type { InstruksiBayar } from "@/db/skema";
import { Catatan } from "@/komponen/ui/status";
import { kelasTombol, Tombol } from "@/komponen/ui/tombol";
import { gabung } from "@/lib/kelas";
import { LABEL_METODE, METODE_BAYAR, type MetodeBayar } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatJam } from "@/lib/waktu";
import { HitungMundur } from "./hitung-mundur";
import { Salin } from "./salin";

const KETERANGAN_METODE: Record<MetodeBayar, string> = {
  qris: "Pindai kode dengan aplikasi bank atau dompet digital",
  va: "Transfer dari mobile banking, internet banking, atau ATM",
  ewallet: "Bayar dari aplikasi dompet digital di ponsel ini",
};

export type BayarBerjalanTampil = {
  referensi: string;
  penyedia: string;
  metode: MetodeBayar | "tunai";
  instruksi: InstruksiBayar | null;
  /** Gambar QR untuk instruksi QRIS, digambar di server. */
  qr: { ukuran: number; jalur: string } | null;
};

function PilihMetode({ kode, total, awal, onSelesai }: { kode: string; total: number; awal: MetodeBayar; onSelesai: () => void }) {
  const router = useRouter();
  const [metode, setMetode] = useState<MetodeBayar>(awal);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tunda, mulai] = useTransition();

  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        mulai(async () => {
          const hasil = await aksiMulaiBayar(kode, { metode }).catch(() => ({ ok: false as const, pesan: "Tidak tersambung ke server. Periksa koneksi lalu coba lagi." }));
          if (!hasil.ok) return setPesan(hasil.pesan);
          setPesan(null);
          router.refresh();
          onSelesai();
        });
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-base font-medium text-tinta">Pilih metode pembayaran</legend>
        {METODE_BAYAR.map((m) => {
          const aktif = m === metode;
          return (
            <label
              key={m}
              className={gabung(
                "flex cursor-pointer items-start gap-3 rounded-kontrol border bg-permukaan px-4 py-3 transition-colors duration-150 ease-keluar has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-aksen",
                aktif ? "border-tinta" : "border-garis-kuat hover:bg-timbul",
              )}
            >
              <input type="radio" name="metode" value={m} checked={aktif} onChange={() => setMetode(m)} className="sr-only" />
              <span aria-hidden className={gabung("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border", aktif ? "border-tinta bg-tinta text-white" : "border-garis-isian")}>
                {aktif && <Check size={12} strokeWidth={2.5} />}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-medium text-tinta">{LABEL_METODE[m]}</span>
                <span className="text-sm text-tinta-kedua">{KETERANGAN_METODE[m]}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
      {pesan && (
        <Catatan jenis="bahaya" peran="alert">
          {pesan}
        </Catatan>
      )}
      <Tombol type="submit" tunda={tunda}>
        Bayar {formatRupiah(total)}
      </Tombol>
    </form>
  );
}

function Instruksi({ b, total }: { b: BayarBerjalanTampil; total: number }) {
  const i = b.instruksi;
  const tiruan = b.penyedia === "tiruan";
  const tautan = (label: string, utama: boolean) =>
    i && "url" in i && i.url ? (
      <a href={i.url} className={kelasTombol(utama ? "utama" : "kedua", "sedang", "self-start")}>
        {label}
        <ExternalLink size={16} strokeWidth={1.75} aria-hidden />
      </a>
    ) : null;

  if (!i) return <p className="text-sm text-tinta-kedua">Instruksi pembayaran sedang disiapkan.</p>;
  return (
    <div className="flex flex-col gap-4">
      {i.jenis === "qris" && (
        <>
          {b.qr && (
            <svg viewBox={`-4 -4 ${b.qr.ukuran + 8} ${b.qr.ukuran + 8}`} role="img" aria-label="Kode QRIS untuk pembayaran ini" shapeRendering="crispEdges" className="size-52 self-center rounded-kontrol border border-garis bg-white">
              <path d={b.qr.jalur} fill="#1c1917" />
            </svg>
          )}
          <p className="text-sm text-tinta-kedua">Buka aplikasi bank atau dompet digital, pilih pindai QRIS, lalu arahkan ke kode ini. Nominalnya terisi otomatis.</p>
        </>
      )}
      {i.jenis === "va" && (
        <dl className="flex flex-col divide-y divide-garis rounded-kontrol border border-garis">
          {/* Tiap baris: istilah, nilainya, dan tombol salin di kolom kanan (dd kedua). */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3">
            <dt className="text-sm text-tinta-kedua">Nomor virtual account {i.bank}</dt>
            <dd className="col-start-1 font-mono text-lg font-medium break-all text-tinta">{i.nomor}</dd>
            <dd className="col-start-2 row-span-2 row-start-1">
              <Salin teks={i.nomor} label="Salin" keterangan="nomor virtual account" />
            </dd>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3">
            <dt className="text-sm text-tinta-kedua">Nominal transfer</dt>
            <dd className="col-start-1 font-mono text-lg font-medium text-tinta">{formatRupiah(total)}</dd>
            <dd className="col-start-2 row-span-2 row-start-1">
              <Salin teks={String(total)} label="Salin" keterangan="nominal transfer" />
            </dd>
          </div>
        </dl>
      )}
      {i.jenis === "ewallet" && <p className="text-sm text-tinta-kedua">Lanjutkan pembayaran di {i.nama}, lalu kembali ke halaman ini.</p>}
      {i.jenis === "alih" && <p className="text-sm text-tinta-kedua">Pembayaran diselesaikan di halaman gateway. Setelah selesai Anda dikembalikan ke halaman ini.</p>}

      {tiruan ? (
        <Catatan jenis="info" judul="Mode uji coba">
          <p>Pembayaran memakai gateway tiruan. Tidak ada uang sungguhan yang berpindah.</p>
          <p className="mt-3">{tautan("Buka simulator pembayaran", false)}</p>
        </Catatan>
      ) : i.jenis === "ewallet" ? (
        tautan(`Buka ${i.nama}`, true)
      ) : i.jenis === "alih" ? (
        tautan("Lanjut ke halaman pembayaran", true)
      ) : (
        tautan("Buka halaman pembayaran", false)
      )}
    </div>
  );
}

/**
 * P-06: memilih metode, menampilkan instruksi, dan menunggu konfirmasi. Halaman ini tidak pernah
 * menyatakan pembayaran lunas; ia hanya meminta server bertanya ke gateway, lalu memuat ulang
 * keadaan pesanan dari server (Aturan 3).
 */
export function Bayar({ kode, total, batasBayarPada, berjalan }: { kode: string; total: number; batasBayarPada: Date; berjalan: BayarBerjalanTampil | null }) {
  const router = useRouter();
  const [ganti, setGanti] = useState(false);
  const [kabar, setKabar] = useState<string | null>(null);
  const [memeriksa, mulaiPeriksa] = useTransition();
  const sedang = useRef(false);

  const periksa = useCallback(async (): Promise<boolean> => {
    if (sedang.current) return false;
    sedang.current = true;
    try {
      const hasil = await aksiPeriksaBayar(kode);
      if (hasil.ok && hasil.data.status !== "menunggu_bayar") {
        router.refresh();
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      sedang.current = false;
    }
  }, [kode, router]);

  // Selagi ada pembayaran berjalan dan tab ini terlihat, tanyakan statusnya tiap beberapa detik.
  const referensi = berjalan?.referensi;
  useEffect(() => {
    if (!referensi) return;
    const jalan = () => {
      if (document.visibilityState === "visible") void periksa();
    };
    jalan();
    const id = window.setInterval(jalan, 5000);
    document.addEventListener("visibilitychange", jalan);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", jalan);
    };
  }, [referensi, periksa]);

  const metodeKini = berjalan && berjalan.metode !== "tunai" ? berjalan.metode : "qris";
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 rounded-kartu border border-garis bg-permukaan p-4 md:p-5">
        <div className="flex flex-col">
          <span className="text-sm text-tinta-kedua">Total bayar</span>
          <span className="font-mono text-angka font-medium text-tinta">{formatRupiah(total)}</span>
        </div>
        <div className="flex flex-col sm:items-end">
          <span className="text-sm text-tinta-kedua">
            Bayar sebelum <span className="font-mono text-tinta">{formatJam(batasBayarPada)}</span> WIB
          </span>
          <span className="text-sm text-tinta-kedua">
            Sisa waktu <HitungMundur sampai={batasBayarPada} onHabis={() => window.setTimeout(() => router.refresh(), 1500)} className="font-mono text-base font-medium text-tinta" />
          </span>
        </div>
      </div>

      {!berjalan || ganti ? (
        <>
          <PilihMetode kode={kode} total={total} awal={metodeKini} onSelesai={() => setGanti(false)} />
          {berjalan && (
            <Tombol varian="halus" className="self-start" onClick={() => setGanti(false)}>
              Batal ganti metode
            </Tombol>
          )}
        </>
      ) : (
        <section aria-labelledby="judul-instruksi" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h2 id="judul-instruksi" className="text-base font-medium text-tinta">
              Bayar dengan {LABEL_METODE[berjalan.metode]}
            </h2>
            <Tombol varian="halus" ukuran="kecil" className="-mx-3" onClick={() => setGanti(true)}>
              Ganti metode
            </Tombol>
          </div>
          <Instruksi b={berjalan} total={total} />
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-garis pt-4">
            <p role="status" className="flex items-center gap-2 text-sm text-tinta-kedua">
              <LoaderCircle size={16} strokeWidth={1.75} aria-hidden className="shrink-0 animate-putar" />
              {kabar ?? "Menunggu pembayaran. Halaman ini memeriksa sendiri, tidak perlu dimuat ulang"}
            </p>
            <Tombol
              varian="kedua"
              ukuran="kecil"
              tunda={memeriksa}
              onClick={() =>
                mulaiPeriksa(async () => {
                  const berubah = await periksa();
                  setKabar(berubah ? null : "Pembayaran belum kami terima. Bila sudah membayar, tunggu sebentar lalu periksa lagi");
                })
              }
            >
              Periksa sekarang
            </Tombol>
          </div>
        </section>
      )}
    </div>
  );
}

/** Untuk pesanan yang batas bayarnya sudah lewat: dana yang masuk terlambat tetap ditangani server (Aturan 5). */
export function PeriksaTerlambat({ kode }: { kode: string }) {
  const router = useRouter();
  const [kabar, setKabar] = useState<string | null>(null);
  const [tunda, mulai] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      <Tombol
        varian="kedua"
        className="self-start"
        tunda={tunda}
        onClick={() =>
          mulai(async () => {
            const hasil = await aksiPeriksaBayar(kode).catch(() => null);
            if (hasil?.ok && hasil.data.status !== "kedaluwarsa" && hasil.data.status !== "menunggu_bayar") return router.refresh();
            setKabar(hasil?.ok ? "Belum ada pembayaran yang kami terima untuk pesanan ini." : "Belum bisa memeriksa. Coba lagi sebentar lagi.");
          })
        }
      >
        Saya sudah membayar, periksa
      </Tombol>
      <p role="status" className="min-h-5 text-sm text-tinta-kedua">
        {kabar}
      </p>
    </div>
  );
}
