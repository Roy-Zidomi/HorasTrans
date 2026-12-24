import { CalendarX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Isian } from "@/komponen/ui/isian";
import { Catatan } from "@/komponen/ui/status";
import { Bagian, KepalaHalaman, KerangkaForm, Kosong } from "@/komponen/ui/tata";
import { Tombol } from "@/komponen/ui/tombol";
import { gabung } from "@/lib/kelas";
import { idDari, satu } from "@/lib/daftar";
import { GalatTidakDitemukan } from "@/lib/galat";
import { normalKode } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatHariTanggal, formatJam, formatTanggalPanjang, hariIniWib, tanggalSah, tanggalWib } from "@/lib/waktu";
import { ambilPesananStaf, kursiUntukPindah, pilihanPindah, type PesananStaf } from "@/server/layanan/pesanan-staf";
import { wajibHalaman } from "@/server/sesi";
import { FormPindah } from "./form-pindah";

export const metadata: Metadata = { title: "Pindah jadwal" };

async function Isi({ params, searchParams }: PageProps<"/admin/pesanan/[kode]/pindah">) {
  const kode = normalKode((await params).kode);
  const aktor = await wajibHalaman("pesanan:kelola", `/admin/pesanan/${kode ?? ""}/pindah`);
  if (!kode) notFound();
  const sp = await searchParams;
  let data: PesananStaf;
  try {
    data = await ambilPesananStaf(aktor, kode);
  } catch (e) {
    if (e instanceof GalatTidakDitemukan) notFound();
    throw e;
  }
  const r = data.rincian;
  const dasar = `/admin/pesanan/${r.kode}`;
  const kembali = { href: dasar, label: `Pesanan ${r.kode}` };
  const berlaku = r.tiket.filter((t) => t.status === "terjual");
  const tulisKini = `${formatTanggalPanjang(tanggalWib(r.berangkatPada))}, ${formatJam(r.berangkatPada)} WIB`;

  if (r.status !== "terbit" || !data.bisaDiubah) {
    return (
      <>
        <KepalaHalaman judul="Pindah jadwal" kembali={kembali} />
        <Catatan jenis="info" judul="Pesanan ini tidak bisa dipindahkan">
          {r.status !== "terbit" ? "Hanya pesanan yang tiketnya sudah terbit yang bisa dipindahkan." : data.halanganUbah}
        </Catatan>
      </>
    );
  }

  const tanggal = tanggalSah(satu(sp.tanggal)) ? satu(sp.tanggal) : tanggalWib(r.berangkatPada);
  const pilihan = await pilihanPindah(aktor, kode, tanggal);
  const dipilih = idDari(sp.perjalanan);
  const calon = pilihan.calon.find((c) => c.perjalananId === dipilih && !c.ini && c.hargaSama && c.bisaDipesan);
  const kursi = calon ? await kursiUntukPindah(aktor, kode, calon.perjalananId) : null;

  return (
    <>
      <KepalaHalaman
        judul="Pindah jadwal"
        kembali={kembali}
        keterangan={
          <>
            {r.kotaNaik.nama} ke {r.kotaTurun.nama} · sekarang {tulisKini} · kursi <span className="font-mono">{pilihan.kursiKini.join(", ")}</span>
          </>
        }
      />
      <div className="flex max-w-3xl flex-col gap-6">
        <Bagian judul="Keberangkatan tujuan" keterangan={`Hanya keberangkatan bertarif ${formatRupiah(pilihan.hargaPerKursi)} per kursi, sama dengan yang sudah dibayar. Untuk tarif lain, batalkan pesanan lalu jual lagi.`}>
          {/* Form GET biasa: tanggal tersimpan di alamat halaman dan bekerja tanpa JavaScript. */}
          <form method="get" action={`${dasar}/pindah`} className="flex items-end gap-2">
            <Isian label="Tanggal berangkat" type="date" name="tanggal" required min={hariIniWib()} defaultValue={tanggal} kelasBungkus="w-44" />
            <Tombol type="submit" varian="kedua">
              Tampilkan
            </Tombol>
          </form>
          {pilihan.calon.length === 0 ? (
            <Kosong ikon={CalendarX} judul={`Tidak ada keberangkatan pada ${formatHariTanggal(tanggal)}`} keterangan="Pilih tanggal lain." />
          ) : (
            <ul className="flex flex-col divide-y divide-garis rounded-kartu border border-garis">
              {pilihan.calon.map((c) => {
                const halangan = c.ini ? "Keberangkatan pesanan ini sekarang" : !c.hargaSama ? `Tarif ${formatRupiah(c.harga)}, berbeda dari yang dibayar` : !c.bisaDipesan ? (c.alasan === "kursi_kurang" ? "Kursi kosong tidak cukup" : "Sudah tidak dijual") : null;
                const terpilih = calon?.perjalananId === c.perjalananId;
                return (
                  <li key={c.perjalananId} data-uji="calon-pindah" className={gabung("flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3", terpilih && "bg-aksen-lembut")}>
                    <span className="flex flex-col">
                      <span className="font-mono font-medium text-tinta">
                        {formatJam(c.berangkatPada)}–{formatJam(c.tibaPada)}
                        {c.lewatHari > 0 && <span className="ml-1 font-sans text-xs text-waspada">+{c.lewatHari} hari</span>}
                      </span>
                      <span className="text-sm text-tinta-kedua">
                        {c.kelas} · sisa <span className="font-mono">{c.sisaKursi}</span> kursi
                      </span>
                    </span>
                    {halangan ? (
                      <span className="text-sm text-tinta-kedua">{halangan}</span>
                    ) : terpilih ? (
                      <span className="text-sm font-medium text-aksen-tua">Dipilih</span>
                    ) : (
                      <Link href={`${dasar}/pindah?tanggal=${tanggal}&perjalanan=${c.perjalananId}`} className="text-sm font-medium text-tinta underline underline-offset-4 hover:text-aksen-tua">
                        Pilih<span className="sr-only"> keberangkatan {formatJam(c.berangkatPada)}</span>
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Bagian>

        {calon && kursi && (
          <Bagian judul="Kursi di keberangkatan tujuan" keterangan={`${formatHariTanggal(tanggal)} pukul ${formatJam(calon.berangkatPada)} · bus ${kursi.nomorPolisi} · ${kursi.kosong.length} kursi kosong untuk ruas ini.`}>
            <FormPindah
              key={`${calon.perjalananId}-${kursi.kosong.join("")}`}
              kode={r.kode}
              perjalananId={calon.perjalananId}
              tujuan={`${formatHariTanggal(tanggal)} pukul ${formatJam(calon.berangkatPada)}`}
              penumpang={berlaku.map((t) => ({ tiketId: t.id, nama: t.namaPenumpang, kursiLama: t.nomorKursi }))}
              kosong={kursi.kosong}
            />
          </Bagian>
        )}
      </div>
    </>
  );
}

export default function HalamanPindah(props: PageProps<"/admin/pesanan/[kode]/pindah">) {
  return (
    <Suspense
      fallback={
        <>
          <KepalaHalaman judul="Pindah jadwal" />
          <KerangkaForm isian={4} />
        </>
      }
    >
      <Isi {...props} />
    </Suspense>
  );
}
