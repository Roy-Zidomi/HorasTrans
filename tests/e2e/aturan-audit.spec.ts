/**
 * Panel admin lewat peramban: aturan layanan, log audit (O-08), tarif, dan kelas bus (O-01, O-02).
 */
import { expect } from "@playwright/test";
import { hitung, isian, kueri, tungguPemberitahuan } from "./bantuan";
import { berkasSesi } from "./lingkungan";
import { test } from "./uji";

test.use({ storageState: berkasSesi("admin") });

test.describe("Panel admin: aturan layanan dan log audit", () => {
  test("O-08: admin mengubah aturan tanpa rilis kode; perubahan tercatat dengan nilai sebelum dan sesudah", async ({ page }) => {
    await page.goto("/admin/aturan");
    const kunci = isian(page, "Lama kursi dikunci");
    await expect(kunci).toHaveValue("15");

    // Nilai di luar batas ditolak di kolomnya.
    await kunci.fill("0");
    await page.getByRole("button", { name: "Simpan aturan" }).click();
    await expect(page.getByText("Kunci kursi minimal 1.")).toBeVisible();
    expect(await hitung("SELECT menit_kunci_kursi AS n FROM aturan_layanan")).toBe(15);

    await kunci.fill("20");
    await page.getByRole("button", { name: "Simpan aturan" }).click();
    await tungguPemberitahuan(page, /Aturan layanan disimpan/);
    expect(await hitung("SELECT menit_kunci_kursi AS n FROM aturan_layanan")).toBe(20);

    // Log audit: siapa, kapan, apa, dan nilainya sebelum serta sesudah.
    await page.goto("/admin/audit?entitas=aturan_layanan&aksi=ubah");
    const baris = page.getByRole("row", { name: /Mengubah aturan layanan/ }).first();
    await expect(baris).toContainText("Admin Contoh");
    await baris.getByRole("link", { name: /Mengubah aturan layanan/ }).click();

    await expect(page.getByRole("heading", { name: "Rincian catatan", level: 1 })).toBeVisible();
    const perubahan = page.getByRole("row").filter({ hasText: "berubah" });
    await expect(perubahan).toHaveCount(1);
    await expect(perubahan).toContainText("15");
    await expect(perubahan).toContainText("20");

    // Dikembalikan supaya tes lain melihat nilai awal PRD.
    await page.goto("/admin/aturan");
    await isian(page, "Lama kursi dikunci").fill("15");
    await page.getByRole("button", { name: "Simpan aturan" }).click();
    await tungguPemberitahuan(page, /Aturan layanan disimpan/);
    const [aturan] = await kueri<{ menit: number; oleh: string | null }>("SELECT menit_kunci_kursi AS menit, diubah_oleh::text AS oleh FROM aturan_layanan");
    expect(aturan?.menit).toBe(15);
    expect(aturan?.oleh).not.toBeNull();
  });

  test("O-08: log audit bisa dicari dan disaring; tidak ada tombol ubah atau hapus", async ({ page }) => {
    await page.goto("/admin/audit");
    await expect(page.getByRole("heading", { name: "Log audit", level: 1 })).toBeVisible();
    await expect(page.getByRole("row").nth(1)).toBeVisible();

    await page.getByRole("searchbox").fill("Seed mengisi data contoh");
    await expect(page).toHaveURL(/q=Seed/);
    await expect(page.getByRole("row", { name: /Seed mengisi data contoh/ })).toHaveCount(1);
    await expect(page.getByRole("row", { name: /Seed mengisi data contoh/ })).toContainText("Sistem");

    await expect(page.getByRole("button", { name: /Hapus|Ubah/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Ubah/ })).toHaveCount(0);
  });
});

test.describe("Panel admin: tarif dan kelas bus", () => {
  test("O-02: tarif yang masih dibutuhkan jadwal aktif tidak bisa dihapus, dan alasannya dijelaskan", async ({ page }) => {
    await page.goto("/admin/tarif?q=Sidikalang");
    const baris = page.getByRole("row", { name: /Medan.*Sidikalang.*150\.000/ }).first();
    await baris.getByRole("button", { name: "Hapus" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Tarif ini belum bisa dihapus" })).toBeVisible();
    await expect(dialog.getByText(/jadwal aktif berikut tidak bertarif/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Hapus permanen" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Tutup" }).last().click();

    expect(await hitung("SELECT count(*)::int AS n FROM tarif WHERE harga = 150000")).toBe(2);
  });

  test("O-02: harga tarif diubah lewat panel; yang tersimpan bilangan bulat rupiah dan perubahannya tercatat", async ({ page }) => {
    await page.goto("/admin/tarif?q=Kualanamu");
    const baris = page.getByRole("row", { name: /Kualanamu.*Medan.*50\.000/ }).first();
    await baris.getByRole("link", { name: /Ubah/ }).click();
    await expect(page.getByText(/hanya berlaku untuk pesanan baru/)).toBeVisible();

    const harga = isian(page, "Tarif");
    await harga.fill("55.500,5");
    await page.getByRole("button", { name: "Simpan perubahan" }).click();
    await expect(page.getByText(/Tarif harus berupa angka|bilangan bulat/)).toBeVisible();

    await harga.fill("55.000");
    await page.getByRole("button", { name: "Simpan perubahan" }).click();
    await tungguPemberitahuan(page, "Tarif disimpan");

    expect(await hitung("SELECT count(*)::int AS n FROM tarif WHERE harga = 55000")).toBe(1);
    expect(await hitung("SELECT count(*)::int AS n FROM log_audit WHERE entitas = 'tarif' AND ringkasan LIKE '%Rp50.000 menjadi Rp55.000%'")).toBe(1);

    // Dikembalikan ke tarif contoh PRD.
    await page.goto("/admin/tarif?q=Kualanamu");
    await page.getByRole("row", { name: /Kualanamu.*Medan.*55\.000/ }).first().getByRole("link", { name: /Ubah/ }).click();
    await isian(page, "Tarif").fill("50000");
    await page.getByRole("button", { name: "Simpan perubahan" }).click();
    await tungguPemberitahuan(page, "Tarif disimpan");
    expect(await hitung("SELECT count(*)::int AS n FROM tarif WHERE harga = 50000")).toBe(2);
  });

  test("O-01: kelas bus ditambah lewat dialog; yang belum dipakai dihapus permanen, yang dipakai bus aktif ditolak", async ({ page }) => {
    await page.goto("/admin/kelas");
    await page.getByRole("button", { name: /Tambah kelas/ }).click();
    const dialog = page.getByRole("dialog");
    await isian(dialog, "Nama kelas").fill("Eksekutif");
    await dialog.getByRole("button", { name: "Simpan" }).click();
    await tungguPemberitahuan(page, "Kelas Eksekutif ditambahkan");

    await page.getByRole("row", { name: /Eksekutif/ }).getByRole("button", { name: "Hapus" }).click();
    await expect(page.getByRole("dialog").getByRole("heading", { name: "Hapus kelas Eksekutif?" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Hapus permanen" }).click();
    await tungguPemberitahuan(page, "Kelas Eksekutif dihapus");
    expect(await hitung("SELECT count(*)::int AS n FROM kelas WHERE nama = 'Eksekutif'")).toBe(0);

    await page.getByRole("row", { name: /Reguler/ }).getByRole("button", { name: "Hapus" }).click();
    await expect(page.getByRole("dialog").getByText(/bus aktif berkelas Reguler/)).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("button", { name: /Hapus permanen|Nonaktifkan/ })).toHaveCount(0);
  });
});
