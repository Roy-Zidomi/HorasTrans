import type { Metadata } from "next";
import { Suspense } from "react";
import { KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { pilihanKota } from "@/server/layanan/kota";
import { wajibHalaman } from "@/server/sesi";
import { FormRute } from "../form-rute";

export const metadata: Metadata = { title: "Tambah rute" };

async function Isi() {
  const aktor = await wajibHalaman("master:ubah", "/admin/rute/baru");
  return <FormRute kota={await pilihanKota(aktor)} />;
}

export default function HalamanRuteBaru() {
  return (
    <>
      <KepalaHalaman judul="Tambah rute" kembali={{ href: "/admin/rute", label: "Rute" }} />
      <Suspense fallback={<KerangkaForm isian={4} />}>
        <Isi />
      </Suspense>
    </>
  );
}
