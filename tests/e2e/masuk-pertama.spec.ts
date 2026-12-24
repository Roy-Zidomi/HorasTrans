/**
 * O-08 dan kebutuhan nonfungsional "verifikasi dua langkah untuk staf":
 * perjalanan akun staf dari dibuat admin sampai dinonaktifkan, lewat antarmuka.
 */
import { expect, type Page } from "@playwright/test";
import { kodeTotp } from "@/server/auth/totp";
import { hitung, isian, kueri, tungguPemberitahuan } from "./bantuan";
import { berkasSesi } from "./lingkungan";
import { test } from "./uji";

const EMAIL = "togar@horastrans.test";
const SANDI_BARU = "bus-malam-ke-dolok-sanggul";

async function isiLangkahSatu(page: Page, sandi: string): Promise<void> {
  await page.goto("/staf/masuk");
  await isian(page, "Email").fill(EMAIL);
  await isian(page, "Kata sandi").fill(sandi);
  await page.getByRole("button", { name: "Lanjut" }).click();
}

test.describe("O-08 akun staf baru dan verifikasi dua langkah", () => {
  test("admin membuat akun; staf mengganti sandi sementara, mendaftarkan TOTP, masuk dengan kode pemulihan; akun nonaktif langsung kehilangan sesi", async ({ browser }) => {
    test.setTimeout(180_000);

    // 1. Admin membuat akun kru. Kata sandi sementara hanya tampil sekali di layar admin.
    const konteksAdmin = await browser.newContext({ storageState: berkasSesi("admin") });
    const admin = await konteksAdmin.newPage();
    await admin.goto("/admin/akun/baru");
    await isian(admin, "Nama").fill("Togar Simanjuntak");
    await isian(admin, "Email").fill(EMAIL);
    await isian(admin, "Peran").selectOption({ label: "Kru bus" });
    await admin.getByRole("button", { name: "Simpan akun" }).click();

    const sandiSementara = (await admin.getByTestId("sandi-sementara").innerText()).trim();
    expect(sandiSementara).toHaveLength(14);
    expect(admin.url()).not.toContain(sandiSementara);
    await expect(admin.getByText("Kata sandi ini hanya ditampilkan sekali")).toBeVisible();
    // Yang tersimpan adalah hash, dan log audit tidak memuat kata sandinya.
    const [baris] = await kueri<{ hash: string; wajib: boolean }>("SELECT kata_sandi_hash AS hash, wajib_ganti_sandi AS wajib FROM pengguna WHERE email = $1", [EMAIL]);
    expect(baris?.hash).not.toContain(sandiSementara);
    expect(baris?.wajib).toBe(true);
    expect(await hitung("SELECT count(*)::int AS n FROM log_audit WHERE ringkasan LIKE $1 OR sesudah::text LIKE $1", [`%${sandiSementara}%`])).toBe(0);

    await admin.getByRole("link", { name: "Selesai" }).click();
    await expect(admin.getByRole("row", { name: /Togar Simanjuntak/ })).toContainText("Belum disiapkan");

    // 2. Login pertama: kata sandi sementara harus diganti.
    const konteksStaf = await browser.newContext();
    const page = await konteksStaf.newPage();
    await isiLangkahSatu(page, sandiSementara);
    await expect(page.getByRole("heading", { name: "Buat kata sandi baru" })).toBeVisible();

    await isian(page, "Kata sandi baru").fill("pendek");
    await isian(page, "Ulangi kata sandi baru").fill("pendek");
    await page.getByRole("button", { name: "Simpan dan lanjut" }).click();
    await expect(page.getByText("Kata sandi minimal 10 karakter.")).toBeVisible();

    await isian(page, "Kata sandi baru").fill(SANDI_BARU);
    await isian(page, "Ulangi kata sandi baru").fill(SANDI_BARU);
    await page.getByRole("button", { name: "Simpan dan lanjut" }).click();

    // 3. Mendaftarkan aplikasi autentikator. Kata sandi saja belum membuka apa pun.
    await expect(page.getByRole("heading", { name: "Aktifkan verifikasi dua langkah" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Kode QR untuk aplikasi autentikator" })).toBeVisible();
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/staf\/masuk\?kembali=/);
    await page.goto("/staf/masuk/verifikasi");
    const rahasia = (await page.getByTestId("rahasia-totp").innerText()).replace(/\s/g, "");
    expect(rahasia).toMatch(/^[A-Z2-7]{32}$/);

    await isian(page, "Kode dari aplikasi").fill("000000");
    await page.getByRole("button", { name: "Aktifkan" }).click();
    await expect(page.getByText("Kode tidak cocok. Sisa 4 percobaan.")).toBeVisible();

    await isian(page, "Kode dari aplikasi").fill(kodeTotp(rahasia));
    await page.getByRole("button", { name: "Aktifkan" }).click();

    // 4. Delapan kode pemulihan, ditampilkan sekali.
    await expect(page.getByRole("heading", { name: "Simpan kode pemulihan" })).toBeVisible();
    const kodePemulihan = await page.getByTestId("kode-pemulihan").getByRole("listitem").allInnerTexts();
    expect(kodePemulihan).toHaveLength(8);
    expect(new Set(kodePemulihan).size).toBe(8);
    await page.getByRole("button", { name: "Sudah saya simpan, lanjut" }).click();

    // Kru masuk ke layar kru, bukan ke panel admin.
    await expect(page.getByRole("heading", { level: 1, name: "Perjalanan saya" })).toBeVisible();
    await expect(page).toHaveURL(/\/kru$/);
    await expect(page.getByText("Togar Simanjuntak")).toBeVisible();
    await expect(page.getByText("Belum ada perjalanan yang ditugaskan")).toBeVisible();
    await page.goto("/admin/kota");
    await expect(page).toHaveURL(/\/staf\/tanpa-akses$/);

    // 5. Keluar, lalu masuk lagi memakai kode pemulihan (ponsel tidak ada).
    await page.goto("/staf");
    await page.getByRole("button", { name: "Keluar" }).click();
    await expect(page).toHaveURL(/\/staf\/masuk$/);

    await isiLangkahSatu(page, sandiSementara);
    await expect(page.getByText("Email atau kata sandi salah.")).toBeVisible(); // sandi sementara sudah tidak berlaku

    await isiLangkahSatu(page, SANDI_BARU);
    await expect(page.getByRole("heading", { name: "Masukkan kode verifikasi" })).toBeVisible();
    await page.getByRole("button", { name: "Ponsel tidak ada? Pakai kode pemulihan" }).click();
    await isian(page, "Kode pemulihan").fill(kodePemulihan[0]!);
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Perjalanan saya" })).toBeVisible();
    expect(await hitung("SELECT count(*)::int AS n FROM kode_pemulihan k JOIN pengguna p ON p.id = k.pengguna_id WHERE p.email = $1 AND k.dipakai_pada IS NOT NULL", [EMAIL])).toBe(1);

    // 6. Semua langkah keamanan tercatat di log audit.
    const catatan = await kueri<{ ringkasan: string }>(
      "SELECT l.ringkasan FROM log_audit l JOIN pengguna p ON p.id::text = l.entitas_id WHERE p.email = $1 ORDER BY l.id",
      [EMAIL],
    );
    const semua = catatan.map((c) => c.ringkasan).join(" | ");
    expect(semua).toMatch(/Menambah akun Togar Simanjuntak/);
    expect(semua).toMatch(/mengganti kata sandi sementara/);
    expect(semua).toMatch(/mengaktifkan verifikasi dua langkah/);
    expect(semua).toMatch(/masuk memakai kode pemulihan/);

    // 7. Admin menonaktifkan akun: sesi staf yang sedang berjalan langsung berakhir.
    await admin.goto("/admin/akun?q=togar");
    await admin.getByRole("link", { name: /Ubah/ }).click();
    await expect(admin.getByRole("heading", { name: "Togar Simanjuntak", level: 1 })).toBeVisible();
    await admin.getByRole("checkbox", { name: "Akun aktif" }).uncheck();
    await admin.getByRole("button", { name: "Simpan perubahan" }).click();
    await tungguPemberitahuan(admin, /Togar Simanjuntak/);

    await page.goto("/staf");
    await expect(page).toHaveURL(/\/staf\/masuk/);
    await isiLangkahSatu(page, SANDI_BARU);
    await expect(page.getByText(/Akun ini dinonaktifkan/)).toBeVisible();

    await konteksAdmin.close();
    await konteksStaf.close();
  });

  test("admin tidak bisa menonaktifkan dirinya sendiri atau admin terakhir lewat panel", async ({ browser }) => {
    const konteks = await browser.newContext({ storageState: berkasSesi("admin") });
    const page = await konteks.newPage();
    await page.goto("/admin/akun?q=admin@horastrans.test");
    await page.getByRole("link", { name: /Ubah/ }).click();
    await expect(page.getByRole("heading", { name: "Admin Contoh", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Nonaktifkan akun" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/tidak bisa menonaktifkan akun sendiri|satu-satunya admin aktif/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Nonaktifkan", exact: true })).toHaveCount(0);

    expect(await hitung("SELECT count(*)::int AS n FROM pengguna WHERE peran = 'admin' AND aktif")).toBeGreaterThanOrEqual(1);
    await konteks.close();
  });
});
