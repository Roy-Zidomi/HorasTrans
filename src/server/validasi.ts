import { z } from "zod";
import { GalatValidasi, type GalatKolom } from "@/lib/galat";
import { jamSah, tanggalSah } from "@/lib/waktu";

/**
 * Memvalidasi masukan di server. Melempar GalatValidasi dengan pesan per kolom;
 * kunci kolom memakai titik untuk isian bersarang, misalnya "kota.1.menitTempuh".
 */
export function urai<S extends z.ZodType>(skema: S, masukan: unknown): z.output<S> {
  const hasil = skema.safeParse(masukan);
  if (hasil.success) return hasil.data;
  const kolom: GalatKolom = {};
  for (const isu of hasil.error.issues) {
    const kunci = isu.path.length > 0 ? isu.path.join(".") : "_";
    (kolom[kunci] ??= []).push(isu.message);
  }
  throw new GalatValidasi(kolom);
}

/** Teks wajib, dipangkas, dengan batas panjang. */
export const teks = (label: string, maks = 100) =>
  z
    .string({ error: `${label} wajib diisi.` })
    .trim()
    .min(1, `${label} wajib diisi.`)
    .max(maks, `${label} maksimal ${maks} karakter.`);

/** Teks boleh kosong; teks kosong menjadi null. */
export const teksOpsional = (label: string, maks = 200) =>
  z
    .string({ error: `${label} harus berupa teks.` })
    .trim()
    .max(maks, `${label} maksimal ${maks} karakter.`)
    .nullish()
    .transform((v) => (v ? v : null));

export const bilangan = (label: string, min: number, maks: number) =>
  z
    .number({ error: `${label} harus berupa angka.` })
    .int(`${label} harus bilangan bulat.`)
    .min(min, `${label} minimal ${min}.`)
    .max(maks, `${label} maksimal ${maks}.`);

/** Id baris yang dipilih dari daftar. */
export const idPilihan = (label: string) =>
  z.number({ error: `Pilih ${label}.` }).int(`Pilih ${label}.`).positive(`Pilih ${label}.`);

export const idData = z.number({ error: "Data tidak dikenali." }).int("Data tidak dikenali.").positive("Data tidak dikenali.");

export const tanggal = (label: string) =>
  z.string({ error: `${label} wajib diisi.` }).refine(tanggalSah, `${label} bukan tanggal yang sah.`);

export const tanggalOpsional = (label: string) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || tanggalSah(v), `${label} bukan tanggal yang sah.`);

/** Jam "HH:MM" (24 jam). */
export const jam = (label: string) =>
  z
    .string({ error: `${label} wajib diisi.` })
    .refine(jamSah, `${label} harus berformat JJ:MM, misalnya 07:00.`)
    .transform((v) => v.slice(0, 5));

export const email = z
  .string({ error: "Email wajib diisi." })
  .trim()
  .toLowerCase()
  .min(1, "Email wajib diisi.")
  .max(254, "Email terlalu panjang.")
  .pipe(z.email("Format email belum benar, misalnya nama@contoh.com."));

/** Nomor telepon Indonesia; disimpan sebagai E.164 (+62...). */
export const telepon = z
  .string({ error: "Nomor telepon wajib diisi." })
  .trim()
  .transform((v) => v.replace(/[\s().-]/g, ""))
  .transform((v) => (v.startsWith("0") ? `+62${v.slice(1)}` : v.startsWith("62") ? `+${v}` : v))
  .refine((v) => /^\+628\d{7,12}$/.test(v), "Nomor telepon belum benar, misalnya 0812 3456 7890.");

/** Huruf dari bahasa apa pun, spasi, dan tanda yang lazim di nama: titik, koma, apostrof, tanda hubung. */
const POLA_NAMA = /^[\p{L}\p{M}][\p{L}\p{M} .,'’-]*$/u;

/** Nama orang (pemesan atau penumpang): 2 sampai 80 karakter, spasi berlebih dirapikan. */
export const namaOrang = (label: string) =>
  z
    .string({ error: `${label} wajib diisi.` })
    .trim()
    .min(2, `${label} minimal 2 huruf.`)
    .max(80, `${label} maksimal 80 karakter.`)
    .regex(POLA_NAMA, `${label} hanya boleh berisi huruf, spasi, titik, dan tanda hubung.`)
    .transform((v) => v.replace(/\s+/g, " "));

/** Id yang datang dari klien tidak dipercaya tipenya; pastikan bilangan bulat positif. */
export function sebagaiId(nilai: unknown): number {
  return urai(idData, nilai);
}

export { z };
