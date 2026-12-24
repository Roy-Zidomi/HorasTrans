"use client";

import { Check, Printer, RefreshCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { aksiJualLoket } from "@/app/loket/aksi";
import { Isian, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, useKirim } from "@/komponen/ui/kirim";
import { Catatan } from "@/komponen/ui/status";
import { kelasTombol, TautanTombol, Tombol } from "@/komponen/ui/tombol";
import { uuidBaru } from "@/lib/acak";
import { gabung } from "@/lib/kelas";
import { MAKS_PENUMPANG } from "@/lib/penjualan";
import { formatRupiah, uraiRupiah } from "@/lib/uang";

type Kursi = { nomor: string; baris: number; kolom: number; terisi: boolean };
type Titik = { id: number; nama: string };
type Terjual = { kode: string; total: number; uangDiterima: number; kembalian: number; kursi: string[] };

const KOTAK_KURSI = "relative flex size-11 items-center justify-center rounded-kontrol border font-mono text-sm transition-[color,background-color,border-color,transform] duration-150 ease-keluar";

const urutKursi = (a: string, b: string) => a.localeCompare(b, "id", { numeric: true });

/** Pecahan yang biasa diserahkan pembeli: uang pas, lalu dibulatkan ke 50 dan 100 ribu berikutnya. */
function saranUang(total: number): number[] {
  if (total <= 0) return [];
  const ke = (kelipatan: number) => Math.ceil(total / kelipatan) * kelipatan;
  return [...new Set([total, ke(50_000), ke(100_000)])];
}

/**
 * O-03: satu layar untuk menjual tunai di loket: pilih kursi, isi nama, terima uang.
 * Total dan kembalian di sini hanya tampilan; yang berlaku adalah hitungan server.
 */
export function FormJualLoket({
  perjalananId,
  naik,
  turun,
  kotaNaik,
  kotaTurun,
  harga,
  denah,
  titikNaik,
  titikTurun,
  kembali,
}: {
  perjalananId: number;
  naik: number;
  turun: number;
  kotaNaik: string;
  kotaTurun: string;
  harga: number;
  denah: { jumlahBaris: number; jumlahKolom: number; kursi: Kursi[] };
  titikNaik: Titik[];
  titikTurun: Titik[];
  /** Alamat pencarian jadwal yang membawa petugas ke sini. */
  kembali: string;
}) {
  const router = useRouter();
  const [menyegarkan, mulaiSegar] = useTransition();
  const [dipilih, setDipilih] = useState<string[]>([]);
  const [nama, setNama] = useState<Record<string, string>>({});
  const [pembeli, setPembeli] = useState({ nama: "", telepon: "", email: "" });
  const [uang, setUang] = useState("");
  const [penuh, setPenuh] = useState(false);
  const [terjual, setTerjual] = useState<Terjual | null>(null);
  // Satu kunci untuk satu penjualan: tombol yang tertekan dua kali atau kiriman ulang setelah jaringan putus tidak menjual dua kali.
  const kunci = useRef<string | null>(null);
  const refHasil = useRef<HTMLDivElement>(null);

  const { kirim, tunda, galat, pesan, refForm, bersihkan } = useKirim(aksiJualLoket, {
    onBerhasil: (d) => {
      kunci.current = null;
      setTerjual(d);
      router.refresh();
    },
    // Kursi diambil orang lain atau harga berubah: denah dan harga diambil lagi dari server.
    onGagal: (h) => {
      if (h.kode === "KURSI_DIAMBIL" || h.kode === "HARGA_BERUBAH") router.refresh();
    },
  });

  useEffect(() => {
    if (terjual) refHasil.current?.focus();
  }, [terjual]);

  // Denah diperbarui saat petugas kembali ke tab ini: kursi bisa terjual di web selagi ia melayani pembeli lain.
  useEffect(() => {
    const saatTerlihat = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", saatTerlihat);
    return () => document.removeEventListener("visibilitychange", saatTerlihat);
  }, [router]);

  const terisi = new Set(denah.kursi.filter((k) => k.terisi).map((k) => k.nomor));
  const ada = new Set(denah.kursi.map((k) => k.nomor));
  const hilang = terjual ? [] : dipilih.filter((k) => terisi.has(k));
  const aktif = dipilih.filter((k) => ada.has(k) && !terisi.has(k)).sort(urutKursi);
  const sisa = denah.kursi.length - terisi.size;
  const total = harga * aktif.length;
  const diterima = uraiRupiah(uang);
  const kembalian = diterima !== null && aktif.length > 0 ? diterima - total : null;

  function pilih(nomor: string) {
    setPenuh(false);
    if (aktif.includes(nomor)) return setDipilih(aktif.filter((k) => k !== nomor));
    if (aktif.length >= MAKS_PENUMPANG) return setPenuh(true);
    setDipilih([...aktif, nomor]);
  }

  function jualLagi() {
    setTerjual(null);
    setDipilih([]);
    setNama({});
    setPembeli({ nama: "", telepon: "", email: "" });
    setUang("");
    bersihkan();
  }

  if (terjual) {
    return (
      <div ref={refHasil} tabIndex={-1} data-uji="penjualan-berhasil" className="flex flex-col gap-5 rounded-panel border border-aksen/25 bg-permukaan p-5 outline-none md:p-6">
        <div className="flex flex-col gap-1">
          <p role="status" className="inline-flex items-center gap-2 text-sm font-medium text-aksen-tua">
            <Check size={16} strokeWidth={2} aria-hidden />
            Tiket terbit
          </p>
          <p className="text-tinta-kedua">
            Kode booking <span className="ml-1 font-mono text-lg font-medium tracking-wide text-tinta">{terjual.kode}</span> · kursi <span className="font-mono text-tinta">{terjual.kursi.join(", ")}</span>
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-garis pt-5 sm:grid-cols-3">
          <div className="flex flex-col gap-0.5">
            <dt className="text-sm text-tinta-kedua">Total</dt>
            <dd className="font-mono text-lg text-tinta">{formatRupiah(terjual.total)}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-sm text-tinta-kedua">Uang diterima</dt>
            <dd className="font-mono text-lg text-tinta">{formatRupiah(terjual.uangDiterima)}</dd>
          </div>
          <div className="col-span-2 flex flex-col gap-0.5 sm:col-span-1">
            <dt className="text-sm text-tinta-kedua">Kembalian</dt>
            <dd data-uji="kembalian" className="font-mono text-angka font-medium text-tinta">
              {formatRupiah(terjual.kembalian)}
            </dd>
          </div>
        </dl>
        <div className="flex flex-col gap-2 sm:flex-row">
          <TautanTombol href={`/loket/pesanan/${terjual.kode}`} ikon={<Printer size={16} strokeWidth={1.75} aria-hidden />}>
            Cetak tiket
          </TautanTombol>
          <Tombol varian="kedua" onClick={jualLagi}>
            Jual lagi di bus ini
          </Tombol>
          <TautanTombol varian="halus" href={kembali}>
            Jadwal lain
          </TautanTombol>
        </div>
      </div>
    );
  }

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const id = (kolom: string) => {
          const nilai = data.get(kolom);
          return typeof nilai === "string" && /^\d{1,9}$/.test(nilai) ? Number(nilai) : null;
        };
        kunci.current ??= uuidBaru();
        kirim({
          perjalananId,
          urutanNaik: naik,
          urutanTurun: turun,
          titikNaikId: id("titikNaikId"),
          titikTurunId: id("titikTurunId"),
          penumpang: aktif.map((k) => ({ kursi: k, nama: nama[k] ?? "" })),
          pembeli: { nama: pembeli.nama, telepon: pembeli.telepon, email: pembeli.email || null },
          totalDilihat: total,
          uangDiterima: diterima ?? -1,
          kunciIdempoten: kunci.current,
        });
      }}
    >
      <section aria-labelledby="judul-denah" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="flex flex-col gap-1">
            <h2 id="judul-denah" className="text-base font-medium text-tinta">
              Pilih kursi
            </h2>
            <p className="text-sm text-tinta-kedua">
              Sisa <span className="font-mono text-tinta">{sisa}</span> kursi untuk ruas {kotaNaik} ke {kotaTurun}. Paling banyak {MAKS_PENUMPANG} kursi per penjualan
            </p>
          </div>
          <button type="button" onClick={() => mulaiSegar(() => router.refresh())} aria-busy={menyegarkan || undefined} className={kelasTombol("halus", "kecil", "-mx-3")}>
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden className={menyegarkan ? "animate-putar" : undefined} />
            Perbarui denah
          </button>
        </div>

        {hilang.length > 0 && (
          <Catatan jenis="waspada" peran="alert" judul={`Kursi ${hilang.join(", ")} baru saja terjual`}>
            Tawarkan kursi lain yang masih kosong.
          </Catatan>
        )}

        <div className="flex justify-center rounded-panel border border-garis bg-permukaan px-4 py-5">
          <div className="flex flex-col items-center gap-3">
            <p className="text-xs text-tinta-redup">Depan bus</p>
            <div role="group" aria-label="Denah kursi" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${denah.jumlahKolom}, 2.75rem)`, gridTemplateRows: `repeat(${denah.jumlahBaris}, 2.75rem)` }}>
              {denah.kursi.map((k) => {
                const tempat = { gridColumn: k.kolom + 1, gridRow: k.baris + 1 };
                if (k.terisi) {
                  return (
                    <span key={k.nomor} role="img" aria-label={`Kursi ${k.nomor}, terisi`} style={tempat} className={gabung(KOTAK_KURSI, "border-transparent bg-timbul text-tinta-redup")}>
                      <X size={16} strokeWidth={1.75} aria-hidden />
                    </span>
                  );
                }
                const terpilih = aktif.includes(k.nomor);
                return (
                  <button
                    key={k.nomor}
                    type="button"
                    style={tempat}
                    aria-pressed={terpilih}
                    aria-label={`Kursi ${k.nomor}, ${terpilih ? "dipilih" : "kosong"}`}
                    onClick={() => pilih(k.nomor)}
                    className={gabung(KOTAK_KURSI, "active:scale-96", terpilih ? "border-tinta bg-tinta font-medium text-white" : "border-garis-isian bg-permukaan text-tinta hover:border-tinta")}
                  >
                    {k.nomor}
                    {terpilih && (
                      <span aria-hidden className="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full border border-white bg-aksen text-white">
                        <Check size={10} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-tinta-redup">Belakang bus</p>
          </div>
        </div>
        <ul aria-label="Keterangan denah" className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-tinta-kedua">
          <li className="flex items-center gap-2">
            <span aria-hidden className="size-5 rounded border border-garis-isian bg-permukaan" />
            Kosong
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden className="flex size-5 items-center justify-center rounded border border-tinta bg-tinta text-white">
              <Check size={12} strokeWidth={2} />
            </span>
            Dipilih
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden className="flex size-5 items-center justify-center rounded bg-timbul text-tinta-redup">
              <X size={12} strokeWidth={1.75} />
            </span>
            Terisi
          </li>
        </ul>
        <p role="status" className="min-h-5 text-sm text-waspada">
          {penuh ? `Satu penjualan paling banyak ${MAKS_PENUMPANG} kursi. Lepas satu kursi untuk menggantinya.` : ""}
        </p>
        {galat.penumpang && (
          <p role="alert" className="text-sm text-bahaya">
            {galat.penumpang.join(" ")}
          </p>
        )}
      </section>

      <div className="flex flex-col gap-6 rounded-panel border border-garis bg-permukaan p-5">
        <GalatForm pesan={pesan} />

        <fieldset className="flex flex-col gap-4">
          <legend className="mb-3 text-base font-medium text-tinta">Naik dan turun</legend>
          <Pilihan label={`Titik naik di ${kotaNaik}`} name="titikNaikId" required defaultValue={titikNaik.length === 1 ? titikNaik[0]!.id : ""} galat={galat.titikNaikId}>
            {titikNaik.length !== 1 && <option value="">Pilih titik naik</option>}
            {titikNaik.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nama}
              </option>
            ))}
          </Pilihan>
          <Pilihan label={`Titik turun di ${kotaTurun}`} name="titikTurunId" required defaultValue={titikTurun.length === 1 ? titikTurun[0]!.id : ""} galat={galat.titikTurunId}>
            {titikTurun.length !== 1 && <option value="">Pilih titik turun</option>}
            {titikTurun.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nama}
              </option>
            ))}
          </Pilihan>
        </fieldset>

        <fieldset className="flex flex-col gap-4 border-t border-garis pt-5">
          <legend className="sr-only">Pembeli</legend>
          <p aria-hidden className="text-base font-medium text-tinta">
            Pembeli
          </p>
          <Isian label="Nama pembeli" name="pembeliNama" required maxLength={80} autoComplete="off" value={pembeli.nama} onChange={(e) => setPembeli({ ...pembeli, nama: e.target.value })} galat={galat["pembeli.nama"]} />
          <Isian
            label="Nomor WhatsApp"
            name="pembeliTelepon"
            type="tel"
            inputMode="tel"
            required
            maxLength={20}
            autoComplete="off"
            placeholder="0812 3456 7890"
            className="font-mono"
            value={pembeli.telepon}
            onChange={(e) => setPembeli({ ...pembeli, telepon: e.target.value })}
            petunjuk="E-tiket dikirim ke nomor ini, dan dipakai pembeli untuk membuka pesanannya di web."
            galat={galat["pembeli.telepon"]}
          />
          <Isian label="Email" name="pembeliEmail" required={false} type="email" inputMode="email" maxLength={254} autoComplete="off" spellCheck={false} value={pembeli.email} onChange={(e) => setPembeli({ ...pembeli, email: e.target.value })} galat={galat["pembeli.email"]} />
        </fieldset>

        <fieldset className="flex flex-col gap-4 border-t border-garis pt-5">
          <legend className="sr-only">Penumpang</legend>
          <p aria-hidden className="text-base font-medium text-tinta">
            Penumpang
          </p>
          {aktif.length === 0 ? (
            <p className="text-sm text-tinta-kedua">Pilih kursi di denah. Nama penumpang diisi per kursi.</p>
          ) : (
            aktif.map((k, i) => (
              <div key={k} className="flex flex-col gap-1.5">
                <Isian
                  label={`Nama penumpang kursi ${k}`}
                  name={`penumpang-${k}`}
                  required
                  maxLength={80}
                  autoComplete="off"
                  value={nama[k] ?? ""}
                  onChange={(e) => setNama({ ...nama, [k]: e.target.value })}
                  galat={galat[`penumpang.${i}.nama`]}
                />
                {i === 0 && pembeli.nama.trim() !== "" && (nama[k] ?? "") !== pembeli.nama && (
                  <button type="button" onClick={() => setNama({ ...nama, [k]: pembeli.nama })} className="self-start rounded text-sm text-tinta-kedua underline underline-offset-4 transition-colors duration-150 ease-keluar hover:text-tinta">
                    Sama dengan pembeli
                  </button>
                )}
              </div>
            ))
          )}
        </fieldset>

        <div className="flex flex-col gap-4 border-t border-garis pt-5">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-sm text-tinta-kedua">
              {aktif.length > 0 ? (
                <>
                  <span className="font-mono text-tinta">{aktif.length}</span> kursi × <span className="font-mono">{formatRupiah(harga)}</span>
                </>
              ) : (
                <>
                  <span className="font-mono text-tinta">{formatRupiah(harga)}</span> per kursi
                </>
              )}
            </span>
            <span data-uji="total-loket" className="font-mono text-angka font-medium text-tinta">
              {formatRupiah(total)}
            </span>
          </div>
          <Isian
            label="Uang diterima"
            name="uangDiterima"
            required
            inputMode="numeric"
            autoComplete="off"
            awalan="Rp"
            className="font-mono"
            value={uang}
            onChange={(e) => setUang(e.target.value)}
            galat={galat.uangDiterima}
          />
          {aktif.length > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Isi cepat uang diterima">
              {saranUang(total).map((n) => (
                <button key={n} type="button" onClick={() => setUang(String(n))} className={kelasTombol("kedua", "kecil", "font-mono")}>
                  {n === total ? "Uang pas" : formatRupiah(n)}
                </button>
              ))}
            </div>
          )}
          <p aria-live="polite" className="flex items-baseline justify-between gap-4 text-sm text-tinta-kedua">
            <span>{kembalian !== null && kembalian < 0 ? "Uang kurang" : "Kembalian"}</span>
            <span className={gabung("font-mono text-lg", kembalian !== null && kembalian < 0 ? "text-bahaya" : "text-tinta")}>{kembalian === null ? "–" : formatRupiah(Math.abs(kembalian))}</span>
          </p>
          <Tombol type="submit" tunda={tunda} disabled={aktif.length === 0}>
            Terima uang dan terbitkan tiket
          </Tombol>
          <p className="text-sm text-tinta-kedua">Tiket langsung terbit dan tidak bisa dibatalkan dari layar ini. Pastikan uangnya sudah diterima.</p>
        </div>
      </div>
    </form>
  );
}
