"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import type { HasilAksi } from "@/lib/hasil";
import type { RencanaHapus } from "@/lib/rencana";
import { Dialog } from "./dialog";
import { usePemberitahuan } from "./pemberitahuan";
import { Catatan } from "./status";
import { Memuat } from "./tata";
import { LabelRingkas, Tombol, type UkuranTombol, type VarianTombol } from "./tombol";

/**
 * Tombol hapus dengan konfirmasi. Sebelum bertanya, server ditanya dulu apa yang akan
 * terjadi: dihapus permanen, hanya dinonaktifkan, atau ditolak, beserta alasannya.
 * Admin jadi tahu akibatnya sebelum menyetujui.
 */
export function TombolHapus({
  label = "Hapus",
  nama,
  periksa,
  jalankan,
  keSetelah,
  varian = "bahaya-halus",
  ukuran = "baris",
  ikon,
}: {
  label?: string;
  /** Nama data di baris ini, dibacakan pembaca layar supaya tiap tombol berbeda. */
  nama?: string;
  periksa: () => Promise<HasilAksi<RencanaHapus>>;
  jalankan: () => Promise<HasilAksi<{ pesan: string }>>;
  /** Alamat tujuan setelah berhasil (misalnya kembali ke daftar). */
  keSetelah?: string;
  varian?: VarianTombol;
  ukuran?: UkuranTombol;
  ikon?: ReactNode;
}) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [terbuka, setTerbuka] = useState(false);
  const [rencana, setRencana] = useState<RencanaHapus | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [memeriksa, mulaiPeriksa] = useTransition();
  const [menjalankan, mulaiJalan] = useTransition();

  function buka() {
    setTerbuka(true);
    setRencana(null);
    setGalat(null);
    mulaiPeriksa(async () => {
      const hasil = await periksa().catch(() => null);
      if (!hasil) setGalat("Tidak tersambung ke server. Coba lagi.");
      else if (hasil.ok) setRencana(hasil.data);
      else setGalat(hasil.pesan);
    });
  }

  function setuju() {
    mulaiJalan(async () => {
      const hasil = await jalankan().catch(() => null);
      if (!hasil) return setGalat("Tidak tersambung ke server. Coba lagi.");
      if (!hasil.ok) return setGalat(hasil.pesan);
      setTerbuka(false);
      tampil(hasil.data.pesan);
      if (keSetelah) router.push(keSetelah);
      else router.refresh();
    });
  }

  const bisaLanjut = rencana && rencana.cara !== "tolak";

  return (
    <>
      <Tombol varian={varian} ukuran={ukuran} ikon={ikon} onClick={buka}>
        {ukuran === "baris" && ikon ? <LabelRingkas>{label}</LabelRingkas> : label}
        {nama && <span className="sr-only"> {nama}</span>}
      </Tombol>
      <Dialog
        terbuka={terbuka}
        onTutup={() => setTerbuka(false)}
        judul={rencana?.judul ?? "Memeriksa pemakaian data"}
        kaki={
          <>
            <Tombol varian="kedua" onClick={() => setTerbuka(false)}>
              {bisaLanjut ? "Batal" : "Tutup"}
            </Tombol>
            {bisaLanjut && (
              <Tombol varian={rencana.cara === "hapus" ? "bahaya" : "utama"} tunda={menjalankan} onClick={setuju}>
                {rencana.cara === "hapus" ? "Hapus permanen" : "Nonaktifkan"}
              </Tombol>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {memeriksa && <Memuat label="Memeriksa pemakaian data" />}
          {rencana && <p className="text-sm text-tinta-kedua">{rencana.penjelasan}</p>}
          {rencana?.dampak && <Catatan jenis="waspada">{rencana.dampak}</Catatan>}
          {galat && (
            <Catatan jenis="bahaya" peran="alert">
              {galat}
            </Catatan>
          )}
        </div>
      </Dialog>
    </>
  );
}

/** Tombol aksi sekali tekan (aktifkan lagi, dsb.) yang memuat ulang data setelah berhasil. */
export function TombolAksi({
  label,
  nama,
  jalankan,
  varian = "halus",
  ukuran = "baris",
  ikon,
}: {
  label: string;
  nama?: string;
  jalankan: () => Promise<HasilAksi<{ pesan: string }>>;
  varian?: VarianTombol;
  ukuran?: UkuranTombol;
  ikon?: ReactNode;
}) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [tunda, mulai] = useTransition();
  return (
    <Tombol
      varian={varian}
      ukuran={ukuran}
      ikon={ikon}
      tunda={tunda}
      onClick={() =>
        mulai(async () => {
          const hasil = await jalankan().catch(() => null);
          if (!hasil) return tampil("Tidak tersambung ke server. Coba lagi.", "gagal");
          if (!hasil.ok) return tampil(hasil.pesan, "gagal");
          tampil(hasil.data.pesan);
          router.refresh();
        })
      }
    >
      {ukuran === "baris" && ikon ? <LabelRingkas>{label}</LabelRingkas> : label}
      {nama && <span className="sr-only"> {nama}</span>}
    </Tombol>
  );
}
