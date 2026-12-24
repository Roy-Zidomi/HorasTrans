import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/komponen/merek/logo";
import { NAMA_PO } from "@/lib/merek";
import { ambilAktor } from "@/server/sesi";
import { KELAS_TAUTAN_KEPALA, TautanMasuk, TombolKeluarPenumpang } from "./akun";

const TautanCek = () => (
  <Link href="/cek-pesanan" className={KELAS_TAUTAN_KEPALA}>
    Cek pesanan
  </Link>
);

/** Tamu melihat "Cek pesanan" dan "Masuk"; penumpang yang masuk melihat riwayat pesanannya. */
async function Akun() {
  const aktor = await ambilAktor();
  if (!aktor) {
    return (
      <>
        <TautanCek />
        <TautanMasuk />
      </>
    );
  }
  if (aktor.peran !== "penumpang") {
    return (
      <>
        <TautanCek />
        <Link href="/staf" className={KELAS_TAUTAN_KEPALA}>
          Panel staf
        </Link>
      </>
    );
  }
  return (
    <>
      <Link href="/pesanan-saya" className={KELAS_TAUTAN_KEPALA}>
        Pesanan saya
      </Link>
      <TombolKeluarPenumpang />
    </>
  );
}

export function Kepala() {
  return (
    <header className="border-b border-garis bg-permukaan">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-2 px-4 md:px-8">
        <Link href="/" className="rounded-kontrol py-2" aria-label={`${NAMA_PO}, ke halaman awal`}>
          <Logo />
        </Link>
        <nav aria-label="Akun dan pesanan" className="-mr-2.5 flex items-center">
          <Suspense fallback={<TautanCek />}>
            <Akun />
          </Suspense>
        </nav>
      </div>
    </header>
  );
}

export function Kaki() {
  return (
    <footer className="border-t border-garis">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 text-sm text-tinta-kedua md:px-8">
        <p>{NAMA_PO}</p>
        <nav aria-label="Tautan lain" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/cek-pesanan" className="underline-offset-4 hover:text-tinta hover:underline">
            Cek pesanan
          </Link>
          <Link href="/syarat-layanan" className="underline-offset-4 hover:text-tinta hover:underline">
            Syarat layanan
          </Link>
          <Link href="/kebijakan-privasi" className="underline-offset-4 hover:text-tinta hover:underline">
            Kebijakan privasi
          </Link>
          <Link href="/staf/masuk" className="underline-offset-4 hover:text-tinta hover:underline">
            Masuk staf
          </Link>
        </nav>
      </div>
    </footer>
  );
}
