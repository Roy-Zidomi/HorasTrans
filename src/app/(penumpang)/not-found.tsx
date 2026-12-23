import { TautanTombol } from "@/komponen/ui/tombol";

/** Halaman tidak ditemukan di dalam kerangka penumpang: kepala halaman tetap ada, isinya diganti pesan ini. */
export default function TidakDitemukanPenumpang() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 py-12">
      <p className="font-mono text-sm text-tinta-kedua">404</p>
      <h1 className="text-judul font-medium text-tinta">Halaman tidak ditemukan</h1>
      <p className="text-tinta-kedua">Alamatnya mungkin salah ketik, atau keberangkatan itu sudah tidak tersedia.</p>
      <div className="flex flex-wrap gap-2">
        <TautanTombol href="/">Cari jadwal</TautanTombol>
        <TautanTombol varian="kedua" href="/cek-pesanan">
          Cek pesanan
        </TautanTombol>
      </div>
    </div>
  );
}
