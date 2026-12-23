"use client";

import { CircleAlert, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type ReactNode } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { Isian, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, SegarSaatKembali, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Catatan } from "@/komponen/ui/status";
import { Bagian } from "@/komponen/ui/tata";
import { Tombol } from "@/komponen/ui/tombol";
import type { GalatKolom } from "@/lib/galat";
import { aksiUbahAturan } from "./aksi";

const KUNCI_ANGKA = [
  "menitKunciKursi",
  "maksPesananBelumBayar",
  "hariMasaJual",
  "menitTutupPenjualanWeb",
  "jamRefundAtas",
  "jamRefundBawah",
  "persenRefundAtas",
  "persenRefundTengah",
  "persenRefundBawah",
  "persenRefundDibatalkanPo",
] as const;
type KunciAngka = (typeof KUNCI_ANGKA)[number];

export type AngkaAturan = Record<KunciAngka, number>;
export type KhususAwal = { kotaAsalId: number; kotaTujuanId: number; hari: number };
export type KotaPilihan = { id: number; nama: string; aktif: boolean };

type Isi = Record<KunciAngka, string>;
type Baris = { kunci: number; asal: string; tujuan: string; hari: string };
type KolomBaris = "kotaAsalId" | "kotaTujuanId" | "hari";

/** Batas dari skema di server (`masaJualKhusus` maksimal 100 baris). */
const MAKS_PENGECUALIAN = 100;

/**
 * Teks isian menjadi angka. Kosong atau bukan angka menjadi null, supaya server yang menjelaskan
 * salahnya ("harus berupa angka"). Koma desimal diterima supaya "1,5" dijawab "harus bilangan bulat".
 */
function angka(teks: string): number | null {
  const rapi = teks.trim().replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(rapi) ? Number(rapi) : null;
}

type PropsAngka = { nama: KunciAngka; isi: Isi; set: (nama: KunciAngka, nilai: string) => void; galat: GalatKolom };

/** Isian angka berlabel. Kotaknya dibuat pendek karena isinya paling banyak empat digit; petunjuk dan galat tetap selebar bagian. */
function IsianAngka({ label, satuan, petunjuk, nama, isi, set, galat }: PropsAngka & { label: string; satuan: string; petunjuk: string }) {
  return (
    <Isian
      label={label}
      name={nama}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      required
      value={isi[nama]}
      onChange={(e) => set(nama, e.target.value)}
      akhiran={satuan}
      petunjuk={petunjuk}
      galat={galat[nama]}
      kelasBungkus="[&>div]:w-40"
      className="font-mono"
    />
  );
}

/** Isian angka di tengah kalimat. Galatnya ditulis di bawah baris, bukan di bawah kotak yang sempit. */
function AngkaSebaris({ label, satuan, idGalat, nama, isi, set, galat }: PropsAngka & { label: string; satuan: string; idGalat: string }) {
  const salah = Boolean(galat[nama]?.length);
  return (
    <Isian
      label={label}
      labelTersembunyi
      name={nama}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      required
      value={isi[nama]}
      onChange={(e) => set(nama, e.target.value)}
      akhiran={satuan}
      kelasBungkus="w-28 shrink-0"
      className="font-mono"
      aria-invalid={salah || undefined}
      aria-describedby={salah ? idGalat : undefined}
    />
  );
}

/** Satu baris tabel refund: kondisi di kiri, dana kembali di kanan, galat di bawah keduanya. */
function BarisRefund({ kondisi, dana, galat }: { kondisi: ReactNode; dana: ReactNode; galat: { id: string; pesan: string[] | undefined }[] }) {
  return (
    <li className="flex flex-col gap-3 py-4 last:pb-0 max-md:first:pt-0 md:grid md:grid-cols-[minmax(0,1fr)_18rem] md:items-center md:gap-x-6">
      <div className="flex flex-wrap items-center gap-2">{kondisi}</div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-sm text-tinta-kedua md:hidden">Dana kembali</span>
        {dana}
      </div>
      {galat.map((g) =>
        g.pesan && g.pesan.length > 0 ? (
          <p key={g.id} id={g.id} className="flex items-start gap-1.5 text-sm text-bahaya md:col-span-2">
            <CircleAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />
            <span>{g.pesan.join(" ")}</span>
          </p>
        ) : null,
      )}
    </li>
  );
}

