/**
 * Kebutuhan nonfungsional PRD: aksesibilitas WCAG 2.2 AA, dan antarmuka yang dirancang
 * dari layar ponsel 360 px.
 *
 * Pemeriksaan otomatis axe-core tidak menggantikan uji manual dengan pembaca layar,
 * tetapi menangkap kontras, label, peran ARIA, dan struktur yang salah.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { isian, kueri, padaTampilanAkhir, tanpaGeserSamping } from "./bantuan";
import { berkasSesi } from "./lingkungan";
import { test } from "./uji";

const ATURAN_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const HALAMAN_DAFTAR: [string, string][] = [
  ["/admin", "Ringkasan"],
  ["/admin/kota", "Kota dan titik naik"],
  ["/admin/rute", "Rute"],
  ["/admin/jadwal", "Jadwal"],
  ["/admin/perjalanan", "Perjalanan"],
  ["/admin/tarif", "Tarif"],
  ["/admin/bus", "Bus"],
  ["/admin/denah", "Denah kursi"],
  ["/admin/kelas", "Kelas bus"],
  ["/admin/akun", "Akun staf"],
  ["/admin/aturan", "Aturan layanan"],
  ["/admin/audit", "Log audit"],
];

const HALAMAN_FORM: [string, string][] = [
  ["/admin/kota/baru", "Tambah kota"],
  ["/admin/rute/baru", "Tambah rute"],
  ["/admin/jadwal/baru", "Tambah jadwal"],
  ["/admin/tarif/baru", "Tambah tarif"],
  ["/admin/bus/baru", "Tambah bus"],
  ["/admin/denah/baru", "Tambah denah kursi"],
  ["/admin/akun/baru", "Tambah akun"],
];

/** Halaman dianggap selesai dimuat bila judulnya tampil dan tidak ada penanda memuat. */
async function buka(page: Page, jalur: string, judul: string): Promise<void> {
  await page.goto(jalur);
  await expect(page.getByRole("heading", { level: 1, name: judul, exact: true })).toBeVisible();
  await expect(page.getByText(/^Memuat/)).toHaveCount(0);
}

async function pelanggaran(page: Page): Promise<string[]> {
  const hasil = await padaTampilanAkhir(page, () => new AxeBuilder({ page }).withTags(ATURAN_WCAG).analyze());
  return hasil.violations.map((v) => `${v.id} (${v.nodes.length} elemen): ${v.help}. Contoh: ${v.nodes[0]?.target.join(" ")}`);
}

test.describe("Aksesibilitas WCAG 2.2 AA: halaman publik", () => {
  for (const [jalur, judul] of [
    ["/", "Pesan tiket bus Horas Trans"],
    ["/staf/masuk", "Masuk staf"],
    ["/staf/tanpa-akses", "Akun ini tidak punya akses ke halaman itu"],
  ] as const) {
    test(`${jalur} lolos pemeriksaan axe`, async ({ page }) => {
      await page.goto(jalur);
      await expect(page.getByRole("heading", { level: 1, name: judul })).toBeVisible();
      expect(await pelanggaran(page)).toEqual([]);
    });
  }

  test("halaman masuk: label, tautan lompat ke isi, dan pesan galat terbaca pembaca layar", async ({ page }) => {
    await page.goto("/staf/masuk");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Lompat ke isi" })).toBeFocused();

    await isian(page, "Email").fill("siapa@contoh.com");
    await isian(page, "Kata sandi").fill("salah-salah-salah");
    await page.getByRole("button", { name: "Lanjut" }).click();

    const sandi = isian(page, "Kata sandi");
    await expect(sandi).toHaveAttribute("aria-invalid", "true");
    await expect(sandi).toHaveAccessibleDescription(/Email atau kata sandi salah/);
    await expect(page.locator("html")).toHaveAttribute("lang", "id");
  });
});

