/**
 * GERBANG TAHAP 1 (PRD "Rencana rilis", O-02):
 * admin bisa membuat jadwal satu bulan lewat panel tanpa bantuan developer.
 *
 * Semua langkah dilakukan lewat antarmuka seperti admin sungguhan. Basis data hanya
 * dibaca di akhir, untuk memastikan yang tampil di layar memang tersimpan.
 */
import { expect, type Page } from "@playwright/test";
import { hariIso, rentangTanggal } from "@/lib/waktu";
import { bulanDepan, hitung, isian, kueri, tampak, tanpaGeserSamping, tungguPemberitahuan } from "./bantuan";
import { berkasSesi } from "./lingkungan";
import { test } from "./uji";

test.use({ storageState: berkasSesi("admin") });

const bulan = bulanDepan();
const semuaTanggal = [...rentangTanggal(bulan.dari, bulan.sampai)];

async function tambahBus(page: Page, nomorPolisi: string): Promise<void> {
  await page.goto("/admin/bus");
  await page.getByRole("link", { name: "Tambah bus" }).click();
  await expect(page.getByRole("heading", { name: "Tambah bus" })).toBeVisible();
  // Diketik tanpa spasi dan huruf kecil: panel merapikannya.
  await isian(page, "Nomor polisi").fill(nomorPolisi.toLowerCase().replace(/\s/g, ""));
  await isian(page, "Kelas").selectOption({ label: "Reguler" });
  await isian(page, "Denah kursi").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Simpan bus" }).click();
  await tungguPemberitahuan(page, `Bus ${nomorPolisi} ditambahkan`);
}

async function perjalananJadwal(nama: string) {
  return kueri<{ tanggal: string; bus: string; berangkat: string; tiba: string; kota: number }>(
    `SELECT p.tanggal::text, b.nomor_polisi AS bus,
            to_char(p.berangkat_pada AT TIME ZONE 'Asia/Jakarta', 'HH24.MI') AS berangkat,
            to_char(p.tiba_pada AT TIME ZONE 'Asia/Jakarta', 'DD HH24.MI') AS tiba,
            (SELECT count(*)::int FROM perjalanan_kota pk WHERE pk.perjalanan_id = p.id) AS kota
     FROM perjalanan p JOIN jadwal j ON j.id = p.jadwal_id JOIN bus b ON b.id = p.bus_id
     WHERE j.nama = $1 ORDER BY p.tanggal`,
    [nama],
  );
}

