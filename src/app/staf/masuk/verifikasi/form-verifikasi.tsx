"use client";

import { Check, Copy } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Isian } from "@/komponen/ui/isian";
import { GalatForm, useKirim } from "@/komponen/ui/kirim";
import { Catatan } from "@/komponen/ui/status";
import { Tombol } from "@/komponen/ui/tombol";
import { aksiBatalMasuk, aksiDaftarTotp, aksiGantiSandiAwal, aksiSelesaikanMasuk, aksiVerifikasi } from "../aksi";

/** Setelah sesi dibuat, halaman dimuat penuh supaya tidak ada sisa keadaan dari akun sebelumnya. */
function pindah(tujuan: string) {
  window.location.assign(tujuan);
}

function useKembali(): string | undefined {
  return useSearchParams().get("kembali") ?? undefined;
}

function TautanUlang() {
  return (
    <Link
      href="/staf/masuk"
      onClick={() => void aksiBatalMasuk()}
      className="self-start text-sm text-tinta-kedua underline underline-offset-4 transition-colors duration-150 ease-keluar hover:text-tinta"
    >
      Masuk dengan akun lain
    </Link>
  );
}

const PROPS_KODE = {
  inputMode: "numeric",
  autoComplete: "one-time-code",
  autoCapitalize: "characters",
  spellCheck: false,
  className: "font-mono text-lg tracking-[0.2em] md:text-lg",
} as const;

export function FormGantiSandi() {
  const router = useRouter();
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiGantiSandiAwal, { onBerhasil: () => router.refresh() });
  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        kirim({ sandiBaru: d.get("sandiBaru"), ulangi: d.get("ulangi") });
      }}
    >
      <GalatForm pesan={pesan} />
      <Isian
        label="Kata sandi baru"
        name="sandiBaru"
        type="password"
        autoComplete="new-password"
        required
        petunjuk="Minimal 10 karakter. Kalimat pendek lebih mudah diingat daripada campuran simbol."
        galat={galat.sandiBaru}
      />
      <Isian label="Ulangi kata sandi baru" name="ulangi" type="password" autoComplete="new-password" required galat={galat.ulangi} />
      <Tombol type="submit" tunda={tunda}>
        Simpan dan lanjut
      </Tombol>
      <TautanUlang />
    </form>
  );
}

export function FormDaftarTotp({ qr, rahasia }: { qr: string; rahasia: string }) {
  const kembali = useKembali();
  const [kode, setKode] = useState<string[] | null>(null);
  const [tersalin, setTersalin] = useState(false);
  const [galatLanjut, setGalatLanjut] = useState<string | null>(null);
  const [melanjutkan, mulai] = useTransition();
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiDaftarTotp, { onBerhasil: (d) => setKode(d.kodePemulihan) });

  if (kode) {
    return (
      <div className="flex flex-col gap-5">
        <Catatan jenis="baik" judul="Verifikasi dua langkah aktif" />
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-medium">Simpan kode pemulihan</h2>
          <p className="text-sm text-tinta-kedua">
            Pakai salah satu kode ini bila ponsel hilang atau rusak. Tiap kode berlaku sekali, dan daftar ini tidak ditampilkan lagi.
          </p>
        </div>
        <ul data-uji="kode-pemulihan" className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-kartu border border-garis bg-permukaan p-4 font-mono text-sm">
          {kode.map((k) => (
            <li key={k}>{k}</li>
          ))}
        </ul>
        {galatLanjut && (
          <Catatan jenis="bahaya" peran="alert">
            {galatLanjut}
          </Catatan>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Tombol
            varian="kedua"
            ikon={tersalin ? <Check size={16} strokeWidth={1.75} aria-hidden /> : <Copy size={16} strokeWidth={1.75} aria-hidden />}
            onClick={async () => {
              await navigator.clipboard.writeText(kode.join("\n"));
              setTersalin(true);
            }}
          >
            {tersalin ? "Tersalin" : "Salin semua"}
          </Tombol>
          <Tombol
            tunda={melanjutkan}
            onClick={() =>
              mulai(async () => {
                const hasil = await aksiSelesaikanMasuk({ kembali });
                if (hasil.ok) pindah(hasil.data.tujuan);
                else setGalatLanjut(hasil.pesan);
              })
            }
          >
            Sudah saya simpan, lanjut
          </Tombol>
        </div>
      </div>
    );
  }

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        kirim({ kode: new FormData(e.currentTarget).get("kode") });
      }}
    >
      <GalatForm pesan={galat.kode ? null : pesan} />
      <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm text-tinta-kedua marker:text-tinta-redup">
        <li>Buka aplikasi autentikator di ponsel, misalnya Google Authenticator, Microsoft Authenticator, atau Authy</li>
        <li>
          Pindai kode QR ini
          {/* eslint-disable-next-line @next/next/no-img-element -- gambar dibuat di server sebagai data URL */}
          <img src={qr} alt="Kode QR untuk aplikasi autentikator" width={168} height={168} className="mt-3 rounded-kontrol border border-garis bg-white p-2" />
          <span className="mt-3 block">
            Tidak bisa memindai? Ketik kunci ini di aplikasi:
            <span data-uji="rahasia-totp" className="mt-1 block font-mono text-sm break-all text-tinta select-all">{rahasia}</span>
          </span>
        </li>
        <li>Masukkan 6 angka yang muncul di aplikasi</li>
      </ol>
      <Isian label="Kode dari aplikasi" name="kode" required maxLength={7} placeholder="000000" galat={galat.kode} {...PROPS_KODE} />
      <Tombol type="submit" tunda={tunda}>
        Aktifkan
      </Tombol>
      <TautanUlang />
    </form>
  );
}