test.describe("Aksesibilitas WCAG 2.2 AA: panel admin", () => {
  test.use({ storageState: berkasSesi("admin") });

  for (const [jalur, judul] of [...HALAMAN_DAFTAR, ...HALAMAN_FORM]) {
    test(`${jalur} lolos pemeriksaan axe`, async ({ page }) => {
      await buka(page, jalur, judul);
      expect(await pelanggaran(page)).toEqual([]);
    });
  }

  test("form ubah (rute, jadwal, denah) dan dialog konfirmasi hapus lolos pemeriksaan axe", async ({ page }) => {
    const [rute] = await kueri<{ id: number }>("SELECT min(id) AS id FROM rute");
    const [jadwal] = await kueri<{ id: number }>("SELECT min(id) AS id FROM jadwal");
    const [denah] = await kueri<{ id: number }>("SELECT min(id) AS id FROM denah_kursi");

    for (const jalur of [`/admin/rute/${rute!.id}`, `/admin/jadwal/${jadwal!.id}`, `/admin/denah/${denah!.id}`]) {
      await page.goto(jalur);
      await expect(page.getByRole("button", { name: "Simpan perubahan" })).toBeVisible();
      expect(await pelanggaran(page), jalur).toEqual([]);
    }

    await page.goto("/admin/kota");
    await page.getByRole("button", { name: "Hapus" }).first().click();
    await expect(page.getByRole("dialog").getByRole("button", { name: /Nonaktifkan|Hapus permanen|Tutup/ }).first()).toBeVisible();
    expect(await pelanggaran(page), "dialog hapus").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("status kursi dan status data tidak dibedakan hanya dengan warna", async ({ page }) => {
    await buka(page, "/admin/kota", "Kota dan titik naik");
    // Status selalu berupa teks; ikon hanya pelengkap.
    await expect(page.getByRole("row", { name: /Medan/ }).getByText("Aktif", { exact: true }).filter({ visible: true })).toBeVisible();

    const [denah] = await kueri<{ id: number }>("SELECT min(id) AS id FROM denah_kursi");
    await page.goto(`/admin/denah/${denah!.id}`);
    // Tiap kursi punya nama yang terbaca, dan petak kosong disebut kosong.
    await expect(page.getByRole("gridcell", { name: "Kursi 5A, baris 5 kolom 1" })).toBeVisible();
    await expect(page.getByRole("gridcell", { name: /Petak kosong baris 5 kolom 3/ })).toBeVisible();
  });
});

test.describe("Tampilan ponsel 360 px", () => {
  test.use({ storageState: berkasSesi("admin"), viewport: { width: 360, height: 760 } });

  for (const [jalur, judul] of [...HALAMAN_DAFTAR, ...HALAMAN_FORM]) {
    test(`${jalur} muat di layar 360 px tanpa geser ke samping`, async ({ page }) => {
      await buka(page, jalur, judul);
      await tanpaGeserSamping(page);
    });
  }

  test("menu admin dibuka dari tombol menu, bisa dipakai, dan tertutup setelah berpindah halaman", async ({ page }) => {
    await buka(page, "/admin", "Ringkasan");
    await expect(page.getByRole("dialog", { name: "Menu admin" })).toHaveCount(0);

    await page.getByRole("button", { name: "Buka menu" }).click();
    const laci = page.getByRole("dialog", { name: "Menu admin" });
    await expect(laci.getByRole("link", { name: "Jadwal", exact: true })).toBeVisible();
    await laci.getByRole("link", { name: "Jadwal", exact: true }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Jadwal", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Menu admin" })).toHaveCount(0);
    await tanpaGeserSamping(page);
  });

  test("halaman masuk dan beranda muat di layar 360 px", async ({ browser }) => {
    // Konteks buatan sendiri pun mewarisi sesi admin dari test.use di atas. Halaman masuk harus
    // dilihat sebagai pengunjung; dengan sesi admin, halaman itu mengalihkan ke panel.
    const konteks = await browser.newContext({ viewport: { width: 360, height: 760 }, storageState: { cookies: [], origins: [] } });
    const page = await konteks.newPage();
    for (const jalur of ["/", "/staf/masuk"]) {
      await page.goto(jalur);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await tanpaGeserSamping(page);
    }
    await konteks.close();
  });
});
