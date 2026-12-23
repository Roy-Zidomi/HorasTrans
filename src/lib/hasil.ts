import type { GalatKolom } from "./galat";

export type GagalAksi = { ok: false; kode: string; pesan: string; kolom?: GalatKolom };

/** Bentuk jawaban semua server action, supaya form menanganinya dengan cara yang sama. */
export type HasilAksi<T = undefined> = { ok: true; pesan?: string; data: T } | GagalAksi;