function IsiFormAturan({ awal, khusus, kota }: { awal: AngkaAturan; khusus: KhususAwal[]; kota: KotaPilihan[] }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const idDasar = useId();
  const idGalat = (nama: KunciAngka) => `${idDasar}-${nama}`;

  const [isi, setIsi] = useState<Isi>(() => Object.fromEntries(KUNCI_ANGKA.map((k) => [k, String(awal[k])])) as Isi);
  const set = (nama: KunciAngka, nilai: string) => setIsi((s) => ({ ...s, [nama]: nilai }));

  const urut = useRef(khusus.length);
  const refTambah = useRef<HTMLButtonElement>(null);
  const [baris, setBaris] = useState<Baris[]>(() =>
    khusus.map((m, i) => ({ kunci: i, asal: String(m.kotaAsalId), tujuan: String(m.kotaTujuanId), hari: String(m.hari) })),
  );
  /** Baris yang baru ditambahkan: fokus pindah ke isian pertamanya. */
  const [barisBaru, setBarisBaru] = useState<number | null>(null);
  /**
   * Server menandai galat menurut nomor urut baris saat dikirim. Urutan itu disimpan,
   * supaya galat tetap menempel di baris yang benar setelah baris lain dihapus.
   */
  const [urutanKirim, setUrutanKirim] = useState<number[]>([]);

  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiUbahAturan, {
    onBerhasil: (d) => {
      tampil(d.pesan);
      router.refresh();
    },
  });

  const galatBaris = (b: Baris, kolom: KolomBaris) => {
    const i = urutanKirim.indexOf(b.kunci);
    return i < 0 ? undefined : galat[`masaJualKhusus.${i}.${kolom}`];
  };
  const namaKota = (id: string) => kota.find((k) => String(k.id) === id)?.nama ?? "";
  const ubahBaris = (kunci: number, ubah: Partial<Baris>) => setBaris((semua) => semua.map((b) => (b.kunci === kunci ? { ...b, ...ubah } : b)));

  function tambahBaris() {
    const kunci = urut.current++;
    setBaris((semua) => [...semua, { kunci, asal: "", tujuan: "", hari: "" }]);
    setBarisBaru(kunci);
  }

  function hapusBaris(kunci: number) {
    // Tombol hapus ikut hilang bersama barisnya, jadi fokus dipindah ke tombol tambah.
    refTambah.current?.focus();
    setBaris((semua) => semua.filter((b) => b.kunci !== kunci));
  }

  const propsAngka = { isi, set, galat };
  const jamBawah = isi.jamRefundBawah.trim() || "…";
  const jamAtas = isi.jamRefundAtas.trim() || "…";

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        setUrutanKirim(baris.map((b) => b.kunci));
        kirim({
          ...Object.fromEntries(KUNCI_ANGKA.map((k) => [k, angka(isi[k])])),
          masaJualKhusus: baris.map((b) => ({
            kotaAsalId: b.asal ? Number(b.asal) : null,
            kotaTujuanId: b.tujuan ? Number(b.tujuan) : null,
            hari: angka(b.hari),
          })),
        });
      }}
    >
      <GalatForm pesan={pesan} />

      <Bagian judul="Kunci kursi" keterangan="Kursi yang dipilih ditahan untuk satu pesanan sampai dibayar. Bila waktunya habis sebelum pembayaran masuk, kursi dilepas dan bisa dipilih orang lain.">
        <IsianAngka label="Lama kursi dikunci" satuan="menit" petunjuk="1 sampai 120 menit sejak pesanan dibuat" nama="menitKunciKursi" {...propsAngka} />
        <IsianAngka
          label="Pesanan belum dibayar per pemesan"
          satuan="pesanan"
          petunjuk="1 sampai 20. Dihitung per email, nomor telepon, akun, dan perangkat, supaya kursi tidak ditahan massal tanpa dibeli"
          nama="maksPesananBelumBayar"
          {...propsAngka}
        />
      </Bagian>

      <Bagian judul="Masa jual" keterangan="Tiket bisa dibeli paling awal sekian hari sebelum tanggal berangkat.">
        <IsianAngka label="Masa jual umum" satuan="hari" petunjuk="1 sampai 365 hari" nama="hariMasaJual" {...propsAngka} />

        <div className="flex flex-col gap-4 border-t border-garis pt-5">
          <div className="flex flex-col gap-1">
            <h3 className="font-medium text-tinta">Pengecualian per pasangan kota</h3>
            <p className="text-sm text-tinta-kedua">
              Pasangan kota di daftar ini memakai masa jualnya sendiri, bukan masa jual umum. Berlaku searah, jadi arah sebaliknya diisi tersendiri.
            </p>
          </div>
          {galat.masaJualKhusus && (
            <Catatan jenis="bahaya" peran="alert">
              {galat.masaJualKhusus.join(" ")}
            </Catatan>
          )}
          {baris.length === 0 ? (
            <p className="text-sm text-tinta-kedua">Belum ada pengecualian. Semua pasangan kota memakai masa jual umum.</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {baris.map((b, i) => {
                const asal = namaKota(b.asal);
                const tujuan = namaKota(b.tujuan);
                const sebutan = asal && tujuan ? `${asal} ke ${tujuan}` : `ke-${i + 1}`;
                return (
                  <li key={b.kunci}>
                    <div role="group" aria-label={`Pengecualian ${sebutan}`} className="flex flex-col gap-3 rounded-kontrol border border-garis bg-latar p-3 md:p-4">
                      <div className="flex items-center justify-between gap-3">
                        {asal && tujuan ? (
                          <PasanganKota asal={asal} tujuan={tujuan} className="min-w-0 text-sm font-medium text-tinta" />
                        ) : (
                          <span className="text-sm text-tinta-kedua">Pasangan kota belum dipilih</span>
                        )}
                        <Tombol varian="bahaya-halus" ukuran="baris" onClick={() => hapusBaris(b.kunci)} aria-label={`Hapus pengecualian ${sebutan}`}>
                          <Trash2 size={16} strokeWidth={1.5} aria-hidden />
                        </Tombol>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_9rem] sm:items-start">
                        <Pilihan
                          label="Kota asal"
                          value={b.asal}
                          onChange={(e) => ubahBaris(b.kunci, { asal: e.target.value })}
                          required
                          autoFocus={b.kunci === barisBaru}
                          galat={galatBaris(b, "kotaAsalId")}
                        >
                          <option value="">Pilih kota</option>
                          {kota
                            .filter((k) => k.aktif || String(k.id) === b.asal)
                            .map((k) => (
                              <option key={k.id} value={k.id} disabled={String(k.id) === b.tujuan}>
                                {k.nama}
                                {k.aktif ? "" : " (nonaktif)"}
                              </option>
                            ))}
                        </Pilihan>
                        <Pilihan
                          label="Kota tujuan"
                          value={b.tujuan}
                          onChange={(e) => ubahBaris(b.kunci, { tujuan: e.target.value })}
                          required
                          galat={galatBaris(b, "kotaTujuanId")}
                        >
                          <option value="">Pilih kota</option>
                          {kota
                            .filter((k) => k.aktif || String(k.id) === b.tujuan)
                            .map((k) => (
                              <option key={k.id} value={k.id} disabled={String(k.id) === b.asal}>
                                {k.nama}
                                {k.aktif ? "" : " (nonaktif)"}
                              </option>
                            ))}
                        </Pilihan>
                        <Isian
                          label="Masa jual"
                          type="text"
                          inputMode="numeric"
                          autoComplete="off"
                          required
                          value={b.hari}
                          onChange={(e) => ubahBaris(b.kunci, { hari: e.target.value })}
                          akhiran="hari"
                          galat={galatBaris(b, "hari")}
                          kelasBungkus="max-sm:[&>div]:w-40"
                          className="font-mono"
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          <div>
            <Tombol
              ref={refTambah}
              varian="kedua"
              ukuran="kecil"
              disabled={baris.length >= MAKS_PENGECUALIAN}
              ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />}
              onClick={tambahBaris}
            >
              Tambah pengecualian
            </Tombol>
          </div>
        </div>
      </Bagian>

      <Bagian
        judul="Batas penjualan web"
        keterangan="Penjualan lewat web ditutup sekian menit sebelum bus berangkat dari kota naik penumpang. Loket tetap bisa menjual sampai bus meninggalkan kota itu."
      >
        <IsianAngka label="Tutup sebelum bus berangkat" satuan="menit" petunjuk="0 sampai 1440 menit" nama="menitTutupPenjualanWeb" {...propsAngka} />
      </Bagian>

      <Bagian judul="Refund" keterangan="Batas waktu dihitung dari jam berangkat di kota naik penumpang, dan persentasenya dari harga ruas yang dibeli.">
        <div className="flex flex-col">
          <div aria-hidden className="hidden grid-cols-[minmax(0,1fr)_18rem] gap-x-6 border-b border-garis pb-3 text-xs font-medium text-tinta-kedua md:grid">
            <span>Kondisi</span>
            <span>Dana kembali dari harga tiket</span>
          </div>
          <ul className="flex flex-col divide-y divide-garis">
            <BarisRefund
              kondisi={
                <>
                  <div className="flex items-center gap-2">
                    <span>Lebih dari</span>
                    <AngkaSebaris label="Batas jam atas" satuan="jam" idGalat={idGalat("jamRefundAtas")} nama="jamRefundAtas" {...propsAngka} />
                  </div>
                  <span>sebelum berangkat</span>
                </>
              }
              dana={<AngkaSebaris label="Dana kembali bila batal lebih awal dari batas jam atas" satuan="%" idGalat={idGalat("persenRefundAtas")} nama="persenRefundAtas" {...propsAngka} />}
              galat={[
                { id: idGalat("jamRefundAtas"), pesan: galat.jamRefundAtas },
                { id: idGalat("persenRefundAtas"), pesan: galat.persenRefundAtas },
              ]}
            />
            <BarisRefund
              kondisi={
                <div className="flex flex-col gap-0.5">
                  <span>
                    <span className="font-mono">{jamBawah}</span> sampai <span className="font-mono">{jamAtas}</span> jam sebelum berangkat
                  </span>
                  <span className="text-xs text-tinta-redup">Mengikuti batas jam di baris pertama dan ketiga</span>
                </div>
              }
              dana={<AngkaSebaris label="Dana kembali bila batal di antara kedua batas jam" satuan="%" idGalat={idGalat("persenRefundTengah")} nama="persenRefundTengah" {...propsAngka} />}
              galat={[{ id: idGalat("persenRefundTengah"), pesan: galat.persenRefundTengah }]}
            />
            <BarisRefund
              kondisi={
                <>
                  <div className="flex items-center gap-2">
                    <span>Kurang dari</span>
                    <AngkaSebaris label="Batas jam bawah" satuan="jam" idGalat={idGalat("jamRefundBawah")} nama="jamRefundBawah" {...propsAngka} />
                  </div>
                  <span>atau tidak hadir</span>
                </>
              }
              dana={<AngkaSebaris label="Dana kembali bila batal lebih mepet dari batas jam bawah atau tidak hadir" satuan="%" idGalat={idGalat("persenRefundBawah")} nama="persenRefundBawah" {...propsAngka} />}
              galat={[
                { id: idGalat("jamRefundBawah"), pesan: galat.jamRefundBawah },
                { id: idGalat("persenRefundBawah"), pesan: galat.persenRefundBawah },
              ]}
            />
            <BarisRefund
              kondisi={<span>Perjalanan dibatalkan PO</span>}
              dana={
                <>
                  <AngkaSebaris label="Dana kembali bila perjalanan dibatalkan PO" satuan="%" idGalat={idGalat("persenRefundDibatalkanPo")} nama="persenRefundDibatalkanPo" {...propsAngka} />
                  <span className="text-sm text-tinta-kedua">termasuk biaya layanan</span>
                </>
              }
              galat={[{ id: idGalat("persenRefundDibatalkanPo"), pesan: galat.persenRefundDibatalkanPo }]}
            />
          </ul>
        </div>
      </Bagian>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Tombol type="submit" tunda={tunda}>
          Simpan aturan
        </Tombol>
      </div>
    </form>
  );
}

/**
 * Aturan layanan: kunci kursi, batas pesanan belum dibayar, masa jual, batas penjualan web, dan refund (PRD "Aturan bisnis").
 * Aturan tidak bisa ditambah atau dihapus; hanya nilainya yang diubah, lalu disimpan sekaligus.
 */
export function FormAturan(props: { awal: AngkaAturan; khusus: KhususAwal[]; kota: KotaPilihan[] }) {
  return (
    <SegarSaatKembali>
      <IsiFormAturan {...props} />
    </SegarSaatKembali>
  );
}
