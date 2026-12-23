import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { Suspense } from "react";
import { KerangkaForm } from "@/komponen/ui/tata";
import { satu } from "@/lib/daftar";
import { NAMA_PO } from "@/lib/merek";
import { bacaTantangan, type Tahap } from "@/server/auth/masuk";
import { tujuanAman } from "@/lib/tujuan";
import { ambilAktor } from "@/server/sesi";
import { BingkaiMasuk } from "../bingkai";
import { FormDaftarTotp, FormGantiSandi, FormKode, LanjutTanpaKode } from "./form-verifikasi";

export const metadata: Metadata = { title: "Verifikasi dua langkah" };

const JUDUL: Record<Tahap, { judul: string; keterangan: string }> = {
  ganti_sandi: { judul: "Buat kata sandi baru", keterangan: "Kata sandi dari admin hanya untuk masuk pertama. Ganti dengan kata sandi Anda sendiri." },
  daftar_totp: { judul: "Aktifkan verifikasi dua langkah", keterangan: "Akun staf wajib memakai kode dari ponsel selain kata sandi. Penyiapannya sekali saja." },
  totp: { judul: "Masukkan kode verifikasi", keterangan: "Langkah kedua untuk memastikan ini benar Anda." },
  kode_baru: { judul: "Verifikasi dua langkah aktif", keterangan: "Tinggal satu langkah untuk masuk." },
};

async function Langkah({ searchParams }: Pick<PageProps<"/staf/masuk/verifikasi">, "searchParams">) {
  const token = (await cookies()).get("ht_tantangan")?.value;
  const keadaan = await bacaTantangan(token, NAMA_PO);
  if (!keadaan) {
    // Setelah sesi dibuat, halaman ini dirender ulang dan tantangannya sudah terpakai: teruskan ke tujuan.
    if (await ambilAktor()) redirect(tujuanAman(satu((await searchParams).kembali)));
    redirect("/staf/masuk?habis=1");
  }

  const { judul, keterangan } = JUDUL[keadaan.tahap];
  const qr = keadaan.totp
    ? `data:image/svg+xml;utf8,${encodeURIComponent(await QRCode.toString(keadaan.totp.uri, { type: "svg", margin: 0, errorCorrectionLevel: "M" }))}`
    : null;

  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="text-sm text-tinta-kedua">{keadaan.email}</p>
        <h1 className="text-judul font-medium">{judul}</h1>
        <p className="text-tinta-kedua">{keterangan}</p>
      </div>
      {keadaan.tahap === "ganti_sandi" && <FormGantiSandi />}
      {keadaan.tahap === "daftar_totp" && qr && keadaan.totp && <FormDaftarTotp qr={qr} rahasia={keadaan.totp.rahasiaTerbaca} />}
      {keadaan.tahap === "totp" && <FormKode />}
      {keadaan.tahap === "kode_baru" && <LanjutTanpaKode />}
    </>
  );
}

export default function HalamanVerifikasi({ searchParams }: PageProps<"/staf/masuk/verifikasi">) {
  return (
    <BingkaiMasuk>
      <Suspense fallback={<KerangkaForm isian={1} />}>
        <Langkah searchParams={searchParams} />
      </Suspense>
    </BingkaiMasuk>
  );
}
