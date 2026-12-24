"use client";

import { Check, RefreshCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Catatan } from "@/komponen/ui/status";
import { kelasTombol, TautanTombol } from "@/komponen/ui/tombol";
import { alamatData, alamatKursi } from "@/lib/alur";
import { gabung } from "@/lib/kelas";
import { MAKS_PENUMPANG } from "@/lib/penjualan";
import { formatRupiah } from "@/lib/uang";

type Kursi = { nomor: string; baris: number; kolom: number; terisi: boolean };
type Titik = { id: number; nama: string; alamat: string };

const KOTAK_KURSI = "relative flex size-11 items-center justify-center rounded-kontrol border font-mono text-sm transition-[color,background-color,border-color,transform] duration-150 ease-keluar";
const KURSI_KOSONG = "border-garis-isian bg-permukaan text-tinta hover:border-tinta active:scale-96";
const KURSI_DIPILIH = "border-tinta bg-tinta font-medium text-white active:scale-96";
const KURSI_TERISI = "border-transparent bg-timbul text-tinta-redup";

/** Contoh kecil untuk keterangan denah: bentuk dan ikonnya sama dengan kursi sungguhan. */
function Contoh({ jenis, label }: { jenis: "kosong" | "dipilih" | "terisi"; label: string }) {
  return (
    <li className="flex items-center gap-2 text-sm text-tinta-kedua">
      <span aria-hidden className={gabung("flex size-6 items-center justify-center rounded border", jenis === "kosong" && "border-garis-isian bg-permukaan", jenis === "dipilih" && "border-tinta bg-tinta text-white", jenis === "terisi" && "border-transparent bg-timbul text-tinta-redup")}>
        {jenis === "dipilih" && <Check size={14} strokeWidth={2} />}
        {jenis === "terisi" && <X size={14} strokeWidth={1.75} />}
      </span>
      {label}
    </li>
  );
}

