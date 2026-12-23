import type { Metadata } from "next";
import { Suspense } from "react";
import { Penjaga } from "@/komponen/admin/penjaga";
import { KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { LABEL_PERAN, PERAN_STAF } from "@/server/izin";
import { pilihanKota } from "@/server/layanan/kota";
import { wajibHalaman } from "@/server/sesi";
import { FormAkunBaru } from "../form-akun";

export const metadata: Metadata = { title: "Tambah akun" };

async function Isi() {
  const aktor = await wajibHalaman("akun:kelola", "/admin/akun/baru");
  const kota = await pilihanKota(aktor);
  return (
    <FormAkunBaru
      peran={PERAN_STAF.map((p) => ({ nilai: p, label: LABEL_PERAN[p] }))}
      kota={kota.map((k) => ({ id: k.id, nama: k.nama }))}
    />
  );
}

export default function HalamanAkunBaru() {
  return (
    <>
      <Penjaga izin="akun:kelola" kembali="/admin/akun/baru" />
      <KepalaHalaman judul="Tambah akun" kembali={{ href: "/admin/akun", label: "Akun staf" }} />
      <Suspense fallback={<KerangkaForm isian={4} />}>
        <Isi />
      </Suspense>
    </>
  );
}