export function FormKode() {
  const kembali = useKembali();
  const [pakaiPemulihan, setPakaiPemulihan] = useState(false);
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiVerifikasi, { onBerhasil: (d) => pindah(d.tujuan) });
  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        kirim({ kode: new FormData(e.currentTarget).get("kode"), kembali });
      }}
    >
      <GalatForm pesan={galat.kode ? null : pesan} />
      {pakaiPemulihan ? (
        <Isian
          key="pemulihan"
          label="Kode pemulihan"
          name="kode"
          required
          autoFocus
          maxLength={14}
          placeholder="XXXXX-XXXXX"
          petunjuk="Salah satu kode yang Anda simpan saat mengaktifkan verifikasi dua langkah."
          galat={galat.kode}
          {...PROPS_KODE}
          inputMode="text"
          autoComplete="off"
        />
      ) : (
        <Isian
          key="totp"
          label="Kode verifikasi"
          name="kode"
          required
          autoFocus
          maxLength={7}
          placeholder="000000"
          petunjuk="6 angka dari aplikasi autentikator di ponsel Anda."
          galat={galat.kode}
          {...PROPS_KODE}
        />
      )}
      <Tombol type="submit" tunda={tunda}>
        Masuk
      </Tombol>
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => setPakaiPemulihan((v) => !v)}
          className="self-start text-sm text-tinta-kedua underline underline-offset-4 transition-colors duration-150 ease-keluar hover:text-tinta"
        >
          {pakaiPemulihan ? "Pakai kode dari aplikasi" : "Ponsel tidak ada? Pakai kode pemulihan"}
        </button>
        <TautanUlang />
      </div>
    </form>
  );
}

/** Halaman dimuat ulang setelah kode pemulihan dibuat: kodenya tidak bisa ditampilkan lagi. */
export function LanjutTanpaKode() {
  const kembali = useKembali();
  const [galat, setGalat] = useState<string | null>(null);
  const [tunda, mulai] = useTransition();
  return (
    <div className="flex flex-col gap-5">
      <Catatan jenis="waspada" judul="Kode pemulihan tidak bisa ditampilkan lagi">
        Verifikasi dua langkah sudah aktif. Bila kode pemulihan belum sempat dicatat, minta admin mengatur ulang verifikasi dua langkah akun ini.
      </Catatan>
      {galat && (
        <Catatan jenis="bahaya" peran="alert">
          {galat}
        </Catatan>
      )}
      <Tombol
        tunda={tunda}
        onClick={() =>
          mulai(async () => {
            const hasil = await aksiSelesaikanMasuk({ kembali });
            if (hasil.ok) pindah(hasil.data.tujuan);
            else setGalat(hasil.pesan);
          })
        }
      >
        Lanjut masuk
      </Tombol>
      <TautanUlang />
    </div>
  );
}
