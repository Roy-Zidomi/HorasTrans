"use client";

import Link from "next/link";
import { useState } from "react";
import { aksiDaftarPenumpang, aksiMasukGoogle, aksiMasukPenumpang } from "@/app/(penumpang)/masuk/aksi";
import { Isian } from "@/komponen/ui/isian";
import { GalatForm, useKirim } from "@/komponen/ui/kirim";
import { Catatan } from "@/komponen/ui/status";
import { Tombol } from "@/komponen/ui/tombol";
import { alamatMasuk } from "@/lib/alur";

/** Setelah sesi dibuat, halaman dimuat penuh supaya kepala halaman dan data akun ikut berganti. */
function pindah({ tujuan }: { tujuan: string }) {
  window.location.assign(tujuan);
}

/**
 * P-04: masuk atau daftar akun penumpang. Tujuan kembali (`kembali`) memuat pilihan kursi di
 * alamatnya, jadi setelah masuk penumpang melanjutkan pesanan yang sama.
 */
export function FormAkun({ mode, kembali, google, sandiMin, galatAwal }: { mode: "masuk" | "daftar"; kembali: string | null; google: boolean; sandiMin: number; galatAwal?: string | null }) {
  const daftar = mode === "daftar";
  const [isi, setIsi] = useState({ nama: "", email: "", telepon: "", sandi: "" });
  const { kirim, tunda, galat, pesan, refForm } = useKirim(daftar ? aksiDaftarPenumpang : aksiMasukPenumpang, { onBerhasil: pindah });
  const ubah = (kolom: keyof typeof isi) => (e: React.ChangeEvent<HTMLInputElement>) => setIsi((lama) => ({ ...lama, [kolom]: e.target.value }));
  const adaGalatIsian = Object.keys(galat).length > 0;

  return (
    <div className="flex flex-col gap-6">
      {galatAwal && !pesan && !adaGalatIsian && (
        <Catatan jenis="bahaya" peran="alert">
          {galatAwal}
        </Catatan>
      )}
      <form
        method="post"
        ref={refForm}
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          kirim(daftar ? { ...isi, kembali } : { email: isi.email, sandi: isi.sandi, kembali });
        }}
      >
        <GalatForm pesan={adaGalatIsian ? null : pesan} />
        {daftar && <Isian label="Nama lengkap" name="nama" autoComplete="name" required maxLength={80} value={isi.nama} onChange={ubah("nama")} galat={galat.nama} />}
        <Isian label="Email" name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" required maxLength={254} value={isi.email} onChange={ubah("email")} galat={galat.email} />
        {daftar && (
          <Isian
            label="Nomor telepon (WhatsApp)"
            name="telepon"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            maxLength={20}
            placeholder="0812 3456 7890"
            petunjuk="E-tiket dikirim ke email dan nomor ini"
            value={isi.telepon}
            onChange={ubah("telepon")}
            galat={galat.telepon}
          />
        )}
        <Isian
          label="Kata sandi"
          name="sandi"
          type="password"
          autoComplete={daftar ? "new-password" : "current-password"}
          required
          maxLength={200}
          petunjuk={daftar ? `Minimal ${sandiMin} karakter` : undefined}
          value={isi.sandi}
          onChange={ubah("sandi")}
          galat={galat.sandi}
        />
        <Tombol type="submit" tunda={tunda}>
          {daftar ? "Buat akun" : "Masuk"}
        </Tombol>
      </form>

      {google && (
        <>
          <div className="flex items-center gap-3 text-sm text-tinta-redup" aria-hidden>
            <span className="h-px flex-1 bg-garis" />
            atau
            <span className="h-px flex-1 bg-garis" />
          </div>
          <form action={aksiMasukGoogle.bind(null, kembali)} className="flex flex-col">
            <Tombol type="submit" varian="kedua">
              Lanjut dengan Google
            </Tombol>
          </form>
        </>
      )}

      <p className="text-sm text-tinta-kedua">
        {daftar ? "Sudah punya akun?" : "Belum punya akun?"}{" "}
        <Link href={alamatMasuk(kembali ?? "/", daftar ? "masuk" : "daftar")} className="font-medium text-tinta underline underline-offset-4">
          {daftar ? "Masuk" : "Daftar"}
        </Link>
      </p>
    </div>
  );
}
