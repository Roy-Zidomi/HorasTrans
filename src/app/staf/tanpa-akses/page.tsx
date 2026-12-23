import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/komponen/merek/logo";
import { kelasTombol } from "@/komponen/ui/tombol";

export const metadata: Metadata = { title: "Tidak punya akses" };

export default function HalamanTanpaAkses() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-10 px-5 py-6 md:py-8">
      <Logo />
      <main id="isi" className="flex flex-1 flex-col justify-center gap-4 pb-24">
        <p className="font-mono text-sm text-tinta-redup">403</p>
        <h1 className="text-judul font-medium">Akun ini tidak punya akses ke halaman itu</h1>
        <p className="text-tinta-kedua">Data master hanya bisa dibuka dan diubah oleh Admin. Bila Anda memerlukannya, minta Admin mengubah peran akun Anda.</p>
        <div>
          <Link href="/staf" className={kelasTombol("kedua")}>
            Ke area staf
          </Link>
        </div>
      </main>
    </div>
  );
}
