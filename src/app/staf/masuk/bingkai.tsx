import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { GarisRute } from "@/komponen/merek/garis-rute";
import { Logo } from "@/komponen/merek/logo";
import { NAMA_PO } from "@/lib/merek";
import { formatJamTeks } from "@/lib/waktu";
import { jalurUtama } from "@/server/layanan/publik";

/** Jalur yang dilayani PO, digambar sebagai garis rute. Diambil dari data, bukan ditulis tangan. */
async function PanelJalur() {
  // Tanpa ini, galat yang ditangkap saat kerangka halaman dirender di muka akan membekukan hasil kosong.
  await connection();
  const jalur = await jalurUtama().catch(() => null);
  if (!jalur || jalur.kota.length < 2) return null;
  return (
    <div className="flex animate-masuk flex-col gap-6">
      <p className="text-sm text-tinta-kedua">Jalur yang dilayani</p>
      <GarisRute perhentian={jalur.kota.map((nama) => ({ nama }))} className="[&_li]:pb-8 [&_li>span:last-child>span:first-child]:text-base" />
      {jalur.jamBerangkat.length > 0 && (
        <p className="text-sm text-tinta-kedua">
          Berangkat dari {jalur.kota[0]} pukul{" "}
          <span className="font-mono text-tinta">{jalur.jamBerangkat.map(formatJamTeks).join(" · ")}</span>
        </p>
      )}
    </div>
  );
}

/** Tata letak halaman login: form di ruang tenang, jalur PO di sisi kanan pada layar lebar. */
export function BingkaiMasuk({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="flex flex-col px-5 py-6 md:px-10 md:py-8">
        <Link href="/" className="self-start rounded-kontrol" aria-label={`${NAMA_PO}, ke beranda`}>
          <Logo />
        </Link>
        <main id="isi" className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 py-10">
          {children}
        </main>
        <p className="text-xs text-tinta-redup">Area khusus staf {NAMA_PO}. Setiap masuk dan perubahan data tercatat.</p>
      </div>
      <aside className="hidden border-l border-garis bg-permukaan px-10 py-8 lg:flex lg:flex-col lg:justify-center">
        <Suspense fallback={null}>
          <PanelJalur />
        </Suspense>
      </aside>
    </div>
  );
}
