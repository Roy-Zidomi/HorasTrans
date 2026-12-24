/**
 * Penjaga galat peramban (tests/e2e/uji.ts) harus benar-benar menangkap galat; penjaga yang
 * diam-diam tidak bekerja lebih buruk daripada tidak ada penjaga.
 *
 * Berkas ini sengaja memakai `test` asli Playwright, supaya galat buatan di bawah tidak
 * menggagalkannya lewat penjaga yang sedang diuji.
 */
import { expect, test } from "@playwright/test";
import { pantauGalat } from "./uji";

test("penjaga peramban mencatat galat tak tertangkap, galat konsol, dan aset yang hilang, tetapi bukan jawaban 404 untuk halaman", async ({ context, page }) => {
  const galat = pantauGalat(context);

  await page.goto("/staf/tanpa-akses");
  await page.evaluate(() => {
    console.error("galat konsol buatan");
    setTimeout(() => {
      throw new Error("lemparan buatan");
    }, 0);
  });
  await expect.poll(() => galat.length).toBe(2);
  expect(galat.filter((baris) => baris.startsWith("konsol: galat konsol buatan"))).toHaveLength(1);
  expect(galat).toContain("galat tak tertangkap: lemparan buatan");

  // Halaman yang tidak ada: peramban mencatat 404 di konsol, penjaga mengabaikannya.
  const jawaban = await page.goto("/alamat-yang-tidak-ada");
  expect(jawaban?.status()).toBe(404);

  // Aset yang tidak ada: dihitung sebagai galat.
  await page.evaluate(() => fetch("/_next/static/berkas-yang-tidak-ada.js").then(() => undefined));
  await expect.poll(() => galat.length).toBe(3);
  expect(galat[2]).toContain("/_next/static/berkas-yang-tidak-ada.js");
});

test("audit temuan 13: peramban menolak skrip, gambar, bingkai, dan sambungan ke asal lain, dan penjaga mencatat tiap penolakan", async ({ context, page }) => {
  const galat = pantauGalat(context);
  // Bila kebijakannya bocor, permintaan ke luar tetap tidak pernah meninggalkan mesin ini.
  await page.route(/^https:\/\/luar\.invalid\//, (rute) => rute.abort());
  await page.goto("/");
  expect(galat).toEqual([]);

  const ditolak = await page.evaluate(async () => {
    const pelanggaran: string[] = [];
    document.addEventListener("securitypolicyviolation", (e) => pelanggaran.push(e.effectiveDirective));
    const skrip = document.createElement("script");
    skrip.src = "https://luar.invalid/x.js";
    const gambar = document.createElement("img");
    gambar.src = "https://luar.invalid/x.png";
    const bingkai = document.createElement("iframe");
    bingkai.src = "https://luar.invalid/";
    document.body.append(skrip, gambar, bingkai);
    await fetch("https://luar.invalid/kirim", { method: "POST", body: "data" }).catch(() => undefined);
    await new Promise((selesai) => setTimeout(selesai, 300));
    return pelanggaran.sort();
  });
  expect(ditolak).toEqual(["connect-src", "frame-src", "img-src", "script-src-elem"]);

  // Tiap penolakan tercetak di konsol, jadi halaman yang kelak memuat sesuatu dari luar menggagalkan tesnya.
  await expect.poll(() => galat.filter((baris) => /Content Security Policy/i.test(baris)).length).toBeGreaterThanOrEqual(4);
});
