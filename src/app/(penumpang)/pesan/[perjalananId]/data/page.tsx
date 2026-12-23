import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { FormPesan } from "@/komponen/penumpang/form-pesan";
import { RingkasRuas } from "@/komponen/penumpang/ringkas-ruas";
import { Catatan } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { alamatCari, alamatData, alamatKursi, alamatMasuk, bacaKursi, bacaRuas, bacaTitik } from "@/lib/alur";
import { idDari } from "@/lib/daftar";
import { rincianRuas } from "@/server/layanan/pencarian";
import { pesananPemegangKursi, profilPemesan } from "@/server/layanan/pesanan";
import { ambilPemesan } from "@/server/pemesan";

export const metadata: Metadata = { title: "Data penumpang" };

async function Isi({ params, searchParams }: PageProps<"/pesan/[perjalananId]/data">) {
  const [{ perjalananId }, sp] = await Promise.all([params, searchParams]);
  const id = idDari(perjalananId);
  const ruas = bacaRuas(sp);
  if (!id || !ruas) notFound();
  // Status jual dan harga bergantung pada jam: io() menahan bagian ini di luar prerender, termasuk prerender untuk prefetch.
  await io();
  const r = await rincianRuas({ perjalananId: id, urutanNaik: ruas.naik, urutanTurun: ruas.turun });
  if (!r) notFound();

  const kursi = bacaKursi(sp.kursi);
  const { tn, tt } = bacaTitik(sp);
  const titikNaik = r.titikNaik.find((t) => t.id === tn);
  const titikTurun = r.titikTurun.find((t) => t.id === tt);
  const dikenal = kursi.filter((k) => r.denah.kursi.some((d) => d.nomor === k));
  const pilihKursi = alamatKursi(id, { ...ruas, kursi: dikenal, tn, tt });
  // Pilihan yang tidak lengkap atau tidak dikenal: kembali ke langkah pilih kursi.
  if (dikenal.length === 0 || dikenal.length !== kursi.length || !titikNaik || !titikTurun) redirect(pilihKursi);

  const data = { kotaNaik: r.ruas.kotaNaik.nama, kotaTurun: r.ruas.kotaTurun.nama, berangkatPada: r.ruas.berangkatPada, tibaPada: r.ruas.tibaPada, lewatHari: r.lewatHari, menitTempuh: r.menitTempuh, kelas: r.ruas.kelas };
  const kepala = (
    <>
      <Link href={pilihKursi} className="inline-flex h-8 items-center gap-1.5 self-start rounded-kontrol pr-2 text-sm text-tinta-kedua transition-colors duration-150 ease-keluar hover:text-tinta">
        <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
        Pilih kursi
      </Link>
      <RingkasRuas
        judul
        ruas={data}
        tambahan={
          <p className="text-tinta-kedua">
            Kursi <span className="font-mono text-tinta">{kursi.join(", ")}</span> · naik di {titikNaik.nama}
          </p>
        }
      />
    </>
  );

  if (!r.bisaDipesan || r.harga === null) {
    return (
      <>
        {kepala}
        <Catatan jenis="waspada" judul="Keberangkatan ini sudah tidak bisa dipesan di web">
          <p>Penjualan untuk keberangkatan ini sudah ditutup atau perjalanannya berubah.</p>
          <p className="mt-3">
            <TautanTombol varian="kedua" ukuran="kecil" href={alamatCari({ asal: r.ruas.kotaNaik.id, tujuan: r.ruas.kotaTurun.id, tanggal: r.tanggal })}>
              Lihat jadwal lain
            </TautanTombol>
          </p>
        </Catatan>
      </>
    );
  }

  const pemesan = await ambilPemesan();
  const terisi = kursi.filter((k) => r.denah.kursi.some((d) => d.nomor === k && d.terisi));
  if (terisi.length > 0) {
    // Kursi itu bisa saja dipegang pesanan pemesan ini sendiri, misalnya ia kembali ke halaman ini setelah memesan.
    const milik = await pesananPemegangKursi(pemesan, { perjalananId: id, urutanNaik: ruas.naik, urutanTurun: ruas.turun, kursi: terisi });
    if (milik) {
      return (
        <>
          {kepala}
          <Catatan jenis="info" judul={`Kursi ${terisi.join(", ")} sudah ada di pesanan Anda`}>
            <p>
              Pesanan dengan kode booking <span className="font-mono font-medium text-tinta">{milik}</span> sudah memegang kursi itu. Lanjutkan dari halaman pesanannya.
            </p>
            <p className="mt-3">
              <TautanTombol ukuran="kecil" href={`/pesanan/${milik}`}>
                Buka pesanan
              </TautanTombol>
            </p>
          </Catatan>
        </>
      );
    }
    return (
      <>
        {kepala}
        <Catatan jenis="waspada" peran="alert" judul={`Kursi ${terisi.join(", ")} sudah tidak tersedia`}>
          <p>Kursi itu baru saja dipesan orang lain. Pilih kursi lain untuk melanjutkan.</p>
          <p className="mt-3 flex flex-wrap gap-2">
            <TautanTombol varian="kedua" ukuran="kecil" href={alamatKursi(id, { ...ruas, kursi: kursi.filter((k) => !terisi.includes(k)), tn, tt })}>
              Pilih kursi lain
            </TautanTombol>
            <TautanTombol varian="halus" ukuran="kecil" href="/cek-pesanan">
              Cek pesanan
            </TautanTombol>
          </p>
        </Catatan>
      </>
    );
  }

  const profil = await profilPemesan(pemesan);
  const diSini = alamatData(id, { ...ruas, kursi, tn: titikNaik.id, tt: titikTurun.id });
  return (
    <>
      {kepala}
      <FormPesan
        perjalananId={id}
        naik={ruas.naik}
        turun={ruas.turun}
        kursi={kursi}
        titikNaikId={titikNaik.id}
        titikTurunId={titikTurun.id}
        titikNaik={titikNaik.nama}
        titikTurun={titikTurun.nama}
        harga={r.harga}
        menitKunci={r.menitKunci}
        profil={profil}
        alamatMasuk={alamatMasuk(diSini)}
        alamatDaftar={alamatMasuk(diSini, "daftar")}
      />
    </>
  );
}

export default function HalamanData(props: PageProps<"/pesan/[perjalananId]/data">) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <Suspense fallback={<Memuat label="Memuat data pesanan" />}>
        <Isi {...props} />
      </Suspense>
    </div>
  );
}
