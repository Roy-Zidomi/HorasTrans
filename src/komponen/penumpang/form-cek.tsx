"use client";

import { useState } from "react";
import { aksiBukaPesanan } from "@/app/(penumpang)/aksi";
import { Isian } from "@/komponen/ui/isian";
import { GalatForm, useKirim } from "@/komponen/ui/kirim";
import { Tombol } from "@/komponen/ui/tombol";

/**
 * P-08 dan Aturan 9: tamu membuka pesanan dengan kode booking ditambah email atau nomor telepon
 * yang dipakai saat memesan. Bila cocok, server mengalihkan ke halaman pesanannya.
 */
export function FormCek({ kodeAwal = "" }: { kodeAwal?: string }) {
  const [kode, setKode] = useState(kodeAwal);
  const [kontak, setKontak] = useState("");
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiBukaPesanan);
  const adaGalatIsian = Object.keys(galat).length > 0;

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        kirim({ kode, kontak });
      }}
    >
      {/* Pesan yang sama sudah tampil di isiannya; jangan diulang di atas form. */}
      <GalatForm pesan={adaGalatIsian ? null : pesan} />
      <Isian
        label="Kode booking"
        name="kode"
        required
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        maxLength={12}
        petunjuk="7 huruf dan angka, tertulis di email atau pesan tiket Anda"
        value={kode}
        onChange={(e) => setKode(e.target.value.toUpperCase())}
        galat={galat.kode}
        className="font-mono"
      />
      <Isian
        label="Email atau nomor telepon pemesan"
        name="kontak"
        required
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={254}
        petunjuk="Yang diisi saat memesan"
        value={kontak}
        onChange={(e) => setKontak(e.target.value)}
        galat={galat.kontak}
      />
      <Tombol type="submit" tunda={tunda} className="sm:self-start">
        Buka pesanan
      </Tombol>
    </form>
  );
}
