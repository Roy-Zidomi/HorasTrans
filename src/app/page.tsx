import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { GarisRute } from "@/komponen/merek/garis-rute";
import { Logo } from "@/komponen/merek/logo";
import { kelasTombol } from "@/komponen/ui/tombol";
import { NAMA_PO } from "@/lib/merek";
import { formatJamTeks } from "@/lib/waktu";
import { jalurUtama } from "@/server/layanan/publik";

async function Jalur() {
  // Tanpa ini, galat yang ditangkap saat kerangka halaman dirender di muka akan membekukan hasil kosong.
  await connection();
  const jalur = await jalurUtama().catch(() => null);
  if (!jalur || jalur.kota.length < 2) return null;
  return (
    <section aria-label="Jalur dan jam berangkat" className="flex animate-masuk flex-col gap-6 rounded-kartu border border-garis bg-permukaan p-6 md:p-8">
      <GarisRute datar perhentian={jalur.kota.map((nama) => ({ nama }))} />
      {jalur.jamBerangkat.length > 0 && (
        <p className="text-sm text-tinta-kedua">
          Berangkat dari {jalur.kota[0]} setiap hari pukul{" "}
          <span className="font-mono text-tinta">{jalur.jamBerangkat.map(formatJamTeks).join(" · ")}</span> WIB
        </p>
      )}
    </section>
  );
}

/** Beranda sementara Tahap 1. Pencarian dan pemesanan tiket dibangun di Tahap 2. */
export default function Beranda() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-10 px-5 py-6 md:px-8 md:py-8">
      <header className="flex items-center justify-between gap-4">
        <Logo />
        <Link href="/staf/masuk" className={kelasTombol("kedua", "kecil")}>
          Masuk staf
        </Link>
      </header>
      <main id="isi" className="flex flex-1 flex-col justify-center gap-8 pb-16">
        <div className="flex max-w-xl flex-col gap-3">
          <h1 className="text-3xl leading-tight font-medium md:text-4xl">Bus {NAMA_PO} dari bandara sampai dataran tinggi</h1>
          <p className="text-base text-tinta-kedua">
            Pemesanan tiket lewat web sedang disiapkan. Untuk saat ini tiket dibeli di loket tiap kota.
          </p>
        </div>
        <Suspense fallback={null}>
          <Jalur />
        </Suspense>
      </main>
    </div>
  );
}
