"use client";

import { ArrowLeft, Mail, MessageCircle } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { aksiBuatPesanan } from "@/app/(penumpang)/aksi";
import { Isian, KotakCentang } from "@/komponen/ui/isian";
import { Catatan } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { TautanTombol, Tombol } from "@/komponen/ui/tombol";
import { alamatKursi } from "@/lib/alur";
import type { GalatKolom } from "@/lib/galat";
import type { HasilAksi } from "@/lib/hasil";
import { normalTelepon, tulisTelepon } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";

type Profil = { nama: string; email: string; telepon: string | null };
type Draf = { nama: string; email: string; telepon: string; penumpang: Record<string, string>; sama: boolean };

export type PropsFormPesan = {
  perjalananId: number;
  naik: number;
  turun: number;
  kursi: string[];
  titikNaikId: number;
  titikTurunId: number;
  titikNaik: string;
  titikTurun: string;
  harga: number;
  menitKunci: number;
  /** Data profil bila penumpang sudah masuk; null untuk tamu. */
  profil: Profil | null;
  alamatMasuk: string;
  alamatDaftar: string;
};

const DRAF_KOSONG: Draf = { nama: "", email: "", telepon: "", penumpang: {}, sama: false };
const tanpaLangganan = () => () => {};

function bacaDraf(kunci: string): Draf {
  try {
    const o: unknown = JSON.parse(sessionStorage.getItem(kunci) ?? "null");
    if (!o || typeof o !== "object") return DRAF_KOSONG;
    const d = o as Partial<Draf>;
    const penumpang = d.penumpang && typeof d.penumpang === "object" ? Object.fromEntries(Object.entries(d.penumpang).filter(([, v]) => typeof v === "string")) : {};
    return { nama: String(d.nama ?? ""), email: String(d.email ?? ""), telepon: String(d.telepon ?? ""), penumpang, sama: d.sama === true };
  } catch {
    return DRAF_KOSONG;
  }
}

/** Pemeriksaan ringan sebelum langkah periksa. Server tetap memvalidasi semuanya saat pesanan dibuat. */
function periksa(d: Draf, kursi: string[], profil: Profil | null, namaPenumpang: (k: string) => string): GalatKolom {
  const g: GalatKolom = {};
  if (!profil) {
    if (d.nama.trim().length < 2) g["kontak.nama"] = ["Nama pemesan minimal 2 huruf."];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) g["kontak.email"] = ["Format email belum benar, misalnya nama@contoh.com."];
  }
  if ((!profil || !profil.telepon) && !normalTelepon(d.telepon)) g["kontak.telepon"] = ["Nomor telepon belum benar, misalnya 0812 3456 7890."];
  kursi.forEach((k, i) => {
    if (namaPenumpang(k).trim().length < 2) g[`penumpang.${i}.nama`] = ["Nama penumpang minimal 2 huruf."];
  });
  return g;
}

function Baris({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="shrink-0 text-sm text-tinta-kedua">{label}</dt>
      <dd className="min-w-0 text-right text-tinta">{children}</dd>
    </div>
  );
}

