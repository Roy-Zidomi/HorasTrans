/**
 * Alamat halaman alur pemesanan. Pilihan penumpang (ruas, kursi, titik naik dan turun) dibawa di
 * URL, bukan di memori peramban, supaya tidak hilang saat penumpang masuk akun, memuat ulang
 * halaman, atau membuka tautan yang sama di perangkat lain (P-04).
 */
import { MAKS_PENUMPANG, BAGIAN_HARI, type BagianHari } from "./penjualan";
import { tanggalSah } from "./waktu";

type Param = string | string[] | undefined;

const satu = (nilai: Param): string => (Array.isArray(nilai) ? nilai[0] : nilai)?.trim() ?? "";

function bilangan(nilai: Param, min: number, maks: number): number | null {
  const teks = satu(nilai);
  if (!/^\d{1,9}$/.test(teks)) return null;
  const n = Number(teks);
  return n >= min && n <= maks ? n : null;
}

function kueri(isi: Record<string, string | number | null | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(isi)) if (v !== null && v !== undefined && v !== "") p.set(k, String(v));
  const teks = p.toString();
  return teks ? `?${teks}` : "";
}

// ---------------------------------------------------------------------------
// Pencarian
// ---------------------------------------------------------------------------

export type ParamCari = {
  asal: number | null;
  tujuan: number | null;
  tanggal: string | null;
  penumpang: number;
  urut: "jam" | "harga";
  waktu: BagianHari[];
  kelas: number | null;
};

export function bacaCari(sp: Record<string, Param>): ParamCari {
  const tanggal = satu(sp.tanggal);
  const waktu = satu(sp.waktu)
    .split(",")
    .filter((w): w is BagianHari => (BAGIAN_HARI as readonly string[]).includes(w));
  return {
    asal: bilangan(sp.asal, 1, 999_999_999),
    tujuan: bilangan(sp.tujuan, 1, 999_999_999),
    tanggal: tanggalSah(tanggal) ? tanggal : null,
    penumpang: bilangan(sp.penumpang, 1, MAKS_PENUMPANG) ?? 1,
    urut: satu(sp.urut) === "harga" ? "harga" : "jam",
    waktu: BAGIAN_HARI.filter((b) => waktu.includes(b)),
    kelas: bilangan(sp.kelas, 1, 999_999_999),
  };
}

export function alamatCari(p: Partial<ParamCari>): string {
  return `/cari${kueri({
    asal: p.asal,
    tujuan: p.tujuan,
    tanggal: p.tanggal,
    penumpang: p.penumpang && p.penumpang > 1 ? p.penumpang : null,
    urut: p.urut === "harga" ? "harga" : null,
    waktu: p.waktu?.length ? p.waktu.join(",") : null,
    kelas: p.kelas,
  })}`;
}

// ---------------------------------------------------------------------------
// Pilih kursi dan data penumpang
// ---------------------------------------------------------------------------

const POLA_KURSI = /^[A-Z0-9]{1,4}$/;

/** "1a, 1B,1B" menjadi ["1A", "1B"]: huruf besar, tanpa kembar, paling banyak empat. */
export function bacaKursi(nilai: Param): string[] {
  const daftar = satu(nilai)
    .toUpperCase()
    .split(",")
    .map((k) => k.trim())
    .filter((k) => POLA_KURSI.test(k));
  return [...new Set(daftar)].slice(0, MAKS_PENUMPANG);
}

export type ParamRuas = { naik: number; turun: number };

export function bacaRuas(sp: Record<string, Param>): ParamRuas | null {
  const naik = bilangan(sp.naik, 0, 100);
  const turun = bilangan(sp.turun, 1, 100);
  return naik !== null && turun !== null && turun > naik ? { naik, turun } : null;
}

export function alamatKursi(perjalananId: number, p: ParamRuas & { penumpang?: number; kursi?: string[]; tn?: number | null; tt?: number | null }): string {
  return `/pesan/${perjalananId}${kueri({
    naik: p.naik,
    turun: p.turun,
    penumpang: p.penumpang && p.penumpang > 1 ? p.penumpang : null,
    kursi: p.kursi?.length ? p.kursi.join(",") : null,
    tn: p.tn,
    tt: p.tt,
  })}`;
}

export function alamatData(perjalananId: number, p: ParamRuas & { kursi: string[]; tn: number; tt: number }): string {
  return `/pesan/${perjalananId}/data${kueri({ naik: p.naik, turun: p.turun, kursi: p.kursi.join(","), tn: p.tn, tt: p.tt })}`;
}

export function bacaTitik(sp: Record<string, Param>): { tn: number | null; tt: number | null } {
  return { tn: bilangan(sp.tn, 1, 999_999_999), tt: bilangan(sp.tt, 1, 999_999_999) };
}

/** Halaman masuk dengan tujuan kembali, supaya pilihan kursi di alamat itu tetap ada setelah masuk. */
export function alamatMasuk(kembali: string, halaman: "masuk" | "daftar" = "masuk"): string {
  return `/${halaman}${kueri({ kembali: kembali === "/" ? null : kembali })}`;
}
