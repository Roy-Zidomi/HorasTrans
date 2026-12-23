/**
 * Next.js menyimpan halaman yang baru ditinggalkan beserta isinya. Form tambah harus
 * mulai bersih setiap kali dibuka lewat menu: isian, baris tambahan, dan pesan galat
 * dari kunjungan sebelumnya tidak boleh muncul lagi.
 */
import { expect, type Page } from "@playwright/test";
import { isian, tampak } from "./bantuan";
import { berkasSesi } from "./lingkungan";
import { test } from "./uji";

test.use({ storageState: berkasSesi("admin") });

/** Berpindah lewat menu samping: navigasi di sisi klien, bukan muat ulang halaman. */
async function keMenu(page: Page, nama: string): Promise<void> {
  await page.getByRole("navigation", { name: "Menu admin" }).getByRole("link", { name: nama, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: nama, exact: true })).toBeVisible();
}

test.describe("Form tambah mulai bersih setiap kali dibuka", () => {
  test("form rute: nama, kota tambahan, dan pratinjau lama tidak terbawa", async ({ page }) => {
    await page.goto("/admin/rute");
    await page.getByRole("link", { name: "Tambah rute" }).click();
    await isian(page, "Nama rute").fill("Sisa kunjungan lama");
    await isian(page, "Kota berangkat").selectOption({ label: "Medan" });
    await page.getByRole("button", { name: "Tambah kota" }).click();
    await expect(isian(page, "Kota ke-3 (tujuan akhir)")).toBeVisible();

    await keMenu(page, "Jadwal");
    await keMenu(page, "Rute");
    await page.getByRole("link", { name: "Tambah rute" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Tambah rute" })).toBeVisible();

    await expect(isian(page, "Nama rute")).toHaveValue("");
    await expect(isian(page, "Kota berangkat")).toHaveValue("");
    await expect(isian(page, "Kota ke-2 (tujuan akhir)")).toBeVisible();
    await expect(page.getByRole("combobox", { name: /Kota ke-3/ })).toHaveCount(0);
  });

  test("form kota: pesan galat dan isian lama tidak terbawa", async ({ page }) => {
    await page.goto("/admin/kota");
    await page.getByRole("link", { name: "Tambah kota" }).click();
    await isian(page, "Alamat").fill("Alamat dari kunjungan lama");
    await page.getByRole("button", { name: "Simpan kota" }).click();
    await expect(tampak(page, "Nama kota wajib diisi.")).toBeVisible();

    await keMenu(page, "Rute");
    await keMenu(page, "Kota dan titik naik");
    await page.getByRole("link", { name: "Tambah kota" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Tambah kota" })).toBeVisible();

    await expect(tampak(page, "Nama kota wajib diisi.")).toHaveCount(0);
    await expect(isian(page, "Alamat")).toHaveValue("");
    await expect(isian(page, "Nama kota")).not.toHaveAttribute("aria-invalid", "true");
  });

  test("form jadwal: isian dan pratinjau lama tidak terbawa", async ({ page }) => {
    await page.goto("/admin/jadwal");
    await page.getByRole("link", { name: "Tambah jadwal" }).click();
    await isian(page, "Nama jadwal").fill("Sisa kunjungan lama");
    await isian(page, "Jam berangkat dari kota pertama").fill("03:33");
    await page.getByRole("button", { name: "Akhir pekan" }).click();
    await expect(page.getByRole("checkbox", { name: "Senin" })).not.toBeChecked();

    await keMenu(page, "Perjalanan");
    await keMenu(page, "Jadwal");
    await page.getByRole("link", { name: "Tambah jadwal" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Tambah jadwal" })).toBeVisible();

    await expect(isian(page, "Nama jadwal")).toHaveValue("");
    await expect(isian(page, "Jam berangkat dari kota pertama")).toHaveValue("");
    await expect(page.getByRole("checkbox", { name: "Senin" })).toBeChecked();
  });

  test("daftar: halaman di luar jangkauan dialihkan ke halaman terakhir yang berisi", async ({ page }) => {
    await page.goto("/admin/perjalanan?hal=9999");
    await expect(page).toHaveURL(/hal=\d{1,3}$/);
    await expect(page.getByTestId("baris-perjalanan").filter({ visible: true }).first()).toBeVisible();

    await page.goto("/admin/kota?hal=50");
    await expect(page).toHaveURL(/\/admin\/kota$/);
    await expect(page.getByRole("row", { name: /Medan/ })).toBeVisible();
  });
});
