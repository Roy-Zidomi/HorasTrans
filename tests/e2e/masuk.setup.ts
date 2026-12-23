/**
 * Login staf lewat antarmuka: kata sandi, lalu kode verifikasi dari aplikasi autentikator.
 * Sesi tiap peran disimpan dan dipakai tes lain, supaya satu kode tidak dipakai dua kali.
 */
import { expect } from "@playwright/test";
import { kodeTotp } from "@/server/auth/totp";
import { bacaAkun, isian } from "./bantuan";
import { berkasSesi, PERAN_STAF } from "./lingkungan";
import { test as siapkan } from "./uji";

for (const peran of PERAN_STAF) {
  siapkan(`O-08: ${peran} masuk dengan kata sandi dan kode verifikasi dua langkah`, async ({ page }) => {
    const akun = bacaAkun()[peran];

    await page.goto("/staf/masuk");
    await isian(page, "Email").fill(akun.email);
    await isian(page, "Kata sandi").fill(akun.sandi);
    await page.getByRole("button", { name: "Lanjut" }).click();

    // Kata sandi benar belum cukup: halaman berikutnya meminta kode dari ponsel.
    await expect(page.getByRole("heading", { name: "Masukkan kode verifikasi" })).toBeVisible();
    await expect(page).toHaveURL(/\/staf\/masuk\/verifikasi/);
    await isian(page, "Kode verifikasi").fill(kodeTotp(akun.rahasia));
    await page.getByRole("button", { name: "Masuk" }).click();

    if (peran === "admin") {
      await expect(page.getByRole("heading", { name: "Ringkasan" })).toBeVisible();
      await expect(page).toHaveURL(/\/admin$/);
    } else {
      await expect(page.getByText("Layar kerja peran ini belum dibuka")).toBeVisible();
      await expect(page).toHaveURL(/\/staf$/);
    }
    await page.context().storageState({ path: berkasSesi(peran) });
  });
}
