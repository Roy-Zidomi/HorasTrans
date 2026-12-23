import Link from "next/link";
import { kelasTombol } from "@/komponen/ui/tombol";

export default function TidakDitemukanAdmin() {
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <p className="font-mono text-sm text-tinta-redup">404</p>
      <h1 className="text-judul font-medium">Data tidak ditemukan</h1>
      <p className="text-tinta-kedua">Mungkin sudah dihapus, atau alamatnya salah ketik.</p>
      <div>
        <Link href="/admin" className={kelasTombol("kedua")}>
          Ke ringkasan
        </Link>
      </div>
    </div>
  );
}