test.describe("Gerbang Tahap 1 (O-02): admin membuat jadwal satu bulan lewat panel tanpa bantuan developer", () => {
  test("O-02: admin menambah bus, lalu membuat jadwal harian untuk satu bulan kalender penuh", async ({ page }) => {
    await tambahBus(page, "BK 7107 HT");

    // Dari menu, seperti admin sungguhan.
    await page.getByRole("navigation", { name: "Menu admin" }).getByRole("link", { name: "Jadwal", exact: true }).click();
    await page.getByRole("link", { name: "Tambah jadwal" }).click();
    await expect(page.getByRole("heading", { name: "Tambah jadwal" })).toBeVisible();

    await isian(page, "Nama jadwal").fill("Sore dari Kualanamu");
    await isian(page, "Rute").selectOption({ label: "Kualanamu – Dolok Sanggul" });
    await isian(page, "Jam berangkat dari kota pertama").fill("16:00");
    await isian(page, "Mulai berlaku").fill(bulan.dari);
    await isian(page, "Berlaku sampai").fill(bulan.sampai);
    await isian(page, "Bus").selectOption({ label: "BK 7107 HT · Reguler" });

    // Sebelum menyimpan, admin melihat apa yang akan terjadi.
    const pratinjau = page.getByRole("complementary", { name: "Pratinjau jadwal" });
    await expect(pratinjau.getByTestId("jumlah-perjalanan")).toHaveText(String(bulan.jumlahHari));
    await expect(pratinjau.getByText("16.00", { exact: true })).toBeVisible();
    // 16.00 + 8 jam 45 menit = 00.45 hari berikutnya.
    await expect(pratinjau.getByText(/00\.45/)).toBeVisible();
    await expect(pratinjau.getByText("+1 hari").first()).toBeVisible();
    await expect(pratinjau.getByText("Bus bentrok")).toHaveCount(0);
    await expect(pratinjau.getByText(/belum bertarif/)).toHaveCount(0);

    await page.getByRole("button", { name: "Simpan jadwal" }).click();
    await tungguPemberitahuan(page, `${bulan.jumlahHari} perjalanan dibuat`);

    // Panel langsung menampilkan perjalanan hasil jadwal itu.
    await expect(page).toHaveURL(/\/admin\/perjalanan\?jadwal=\d+/);
    await expect(tampak(page, `dari ${bulan.jumlahHari} perjalanan`)).toBeVisible();
    await expect(page.getByTestId("baris-perjalanan").filter({ visible: true })).toHaveCount(20);
    await expect(page.getByTestId("baris-perjalanan").filter({ visible: true }).first()).toContainText("16.00");
    await page.getByRole("link", { name: "Berikutnya" }).click();
    await expect(page.getByTestId("baris-perjalanan").filter({ visible: true })).toHaveCount(bulan.jumlahHari - 20);

    // Yang tersimpan: tepat satu perjalanan per hari selama sebulan, bus dan jam yang dipilih, empat kota.
    const tersimpan = await perjalananJadwal("Sore dari Kualanamu");
    expect(tersimpan.map((p) => p.tanggal)).toEqual(semuaTanggal);
    expect(new Set(tersimpan.map((p) => `${p.bus} ${p.berangkat} ${p.tiba.slice(3)} ${p.kota}`))).toEqual(new Set(["BK 7107 HT 16.00 00.45 4"]));
    expect(await hitung("SELECT count(*)::int AS n FROM log_audit WHERE entitas = 'jadwal' AND aksi = 'tambah' AND ringkasan LIKE '%Sore dari Kualanamu%'")).toBe(1);

    // Jadwal baru muncul di daftar jadwal dengan jumlah perjalanan mendatangnya.
    await page.goto("/admin/jadwal?q=Sore");
    const baris = page.getByRole("row", { name: /Sore dari Kualanamu/ });
    await expect(baris).toContainText("16.00");
    await expect(baris).toContainText(String(bulan.jumlahHari));
  });

  test("O-02: bus yang sudah dipakai pada jam yang bertabrakan ditolak sebelum jadwal tersimpan", async ({ page }) => {
    await page.goto("/admin/jadwal/baru");
    await isian(page, "Nama jadwal").fill("Bentrok");
    await isian(page, "Rute").selectOption({ label: "Kualanamu – Dolok Sanggul" });
    await isian(page, "Jam berangkat dari kota pertama").fill("18:00");
    await isian(page, "Mulai berlaku").fill(bulan.dari);
    await isian(page, "Berlaku sampai").fill(bulan.sampai);
    await isian(page, "Bus").selectOption({ label: "BK 7107 HT · Reguler" });

    const pratinjau = page.getByRole("complementary", { name: "Pratinjau jadwal" });
    await expect(pratinjau.getByText("Bus bentrok")).toBeVisible();
    await expect(pratinjau.getByText(/BK 7107 HT.*sudah dipakai jadwal Sore dari Kualanamu/)).toBeVisible();

    await page.getByRole("button", { name: "Simpan jadwal" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /Bus bentrok dengan perjalanan lain/ })).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/jadwal\/baru$/);
    expect(await hitung("SELECT count(*)::int AS n FROM jadwal WHERE nama = 'Bentrok'")).toBe(0);
  });

  test("O-02: dari nol tanpa developer: kota baru, rute, tarif, bus, lalu jadwal sebulan", async ({ page }) => {
    // 1. Kota baru beserta titik naiknya.
    await page.goto("/admin/kota/baru");
    await isian(page, "Nama kota").fill("Balige");
    await isian(page, "Nama titik naik").fill("Loket Balige");
    await isian(page, "Alamat").fill("Jl. Sisingamangaraja, Balige");
    await page.getByRole("button", { name: "Simpan kota" }).click();
    await tungguPemberitahuan(page, "Kota ditambahkan");

    // 2. Rute dua kota dengan waktu tempuh 1 jam 30 menit.
    await page.goto("/admin/rute/baru");
    await isian(page, "Kota berangkat").selectOption({ label: "Dolok Sanggul" });
    await isian(page, "Kota ke-2 (tujuan akhir)").selectOption({ label: "Balige" });
    await isian(page, "Jam").fill("1");
    await isian(page, "Menit").fill("30");
    const pratinjauRute = page.getByRole("complementary", { name: "Pratinjau rute" });
    await expect(pratinjauRute.getByText("1 jam 30 mnt")).toBeVisible();
    await expect(pratinjauRute.getByText("08.30")).toBeVisible();
    await page.getByRole("button", { name: "Simpan rute" }).click();
    // Nama dikosongkan: diisi otomatis dari kota awal dan akhir.
    await tungguPemberitahuan(page, "Rute Dolok Sanggul – Balige ditambahkan");

    // 3. Tarif dua arah.
    await page.goto("/admin/tarif/baru");
    await isian(page, "Kota asal").selectOption({ label: "Dolok Sanggul" });
    await isian(page, "Kota tujuan").selectOption({ label: "Balige" });
    await isian(page, "Kelas").selectOption({ label: "Reguler" });
    await isian(page, "Tarif").fill("45.000");
    await page.getByRole("button", { name: "Simpan tarif" }).click();
    await tungguPemberitahuan(page, "Tarif ditambahkan untuk dua arah");

    // 4. Bus baru.
    await tambahBus(page, "BK 7109 HT");

    // 5. Jadwal sebulan pada rute baru.
    await page.goto("/admin/jadwal/baru");
    await isian(page, "Nama jadwal").fill("Pagi ke Balige");
    await isian(page, "Rute").selectOption({ label: "Dolok Sanggul – Balige" });
    await isian(page, "Jam berangkat dari kota pertama").fill("09:00");
    await isian(page, "Mulai berlaku").fill(bulan.dari);
    await isian(page, "Berlaku sampai").fill(bulan.sampai);
    await isian(page, "Bus").selectOption({ label: "BK 7109 HT · Reguler" });

    const pratinjau = page.getByRole("complementary", { name: "Pratinjau jadwal" });
    await expect(pratinjau.getByTestId("jumlah-perjalanan")).toHaveText(String(bulan.jumlahHari));
    await expect(pratinjau.getByText("Balige")).toBeVisible();
    await expect(pratinjau.getByText("10.30")).toBeVisible();
    await expect(pratinjau.getByText(/belum bertarif/)).toHaveCount(0);

    await page.getByRole("button", { name: "Simpan jadwal" }).click();
    await tungguPemberitahuan(page, `${bulan.jumlahHari} perjalanan dibuat`);

    const tersimpan = await perjalananJadwal("Pagi ke Balige");
    expect(tersimpan.map((p) => p.tanggal)).toEqual(semuaTanggal);
    expect(new Set(tersimpan.map((p) => `${p.bus} ${p.berangkat} ${p.tiba.slice(3)} ${p.kota}`))).toEqual(new Set(["BK 7109 HT 09.00 10.30 2"]));
    expect(await hitung("SELECT count(*)::int AS n FROM tarif t JOIN kota k ON k.id IN (t.kota_asal_id, t.kota_tujuan_id) WHERE k.nama = 'Balige' AND t.harga = 45000")).toBe(2);
  });
});

