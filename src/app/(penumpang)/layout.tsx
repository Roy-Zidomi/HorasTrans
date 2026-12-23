import { Kaki, Kepala } from "@/komponen/penumpang/kepala";
import { PenyediaPemberitahuan } from "@/komponen/ui/pemberitahuan";

/**
 * Kerangka halaman penumpang. Tidak ada pemeriksaan hak di sini: halaman pesanan memeriksa
 * kepemilikan lewat layanan (`wajibAksesPesanan`) pada setiap permintaan dan setiap aksi.
 */
export default function TataLetakPenumpang({ children }: { children: React.ReactNode }) {
  return (
    <PenyediaPemberitahuan>
      <div className="flex min-h-dvh flex-col">
        <Kepala />
        <main id="isi" className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pt-6 pb-16 md:px-8 md:pt-10">
          {children}
        </main>
        <Kaki />
      </div>
    </PenyediaPemberitahuan>
  );
}
