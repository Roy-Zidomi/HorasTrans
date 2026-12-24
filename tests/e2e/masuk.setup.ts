/**
 * Login staf lewat antarmuka: kata sandi, lalu kode verifikasi dari aplikasi autentikator.
 * Sesi tiap peran disimpan dan dipakai tes lain, supaya satu kode tidak dipakai dua kali.
 */
import { expect } from "@playwright/test";
import { kodeTotp } from "@/server/auth/totp";
import { bacaAkun, isian } from "./bantuan";
import { berkasSesi, PERAN_STAF, type PeranStaf } from "./lingkungan";
import { test as siapkan } from "./uji";

const LAYAR: Record<PeranStaf, { judul: string; alamat: RegExp }> = {
  admin: { judul: "Ringkasan", alamat: /\/admin$/ },
  loket: { judul: "Jual tiket", alamat: /\/loket$/ },
  kru: { judul: "Perjalanan saya", alamat: /\/kru$/ },
  keuangan: { judul: "Rekonsiliasi harian", alamat: /\/keuangan$/ },
};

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

    // Setiap peran mendarat di layar kerjanya sendiri (PRD "Pengguna dan peran").
    const layar = LAYAR[peran];
    await expect(page.getByRole("heading", { level: 1, name: layar.judul })).toBeVisible();
    await expect(page).toHaveURL(layar.alamat);
    await page.context().storageState({ path: berkasSesi(peran) });
  });
}
