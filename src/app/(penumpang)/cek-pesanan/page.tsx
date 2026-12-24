import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FormCek } from "@/komponen/penumpang/form-cek";
import { Catatan } from "@/komponen/ui/status";
import { KerangkaForm } from "@/komponen/ui/tata";
import { alamatMasuk } from "@/lib/alur";
import { normalKode } from "@/lib/pesanan";
import { akunPenumpang } from "@/server/layanan/akses";
import { ambilPemesan } from "@/server/pemesan";

export const metadata: Metadata = { title: "Cek pesanan" };

async function Isi({ searchParams }: PageProps<"/cek-pesanan">) {
  const sp = await searchParams;
  const kode = normalKode(Array.isArray(sp.kode) ? sp.kode[0] : sp.kode) ?? "";
  const sudahMasuk = akunPenumpang(await ambilPemesan()) !== null;
  return (
    <>
      {sp.tautan === "tidak-berlaku" && (
        <Catatan jenis="waspada" judul="Tautan tiket itu tidak berlaku">
          Tautannya rusak, sudah habis masa berlakunya, atau sudah dimatikan pemesannya. Buka pesanan dengan kode booking di bawah ini.
        </Catatan>
      )}
      <FormCek kodeAwal={kode} />
      <p className="border-t border-garis pt-5 text-sm text-tinta-kedua">
        {sudahMasuk ? (
          <>
            Pesanan yang dibuat dengan akun Anda ada di{" "}
            <Link href="/pesanan-saya" className="font-medium text-tinta underline underline-offset-4">
              Pesanan saya
            </Link>
          </>
        ) : (
          <>
            Memesan dengan akun?{" "}
            <Link href={alamatMasuk("/pesanan-saya")} className="font-medium text-tinta underline underline-offset-4">
              Masuk
            </Link>{" "}
            untuk melihat semua pesanan Anda
          </>
        )}
      </p>
    </>
  );
}

export default function HalamanCek(props: PageProps<"/cek-pesanan">) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-judul font-medium text-tinta">Cek pesanan</h1>
        <p className="text-tinta-kedua">Buka pesanan untuk melihat status pembayaran, mengunduh e-tiket, mengirim ulang tiket, atau membatalkan.</p>
      </header>
      <Suspense fallback={<KerangkaForm isian={2} />}>
        <Isi {...props} />
      </Suspense>
    </div>
  );
}
