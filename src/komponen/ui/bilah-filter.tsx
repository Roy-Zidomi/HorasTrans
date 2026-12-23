"use client";

import { LoaderCircle, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Isian, Pilihan } from "./isian";

export type OpsiSaringan = { nilai: string; label: string };
export type Saringan =
  | { jenis: "pilihan"; nama: string; label: string; opsi: OpsiSaringan[] }
  | { jenis: "tanggal"; nama: string; label: string };

/**
 * Pencarian dan saringan daftar. Keadaannya disimpan di alamat halaman,
 * jadi bisa dibagikan, dimuat ulang, dan tombol kembali peramban tetap bekerja.
 */
export function BilahFilter({ labelCari, saringan = [] }: { labelCari?: string; saringan?: Saringan[] }) {
  const router = useRouter();
  const jalur = usePathname();
  const param = useSearchParams();
  const [tunda, mulai] = useTransition();
  const qDiUrl = param.get("q") ?? "";
  const [teks, setTeks] = useState(qDiUrl);
  /** Nilai q terakhir yang terlihat di alamat, dan yang terakhir dikirim dari isian ini. */
  const [urlTerakhir, setUrlTerakhir] = useState(qDiUrl);
  const [dikirim, setDikirim] = useState(qDiUrl);
  const jeda = useRef<number | undefined>(undefined);

  // Alamat berubah dari luar (tombol kembali, tautan): isian mengikuti. Perubahan yang berasal
  // dari ketikan sendiri diabaikan, supaya huruf yang diketik sesudahnya tidak tertimpa.
  if (qDiUrl !== urlTerakhir) {
    setUrlTerakhir(qDiUrl);
    if (qDiUrl !== dikirim) {
      setTeks(qDiUrl);
      setDikirim(qDiUrl);
    }
  }

  function terapkan(nama: string, nilai: string) {
    const baru = new URLSearchParams(param.toString());
    if (nilai) baru.set(nama, nilai);
    else baru.delete(nama);
    baru.delete("hal");
    const kueri = baru.toString();
    mulai(() => router.replace(kueri ? `${jalur}?${kueri}` : jalur, { scroll: false }));
  }

  useEffect(() => () => window.clearTimeout(jeda.current), []);

  return (
    <div role="search" className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end">
      {labelCari && (
        <Isian
          label={labelCari}
          labelTersembunyi
          type="search"
          placeholder={labelCari}
          value={teks}
          kelasBungkus="md:w-72"
          awalan={<Search size={16} strokeWidth={1.75} aria-hidden />}
          onChange={(e) => {
            const nilai = e.target.value;
            setTeks(nilai);
            window.clearTimeout(jeda.current);
            jeda.current = window.setTimeout(() => {
              setDikirim(nilai.trim());
              terapkan("q", nilai.trim());
            }, 300);
          }}
        />
      )}
      {saringan.map((s) =>
        s.jenis === "pilihan" ? (
          <Pilihan
            key={s.nama}
            label={s.label}
            labelTersembunyi
            value={param.get(s.nama) ?? ""}
            kelasBungkus="md:w-52"
            onChange={(e) => terapkan(s.nama, e.target.value)}
          >
            {s.opsi.map((o) => (
              <option key={o.nilai} value={o.nilai}>
                {o.label}
              </option>
            ))}
          </Pilihan>
        ) : (
          <Isian
            key={s.nama}
            label={s.label}
            type="date"
            value={param.get(s.nama) ?? ""}
            kelasBungkus="md:w-44"
            onChange={(e) => terapkan(s.nama, e.target.value)}
          />
        ),
      )}
      <span aria-live="polite" className={tunda ? "flex h-6 items-center text-sm text-tinta-kedua md:h-10" : "sr-only"}>
        {tunda && (
          <>
            <LoaderCircle size={16} strokeWidth={1.75} className="mr-2 animate-putar" aria-hidden />
            Memperbarui daftar
          </>
        )}
      </span>
    </div>
  );
}

/** Tampilan pengganti selama bilah saringan dimuat. */
export function KerangkaFilter() {
  return <div aria-hidden className="h-11 w-full rounded-kontrol bg-timbul md:h-10 md:w-72" />;
}
