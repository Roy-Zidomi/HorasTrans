import type { Metadata } from "next";
import { Penjaga } from "@/komponen/admin/penjaga";
import { KepalaHalaman } from "@/komponen/ui/tata";
import { FormKotaBaru } from "../form-kota";

export const metadata: Metadata = { title: "Tambah kota" };

export default function HalamanKotaBaru() {
  return (
    <>
      <Penjaga izin="master:ubah" kembali="/admin/kota/baru" />
      <KepalaHalaman judul="Tambah kota" kembali={{ href: "/admin/kota", label: "Kota dan titik naik" }} />
      <FormKotaBaru />
    </>
  );
}
