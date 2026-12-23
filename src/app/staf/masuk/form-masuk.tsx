"use client";

import { Eye, EyeOff } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Isian } from "@/komponen/ui/isian";
import { GalatForm, useKirim } from "@/komponen/ui/kirim";
import { Catatan } from "@/komponen/ui/status";
import { Tombol } from "@/komponen/ui/tombol";
import { aksiMulaiMasuk } from "./aksi";

export function FormMasuk() {
  const router = useRouter();
  const param = useSearchParams();
  const kembali = param.get("kembali");
  const [lihat, setLihat] = useState(false);
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiMulaiMasuk, {
    onBerhasil: () => router.push(kembali ? `/staf/masuk/verifikasi?kembali=${encodeURIComponent(kembali)}` : "/staf/masuk/verifikasi"),
  });

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        kirim({ email: data.get("email"), sandi: data.get("sandi") });
      }}
    >
      {param.get("habis") && !pesan && <Catatan jenis="waspada">Sesi masuk sudah habis. Ulangi dari email dan kata sandi.</Catatan>}
      <GalatForm pesan={galat.sandi ? null : pesan} />
      <Isian label="Email" name="email" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" required galat={galat.email} />
      <div className="relative">
        <Isian
          label="Kata sandi"
          name="sandi"
          type={lihat ? "text" : "password"}
          autoComplete="current-password"
          required
          galat={galat.sandi}
          className="pr-12"
        />
        <button
          type="button"
          onClick={() => setLihat((v) => !v)}
          aria-pressed={lihat}
          aria-label={lihat ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
          className="absolute right-1 top-7.5 inline-flex size-9 items-center justify-center rounded-kontrol text-tinta-redup transition-colors duration-150 ease-keluar hover:text-tinta md:top-7"
        >
          {lihat ? <EyeOff size={18} strokeWidth={1.75} aria-hidden /> : <Eye size={18} strokeWidth={1.75} aria-hidden />}
        </button>
      </div>
      <Tombol type="submit" tunda={tunda}>
        Lanjut
      </Tombol>
    </form>
  );
}
