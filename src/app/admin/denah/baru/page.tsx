import type { Metadata } from "next";
import { Penjaga } from "@/komponen/admin/penjaga";
import { KepalaHalaman } from "@/komponen/ui/tata";
import { EditorDenah } from "../editor-denah";

export const metadata: Metadata = { title: "Tambah denah kursi" };

export default function HalamanDenahBaru() {
  return (
    <>
      <Penjaga izin="master:ubah" kembali="/admin/denah/baru" />
      <KepalaHalaman judul="Tambah denah kursi" kembali={{ href: "/admin/denah", label: "Denah kursi" }} />
      <EditorDenah />
    </>
  );
}
