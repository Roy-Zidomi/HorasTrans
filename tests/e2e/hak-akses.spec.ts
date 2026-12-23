/**
 * O-08 dan Aturan 11: hak akses diperiksa di server, bukan dengan menyembunyikan tombol.
 * Tes wajib: selain Admin, tidak ada peran yang bisa mengubah data master, termasuk
 * dengan memanggil endpoint langsung.
 *
 * "Memanggil endpoint langsung" diuji dengan merekam permintaan HTTP sungguhan yang
 * dikirim panel saat Admin menyimpan data, lalu mengirim ulang permintaan yang sama
 * memakai cookie sesi peran lain.
 */
import { expect, request as buatPermintaan, type Page, type Request } from "@playwright/test";
import { hitung, isian, kueri } from "./bantuan";
import { berkasSesi, BUKAN_ADMIN, URL_DASAR } from "./lingkungan";
import { test } from "./uji";

const HALAMAN_PANEL = [
  "/admin",
  "/admin/kota",
  "/admin/kota/baru",
  "/admin/rute",
  "/admin/rute/baru",
  "/admin/jadwal",
  "/admin/jadwal/baru",
  "/admin/perjalanan",
  "/admin/tarif",
  "/admin/tarif/baru",
  "/admin/bus",
  "/admin/bus/baru",
  "/admin/denah",
  "/admin/denah/baru",
  "/admin/kelas",
  "/admin/akun",
  "/admin/akun/baru",
  "/admin/aturan",
  "/admin/audit",
];

type Tangkapan = { url: string; header: Record<string, string>; isi: string };

const HEADER_DITERUSKAN = ["next-action", "content-type", "accept", "origin", "referer", "next-router-state-tree", "user-agent"];

function tangkap(permintaan: Request): Tangkapan {
  const semua = permintaan.headers();
  const header = Object.fromEntries(HEADER_DITERUSKAN.filter((h) => semua[h]).map((h) => [h, semua[h]!]));
  return { url: permintaan.url(), header, isi: permintaan.postData() ?? "" };
}

/** Menunggu permintaan server action (POST dengan header next-action) yang dipicu sebuah klik. */
async function rekamAksi(page: Page, picu: () => Promise<void>): Promise<Tangkapan> {
  const [permintaan] = await Promise.all([page.waitForRequest((r) => r.method() === "POST" && Boolean(r.headers()["next-action"])), picu()]);
  return tangkap(permintaan);
}

test.describe("O-08 hak akses: halaman panel admin", () => {
  test("tanpa login, setiap halaman panel dialihkan ke halaman masuk", async ({ browser }) => {
    const konteks = await browser.newContext();
    const page = await konteks.newPage();
    for (const jalur of HALAMAN_PANEL) {
      await page.goto(jalur);
      await expect(page, jalur).toHaveURL(/\/staf\/masuk\?kembali=/);
    }
    await konteks.close();
  });

  for (const peran of BUKAN_ADMIN) {
    test(`peran ${peran} tidak bisa membuka satu pun halaman panel admin`, async ({ browser }) => {
      const konteks = await browser.newContext({ storageState: berkasSesi(peran) });
      const page = await konteks.newPage();
      for (const jalur of HALAMAN_PANEL) {
        await page.goto(jalur);
        await expect(page, jalur).toHaveURL(/\/staf\/tanpa-akses$/);
      }
      await expect(page.getByRole("heading", { name: "Akun ini tidak punya akses ke halaman itu" })).toBeVisible();
      await konteks.close();
    });

    test(`jawaban server untuk peran ${peran} tidak memuat data master sama sekali`, async () => {
      const api = await buatPermintaan.newContext({ baseURL: URL_DASAR, storageState: berkasSesi(peran) });
      const kota = await (await api.get("/admin/kota")).text();
      const akun = await (await api.get("/admin/akun")).text();
      const tarif = await (await api.get("/admin/tarif")).text();

      // Nama kota, email akun lain, dan harga hanya dikirim server setelah izin diperiksa.
      expect(kota).not.toContain("Sidikalang");
      expect(akun).not.toContain("admin@horastrans.test");
      expect(tarif).not.toContain("240.000");
      await api.dispose();
    });
  }

  test("akun penumpang tidak bisa masuk lewat halaman masuk staf", async ({ browser }) => {
    const konteks = await browser.newContext();
    const page = await konteks.newPage();
    await page.goto("/staf/masuk");
    await isian(page, "Email").fill("penumpang@horastrans.test");
    await isian(page, "Kata sandi").fill("kata-sandi-apa-saja");
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByText("Email atau kata sandi salah.")).toBeVisible();
    await expect(page).toHaveURL(/\/staf\/masuk$/);
    await konteks.close();
  });
});

