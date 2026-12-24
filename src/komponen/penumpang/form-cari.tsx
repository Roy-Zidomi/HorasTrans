"use client";

import { ArrowDownUp, Search } from "lucide-react";
import Form from "next/form";
import { useMemo, useState } from "react";
import { Isian, Pilihan } from "@/komponen/ui/isian";
import { Tombol } from "@/komponen/ui/tombol";
import { MAKS_PENUMPANG } from "@/lib/penjualan";

type Kota = { id: number; nama: string };

/**
 * Form pencarian (P-01). Dikirim sebagai GET ke /cari, jadi hasilnya punya alamat yang bisa
 * dibagikan dan form tetap jalan sebelum JavaScript dimuat. Kota tujuan hanya menawarkan kota
 * yang benar-benar dilayani dari kota asal yang dipilih.
 */
export function FormCari({
  kota,
  pasangan,
  hariIni,
  awal,
  aksi = "/cari",
}: {
  kota: Kota[];
  /** Pasangan [asal, tujuan] yang dilayani. */
  pasangan: [number, number][];
  /** Tanggal hari ini (WIB), batas bawah isian tanggal. */
  hariIni: string;
  awal?: { asal?: number | null; tujuan?: number | null; tanggal?: string | null; penumpang?: number };
  /** Alamat tujuan form: pencarian web atau layar loket. */
  aksi?: "/cari" | "/loket";
}) {
  const asalSah = useMemo(() => kota.filter((k) => pasangan.some(([a]) => a === k.id)), [kota, pasangan]);
  const tujuanDari = (asal: number) => kota.filter((k) => pasangan.some(([a, t]) => a === asal && t === k.id));

  const asalAwal = awal?.asal && asalSah.some((k) => k.id === awal.asal) ? awal.asal : (asalSah[0]?.id ?? 0);
  const [asal, setAsal] = useState(asalAwal);
  const [tujuan, setTujuan] = useState(() => {
    const pilihan = tujuanDari(asalAwal);
    return awal?.tujuan && pilihan.some((k) => k.id === awal.tujuan) ? awal.tujuan : (pilihan[0]?.id ?? 0);
  });

  const tujuanSah = tujuanDari(asal);
  const bisaTukar = pasangan.some(([a, t]) => a === tujuan && t === asal);

  function gantiAsal(baru: number) {
    setAsal(baru);
    const pilihan = tujuanDari(baru);
    if (!pilihan.some((k) => k.id === tujuan)) setTujuan(pilihan[0]?.id ?? 0);
  }

  return (
    <Form action={aksi} className="flex flex-col gap-4">
      {/* Kota asal dan tujuan dihubungkan garis rute: titik berlubang untuk naik, titik terisi untuk turun. */}
      <div className="relative grid grid-cols-[1.25rem_minmax(0,1fr)_2.75rem] gap-x-3 gap-y-4">
        <span aria-hidden className="absolute top-[42px] left-1 size-3 rounded-full border-2 border-aksen bg-permukaan" />
        <span aria-hidden className="absolute top-[54px] left-[9px] h-[74px] w-0.5 bg-aksen/30" />
        <span aria-hidden className="absolute top-[128px] left-1 size-3 rounded-full bg-aksen" />

        <Pilihan label="Dari" name="asal" required value={asal} onChange={(e) => gantiAsal(Number(e.target.value))} kelasBungkus="col-start-2" className="md:h-11! md:text-base!">
          {asalSah.map((k) => (
            <option key={k.id} value={k.id}>
              {k.nama}
            </option>
          ))}
        </Pilihan>
        <div className="row-span-2 flex items-center pt-6.5">
          <button
            type="button"
            disabled={!bisaTukar}
            onClick={() => {
              setAsal(tujuan);
              setTujuan(asal);
            }}
            aria-label="Tukar kota asal dan tujuan"
            title={bisaTukar ? "Tukar kota asal dan tujuan" : "Arah sebaliknya belum dilayani"}
            className="inline-flex size-11 items-center justify-center rounded-kontrol border border-garis-kuat bg-permukaan text-tinta-kedua transition-[color,background-color,transform] duration-150 ease-keluar hover:bg-timbul hover:text-tinta active:scale-96 disabled:pointer-events-none disabled:opacity-45"
          >
            <ArrowDownUp size={18} strokeWidth={1.75} aria-hidden />
          </button>
        </div>
        <Pilihan label="Ke" name="tujuan" required value={tujuan} onChange={(e) => setTujuan(Number(e.target.value))} kelasBungkus="col-start-2" className="md:h-11! md:text-base!">
          {tujuanSah.map((k) => (
            <option key={k.id} value={k.id}>
              {k.nama}
            </option>
          ))}
        </Pilihan>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-3">
        <Isian label="Tanggal berangkat" name="tanggal" type="date" required min={hariIni} defaultValue={awal?.tanggal && awal.tanggal >= hariIni ? awal.tanggal : hariIni} className="md:h-11! md:text-base!" />
        <Pilihan label="Penumpang" name="penumpang" defaultValue={awal?.penumpang ?? 1} className="md:h-11! md:text-base!">
          {Array.from({ length: MAKS_PENUMPANG }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {i + 1} orang
            </option>
          ))}
        </Pilihan>
      </div>

      <Tombol type="submit" className="md:h-11!" ikon={<Search size={16} strokeWidth={1.75} aria-hidden />}>
        Cari jadwal
      </Tombol>
    </Form>
  );
}
