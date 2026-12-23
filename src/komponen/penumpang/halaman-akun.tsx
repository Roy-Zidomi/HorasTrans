import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAkun } from "@/komponen/penumpang/form-akun";
import { tujuanPenumpang } from "@/lib/tujuan";
import { googleAktif, SANDI_PENUMPANG_MIN } from "@/server/auth/penumpang";
import { akunPenumpang } from "@/server/layanan/akses";
import { ambilPemesan } from "@/server/pemesan";

type Param = string | string[] | undefined;
const satu = (nilai: Param): string | null => (Array.isArray(nilai) ? nilai[0] : nilai) ?? null;

/** Pesan untuk kegagalan masuk dengan Google; kodenya datang dari src/auth.ts atau dari Auth.js sendiri. */
function pesanGalat(kode: string | null): string | null {
  if (!kode) return null;
  if (kode === "email_belum_verifikasi") return "Email akun Google itu belum terverifikasi. Verifikasi dulu di Google, atau masuk dengan email dan kata sandi.";
  if (kode === "akun_staf") return "Email itu terdaftar sebagai akun staf. Staf masuk lewat halaman masuk staf.";
  if (kode === "akun_nonaktif") return "Akun ini dinonaktifkan. Hubungi kami untuk mengaktifkannya lagi.";
  return "Belum berhasil masuk dengan Google. Coba sekali lagi, atau masuk dengan email dan kata sandi.";
}

/** Isi halaman /masuk dan /daftar. Penumpang yang sudah masuk langsung diteruskan ke tujuannya. */
export async function HalamanAkun({ mode, searchParams }: { mode: "masuk" | "daftar"; searchParams: Promise<Record<string, Param>> }) {
  const sp = await searchParams;
  const kembali = satu(sp.kembali);
  const tujuan = tujuanPenumpang(kembali);
  if (akunPenumpang(await ambilPemesan())) redirect(tujuan);

  const sedangMemesan = tujuan.startsWith("/pesan/");
  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-judul font-medium text-tinta">{mode === "daftar" ? "Buat akun" : "Masuk"}</h1>
        <p className="text-tinta-kedua">
          {sedangMemesan
            ? "Pilihan kursi Anda tetap tersimpan. Setelah ini Anda kembali ke pesanan."
            : mode === "daftar"
              ? "Dengan akun, data pemesan terisi otomatis dan semua pesanan terkumpul di satu tempat."
              : "Lihat pesanan Anda dan pesan tanpa mengisi ulang data."}
        </p>
      </header>
      <FormAkun mode={mode} kembali={tujuan === "/" ? null : tujuan} google={googleAktif()} sandiMin={SANDI_PENUMPANG_MIN} galatAwal={pesanGalat(satu(sp.galat) ?? satu(sp.error))} />
      {sedangMemesan && (
        <p className="border-t border-garis pt-5 text-sm text-tinta-kedua">
          Tidak ingin membuat akun?{" "}
          <Link href={tujuan} className="font-medium text-tinta underline underline-offset-4">
            Lanjut sebagai tamu
          </Link>
        </p>
      )}
    </div>
  );
}
