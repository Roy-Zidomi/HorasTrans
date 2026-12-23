"use client";

import { DoorOpen, LifeBuoy, Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Isian, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, SegarSaatKembali, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Catatan } from "@/komponen/ui/status";
import { Bagian } from "@/komponen/ui/tata";
import { TautanTombol, Tombol } from "@/komponen/ui/tombol";
import { gabung } from "@/lib/kelas";
import { aksiSimpanDenah } from "./aksi";

export type KursiDenah = { nomor: string; baris: number; kolom: number };
export type DenahAwal = { id: number; nama: string; jumlahBaris: number; jumlahKolom: number; kursi: KursiDenah[] };

const BARIS_MAKS = 30;
const KOLOM_MAKS = 8;
const HURUF = "ABCDEFGH";

type Peta = Record<string, string>;
const kunci = (baris: number, kolom: number) => `${baris}:${kolom}`;

/** Susunan kiri-lorong-kanan, misalnya 2-2: kursi diberi nomor baris dan huruf urut. */
function buatSusunan(baris: number, kiri: number, kanan: number): { peta: Peta; kolom: number } {
  const peta: Peta = {};
  for (let b = 0; b < baris; b++) {
    let huruf = 0;
    for (let k = 0; k < kiri + 1 + kanan; k++) {
      if (k === kiri) continue; // lorong
      peta[kunci(b, k)] = `${b + 1}${HURUF[huruf++]}`;
    }
  }
  return { peta, kolom: kiri + 1 + kanan };
}

/** Memberi nomor ulang: nomor baris diikuti huruf menurut urutan kursi dari kiri. */
function nomoriUlang(peta: Peta, baris: number, kolom: number): Peta {
  const hasil: Peta = {};
  for (let b = 0; b < baris; b++) {
    let huruf = 0;
    for (let k = 0; k < kolom; k++) {
      if (peta[kunci(b, k)] !== undefined) hasil[kunci(b, k)] = `${b + 1}${HURUF[huruf++] ?? "X"}`;
    }
  }
  return hasil;
}

/** Nomor untuk kursi baru: huruf pertama di baris itu yang belum dipakai. */
function nomorBaru(peta: Peta, baris: number): string {
  const terpakai = new Set(Object.values(peta));
  for (const h of HURUF) {
    if (!terpakai.has(`${baris + 1}${h}`)) return `${baris + 1}${h}`;
  }
  return `${baris + 1}X`;
}

/**
 * Penyunting denah kursi (O-01). Bus digambar dari depan ke belakang: sopir di kanan depan,
 * pintu di kiri depan. Petak kosong berarti lorong atau ruang tanpa kursi.
 * `terkunci`: ada tiket aktif di bus berdenah ini, jadi hanya nama yang bisa diubah.
 */
