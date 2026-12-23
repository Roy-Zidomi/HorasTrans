import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TombolKeluar } from "@/komponen/admin/tombol-keluar";
import { Logo } from "@/komponen/merek/logo";
import { Catatan } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { LABEL_PERAN, punyaIzin } from "@/server/izin";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Area staf" };

async function Isi() {
  const aktor = await wajibHalaman("staf:masuk", "/staf");
  if (punyaIzin(aktor, "master:lihat")) redirect("/admin");
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className="text-sm text-tinta-kedua">{LABEL_PERAN[aktor.peran]}</p>
        <h1 className="text-judul font-medium">{aktor.nama}</h1>
      </div>
      <Catatan jenis="info" judul="Layar kerja peran ini belum dibuka">
        Penjualan loket, manifes dan pindai tiket, serta laporan keuangan dibangun pada tahap berikutnya. Akun dan verifikasi dua langkah Anda sudah siap dipakai saat layar itu dibuka.
      </Catatan>
      <div>
        <TombolKeluar />
      </div>
    </div>
  );
}

/** Halaman tujuan setelah login. Admin diteruskan ke panel; peran lain belum punya layar kerja di Tahap 1. */
export default function HalamanStaf() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-10 px-5 py-6 md:py-8">
      <Logo />
      <main id="isi" className="flex-1">
        <Suspense fallback={<Memuat label="Memeriksa akun" />}>
          <Isi />
        </Suspense>
      </main>
    </div>
  );
}
