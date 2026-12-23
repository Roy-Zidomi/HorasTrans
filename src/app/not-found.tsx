import Link from "next/link";
import { Logo } from "@/komponen/merek/logo";
import { kelasTombol } from "@/komponen/ui/tombol";

export default function TidakDitemukan() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-10 px-5 py-6 md:py-8">
      <Logo />
      <main id="isi" className="flex flex-1 flex-col justify-center gap-4 pb-24">
        <p className="font-mono text-sm text-tinta-redup">404</p>
        <h1 className="text-judul font-medium">Halaman tidak ditemukan</h1>
        <p className="text-tinta-kedua">Alamatnya mungkin salah ketik atau halamannya sudah dipindahkan.</p>
        <div>
          <Link href="/" className={kelasTombol("kedua")}>
            Ke beranda
          </Link>
        </div>
      </main>
    </div>
  );
}
