import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { KerangkaForm } from "@/komponen/ui/tata";
import { ambilAktor } from "@/server/sesi";
import { BingkaiMasuk } from "./bingkai";
import { FormMasuk } from "./form-masuk";

export const metadata: Metadata = { title: "Masuk staf" };

/** Yang sudah masuk tidak perlu melihat form lagi. */
async function AlihkanBilaSudahMasuk() {
  if (await ambilAktor()) redirect("/staf");
  return null;
}

export default function HalamanMasuk() {
  return (
    <BingkaiMasuk>
      <div className="flex flex-col gap-2">
        <h1 className="text-judul font-medium">Masuk staf</h1>
        <p className="text-tinta-kedua">Untuk admin, petugas loket, kru, dan keuangan. Setelah kata sandi, Anda diminta kode verifikasi dari ponsel.</p>
      </div>
      <Suspense fallback={<KerangkaForm isian={2} />}>
        <AlihkanBilaSudahMasuk />
        <FormMasuk />
      </Suspense>
    </BingkaiMasuk>
  );
}