test.describe("O-08 hak akses: memanggil endpoint langsung", () => {
  let tambahKota: Tangkapan;
  let ubahKota: Tangkapan;
  let tambahTitik: Tangkapan;
  let idKota: number;

  test.beforeAll(async ({ browser }) => {
    // Admin melakukan tiga perubahan lewat panel; permintaan HTTP-nya direkam.
    const konteks = await browser.newContext({ storageState: berkasSesi("admin") });
    const page = await konteks.newPage();

    await page.goto("/admin/kota/baru");
    await isian(page, "Nama kota").fill("Kota Rekaman");
    await isian(page, "Nama titik naik").fill("Loket Rekaman");
    await isian(page, "Alamat").fill("Jl. Rekaman No. 1");
    tambahKota = await rekamAksi(page, () => page.getByRole("button", { name: "Simpan kota" }).click());
    await expect(page.getByRole("heading", { name: "Kota Rekaman", level: 1 })).toBeVisible();
    idKota = Number(page.url().split("/").pop());

    await isian(page, "Nama kota").fill("Kota Rekaman Dua");
    ubahKota = await rekamAksi(page, () => page.getByRole("button", { name: "Simpan nama" }).click());
    await expect(page.getByRole("heading", { name: "Kota Rekaman Dua", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Tambah titik naik" }).click();
    const dialog = page.getByRole("dialog");
    await isian(dialog, "Nama titik naik").fill("Loket Kedua");
    await isian(dialog, "Alamat").fill("Jl. Rekaman No. 2");
    tambahTitik = await rekamAksi(page, () => dialog.getByRole("button", { name: "Simpan" }).click());
    await expect(page.getByRole("listitem").filter({ hasText: "Loket Kedua" })).toBeVisible();
    await konteks.close();

    // Pembanding: permintaan yang direkam memang berhasil untuk Admin.
    expect(await hitung("SELECT count(*)::int AS n FROM kota WHERE nama = 'Kota Rekaman Dua'")).toBe(1);
    expect(await hitung("SELECT count(*)::int AS n FROM titik_naik WHERE kota_id = $1", [idKota])).toBe(2);
  });

  async function potretData(): Promise<string> {
    const baris = await kueri<{ s: string }>(
      "SELECT (SELECT count(*) FROM kota)::text || '|' || (SELECT count(*) FROM titik_naik)::text || '|' || (SELECT string_agg(nama, ',' ORDER BY id) FROM kota) AS s",
    );
    return baris[0]!.s;
  }

  for (const peran of BUKAN_ADMIN) {
    test(`permintaan tulis Admin yang dikirim ulang dengan sesi ${peran} ditolak, dan data tidak berubah`, async () => {
      const sebelum = await potretData();
      const logSebelum = await hitung("SELECT count(*)::int AS n FROM log_audit WHERE entitas IN ('kota', 'titik_naik')");
      const api = await buatPermintaan.newContext({ baseURL: URL_DASAR, storageState: berkasSesi(peran) });

      const percobaan: [string, Tangkapan][] = [
        ["tambah kota", { ...tambahKota, isi: tambahKota.isi.replace("Kota Rekaman", `Kota Susupan ${peran}`) }],
        ["ubah nama kota", { ...ubahKota, isi: ubahKota.isi.replace("Kota Rekaman Dua", `Dibajak ${peran}`) }],
        ["tambah titik naik", { ...tambahTitik, isi: tambahTitik.isi.replace("Loket Kedua", `Loket Susupan ${peran}`) }],
      ];
      for (const [nama, t] of percobaan) {
        expect(t.isi, `${nama}: isi permintaan harus memuat nama yang diganti`).toContain(peran);
        const jawab = await api.post(t.url, { headers: t.header, data: t.isi });
        const teks = await jawab.text();
        expect(teks, nama).toContain('"kode":"DILARANG"');
        expect(teks, nama).not.toContain('"ok":true');
      }

      expect(await potretData()).toBe(sebelum);
      expect(await hitung("SELECT count(*)::int AS n FROM log_audit WHERE entitas IN ('kota', 'titik_naik')")).toBe(logSebelum);
      await api.dispose();
    });
  }

  test("permintaan yang sama tanpa cookie sesi dialihkan ke halaman masuk sebelum aksi dijalankan", async () => {
    const sebelum = await potretData();
    const api = await buatPermintaan.newContext({ baseURL: URL_DASAR });

    const jawab = await api.post(tambahKota.url, { headers: tambahKota.header, data: tambahKota.isi.replace("Kota Rekaman", "Kota Tanpa Sesi"), maxRedirects: 0 });

    expect(jawab.status()).toBe(307);
    expect(jawab.headers().location).toContain("/staf/masuk");
    expect(await potretData()).toBe(sebelum);
    await api.dispose();
  });

  test("permintaan dengan cookie sesi palsu ditolak sebagai belum masuk", async () => {
    const sebelum = await potretData();
    const api = await buatPermintaan.newContext({ baseURL: URL_DASAR, extraHTTPHeaders: { cookie: "authjs.session-token=eyJhbGciOiJkaXIifQ.palsu.palsu.palsu.palsu" } });

    const jawab = await api.post(tambahKota.url, { headers: tambahKota.header, data: tambahKota.isi.replace("Kota Rekaman", "Kota Sesi Palsu") });

    expect(await jawab.text()).toContain('"kode":"BELUM_MASUK"');
    expect(await potretData()).toBe(sebelum);
    await api.dispose();
  });

  test("permintaan yang sama dari Admin tetap diterima (pembanding)", async () => {
    const api = await buatPermintaan.newContext({ baseURL: URL_DASAR, storageState: berkasSesi("admin") });

    const jawab = await api.post(tambahKota.url, { headers: tambahKota.header, data: tambahKota.isi.replace("Kota Rekaman", "Kota Pembanding") });

    expect(await jawab.text()).toContain('"ok":true');
    expect(await hitung("SELECT count(*)::int AS n FROM kota WHERE nama = 'Kota Pembanding'")).toBe(1);
    await api.dispose();
  });
});
