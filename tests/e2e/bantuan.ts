import { expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { hariIniWib, tambahHari } from "@/lib/waktu";
import { BERKAS_AKUN, URL_E2E, type AkunE2e, type PeranStaf } from "./lingkungan";

export function bacaAkun(): Record<PeranStaf, AkunE2e> {
  return JSON.parse(readFileSync(BERKAS_AKUN, "utf8")) as Record<PeranStaf, AkunE2e>;
}

/** Menjalankan kueri langsung ke basis data e2e, untuk memeriksa apa yang benar-benar tersimpan. */
export async function kueri<T extends Record<string, unknown>>(teks: string, param: (string | number)[] = []): Promise<T[]> {
  const sql = postgres(URL_E2E, { max: 1, onnotice: () => {} });
  try {
    return (await sql.unsafe(teks, param)) as unknown as T[];
  } finally {
    await sql.end({ timeout: 5 });
  }
}

export async function hitung(teks: string, param: (string | number)[] = []): Promise<number> {
  const baris = await kueri<{ n: number }>(teks, param);
  return Number(baris[0]?.n ?? 0);
}

/** Tanggal pertama dan terakhir bulan depan (WIB): "jadwal satu bulan" berarti satu bulan kalender penuh. */
export function bulanDepan(): { dari: string; sampai: string; jumlahHari: number } {
  const [tahun, bulan] = hariIniWib().split("-").map(Number) as [number, number];
  const t = bulan === 12 ? tahun + 1 : tahun;
  const b = bulan === 12 ? 1 : bulan + 1;
  const dari = `${t}-${String(b).padStart(2, "0")}-01`;
  const awalBerikut = b === 12 ? `${t + 1}-01-01` : `${t}-${String(b + 1).padStart(2, "0")}-01`;
  const sampai = tambahHari(awalBerikut, -1);
  return { dari, sampai, jumlahHari: Number(sampai.slice(8)) };
}

/** Pemberitahuan singkat setelah aksi berhasil. */
export async function tungguPemberitahuan(page: Page, teks: string | RegExp): Promise<void> {
  await expect(page.getByRole("status").filter({ hasText: teks }).first()).toBeVisible();
}

/** Lebar isi halaman tidak boleh melebihi layar: tidak ada geser ke samping di ponsel. */
export async function tanpaGeserSamping(page: Page): Promise<void> {
  const lebih = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(lebih, "isi halaman melebar melewati layar").toBeLessThanOrEqual(1);
}