export function EditorDenah({ awal, terkunci = false, tiketAktif = 0 }: { awal?: DenahAwal; terkunci?: boolean; tiketAktif?: number }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const mula = awal ? null : buatSusunan(7, 2, 2);
  const [baris, setBaris] = useState(awal?.jumlahBaris ?? 7);
  const [kolom, setKolom] = useState(awal?.jumlahKolom ?? mula!.kolom);
  const [peta, setPeta] = useState<Peta>(() => (awal ? Object.fromEntries(awal.kursi.map((k) => [kunci(k.baris, k.kolom), k.nomor])) : mula!.peta));
  const [pilih, setPilih] = useState<string | null>(null);
  const [susunan, setSusunan] = useState({ kiri: "2", kanan: "2", baris: "7" });

  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiSimpanDenah, {
    onBerhasil: (d) => {
      tampil(d.pesan);
      router.push("/admin/denah");
    },
  });

  const daftar: KursiDenah[] = Object.entries(peta)
    .map(([k, nomor]) => {
      const [b, c] = k.split(":").map(Number) as [number, number];
      return { nomor, baris: b, kolom: c };
    })
    .filter((k) => k.baris < baris && k.kolom < kolom)
    .sort((a, b) => a.baris - b.baris || a.kolom - b.kolom);
  const galatKursi = Object.entries(galat)
    .filter(([k]) => k === "kursi" || k.startsWith("kursi."))
    .flatMap(([, v]) => v);
  const nomorGanda = new Set(daftar.map((k) => k.nomor).filter((n, i, semua) => semua.indexOf(n) !== i));
  const nomorDipilih = pilih ? peta[pilih] : undefined;

  function tekan(b: number, k: number) {
    if (terkunci) return;
    const id = kunci(b, k);
    if (peta[id] === undefined) setPeta({ ...peta, [id]: nomorBaru(peta, b) });
    setPilih(id);
  }

  function hapusDipilih() {
    if (!pilih) return;
    const salin = { ...peta };
    delete salin[pilih];
    setPeta(salin);
    setPilih(null);
  }

  function terapkanSusunan() {
    const hasil = buatSusunan(Number(susunan.baris), Number(susunan.kiri), Number(susunan.kanan));
    setBaris(Number(susunan.baris));
    setKolom(hasil.kolom);
    setPeta(hasil.peta);
    setPilih(null);
  }

  return (
    <SegarSaatKembali>
      <form
        ref={refForm}
        noValidate
        className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]"
        onSubmit={(e) => {
          e.preventDefault();
          kirim({ id: awal?.id, nama: new FormData(e.currentTarget).get("nama"), jumlahBaris: baris, jumlahKolom: kolom, kursi: daftar });
        }}
      >
        <div className="flex min-w-0 flex-col gap-6 lg:col-start-1 lg:row-start-1">
          <GalatForm pesan={pesan} />
          {terkunci && (
            <Catatan jenis="waspada" judul="Susunan kursi terkunci">
              Bus berdenah ini punya <span className="font-mono">{tiketAktif}</span> tiket aktif. Nama denah tetap bisa diubah. Untuk memindahkan penumpang ke bus lain, pakai fitur ganti bus.
            </Catatan>
          )}

          <Bagian judul="Nama denah">
            <Isian
              label="Nama denah"
              name="nama"
              required
              maxLength={60}
              defaultValue={awal?.nama}
              placeholder="28 kursi 2-2"
              petunjuk="Satu denah bisa dipakai banyak bus bertipe sama"
              galat={galat.nama}
            />
          </Bagian>

          {!terkunci && (
            <Bagian judul="Susunan cepat" keterangan="Membuat ulang semua kursi dari jumlah baris dan kursi di kiri serta kanan lorong. Setelah itu tiap petak masih bisa diubah.">
              <div className="flex flex-wrap items-end gap-3">
                <Pilihan label="Kiri lorong" value={susunan.kiri} onChange={(e) => setSusunan({ ...susunan, kiri: e.target.value })} kelasBungkus="w-28">
                  {[1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      {n} kursi
                    </option>
                  ))}
                </Pilihan>
                <Pilihan label="Kanan lorong" value={susunan.kanan} onChange={(e) => setSusunan({ ...susunan, kanan: e.target.value })} kelasBungkus="w-28">
                  {[1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      {n} kursi
                    </option>
                  ))}
                </Pilihan>
                <Pilihan label="Jumlah baris" value={susunan.baris} onChange={(e) => setSusunan({ ...susunan, baris: e.target.value })} kelasBungkus="w-28">
                  {Array.from({ length: 15 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n} baris
                    </option>
                  ))}
                </Pilihan>
                <Tombol varian="kedua" onClick={terapkanSusunan}>
                  Buat susunan
                </Tombol>
              </div>
            </Bagian>
          )}

        </div>

        <section aria-label="Denah kursi" className="flex flex-col gap-4 rounded-kartu border border-garis bg-permukaan p-5 lg:sticky lg:top-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-base font-medium">Denah</h2>
            <p className="text-sm text-tinta-kedua">
              <span className="font-mono text-tinta" data-uji="jumlah-kursi">
                {daftar.length}
              </span>{" "}
              kursi
            </p>
          </div>

          <div className="overflow-x-auto">
            {/* Badan bus: depan di atas, sudut depan membulat */}
            <div className="mx-auto flex w-max flex-col gap-3 rounded-t-[2rem] rounded-b-kartu border border-garis-kuat bg-latar px-4 pt-4 pb-4">
              <div className="flex items-center justify-between gap-6 border-b border-dashed border-garis-kuat pb-3 text-xs text-tinta-redup">
                <span className="inline-flex items-center gap-1.5">
                  <DoorOpen size={16} strokeWidth={1.5} aria-hidden />
                  Pintu
                </span>
                <span>Depan</span>
                <span className="inline-flex items-center gap-1.5">
                  Sopir
                  <LifeBuoy size={16} strokeWidth={1.5} aria-hidden />
                </span>
              </div>
              <div role="grid" aria-label={`Denah ${baris} baris, ${kolom} kolom`} className="flex flex-col gap-2">
                {Array.from({ length: baris }, (_, b) => (
                  <div role="row" key={b} className="flex gap-2">
                    {Array.from({ length: kolom }, (_, k) => {
                      const id = kunci(b, k);
                      const nomor = peta[id];
                      const dipilih = pilih === id;
                      return (
                        <button
                          role="gridcell"
                          type="button"
                          key={k}
                          disabled={terkunci}
                          onClick={() => tekan(b, k)}
                          aria-selected={dipilih}
                          aria-label={nomor !== undefined ? `Kursi ${nomor}, baris ${b + 1} kolom ${k + 1}` : `Petak kosong baris ${b + 1} kolom ${k + 1}, tambah kursi`}
                          className={gabung(
                            "flex size-10 items-center justify-center rounded-md font-mono text-xs transition-colors duration-150 ease-keluar disabled:cursor-default",
                            nomor !== undefined
                              ? gabung(
                                  "border bg-permukaan text-tinta shadow-kecil",
                                  dipilih ? "border-aksen outline-2 outline-offset-1 outline-aksen" : nomorGanda.has(nomor) ? "border-bahaya" : "border-garis-isian hover:border-tinta-kedua",
                                )
                              : gabung("border border-dashed text-tinta-redup", dipilih ? "border-aksen" : "border-garis-kuat", !terkunci && "hover:border-tinta-kedua hover:text-tinta"),
                          )}
                        >
                          {nomor ?? (terkunci ? "" : <Plus size={12} strokeWidth={1.5} aria-hidden />)}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {galatKursi.length > 0 && (
            <Catatan jenis="bahaya" peran="alert">
              {[...new Set(galatKursi)].join(" ")}
            </Catatan>
          )}

          {!terkunci && (
            <>
              <div className="flex flex-col gap-3 border-t border-garis pt-4">
                {pilih && nomorDipilih !== undefined ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <Isian
                      label="Nomor kursi terpilih"
                      value={nomorDipilih}
                      maxLength={4}
                      onChange={(e) => setPeta({ ...peta, [pilih]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
                      kelasBungkus="w-40"
                      className="font-mono"
                      petunjuk="Huruf dan angka, paling banyak 4"
                    />
                    <Tombol varian="kedua" onClick={hapusDipilih} className="mb-7">
                      Jadikan lorong
                    </Tombol>
                  </div>
                ) : (
                  <p className="text-sm text-tinta-kedua">Ketuk kursi untuk mengganti nomornya atau menjadikannya lorong. Ketuk petak kosong untuk menambah kursi.</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-garis pt-4">
                <div className="flex items-center gap-1">
                  <Tombol varian="kedua" ukuran="baris" disabled={baris <= 1} onClick={() => setBaris(baris - 1)} aria-label="Kurangi satu baris">
                    <Minus size={16} strokeWidth={1.5} aria-hidden />
                  </Tombol>
                  <span className="min-w-20 text-center text-sm">
                    <span className="font-mono">{baris}</span> baris
                  </span>
                  <Tombol varian="kedua" ukuran="baris" disabled={baris >= BARIS_MAKS} onClick={() => setBaris(baris + 1)} aria-label="Tambah satu baris">
                    <Plus size={16} strokeWidth={1.5} aria-hidden />
                  </Tombol>
                </div>
                <div className="flex items-center gap-1">
                  <Tombol varian="kedua" ukuran="baris" disabled={kolom <= 1} onClick={() => setKolom(kolom - 1)} aria-label="Kurangi satu kolom">
                    <Minus size={16} strokeWidth={1.5} aria-hidden />
                  </Tombol>
                  <span className="min-w-20 text-center text-sm">
                    <span className="font-mono">{kolom}</span> kolom
                  </span>
                  <Tombol varian="kedua" ukuran="baris" disabled={kolom >= KOLOM_MAKS} onClick={() => setKolom(kolom + 1)} aria-label="Tambah satu kolom">
                    <Plus size={16} strokeWidth={1.5} aria-hidden />
                  </Tombol>
                </div>
                <Tombol varian="halus" ukuran="kecil" onClick={() => setPeta(nomoriUlang(peta, baris, kolom))}>
                  Nomori ulang
                </Tombol>
              </div>
            </>
          )}
        </section>

        <div className="flex flex-col-reverse gap-2 sm:flex-row lg:col-start-1 lg:row-start-2">
          <Tombol type="submit" tunda={tunda}>
            {awal ? "Simpan perubahan" : "Simpan denah"}
          </Tombol>
          <TautanTombol href="/admin/denah" varian="halus">
            Batal
          </TautanTombol>
        </div>
      </form>
    </SegarSaatKembali>
  );
}
