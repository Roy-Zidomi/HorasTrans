"use client";

import { Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "@/komponen/ui/dialog";
import { Isian } from "@/komponen/ui/isian";
import { GalatForm, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { LabelRingkas, Tombol } from "@/komponen/ui/tombol";
import { aksiSimpanKelas } from "./aksi";

/** Tombol yang membuka dialog tambah kelas, atau ganti nama bila `kelas` diisi. */
export function TombolKelas({ kelas }: { kelas?: { id: number; nama: string } }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [terbuka, setTerbuka] = useState(false);
  const refNama = useRef<HTMLInputElement>(null);
  const { kirim, tunda, galat, pesan, refForm, bersihkan } = useKirim(aksiSimpanKelas, {
    onBerhasil: (d) => {
      setTerbuka(false);
      tampil(d.pesan);
      router.refresh();
    },
  });
  const tutup = () => {
    setTerbuka(false);
    bersihkan();
  };

  // Dialog bawaan memfokuskan tombol tutup. Isiannya hanya satu, jadi fokus langsung ke sana
  // dan nama lama terpilih, siap ditimpa.
  useEffect(() => {
    if (!terbuka) return;
    refNama.current?.focus();
    refNama.current?.select();
  }, [terbuka]);

  return (
    <>
      {kelas ? (
        <Tombol varian="halus" ukuran="baris" ikon={<Pencil size={16} strokeWidth={1.5} aria-hidden />} onClick={() => setTerbuka(true)}>
          <LabelRingkas>Ubah</LabelRingkas>
          <span className="sr-only"> kelas {kelas.nama}</span>
        </Tombol>
      ) : (
        <Tombol ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />} onClick={() => setTerbuka(true)}>
          Tambah kelas
        </Tombol>
      )}
      <Dialog terbuka={terbuka} onTutup={tutup} judul={kelas ? `Ganti nama kelas ${kelas.nama}` : "Kelas bus baru"}>
        <form
          method="post"
          ref={refForm}
          noValidate
          className="flex flex-col gap-5 pb-5"
          onSubmit={(e) => {
            e.preventDefault();
            kirim({ id: kelas?.id, nama: new FormData(e.currentTarget).get("nama") });
          }}
        >
          <GalatForm pesan={galat.nama ? null : pesan} />
          <Isian
            ref={refNama}
            label="Nama kelas"
            name="nama"
            required
            maxLength={40}
            autoComplete="off"
            defaultValue={kelas?.nama}
            petunjuk={kelas ? "Nama baru langsung dipakai di bus dan tarif berkelas ini." : "Misalnya Reguler atau Eksekutif."}
            galat={galat.nama}
          />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Tombol varian="kedua" onClick={tutup}>
              Batal
            </Tombol>
            <Tombol type="submit" tunda={tunda}>
              Simpan
            </Tombol>
          </div>
        </form>
      </Dialog>
    </>
  );
}