function PilihTitik({ judul, nama, titik, nilai, onUbah }: { judul: string; nama: string; titik: Titik[]; nilai: number | null; onUbah: (id: number) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-base font-medium text-tinta">{judul}</legend>
      {titik.map((t) => {
        const aktif = t.id === nilai;
        return (
          <label
            key={t.id}
            className={gabung(
              "flex cursor-pointer items-start gap-3 rounded-kontrol border bg-permukaan px-4 py-3 transition-colors duration-150 ease-keluar has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-aksen",
              aktif ? "border-tinta" : "border-garis-kuat hover:bg-timbul",
            )}
          >
            <input type="radio" name={nama} value={t.id} checked={aktif} onChange={() => onUbah(t.id)} className="sr-only" />
            <span aria-hidden className={gabung("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border", aktif ? "border-tinta bg-tinta text-white" : "border-garis-isian")}>
              {aktif && <Check size={12} strokeWidth={2.5} />}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-medium text-tinta">{t.nama}</span>
              <span className="text-sm text-tinta-kedua">{t.alamat}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

/**
 * P-03: denah kursi untuk ruas yang dipilih. Kursi yang terisi atau terkunci di sebagian ruas
 * tidak bisa dipilih. Keadaan kursi dibedakan dengan ikon dan teks, bukan warna saja.
 * Pilihan dibawa ke langkah berikutnya lewat alamat halaman.
 */
export function PilihKursi({
  perjalananId,
  naik,
  turun,
  kotaNaik,
  kotaTurun,
  harga,
  denah,
  titikNaik,
  titikTurun,
  awal,
  anjuran,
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
  awal: { kursi: string[]; tn: number | null; tt: number | null };
  /** Jumlah penumpang dari pencarian, hanya sebagai petunjuk. */
  anjuran: number;
}) {
  const router = useRouter();
  const [menyegarkan, mulaiSegar] = useTransition();
  const [dipilih, setDipilih] = useState<string[]>(awal.kursi);
  const [tn, setTn] = useState<number | null>(awal.tn && titikNaik.some((t) => t.id === awal.tn) ? awal.tn : titikNaik.length === 1 ? titikNaik[0]!.id : null);
  const [tt, setTt] = useState<number | null>(awal.tt && titikTurun.some((t) => t.id === awal.tt) ? awal.tt : titikTurun.length === 1 ? titikTurun[0]!.id : null);
  const [penuh, setPenuh] = useState(false);

  // Denah diperbarui saat penumpang kembali ke tab ini: kursi bisa diambil orang lain selagi ia pergi.
  useEffect(() => {
    const saatTerlihat = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", saatTerlihat);
    return () => document.removeEventListener("visibilitychange", saatTerlihat);
  }, [router]);

  const terisi = new Set(denah.kursi.filter((k) => k.terisi).map((k) => k.nomor));
  const ada = new Set(denah.kursi.map((k) => k.nomor));
  // Kursi pilihan yang ternyata sudah diambil orang lain dikeluarkan dari pilihan dan disebutkan.
  const hilang = dipilih.filter((k) => terisi.has(k));
  const aktif = dipilih.filter((k) => ada.has(k) && !terisi.has(k)).sort((a, b) => a.localeCompare(b, "id", { numeric: true }));
  const sisa = denah.kursi.length - terisi.size;

  function pilih(nomor: string) {
    setPenuh(false);
    if (aktif.includes(nomor)) return setDipilih(aktif.filter((k) => k !== nomor));
    if (aktif.length >= MAKS_PENUMPANG) return setPenuh(true);
    setDipilih([...aktif, nomor]);
  }

  // Pilihan ikut tertulis di alamat halaman, jadi tetap ada setelah penumpang masuk akun dari halaman
  // ini atau memuat ulang (P-04). Next.js meneruskan perubahan ini ke tautan "Masuk" di kepala halaman.
  const alamatKini = alamatKursi(perjalananId, { naik, turun, penumpang: anjuran, kursi: aktif, tn, tt });
  useEffect(() => {
    if (`${window.location.pathname}${window.location.search}` !== alamatKini) window.history.replaceState(null, "", alamatKini);
  }, [alamatKini]);

  const siap = aktif.length > 0 && tn !== null && tt !== null;
  const kurang = aktif.length === 0 ? "Pilih kursi dulu" : tn === null ? `Pilih titik naik di ${kotaNaik}` : tt === null ? `Pilih titik turun di ${kotaTurun}` : null;

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="judul-denah" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="flex flex-col gap-1">
            <h2 id="judul-denah" className="text-base font-medium text-tinta">
              Pilih kursi
            </h2>
            <p className="text-sm text-tinta-kedua">
              Sisa <span className="font-mono text-tinta">{sisa}</span> kursi untuk ruas {kotaNaik} ke {kotaTurun}. Paling banyak {MAKS_PENUMPANG} kursi per pesanan
              {anjuran > 1 ? `; Anda mencari untuk ${anjuran} penumpang` : ""}
            </p>
          </div>
          <button type="button" onClick={() => mulaiSegar(() => router.refresh())} aria-busy={menyegarkan || undefined} className={kelasTombol("halus", "kecil", "-mx-3")}>
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden className={menyegarkan ? "animate-putar" : undefined} />
            Perbarui denah
          </button>
        </div>

        {hilang.length > 0 && (
          <Catatan jenis="waspada" peran="alert" judul={`Kursi ${hilang.join(", ")} baru saja diambil orang lain`}>
            Pilih kursi lain yang masih kosong.
          </Catatan>
        )}

        <ul aria-label="Keterangan denah" className="flex flex-wrap gap-x-5 gap-y-2">
          <Contoh jenis="kosong" label="Kosong" />
          <Contoh jenis="dipilih" label="Pilihan Anda" />
          <Contoh jenis="terisi" label="Terisi" />
        </ul>

        <div className="flex justify-center rounded-panel border border-garis bg-permukaan px-4 py-5">
          <div className="flex flex-col items-center gap-3">
            <p className="text-xs text-tinta-redup">Depan bus</p>
            <div role="group" aria-label="Denah kursi" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${denah.jumlahKolom}, 2.75rem)`, gridTemplateRows: `repeat(${denah.jumlahBaris}, 2.75rem)` }}>
              {denah.kursi.map((k) => {
                const tempat = { gridColumn: k.kolom + 1, gridRow: k.baris + 1 };
                if (k.terisi) {
                  return (
                    <span key={k.nomor} role="img" aria-label={`Kursi ${k.nomor}, terisi`} style={tempat} className={gabung(KOTAK_KURSI, KURSI_TERISI)}>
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
                    aria-label={`Kursi ${k.nomor}, ${terpilih ? "pilihan Anda" : "kosong"}`}
                    onClick={() => pilih(k.nomor)}
                    className={gabung(KOTAK_KURSI, terpilih ? KURSI_DIPILIH : KURSI_KOSONG)}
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
        <p role="status" className="min-h-5 text-sm text-waspada">
          {penuh ? `Satu pesanan paling banyak ${MAKS_PENUMPANG} kursi. Lepas satu kursi untuk menggantinya.` : ""}
        </p>
      </section>

      <div className="grid gap-8 md:grid-cols-2">
        <PilihTitik judul={`Titik naik di ${kotaNaik}`} nama="titik-naik" titik={titikNaik} nilai={tn} onUbah={setTn} />
        <PilihTitik judul={`Titik turun di ${kotaTurun}`} nama="titik-turun" titik={titikTurun} nilai={tt} onUbah={setTt} />
      </div>

      {/*
        Ringkasan pilihan menempel di bawah layar, supaya total dan tombol lanjut selalu terlihat.
        Bilah ini menutupi denah saat halaman digulir. Tombol Lanjut dijaga berjarak 24 px dari
        tepi atas bilah (jalur pudar 12 px ikut menutup) dan 24 px dari tepi bawah layar, supaya
        kursi yang menyembul di atas bilah atau terpotong tepi bawah layar tetap punya bidang
        ketuk 24 px yang tidak tertindih tombol itu (WCAG 2.5.8), di posisi gulir mana pun.
        Jarak bawah itu sekaligus menjauhkan tombol dari bilah gestur ponsel.
      */}
      <div className="sticky bottom-0 -mx-4 md:mx-0">
        <div aria-hidden="true" className="h-3 bg-linear-to-t from-latar to-transparent md:bg-none" />
        <div className="flex items-center justify-between gap-4 border-t border-garis bg-permukaan px-4 pt-3 pb-6 md:rounded-kartu md:border md:px-5 md:pb-3 md:shadow-apung">
          <div className="flex min-w-0 flex-col" aria-live="polite">
            {aktif.length > 0 ? (
              <>
                <span className="truncate text-sm text-tinta-kedua">
                  Kursi <span className="font-mono text-tinta">{aktif.join(", ")}</span>
                </span>
                <span className="font-mono text-lg font-medium text-tinta">{formatRupiah(harga * aktif.length)}</span>
              </>
            ) : (
              <span className="text-sm text-tinta-kedua">
                <span className="font-mono text-tinta">{formatRupiah(harga)}</span> per kursi
              </span>
            )}
          </div>
          {siap ? (
            <TautanTombol href={alamatData(perjalananId, { naik, turun, kursi: aktif, tn: tn!, tt: tt! })}>Lanjut</TautanTombol>
          ) : (
            <span className="flex items-center gap-3">
              <span className="text-right text-sm text-tinta-kedua max-sm:max-w-32">{kurang}</span>
              <span aria-disabled="true" className={gabung(kelasTombol(), "max-sm:hidden")}>
                Lanjut
              </span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