test.describe("Gerbang Tahap 1 di ponsel 360 px", () => {
  test.use({ viewport: { width: 360, height: 760 } });

  test("O-02: admin membuat jadwal hari kerja sebulan dari ponsel", async ({ page }) => {
    await tambahBus(page, "BK 7108 HT");

    // Menu dibuka dari tombol menu di layar kecil.
    await page.getByRole("button", { name: "Buka menu" }).click();
    await page.getByRole("dialog", { name: "Menu admin" }).getByRole("link", { name: "Jadwal", exact: true }).click();
    await page.getByRole("link", { name: "Tambah jadwal" }).click();
    await expect(page.getByRole("heading", { name: "Tambah jadwal" })).toBeVisible();
    await tanpaGeserSamping(page);

    await isian(page, "Nama jadwal").fill("Sore dari Dolok Sanggul");
    await isian(page, "Rute").selectOption({ label: "Dolok Sanggul – Kualanamu" });
    await isian(page, "Jam berangkat dari kota pertama").fill("16:30");
    await page.getByRole("button", { name: "Senin sampai Jumat" }).click();
    await expect(page.getByRole("checkbox", { name: "Sabtu" })).not.toBeChecked();
    await isian(page, "Mulai berlaku").fill(bulan.dari);
    await isian(page, "Berlaku sampai").fill(bulan.sampai);
    await isian(page, "Bus").selectOption({ label: "BK 7108 HT · Reguler" });

    const hariKerja = semuaTanggal.filter((t) => hariIso(t) <= 5);
    const pratinjau = page.getByRole("complementary", { name: "Pratinjau jadwal" });
    await expect(pratinjau.getByTestId("jumlah-perjalanan")).toHaveText(String(hariKerja.length));
    await tanpaGeserSamping(page);

    await page.getByRole("button", { name: "Simpan jadwal" }).click();
    await tungguPemberitahuan(page, `${hariKerja.length} perjalanan dibuat`);
    await expect(page).toHaveURL(/\/admin\/perjalanan\?jadwal=\d+/);
    await tanpaGeserSamping(page);

    const tersimpan = await perjalananJadwal("Sore dari Dolok Sanggul");
    expect(tersimpan.map((p) => p.tanggal)).toEqual(hariKerja);
    expect(new Set(tersimpan.map((p) => `${p.bus} ${p.berangkat}`))).toEqual(new Set(["BK 7108 HT 16.30"]));
  });
});
