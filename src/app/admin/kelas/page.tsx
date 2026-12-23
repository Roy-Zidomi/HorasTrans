import { RotateCcw, SearchX, Tag, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BilahFilter, KerangkaFilter } from "@/komponen/ui/bilah-filter";
import { TombolAksi, TombolHapus } from "@/komponen/ui/hapus";
import { Penomoran } from "@/komponen/ui/penomoran";
import { StatusAktif } from "@/komponen/ui/status";
import { Tabel, Td, TdAksi, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { bungkusDaftar, nomorHalaman, PER_HALAMAN, satu } from "@/lib/daftar";
import { daftarKelas } from "@/server/layanan/armada";
import { wajibHalaman } from "@/server/sesi";
import { aksiAktifkanKelas, aksiHapusKelas, aksiRencanaHapusKelas } from "./aksi";
import { TombolKelas } from "./form-kelas";

export const metadata: Metadata = { title: "Kelas bus" };

const DASAR = "/admin/kelas";

/** Jumlah pemakaian yang bisa ditelusuri: membuka daftar bus atau tarif yang sudah tersaring kelas ini. */
function Pemakaian({ jumlah, href, apa }: { jumlah: number; href: string; apa: string }) {
  if (jumlah === 0) return <>{jumlah}</>;
  return (
    <Link href={href} className="underline underline-offset-4 hover:text-aksen-tua">
      {jumlah}
      <span className="sr-only"> {apa}</span>
    </Link>
  );
}

async function Daftar({ searchParams }: Pick<PageProps<"/admin/kelas">, "searchParams">) {
  const aktor = await wajibHalaman("master:lihat", DASAR);
  const sp = await searchParams;
  const status = satu(sp.status);
  const saring = { q: satu(sp.q), status: status === "aktif" || status === "nonaktif" ? status : "" };
  const semua = await daftarKelas(aktor);

  if (semua.length === 0) {
    return <Kosong ikon={Tag} judul="Belum ada kelas bus" keterangan="Kelas dipilih saat menambah bus dan menetapkan tarif." aksi={<TombolKelas />} />;
  }

  // Layanan mengembalikan semua kelas; pencarian, saringan, dan pembagian halaman dikerjakan di sini.
  const kata = saring.q.toLowerCase();
  const cocok = semua.filter(
    (k) => k.nama.toLowerCase().includes(kata) && (saring.status === "aktif" ? k.aktif : saring.status === "nonaktif" ? !k.aktif : true),
  );
  if (cocok.length === 0) {
    return <Kosong ikon={SearchX} judul="Tidak ada kelas yang cocok" keterangan="Ubah kata pencarian atau saringan status." />;
  }
  // Nomor halaman yang melewati data, misalnya setelah baris terakhir dihapus, ditarik ke halaman terakhir.
  const halaman = Math.min(nomorHalaman(sp.hal), Math.ceil(cocok.length / PER_HALAMAN));
  const hasil = bungkusDaftar(cocok.slice((halaman - 1) * PER_HALAMAN, halaman * PER_HALAMAN), cocok.length, halaman);

  return (
    <>
      <Tabel keterangan="Daftar kelas bus">
        <Thead>
          <tr>
            <Th>Kelas</Th>
            <Th className="hidden md:table-cell">Jumlah bus</Th>
            <Th className="hidden md:table-cell">Jumlah tarif</Th>
            <Th className="hidden sm:table-cell">Status</Th>
            <Th className="text-right">
              <span className="sr-only">Aksi</span>
            </Th>
          </tr>
        </Thead>
        <tbody>
          {hasil.baris.map((k) => (
            <Tr key={k.id}>
              <Td>
                <span className="font-medium">{k.nama}</span>
                <span className="mt-1 flex flex-wrap gap-x-3 text-xs text-tinta-kedua md:hidden">
                  <span>{k.jumlahBus} bus</span>
                  <span>{k.jumlahTarif} tarif</span>
                  <span className="sm:hidden">{k.aktif ? "Aktif" : "Nonaktif"}</span>
                </span>
              </Td>
              <Td className="hidden font-mono md:table-cell">
                <Pemakaian jumlah={k.jumlahBus} href={`/admin/bus?kelas=${k.id}`} apa={`bus berkelas ${k.nama}`} />
              </Td>
              <Td className="hidden font-mono md:table-cell">
                <Pemakaian jumlah={k.jumlahTarif} href={`/admin/tarif?kelas=${k.id}`} apa={`tarif kelas ${k.nama}`} />
              </Td>
              <Td className="hidden sm:table-cell">
                <span className="flex">
                  <StatusAktif aktif={k.aktif} />
                </span>
              </Td>
              <TdAksi>
                <TombolKelas kelas={{ id: k.id, nama: k.nama }} />
                {k.aktif ? (
                  <TombolHapus
                    ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />}
                    nama={k.nama}
                    periksa={aksiRencanaHapusKelas.bind(null, k.id)}
                    jalankan={aksiHapusKelas.bind(null, k.id)}
                  />
                ) : (
                  <TombolAksi label="Aktifkan" ikon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden />} nama={k.nama} jalankan={aksiAktifkanKelas.bind(null, k.id)} />
                )}
              </TdAksi>
            </Tr>
          ))}
        </tbody>
      </Tabel>
      <Penomoran hasil={hasil} dasar={DASAR} kueri={saring} satuan="kelas" />
    </>
  );
}

export default function HalamanKelas({ searchParams }: PageProps<"/admin/kelas">) {
  return (
    <>
      <KepalaHalaman
        judul="Kelas bus"
        keterangan="Tingkat layanan bus yang menentukan tarifnya, misalnya Reguler atau Eksekutif."
        aksi={<TombolKelas />}
      />
      <Suspense fallback={<KerangkaFilter />}>
        <BilahFilter
          labelCari="Cari kelas"
          saringan={[
            {
              jenis: "pilihan",
              nama: "status",
              label: "Status",
              opsi: [
                { nilai: "", label: "Semua status" },
                { nilai: "aktif", label: "Aktif" },
                { nilai: "nonaktif", label: "Nonaktif" },
              ],
            },
          ]}
        />
      </Suspense>
      <Suspense fallback={<KerangkaDaftar baris={3} />}>
        <Daftar searchParams={searchParams} />
      </Suspense>
    </>
  );
}
