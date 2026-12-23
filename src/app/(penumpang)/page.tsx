import { connection } from "next/server";
import { Suspense } from "react";
import { GarisRute } from "@/komponen/merek/garis-rute";
import { FormCari } from "@/komponen/penumpang/form-cari";
import { Catatan } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { NAMA_PO } from "@/lib/merek";
import { formatJamTeks, hariIniWib } from "@/lib/waktu";
import { pilihanPencarian } from "@/server/layanan/pencarian";
import { jalurUtama } from "@/server/layanan/publik";

async function Pencarian() {
  // Tanggal hari ini dan daftar kota hanya ada saat permintaan nyata.
  await connection();
  const { kota, pasangan } = await pilihanPencarian();
  if (pasangan.length === 0) {
    return <Catatan jenis="info" judul="Belum ada jadwal yang dijual">Jadwal sedang disiapkan. Untuk saat ini tiket dibeli di loket tiap kota.</Catatan>;
  }
  return <FormCari kota={kota} pasangan={pasangan} hariIni={hariIniWib()} />;
}

function KerangkaPencarian() {
  return (
    <div className="flex flex-col gap-4">
      <Memuat label="Memuat pilihan kota" />
      <div aria-hidden className="flex flex-col gap-4">
        {[0, 1, 2].map((i) => (
          <span key={i} className="block h-11 rounded-kontrol bg-timbul" />
        ))}
      </div>
    </div>
  );
}

async function Jalur() {
  await connection();
  const jalur = await jalurUtama().catch(() => null);
  if (!jalur || jalur.kota.length < 2) return null;
  return (
    <section aria-label="Jalur dan jam berangkat" className="flex animate-masuk flex-col gap-6">
      <GarisRute perhentian={jalur.kota.map((nama) => ({ nama }))} />
      {jalur.jamBerangkat.length > 0 && (
        <p className="text-sm text-tinta-kedua">
          Berangkat dari {jalur.kota[0]} setiap hari pukul <span className="font-mono text-tinta">{jalur.jamBerangkat.map(formatJamTeks).join(" · ")}</span> WIB
        </p>
      )}
    </section>
  );
}

const CARA = [
  ["Pilih kursi per ruas", "Kursi yang kosong di ruas Anda bisa dipesan, walau terisi di ruas lain."],
  ["Kursi ditahan selama membayar", "Setelah ringkasan disetujui, kursi dikunci sampai batas bayar yang tertera."],
  ["E-tiket ke email dan WhatsApp", "Tiket terbit setelah pembayaran diterima dan selalu bisa dibuka lagi dengan kode booking."],
] as const;

export default function Beranda() {
  return (
    <div className="grid flex-1 content-start gap-10 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-16">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl leading-tight font-medium">Pesan tiket bus {NAMA_PO}</h1>
          <p className="text-base text-tinta-kedua">Pilih kota, tanggal, jam berangkat, dan kursi. Bayar dari ponsel, tiket langsung terbit.</p>
        </div>
        <div className="rounded-panel border border-garis bg-permukaan p-5 shadow-kecil md:p-6">
          <Suspense fallback={<KerangkaPencarian />}>
            <Pencarian />
          </Suspense>
        </div>
      </div>

      <div className="flex flex-col gap-10 lg:pt-24">
        <Suspense fallback={null}>
          <Jalur />
        </Suspense>
        <ul className="flex flex-col gap-4 border-t border-garis pt-6">
          {CARA.map(([judul, isi]) => (
            <li key={judul} className="flex flex-col gap-0.5">
              <span className="text-sm font-medium text-tinta">{judul}</span>
              <span className="text-sm text-tinta-kedua">{isi}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
