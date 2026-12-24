import { expect, type Locator, type Page } from "@playwright/test";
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

/**
 * Mengosongkan data penjualan dan operasional di basis data e2e: pesanan, tiket, pembayaran,
 * refund, kiriman, pindai, penugasan kru, setoran kas, rekonsiliasi, dan catatan adapter tiruan.
 * Data master dan akun tidak disentuh.
 *
 * Tes penjualan berjalan lebih dulu pada basis data yang sama dan meninggalkan pesanan. Tes panel
 * yang mensyaratkan "belum ada tiket aktif" memanggil ini, supaya hasilnya sama saat dijalankan
 * sendiri maupun bersama tes lain.
 */
export async function kosongkanPenjualan(): Promise<void> {
  await kueri("TRUNCATE pesanan, tiket, pembayaran, refund, pengiriman, peristiwa_pesanan, notifikasi_pembayaran, pindai, penugasan_kru, setoran_kas, rekonsiliasi_harian, gateway_tiruan, pesan_tiruan, peringatan, detak_worker");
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

/**
 * Isian berlabel persis `label` yang sedang tampak.
 *
 * Next.js menyimpan halaman yang baru ditinggalkan di DOM dalam keadaan tersembunyi,
 * jadi pencari label biasa bisa menemukan isian halaman sebelumnya (misalnya kotak
 * "Cari nomor polisi" saat mencari "Nomor polisi"). Pencari berbasis peran sudah
 * mengabaikan elemen tersembunyi; pencari label dan teks harus disaring sendiri.
 */
export function isian(akar: Page | Locator, label: string): Locator {
  return akar.getByLabel(label, { exact: true }).filter({ visible: true });
}

/** Teks yang sedang tampak. */
export function tampak(akar: Page | Locator, teks: string | RegExp): Locator {
  return akar.getByText(teks).filter({ visible: true });
}

/** Pemberitahuan singkat setelah aksi berhasil. */
export async function tungguPemberitahuan(page: Page, teks: string | RegExp): Promise<void> {
  await expect(page.getByRole("status").filter({ hasText: teks }).first()).toBeVisible();
}

/**
 * Menjalankan pemeriksaan pada tampilan akhir halaman, tanpa animasi masuk. Di tengah animasi
 * teks masih setengah tembus pandang, dan bagian halaman yang datang menyusul memulai animasinya
 * sendiri, sehingga pemeriksaan kontras bisa menilai keadaan yang hanya ada sepersekian detik.
 * Dengan prefers-reduced-motion, gaya di globals.css membuat tiap animasi langsung berada di
 * keadaan akhirnya; warna dan tata letak akhirnya sama.
 */
export async function padaTampilanAkhir<T>(page: Page, periksa: () => Promise<T>): Promise<T> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  try {
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))).then(() => undefined));
    return await periksa();
  } finally {
    await page.emulateMedia({ reducedMotion: null });
  }
}

/** Lebar isi halaman tidak boleh melebihi layar: tidak ada geser ke samping di ponsel. */
export async function tanpaGeserSamping(page: Page): Promise<void> {
  const lebih = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(lebih, "isi halaman melebar melewati layar").toBeLessThanOrEqual(1);
}