function Form(p: PropsFormPesan & { kunciDraf: string }) {
  const router = useRouter();
  const [draf, setDraf] = useState<Draf>(() => bacaDraf(p.kunciDraf));
  const [langkah, setLangkah] = useState<"isi" | "periksa">("isi");
  const [galat, setGalat] = useState<GalatKolom>({});
  const [gagal, setGagal] = useState<{ kode: string; pesan: string; kursi: string[] } | null>(null);
  const [kunciIdempoten, setKunciIdempoten] = useState("");
  const [tunda, mulai] = useTransition();
  const refJudul = useRef<HTMLHeadingElement>(null);
  const refForm = useRef<HTMLFormElement>(null);
  const pertama = useRef(true);
  const perluFokusSalah = useRef(false);

  // Saat berpindah langkah, fokus pindah ke judulnya supaya pembaca layar dan papan ketik ikut.
  useLayoutEffect(() => {
    if (pertama.current) {
      pertama.current = false;
      return;
    }
    refJudul.current?.focus();
  }, [langkah]);

  // Setelah galat tampil, fokus pindah ke isian pertama yang salah. Dijalankan di dalam render
  // yang menampilkan galatnya (bukan dengan menunggu satu bingkai, yang bisa datang lebih dulu),
  // dan sesudah efek judul di atas supaya isian yang salah yang akhirnya memegang fokus.
  useLayoutEffect(() => {
    if (!perluFokusSalah.current) return;
    perluFokusSalah.current = false;
    refForm.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [galat, langkah]);

  const total = p.harga * p.kursi.length;
  const namaPemesan = p.profil?.nama ?? draf.nama;
  const email = p.profil?.email ?? draf.email.trim().toLowerCase();
  const telepon = p.profil?.telepon ?? normalTelepon(draf.telepon) ?? draf.telepon;
  const namaPenumpang = (k: string) => (draf.sama && k === p.kursi[0] ? namaPemesan : (draf.penumpang[k] ?? ""));

  function ubah(baru: Partial<Draf>) {
    const lengkap = { ...draf, ...baru };
    setDraf(lengkap);
    // Draf disimpan di tab ini saja, supaya ketikan tidak hilang saat penumpang masuk akun atau memuat ulang.
    try {
      sessionStorage.setItem(p.kunciDraf, JSON.stringify(lengkap));
    } catch {
      // Penyimpanan penuh atau dimatikan: form tetap jalan tanpa draf.
    }
  }

  function fokusSalah() {
    perluFokusSalah.current = true;
  }

  function keLangkahPeriksa() {
    const g = periksa(draf, p.kursi, p.profil, namaPenumpang);
    setGalat(g);
    setGagal(null);
    if (Object.keys(g).length > 0) return fokusSalah();
    // Kunci baru tiap kali ringkasan dibuka: tombol yang tertekan dua kali tetap menghasilkan satu pesanan.
    setKunciIdempoten(crypto.randomUUID());
    setLangkah("periksa");
  }

  function kirim() {
    mulai(async () => {
      let hasil: HasilAksi<never>;
      try {
        // Bila berhasil, server mengalihkan ke halaman pesanan dan aksi ini tidak pernah "kembali".
        hasil = await aksiBuatPesanan({
          perjalananId: p.perjalananId,
          urutanNaik: p.naik,
          urutanTurun: p.turun,
          titikNaikId: p.titikNaikId,
          titikTurunId: p.titikTurunId,
          penumpang: p.kursi.map((k) => ({ kursi: k, nama: namaPenumpang(k) })),
          kontak: p.profil ? { telepon: draf.telepon } : { nama: draf.nama, email: draf.email, telepon: draf.telepon },
          totalDilihat: total,
          kunciIdempoten,
        });
      } catch (e) {
        try {
          // Pengalihan dari server tiba sebagai galat khusus Next.js; teruskan supaya navigasinya selesai.
          unstable_rethrow(e);
        } catch (alih) {
          // Pesanan sudah dibuat: draf di tab ini tidak diperlukan lagi.
          try {
            sessionStorage.removeItem(p.kunciDraf);
          } catch {
            // Penyimpanan dimatikan: tidak ada yang perlu dihapus.
          }
          throw alih;
        }
        hasil = { ok: false, kode: "JARINGAN", pesan: "Tidak tersambung ke server. Periksa koneksi lalu coba lagi." };
      }
      if (hasil.ok) return;
      setGagal({ kode: hasil.kode, pesan: hasil.pesan, kursi: hasil.kode === "KURSI_DIAMBIL" ? (hasil.kolom?.kursi ?? []) : [] });
      if (hasil.kode === "VALIDASI") {
        setGalat(hasil.kolom ?? {});
        setLangkah("isi");
        fokusSalah();
      }
      // Harga atau ketersediaan berubah: ambil lagi data halaman ini dari server. Untuk kursi yang
      // diambil orang lain, halaman lalu menyebut kursi mana yang hilang dan menawarkan pilih ulang.
      if (hasil.kode === "HARGA_BERUBAH" || hasil.kode === "KURSI_DIAMBIL") router.refresh();
    });
  }

  const sisaKursi = gagal ? p.kursi.filter((k) => !gagal.kursi.includes(k)) : p.kursi;
  const ubahKursi = alamatKursi(p.perjalananId, { naik: p.naik, turun: p.turun, kursi: sisaKursi, tn: p.titikNaikId, tt: p.titikTurunId });

  const kotakGagal = gagal && (
    <Catatan jenis="bahaya" peran="alert" judul={gagal.kode === "KURSI_DIAMBIL" ? "Kursi sudah diambil" : undefined}>
      <p>{gagal.pesan}</p>
      {gagal.kode === "KURSI_DIAMBIL" && (
        <p className="mt-3">
          <TautanTombol varian="kedua" ukuran="kecil" href={ubahKursi}>
            Pilih kursi lain
          </TautanTombol>
        </p>
      )}
      {gagal.kode === "BATAS_BELUM_BAYAR" && (
        <p className="mt-3">
          <TautanTombol varian="kedua" ukuran="kecil" href={p.profil ? "/pesanan-saya" : "/cek-pesanan"}>
            {p.profil ? "Lihat pesanan saya" : "Buka pesanan yang belum dibayar"}
          </TautanTombol>
        </p>
      )}
    </Catatan>
  );

  if (langkah === "periksa") {
    return (
      <section aria-labelledby="judul-periksa" className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h2 id="judul-periksa" ref={refJudul} tabIndex={-1} className="text-base font-medium text-tinta outline-none">
            Periksa sebelum membayar
          </h2>
          <p className="text-sm text-tinta-kedua">Setelah Anda melanjutkan, kursi dikunci {p.menitKunci} menit untuk pembayaran.</p>
        </div>
        {kotakGagal}

        <div className="flex flex-col gap-3 rounded-kartu border border-tinta bg-permukaan p-4 md:p-5">
          <p className="text-sm font-medium text-tinta">E-tiket dikirim ke kontak ini. Sudah benar?</p>
          {/* Ikon berada di dalam dt supaya dl hanya berisi pasangan dt dan dd. */}
          <dl className="flex flex-col gap-3">
            <div className="relative flex min-w-0 flex-col pl-8">
              <dt className="text-sm text-tinta-kedua">
                <Mail size={18} strokeWidth={1.75} aria-hidden className="absolute top-0.5 left-0 text-tinta-redup" />
                Email
              </dt>
              <dd className="text-base font-medium break-all text-tinta">{email}</dd>
            </div>
            <div className="relative flex min-w-0 flex-col pl-8">
              <dt className="text-sm text-tinta-kedua">
                <MessageCircle size={18} strokeWidth={1.75} aria-hidden className="absolute top-0.5 left-0 text-tinta-redup" />
                Nomor telepon (WhatsApp)
              </dt>
              <dd className="font-mono text-base font-medium text-tinta">{tulisTelepon(telepon)}</dd>
            </div>
          </dl>
          <div>
            <Tombol varian="kedua" ukuran="kecil" onClick={() => setLangkah("isi")} disabled={tunda}>
              Ubah kontak
            </Tombol>
          </div>
        </div>

        <dl className="flex flex-col divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4 md:px-5">
          <Baris label="Pemesan">{namaPemesan}</Baris>
          {p.kursi.map((k) => (
            <Baris key={k} label={`Kursi ${k}`}>
              {namaPenumpang(k)}
            </Baris>
          ))}
          <Baris label="Titik naik">{p.titikNaik}</Baris>
          <Baris label="Titik turun">{p.titikTurun}</Baris>
          <Baris label={`${p.kursi.length} kursi × ${formatRupiah(p.harga)}`}>
            <span className="font-mono">{formatRupiah(total)}</span>
          </Baris>
          <div className="flex items-baseline justify-between gap-4 py-3">
            <dt className="text-sm font-medium text-tinta">Total bayar</dt>
            <dd className="font-mono text-xl font-medium text-tinta">{formatRupiah(total)}</dd>
          </div>
        </dl>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Tombol varian="kedua" onClick={() => setLangkah("isi")} disabled={tunda} ikon={<ArrowLeft size={16} strokeWidth={1.75} aria-hidden />}>
            Ubah data
          </Tombol>
          <Tombol onClick={kirim} tunda={tunda}>
            Lanjut ke pembayaran
          </Tombol>
        </div>
      </section>
    );
  }

  const perluTelepon = !p.profil || !p.profil.telepon;
  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-8"
      onSubmit={(e) => {
        e.preventDefault();
        keLangkahPeriksa();
      }}
    >
      {kotakGagal}

      <section aria-labelledby="judul-pemesan" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="judul-pemesan" ref={refJudul} tabIndex={-1} className="text-base font-medium text-tinta outline-none">
            Data pemesan
          </h2>
          {p.profil ? (
            <p className="text-sm text-tinta-kedua">Diambil dari profil akun Anda. E-tiket dikirim ke email dan nomor ini.</p>
          ) : (
            <p className="text-sm text-tinta-kedua">
              E-tiket dikirim ke email dan WhatsApp ini. Punya akun?{" "}
              <Link href={p.alamatMasuk} className="font-medium text-tinta underline underline-offset-4">
                Masuk
              </Link>{" "}
              atau{" "}
              <Link href={p.alamatDaftar} className="font-medium text-tinta underline underline-offset-4">
                daftar
              </Link>
              ; pilihan kursi tetap tersimpan.
            </p>
          )}
        </div>
        {p.profil ? (
          <dl className="flex flex-col divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4 md:px-5">
            <Baris label="Nama">{p.profil.nama}</Baris>
            <Baris label="Email">
              <span className="break-all">{p.profil.email}</span>
            </Baris>
            {p.profil.telepon && (
              <Baris label="Nomor telepon">
                <span className="font-mono">{tulisTelepon(p.profil.telepon)}</span>
              </Baris>
            )}
          </dl>
        ) : (
          <>
            <Isian label="Nama pemesan" name="nama" autoComplete="name" required value={draf.nama} onChange={(e) => ubah({ nama: e.target.value })} galat={galat["kontak.nama"]} maxLength={80} />
            <Isian
              label="Email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              required
              value={draf.email}
              onChange={(e) => ubah({ email: e.target.value })}
              galat={galat["kontak.email"]}
              maxLength={254}
            />
          </>
        )}
        {perluTelepon && (
          <Isian
            label="Nomor telepon (WhatsApp)"
            name="telepon"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            placeholder="0812 3456 7890"
            petunjuk={p.profil ? "Profil Anda belum punya nomor telepon. Nomor ini disimpan ke profil." : "Bila WhatsApp gagal, tautan tiket dikirim lewat SMS ke nomor ini."}
            value={draf.telepon}
            onChange={(e) => ubah({ telepon: e.target.value })}
            galat={galat["kontak.telepon"]}
            maxLength={20}
          />
        )}
      </section>

      <section aria-labelledby="judul-penumpang" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="judul-penumpang" className="text-base font-medium text-tinta">
            Nama penumpang
          </h2>
          <p className="text-sm text-tinta-kedua">Tulis sesuai kartu identitas. Nama dicocokkan saat naik bus.</p>
        </div>
        {galat.penumpang && (
          <Catatan jenis="bahaya" peran="alert">
            {galat.penumpang.join(" ")}
          </Catatan>
        )}
        {p.kursi.map((k, i) => {
          const pertamaSama = i === 0 && draf.sama;
          return (
            <div key={k} className="flex flex-col gap-3">
              <Isian
                label={`Penumpang kursi ${k}`}
                name={`penumpang-${k}`}
                autoComplete="off"
                required
                readOnly={pertamaSama}
                value={namaPenumpang(k)}
                onChange={(e) => ubah({ penumpang: { ...draf.penumpang, [k]: e.target.value } })}
                galat={galat[`penumpang.${i}.nama`]}
                maxLength={80}
                className={pertamaSama ? "bg-timbul" : undefined}
              />
              {i === 0 && <KotakCentang label="Sama dengan pemesan" checked={draf.sama} onChange={(e) => ubah({ sama: e.target.checked })} />}
            </div>
          );
        })}
      </section>

      <section aria-labelledby="judul-ringkas" className="flex flex-col gap-3">
        <h2 id="judul-ringkas" className="text-base font-medium text-tinta">
          Ringkasan harga
        </h2>
        <dl className="flex flex-col divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4 md:px-5">
          <Baris label="Kursi">
            <span className="font-mono">{p.kursi.join(", ")}</span>
          </Baris>
          <Baris label={`${p.kursi.length} kursi × ${formatRupiah(p.harga)}`}>
            <span className="font-mono">{formatRupiah(total)}</span>
          </Baris>
          <div className="flex items-baseline justify-between gap-4 py-3">
            <dt className="text-sm font-medium text-tinta">Total</dt>
            <dd className="font-mono text-xl font-medium text-tinta">{formatRupiah(total)}</dd>
          </div>
        </dl>
      </section>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <TautanTombol varian="kedua" href={ubahKursi} ikon={<ArrowLeft size={16} strokeWidth={1.75} aria-hidden />}>
          Ubah kursi
        </TautanTombol>
        <Tombol type="submit">Periksa pesanan</Tombol>
      </div>
    </form>
  );
}

/**
 * P-04 dan P-05: data pemesan, nama penumpang, lalu langkah periksa yang menampilkan ulang email
 * dan nomor telepon sebelum pesanan dibuat. Form baru dirender setelah halaman hidup di peramban,
 * karena isinya dipulihkan dari draf di tab ini.
 */
export function FormPesan(p: PropsFormPesan) {
  const terpasang = useSyncExternalStore(
    tanpaLangganan,
    () => true,
    () => false,
  );
  if (!terpasang) return <Memuat label="Memuat formulir" />;
  const kunciDraf = `ht-draf-${p.perjalananId}-${p.naik}-${p.turun}`;
  return <Form key={kunciDraf} {...p} kunciDraf={kunciDraf} />;
}
