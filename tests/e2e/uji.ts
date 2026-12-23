/**
 * `test` untuk semua tes peramban. Sama dengan milik Playwright, ditambah penjaga: tes gagal
 * bila halaman melempar galat yang tidak ditangkap atau menulis galat ke konsol.
 *
 * Galat semacam itu (hidrasi React yang tidak cocok, skrip yang gagal dimuat, pengecualian di
 * komponen klien) sering tidak mengubah apa yang terlihat, sehingga tanpa penjaga ini tes
 * tetap lolos. Pasangannya di sisi server adalah tests/e2e/log-server.akhir.ts.
 */
import { expect, test as dasar, type BrowserContext } from "@playwright/test";

/**
 * Peramban mencatat setiap jawaban 401, 403, dan 404 sebagai galat konsol. Untuk alamat halaman,
 * jawaban itu memang diminta tes (hak akses, pesanan yang tidak ada). Untuk berkas aset tidak:
 * skrip, gaya, atau gambar yang hilang adalah cacat.
 */
function jawabanYangDiminta(teks: string, alamat: string): boolean {
  if (!/^Failed to load resource: the server responded with a status of (401|403|404)\b/.test(teks)) return false;
  let jalur: string;
  try {
    jalur = new URL(alamat).pathname;
  } catch {
    return false;
  }
  return !jalur.startsWith("/_next/") && !/\.[a-z0-9]{2,5}$/i.test(jalur);
}

/** Mengumpulkan galat peramban dari semua halaman di satu konteks. Larik yang dikembalikan terus bertambah. */
export function pantauGalat(konteks: BrowserContext, galat: string[] = []): string[] {
  konteks.on("weberror", (kejadian) => {
    galat.push(`galat tak tertangkap: ${kejadian.error().message}`);
  });
  konteks.on("console", (pesan) => {
    if (pesan.type() !== "error") return;
    const alamat = pesan.location().url;
    if (jawabanYangDiminta(pesan.text(), alamat)) return;
    galat.push(`konsol: ${pesan.text()} (${alamat})`);
  });
  return galat;
}

export const test = dasar.extend<{ penjagaPeramban: void }>({
  penjagaPeramban: [
    async ({ browser, context }, pakai) => {
      const galat = pantauGalat(context);
      // Konteks yang dibuat tes sendiri (pembeli kedua, sesi peran lain) ikut dipantau.
      const buatKonteks = browser.newContext;
      browser.newContext = async (opsi) => {
        const konteks = await buatKonteks.call(browser, opsi);
        pantauGalat(konteks, galat);
        return konteks;
      };
      try {
        await pakai();
      } finally {
        browser.newContext = buatKonteks;
      }
      expect(galat, `Peramban mencatat ${galat.length} galat selama tes:\n${galat.join("\n")}`).toEqual([]);
    },
    { auto: true },
  ],
});
