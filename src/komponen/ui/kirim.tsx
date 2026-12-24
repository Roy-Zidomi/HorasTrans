"use client";

import { unstable_rethrow } from "next/navigation";
import { useCallback, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";
import type { GalatKolom } from "@/lib/galat";
import type { GagalAksi, HasilAksi } from "@/lib/hasil";
import { Catatan } from "./status";

/**
 * Mengirim data ke server action dan menampung jawabannya.
 * `galat` berisi pesan per isian; `pesan` berisi pesan umum.
 * Setelah galat tampil, fokus pindah ke isian pertama yang salah.
 */
export function useKirim<M, D>(
  aksi: (masukan: M) => Promise<HasilAksi<D>>,
  opsi: { onBerhasil?: (data: D, pesan?: string) => void; /** Dipanggil setelah server menolak, misalnya untuk memuat ulang data yang sudah berubah. */ onGagal?: (hasil: GagalAksi) => void } = {},
) {
  const [tunda, mulai] = useTransition();
  const [galat, setGalat] = useState<GalatKolom>({});
  const [pesan, setPesan] = useState<string | null>(null);
  const refForm = useRef<HTMLFormElement>(null);
  const perluFokus = useRef(false);
  const onBerhasil = opsi.onBerhasil;
  const onGagal = opsi.onGagal;

  // Fokus dipindahkan di dalam render yang menampilkan galatnya, bukan dengan menunggu satu
  // bingkai: bingkai bisa datang sebelum React selesai merender, dan saat itu belum ada isian
  // yang ditandai salah.
  useLayoutEffect(() => {
    if (!perluFokus.current) return;
    perluFokus.current = false;
    const salah = refForm.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (salah) salah.focus();
    else refForm.current?.querySelector<HTMLElement>('[role="alert"]')?.scrollIntoView({ block: "nearest" });
  }, [galat, pesan]);

  const kirim = useCallback(
    (masukan: M) => {
      mulai(async () => {
        let hasil: HasilAksi<D>;
        try {
          hasil = await aksi(masukan);
        } catch (e) {
          // Aksi yang mengalihkan halaman (redirect) tiba di sini sebagai galat khusus Next.js; teruskan.
          unstable_rethrow(e);
          hasil = { ok: false, kode: "JARINGAN", pesan: "Tidak tersambung ke server. Periksa koneksi lalu coba lagi." };
        }
        if (hasil.ok) {
          setGalat({});
          setPesan(null);
          onBerhasil?.(hasil.data, hasil.pesan);
          return;
        }
        perluFokus.current = true;
        setGalat(hasil.kolom ?? {});
        setPesan(hasil.pesan);
        onGagal?.(hasil);
      });
    },
    [aksi, onBerhasil, onGagal],
  );

  const bersihkan = useCallback(() => {
    setGalat({});
    setPesan(null);
  }, []);

  return { kirim, tunda, galat, pesan, refForm, bersihkan };
}

/** Pesan galat umum di atas form. */
export function GalatForm({ pesan }: { pesan: string | null }) {
  if (!pesan) return null;
  return (
    <Catatan jenis="bahaya" peran="alert">
      {pesan}
    </Catatan>
  );
}

/**
 * Next.js menyimpan halaman yang ditinggalkan beserta isi formnya. Form tambah dan ubah
 * harus mulai bersih setiap kali dibuka, jadi isinya dipasang ulang saat halaman disembunyikan.
 */
export function SegarSaatKembali({ children }: { children: ReactNode }) {
  const [kunci, setKunci] = useState(0);
  useLayoutEffect(() => {
    return () => setKunci((k) => k + 1);
  }, []);
  return <div key={kunci} className="contents">{children}</div>;
}
