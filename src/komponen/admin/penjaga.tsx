import { Suspense } from "react";
import type { Izin } from "@/server/izin";
import { wajibHalaman } from "@/server/sesi";

async function Periksa({ izin, kembali }: { izin: Izin; kembali?: string }) {
  await wajibHalaman(izin, kembali);
  return null;
}

/** Penjaga untuk halaman yang isinya tidak memuat data (misalnya form tambah). */
export function Penjaga({ izin, kembali }: { izin: Izin; kembali?: string }) {
  return (
    <Suspense fallback={null}>
      <Periksa izin={izin} kembali={kembali} />
    </Suspense>
  );
}
