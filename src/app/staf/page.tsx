import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/komponen/merek/logo";
import { Memuat } from "@/komponen/ui/tata";
import type { Peran } from "@/db/skema";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Area staf" };

/** Layar kerja tiap peran (PRD "Pengguna dan peran"). */
const LAYAR: Record<Exclude<Peran, "penumpang">, string> = { admin: "/admin", loket: "/loket", kru: "/kru", keuangan: "/keuangan" };

async function Isi(): Promise<never> {
  const aktor = await wajibHalaman("staf:masuk", "/staf");
  redirect(aktor.peran === "penumpang" ? "/staf/tanpa-akses" : LAYAR[aktor.peran]);
}

/** Halaman tujuan setelah login: meneruskan ke layar kerja sesuai peran. */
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
