/**
 * Panel admin lewat peramban: kota dan titik naik (O-02), sebagai contoh alur CRUD lengkap
 * dengan pencarian, saringan, pesan galat di kolom, dan aturan "dinonaktifkan, bukan dihapus".
 */
import { expect } from "@playwright/test";
import { hitung, isian, kosongkanPenjualan, kueri, tampak, tungguPemberitahuan } from "./bantuan";
import { berkasSesi } from "./lingkungan";
import { test } from "./uji";

test.use({ storageState: berkasSesi("admin") });

test.describe("O-02 panel admin: kota dan titik naik", () => {
  test("isian salah ditolak dengan pesan di kolomnya, lalu kota tersimpan setelah diperbaiki", async ({ page }) => {
    await page.goto("/admin/kota");
    await page.getByRole("link", { name: "Tambah kota" }).click();
    await expect(page.getByRole("heading", { name: "Tambah kota" })).toBeVisible();

    await isian(page, "Titik peta").fill("bukan koordinat");
    await page.getByRole("button", { name: "Simpan kota" }).click();

    const nama = isian(page, "Nama kota");
    await expect(nama).toHaveAttribute("aria-invalid", "true");
    await expect(nama).toBeFocused();
    await expect(page.getByText("Nama kota wajib diisi.")).toBeVisible();
    await expect(page.getByText("Alamat wajib diisi.")).toBeVisible();
    await expect(page.getByText(/Tulis titik peta sebagai lintang, bujur/)).toBeVisible();

    await nama.fill("Tarutung");
    await isian(page, "Nama titik naik").fill("Loket Tarutung");
    await isian(page, "Alamat").fill("Jl. Sisingamangaraja, Tarutung");
    await isian(page, "Titik peta").fill("2.0167, 98.9667");
    await page.getByRole("button", { name: "Simpan kota" }).click();

    await tungguPemberitahuan(page, "Kota ditambahkan");
    await expect(page.getByRole("heading", { name: "Tarutung", level: 1 })).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Loket Tarutung" })).toBeVisible();
    const baris = await kueri<{ lintang: string }>("SELECT t.lintang::text FROM titik_naik t JOIN kota k ON k.id = t.kota_id WHERE k.nama = 'Tarutung'");
    expect(baris[0]?.lintang).toBe("2.016700");
  });

  test("daftar kota bisa dicari dan disaring; keadaannya tersimpan di alamat halaman", async ({ page }) => {
    await page.goto("/admin/kota");
    await expect(page.getByRole("row", { name: /Kualanamu/ })).toBeVisible();

    await page.getByRole("searchbox", { name: "Cari kota" }).fill("sidik");
    await expect(page).toHaveURL(/q=sidik/);
    await expect(page.getByRole("row", { name: /Sidikalang/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Kualanamu/ })).toHaveCount(0);

    await page.getByRole("searchbox", { name: "Cari kota" }).fill("tidak-ada-kota-ini");
    await expect(page.getByText("Tidak ada kota yang cocok")).toBeVisible();

    await page.goto("/admin/kota?status=nonaktif");
    await expect(page.getByRole("combobox", { name: "Status" })).toHaveValue("nonaktif");
  });

  test("kota yang dipakai rute dinonaktifkan, bukan dihapus, lalu bisa diaktifkan lagi", async ({ page }) => {
    // Prasyarat: belum ada tiket aktif yang naik atau turun di Sidikalang. Tes penjualan berjalan lebih
    // dulu dan meninggalkan pesanan di kota ini, dan kota bertiket aktif memang ditolak (diuji di
    // tests/integrasi/panel-admin.test.ts). Yang diuji di sini adalah jalur "dipakai rute, belum bertiket".
    await kosongkanPenjualan();
    expect(await hitung("SELECT count(*)::int AS n FROM tiket WHERE status IN ('terkunci', 'terjual')")).toBe(0);

    await page.goto("/admin/kota?q=Sidikalang");
    await page.getByRole("button", { name: "Hapus" }).click();

    // Sebelum disetujui, admin diberi tahu apa yang akan terjadi dan alasannya.
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Nonaktifkan kota Sidikalang?" })).toBeVisible();
    await expect(dialog.getByText(/dipakai 2 rute, jadi tidak dihapus permanen/)).toBeVisible();
    await dialog.getByRole("button", { name: "Nonaktifkan" }).click();

    await tungguPemberitahuan(page, /dinonaktifkan, tidak dihapus/);
    await expect(tampak(page.getByRole("row", { name: /Sidikalang/ }), "Nonaktif")).toBeVisible();
    expect(await hitung("SELECT count(*)::int AS n FROM kota WHERE nama = 'Sidikalang' AND NOT aktif")).toBe(1);

    await page.getByRole("button", { name: "Aktifkan" }).click();
    await tungguPemberitahuan(page, "Kota Sidikalang aktif lagi");
    expect(await hitung("SELECT count(*)::int AS n FROM kota WHERE nama = 'Sidikalang' AND aktif")).toBe(1);
  });

  test("titik naik ditambah lewat dialog; titik terakhir di kota berute aktif tidak bisa dihapus", async ({ page }) => {
    await page.goto("/admin/kota?q=Medan");
    await page.getByRole("link", { name: /Ubah/ }).click();
    await expect(page.getByRole("heading", { name: "Medan", level: 1 })).toBeVisible();

    // Satu-satunya titik naik: server menolak dan menjelaskan alasannya.
    await page.getByRole("button", { name: "Hapus Loket Medan" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/satu-satunya titik naik aktif di Medan/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Hapus permanen" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Tutup" }).last().click();

    await page.getByRole("button", { name: "Tambah titik naik" }).click();
    const form = page.getByRole("dialog");
    await isian(form, "Nama titik naik").fill("Loket Amplas");
    await isian(form, "Alamat").fill("Terminal Amplas, Medan");
    await form.getByRole("button", { name: "Simpan" }).click();

    await tungguPemberitahuan(page, "Titik naik Loket Amplas ditambahkan");
    await expect(page.getByText("Terminal Amplas, Medan")).toBeVisible();
  });
});
