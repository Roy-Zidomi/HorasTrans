/**
 * Operasional dari ujung ke ujung (O-03, O-04, O-05, O-07) di layar ponsel 360 px: loket menjual
 * tunai, kru membuka manifes dan memindai QR dengan kamera, admin mengganti bus dan membatalkan
 * perjalanan, keuangan mencatat setoran dan refund.
 *
 * Aturan kursi, alasan penolakan pindai, refund, dan rekonsiliasi diuji lebih rinci di
 * tests/integrasi; di sini yang diuji adalah layar dan sambungannya ke layanan.
 */
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { formatTanggal, hariIniWib, tambahHari, tanggalWib } from "@/lib/waktu";
import { hitung, isian, kosongkanPenjualan, kueri, padaTampilanAkhir, tanpaGeserSamping, tungguPemberitahuan } from "./bantuan";
import { tulisVideoQr } from "./kamera-tiruan";
import { berkasSesi, URL_DASAR, type PeranStaf } from "./lingkungan";
import { pantauGalat, test } from "./uji";

const PONSEL = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true } as const;
// Tes berbagi satu basis data dan melanjutkan keadaan tes sebelumnya.
test.describe.configure({ mode: "serial" });

const ATURAN_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const DUA_JAM_MS = 2 * 60 * 60 * 1000;
/** Perjalanan B: tiga hari lagi, untuk ganti bus dan pembatalan. */
const TANGGAL_B = tambahHari(hariIniWib(), 3);

async function periksaTampilan(page: Page, nama: string): Promise<void> {
  await expect(page.getByText(/^(Memuat|Menghitung|Menyiapkan)/).filter({ visible: true })).toHaveCount(0);
  // axe menghitung ukuran target sentuh dari letak elemen saat itu. Bilah atas yang menempel dan
  // pemberitahuan yang melayang menutupi sebagian tombol di bawahnya ketika halaman sedang digulir,
  // lalu tombol itu dinilai terlalu kecil. Jadi pemberitahuan ditutup dan halaman dikembalikan ke atas.
  await page.evaluate(() => {
    for (const tutup of document.querySelectorAll<HTMLButtonElement>('button[aria-label="Tutup pemberitahuan"]')) tutup.click();
    window.scrollTo(0, 0);
  });
  await expect(page.getByRole("button", { name: "Tutup pemberitahuan" })).toHaveCount(0);
  const hasil = await padaTampilanAkhir(page, () => new AxeBuilder({ page }).withTags(ATURAN_WCAG).analyze());
  expect(
    hasil.violations.map((v) => `${v.id} (${v.nodes.length} elemen): ${v.help}. Contoh: ${v.nodes[0]?.target.join(" ")}`),
    `pelanggaran axe di ${nama}`,
  ).toEqual([]);
  await tanpaGeserSamping(page);
}

/** Menunggu React menghidupkan elemen, supaya isian tidak tertimpa keadaan awal saat hidrasi. */
async function tungguHidup(elemen: Locator): Promise<void> {
  await expect.poll(() => elemen.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$")))).toBe(true);
}

async function sebagai(browser: Browser, peran: PeranStaf | null): Promise<{ konteks: BrowserContext; page: Page }> {
  const konteks = await browser.newContext({ ...PONSEL, baseURL: URL_DASAR, locale: "id-ID", timezoneId: "Asia/Jakarta", storageState: peran ? berkasSesi(peran) : undefined });
  return { konteks, page: await konteks.newPage() };
}

// Keadaan yang dibawa dari satu tes ke tes berikutnya.
const kota: Record<string, number> = {};
const titik: Record<string, number> = {};
let idA = 0;
let idB = 0;
let asli: { a: { busId: number; geserDetik: number }; b: { busId: number } };
let busBesarId = 0;
let busKecilId = 0;
let denahKecilId = 0;
let tanggalA = "";
const kode: Record<string, string> = {};

const PEMBELI = {
  a1: { nama: "Marlina Sihombing", telepon: "081234567811", kursi: "1A", penumpang: "Marlina Sihombing" },
  a2: { nama: "Jonatan Purba", telepon: "081234567812", kursi: "2A", penumpang: "Jonatan Purba" },
  b1: { nama: "Rosmawati Nainggolan", telepon: "081234567813", kursi: "6A", penumpang: "Rosmawati Nainggolan" },
  b2: { nama: "Hotman Silalahi", telepon: "081234567814", kursi: "7A", penumpang: "Hotman Silalahi" },
} as const;

/** Menjual satu kursi di layar loket dan mengembalikan kode bookingnya. */
async function jualDiLoket(page: Page, p: { perjalananId: number; naik: number; turun: number; pembeli: { nama: string; telepon: string; kursi: string; penumpang: string }; uang: number }): Promise<string> {
  await page.goto(`/loket/jual/${p.perjalananId}?naik=${p.naik}&turun=${p.turun}`);
  await tungguHidup(page.getByRole("group", { name: "Denah kursi" }));
  await page.getByRole("button", { name: `Kursi ${p.pembeli.kursi}, kosong` }).click();
  await expect(page.getByRole("button", { name: `Kursi ${p.pembeli.kursi}, dipilih` })).toHaveAttribute("aria-pressed", "true");
  await isian(page, "Nama pembeli").fill(p.pembeli.nama);
  await isian(page, "Nomor WhatsApp").fill(p.pembeli.telepon);
  await isian(page, `Nama penumpang kursi ${p.pembeli.kursi}`).fill(p.pembeli.penumpang);
  await isian(page, "Uang diterima").fill(String(p.uang));
  await page.getByRole("button", { name: "Terima uang dan terbitkan tiket" }).click();
  const berhasil = page.getByTestId("penjualan-berhasil");
  await expect(berhasil).toContainText("Tiket terbit");
  const teks = await berhasil.innerText();
  return /Kode booking\s+([A-Z0-9]{7})/.exec(teks)![1]!;
}

test.beforeAll(async () => {
  await kosongkanPenjualan();
  for (const k of await kueri<{ id: number; nama: string }>("SELECT id, nama FROM kota")) kota[k.nama] = k.id;
  for (const t of await kueri<{ id: number; kota: string }>("SELECT t.id, k.nama AS kota FROM titik_naik t JOIN kota k ON k.id = t.kota_id WHERE t.aktif ORDER BY t.id")) titik[t.kota] ??= t.id;

  // Dua bus khusus tes: satu sebesar bus seed (28 kursi), satu lebih kecil (20 kursi, baris 1 sampai 5).
  const [contoh] = await kueri<{ kelas_id: number; denah_id: number }>("SELECT kelas_id, denah_id FROM bus ORDER BY id LIMIT 1");
  [{ id: denahKecilId }] = await kueri<{ id: number }>("INSERT INTO denah_kursi (nama, jumlah_baris, jumlah_kolom) VALUES ('Denah uji 20 kursi', 5, 5) RETURNING id") as [{ id: number }];
  await kueri(
    `INSERT INTO kursi (denah_id, nomor, baris, kolom)
     SELECT $1, (b + 1)::text || h.huruf, b, h.kolom FROM generate_series(0, 4) AS b, (VALUES ('A', 0), ('B', 1), ('C', 3), ('D', 4)) AS h(huruf, kolom)`,
    [denahKecilId],
  );
  [{ id: busBesarId }] = await kueri<{ id: number }>("INSERT INTO bus (nomor_polisi, kelas_id, denah_id) VALUES ('BK 9101 UJ', $1, $2) RETURNING id", [contoh!.kelas_id, contoh!.denah_id]) as [{ id: number }];
  [{ id: busKecilId }] = await kueri<{ id: number }>("INSERT INTO bus (nomor_polisi, kelas_id, denah_id) VALUES ('BK 9102 UJ', $1, $2) RETURNING id", [contoh!.kelas_id, denahKecilId]) as [{ id: number }];

  // Perjalanan A: satu perjalanan pagi (sepuluh hari lagi, supaya pasti ada) digeser sehingga berangkat
  // dua jam lagi, dengan bus khusus tes. Dengan begitu loket masih menjual dan pemindaian sudah dibuka,
  // jam berapa pun tes dijalankan. Hanya jam-jamnya yang digeser; semuanya dikembalikan di akhir berkas.
  const [a] = await kueri<{ id: number; bus_id: number; detik: number }>(
    "SELECT p.id, p.bus_id, extract(epoch FROM p.berangkat_pada)::float8 AS detik FROM perjalanan p JOIN jadwal j ON j.id = p.jadwal_id WHERE j.nama = 'Pagi dari Kualanamu' AND p.tanggal = $1",
    [tambahHari(hariIniWib(), 10)],
  );
  const berangkatBaru = new Date(Date.now() + DUA_JAM_MS);
  const geserDetik = Math.round(a!.detik - berangkatBaru.getTime() / 1000);
  idA = a!.id;
  tanggalA = tanggalWib(berangkatBaru);
  await kueri("UPDATE perjalanan_kota SET tiba_pada = tiba_pada - make_interval(secs => $2), berangkat_pada = berangkat_pada - make_interval(secs => $2) WHERE perjalanan_id = $1", [idA, geserDetik]);
  await kueri("UPDATE perjalanan SET berangkat_pada = berangkat_pada - make_interval(secs => $2), tiba_pada = tiba_pada - make_interval(secs => $2), bus_id = $3, bus_manual = true WHERE id = $1", [idA, geserDetik, busBesarId]);

  const [b] = await kueri<{ id: number; bus_id: number }>("SELECT p.id, p.bus_id FROM perjalanan p JOIN jadwal j ON j.id = p.jadwal_id WHERE j.nama = 'Siang dari Kualanamu' AND p.tanggal = $1", [TANGGAL_B]);
  idB = b!.id;
  asli = { a: { busId: a!.bus_id, geserDetik }, b: { busId: b!.bus_id } };
});

test.afterAll(async () => {
  // Data seed dikembalikan seperti semula untuk tes panel yang berjalan sesudah ini.
  await kosongkanPenjualan();
  if (idB) await kueri("UPDATE perjalanan SET status = 'terjadwal', dibatalkan_pada = NULL, alasan_batal = NULL, bus_id = $2, bus_manual = false WHERE id = $1", [idB, asli.b.busId]);
  if (idA) {
    await kueri("UPDATE perjalanan_kota SET tiba_pada = tiba_pada + make_interval(secs => $2), berangkat_pada = berangkat_pada + make_interval(secs => $2) WHERE perjalanan_id = $1", [idA, asli.a.geserDetik]);
    await kueri("UPDATE perjalanan SET berangkat_pada = berangkat_pada + make_interval(secs => $2), tiba_pada = tiba_pada + make_interval(secs => $2), bus_id = $3, bus_manual = false WHERE id = $1", [idA, asli.a.geserDetik, asli.a.busId]);
  }
  if (busBesarId) await kueri("DELETE FROM bus WHERE id IN ($1, $2)", [busBesarId, busKecilId]);
  if (denahKecilId) await kueri("DELETE FROM denah_kursi WHERE id = $1", [denahKecilId]);
});

test.describe("O-03 loket", () => {
  test("O-03: petugas loket menjual tunai, kursinya langsung tertutup di web, dan tiketnya bisa dicetak", async ({ browser }) => {
    const { konteks, page } = await sebagai(browser, "loket");

    // Kota tugas petugas (Medan) menjadi kota asal bawaan.
    await page.goto("/loket");
    await expect(page.getByRole("heading", { level: 1, name: "Jual tiket" })).toBeVisible();
    await tungguHidup(isian(page, "Dari"));
    await expect(isian(page, "Dari").locator("option:checked")).toHaveText("Medan");
    await periksaTampilan(page, "loket: cari jadwal");

    await page.goto(`/loket?asal=${kota.Kualanamu}&tujuan=${kota["Dolok Sanggul"]}&tanggal=${tanggalA}`);
    const jadwal = page.getByTestId("jadwal-loket").filter({ has: page.locator(`a[href^="/loket/jual/${idA}?"]`) });
    await expect(jadwal).toContainText("Rp240.000");
    await expect(jadwal).toContainText("sisa 28 dari 28 kursi");
    await periksaTampilan(page, "loket: hasil cari");
    await jadwal.getByRole("link", { name: /Pilih kursi/ }).click();
    await expect(page).toHaveURL(new RegExp(`/loket/jual/${idA}\\?naik=0&turun=3`));

    // Form jual: total dan kembalian dihitung saat kursi dan uang diisi.
    await tungguHidup(page.getByRole("group", { name: "Denah kursi" }));
    await page.getByRole("button", { name: "Kursi 1A, kosong" }).click();
    await expect(page.getByTestId("total-loket")).toHaveText("Rp240.000");
    await periksaTampilan(page, "loket: form jual");

    // Uang kurang ditolak server, dan tidak ada pesanan yang tersimpan.
    await isian(page, "Nama pembeli").fill(PEMBELI.a1.nama);
    await isian(page, "Nomor WhatsApp").fill(PEMBELI.a1.telepon);
    await isian(page, "Nama penumpang kursi 1A").fill(PEMBELI.a1.penumpang);
    await isian(page, "Uang diterima").fill("200000");
    await page.getByRole("button", { name: "Terima uang dan terbitkan tiket" }).click();
    await expect(isian(page, "Uang diterima")).toHaveAttribute("aria-invalid", "true");
    expect(await hitung("SELECT count(*)::int AS n FROM pesanan")).toBe(0);

    await isian(page, "Uang diterima").fill("300000");
    await page.getByRole("button", { name: "Terima uang dan terbitkan tiket" }).click();
    const berhasil = page.getByTestId("penjualan-berhasil");
    await expect(berhasil).toContainText("Tiket terbit");
    await expect(page.getByTestId("kembalian")).toHaveText("Rp60.000");
    kode.a1 = /Kode booking\s+([A-Z0-9]{7})/.exec(await berhasil.innerText())![1]!;
    await periksaTampilan(page, "loket: penjualan berhasil");

    // Yang tersimpan: pesanan loket yang langsung terbit, tiket terjual, pembayaran tunai oleh petugas.
    const [p] = await kueri<{ status: string; kanal: string; total: number; metode: string; sumber: string; tiket: string }>(
      `SELECT p.status, p.kanal, p.total, b.metode, b.sumber_konfirmasi AS sumber, (SELECT string_agg(t.nomor_kursi || ':' || t.status, ',') FROM tiket t WHERE t.pesanan_id = p.id) AS tiket
       FROM pesanan p JOIN pembayaran b ON b.pesanan_id = p.id WHERE p.kode_booking = $1`,
      [kode.a1],
    );
    expect(p).toMatchObject({ status: "terbit", kanal: "loket", total: 240_000, metode: "tunai", sumber: "loket", tiket: "1A:terjual" });
    // E-tiket dikirim ke WhatsApp pembeli (adapter tiruan).
    await expect.poll(() => hitung("SELECT count(*)::int AS n FROM pesan_tiruan WHERE tujuan = $1 AND kanal = 'whatsapp'", ["+6281234567811"])).toBeGreaterThanOrEqual(1);

    // Cetak tiket: satu lembar per penumpang dengan QR.
    await page.getByRole("link", { name: "Cetak tiket" }).click();
    await expect(page.getByRole("heading", { level: 1, name: `Pesanan ${kode.a1}` })).toBeVisible();
    await expect(page.getByTestId("lembar-tiket")).toHaveCount(1);
    await expect(page.getByRole("img", { name: `Kode QR tiket kursi 1A atas nama ${PEMBELI.a1.penumpang}` })).toBeVisible();
    await expect(page.getByRole("button", { name: "Cetak tiket" })).toBeVisible();
    await periksaTampilan(page, "loket: cetak tiket");
    // Saat dicetak, bilah atas dan tombol tidak ikut; lembar tiketnya tetap ada.
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("button", { name: "Cetak tiket" })).toBeHidden();
    await expect(page.getByRole("banner")).toBeHidden();
    await expect(page.getByTestId("lembar-tiket")).toBeVisible();
    await page.emulateMedia({ media: null });

    // Di web, kursi itu langsung tertutup untuk ruas yang sama.
    const web = await sebagai(browser, null);
    await web.page.goto(`/pesan/${idA}?naik=0&turun=3`);
    await expect(web.page.getByRole("img", { name: "Kursi 1A, terisi" })).toBeVisible();
    await expect(web.page.getByRole("button", { name: "Kursi 1B, kosong" })).toBeVisible();
    await web.konteks.close();
    await konteks.close();
  });

  test("O-03: loket dan web memperebutkan kursi yang sama; yang kedua ditolak dan kursi tidak terjual dua kali", async ({ browser }) => {
    // Penumpang web sudah sampai di ringkasan pesanan untuk kursi 2A.
    const web = await sebagai(browser, null);
    await web.page.goto(`/pesan/${idA}/data?naik=0&turun=3&kursi=2A&tn=${titik.Kualanamu}&tt=${titik["Dolok Sanggul"]}`);
    await tungguHidup(isian(web.page, "Nama pemesan"));
    await isian(web.page, "Nama pemesan").fill("Pembeli Web");
    await isian(web.page, "Email").fill("pembeli.web@contoh.com");
    await isian(web.page, "Nomor telepon (WhatsApp)").fill("0812 3456 7899");
    await isian(web.page, "Penumpang kursi 2A").fill("Pembeli Web");
    await web.page.getByRole("button", { name: "Periksa pesanan" }).click();
    await expect(web.page.getByRole("heading", { level: 2, name: "Periksa sebelum membayar" })).toBeVisible();

    // Sementara itu loket menjual kursi 2A.
    const loket = await sebagai(browser, "loket");
    kode.a2 = await jualDiLoket(loket.page, { perjalananId: idA, naik: 0, turun: 3, pembeli: PEMBELI.a2, uang: 240_000 });
    await expect(loket.page.getByTestId("kembalian")).toHaveText("Rp0");

    // Penumpang web melanjutkan: ditolak, dan tidak ada pesanan web yang tersimpan.
    await web.page.getByRole("button", { name: "Lanjut ke pembayaran" }).click();
    // Yang diperiksa adalah keadaan akhir halaman, sama seperti tes rebutan di penjualan.spec.ts.
    // Pesan penolakan di form ("baru saja diambil orang lain") hanya tampil sekejap: begitu jawaban
    // aksi tiba, halaman dimuat ulang, melihat kursinya sudah terisi, dan mengganti form dengan
    // peringatan ini. Menunggu pesan yang sekejap itulah yang dulu membuat tes ini kadang gagal.
    const ditolak = web.page.getByRole("alert").filter({ hasText: "Kursi 2A sudah tidak tersedia" });
    await expect(ditolak).toContainText("Pilih kursi lain untuk melanjutkan");
    await expect(web.page.getByRole("button", { name: "Lanjut ke pembayaran" })).toHaveCount(0);
    await expect(web.page).toHaveURL(/\/data\?/);
    expect(await hitung("SELECT count(*)::int AS n FROM tiket WHERE perjalanan_id = $1 AND nomor_kursi = '2A' AND status IN ('terkunci', 'terjual')", [idA])).toBe(1);
    expect(await hitung("SELECT count(*)::int AS n FROM pesanan WHERE kanal = 'web'")).toBe(0);
    await web.konteks.close();

    // Dua penjualan lain untuk perjalanan B (dipakai tes ganti bus), lalu daftar penjualan petugas.
    kode.b1 = await jualDiLoket(loket.page, { perjalananId: idB, naik: 1, turun: 2, pembeli: PEMBELI.b1, uang: 150_000 });
    kode.b2 = await jualDiLoket(loket.page, { perjalananId: idB, naik: 1, turun: 2, pembeli: PEMBELI.b2, uang: 200_000 });

    await loket.page.goto("/loket/penjualan");
    await expect(loket.page.getByTestId("baris-penjualan")).toHaveCount(4);
    await expect(loket.page.getByTestId("tunai-loket")).toHaveText("Rp780.000");
    await periksaTampilan(loket.page, "loket: penjualan saya");
    await loket.konteks.close();
  });
});

test.describe("O-04 kru", () => {
  test("O-04: admin menugaskan kru; kru hanya bisa membuka perjalanan yang ditugaskan kepadanya", async ({ browser }) => {
    const admin = await sebagai(browser, "admin");
    await admin.page.goto(`/admin/perjalanan/${idA}`);
    await expect(admin.page.getByRole("heading", { level: 1, name: "Pagi dari Kualanamu" })).toBeVisible();
    const centang = admin.page.getByRole("checkbox", { name: "Kru Bus Contoh" });
    await tungguHidup(centang);
    await centang.check();
    await admin.page.getByRole("button", { name: "Simpan kru" }).click();
    await tungguPemberitahuan(admin.page, "Kru perjalanan ini: Kru Bus Contoh.");
    expect(await hitung("SELECT count(*)::int AS n FROM penugasan_kru WHERE perjalanan_id = $1", [idA])).toBe(1);
    await periksaTampilan(admin.page, "admin: operasional perjalanan");
    await admin.konteks.close();

    const kru = await sebagai(browser, "kru");
    await kru.page.goto("/kru");
    await expect(kru.page.getByTestId("perjalanan-kru")).toHaveCount(1);
    await periksaTampilan(kru.page, "kru: perjalanan saya");
    await kru.page.getByTestId("perjalanan-kru").click();
    await expect(kru.page).toHaveURL(new RegExp(`/kru/perjalanan/${idA}$`));

    // Manifes: penumpang naik dan turun di tiap kota.
    await expect(kru.page.getByRole("heading", { level: 1, name: /^Manifes / })).toBeVisible();
    await expect(kru.page.getByTestId("hitung-total")).toHaveText("2");
    const kotaManifes = kru.page.getByTestId("kota-manifes");
    await expect(kotaManifes).toHaveCount(4);
    await expect(kotaManifes.nth(0)).toContainText("Kualanamu");
    await expect(kotaManifes.nth(0).getByTestId("penumpang-naik")).toHaveCount(2);
    await expect(kotaManifes.nth(0)).toContainText("di dalam bus 2");
    await expect(kotaManifes.nth(1).getByTestId("penumpang-naik")).toHaveCount(0);
    await expect(kotaManifes.nth(3)).toContainText("Dolok Sanggul");
    await expect(kotaManifes.nth(3).getByTestId("penumpang-turun")).toHaveCount(2);
    // Kru tidak melihat nomor telepon atau email pemesan.
    const isiManifes = await kru.page.locator("main").innerText();
    expect(isiManifes).toContain(PEMBELI.a1.penumpang);
    expect(isiManifes).not.toMatch(/0812\s?3456|@/);
    await periksaTampilan(kru.page, "kru: manifes");

    // Unduhan CSV untuk perjalanan yang ditugaskan.
    const csv = await kru.konteks.request.get(`/kru/perjalanan/${idA}/unduh`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-disposition"]).toMatch(/attachment; filename="manifes-.*\.csv"/);
    const isiCsv = await csv.text();
    expect(isiCsv).toContain(PEMBELI.a1.penumpang);
    expect(isiCsv).toContain(PEMBELI.a2.penumpang);
    expect(isiCsv).not.toContain("+62812");

    // Perjalanan lain: halaman, pemindai, dan unduhannya dijawab seperti tidak ada.
    for (const jalur of [`/kru/perjalanan/${idB}`, `/kru/perjalanan/${idB}/pindai`]) {
      await kru.page.goto(jalur);
      await expect(kru.page.getByRole("heading", { level: 1, name: "Data tidak ditemukan" }), jalur).toBeVisible();
      expect(await kru.page.locator("main").innerText(), jalur).not.toContain(PEMBELI.b1.penumpang);
    }
    expect((await kru.konteks.request.get(`/kru/perjalanan/${idB}/unduh`)).status()).toBe(404);

    // Kru tidak bisa membuka layar peran lain.
    for (const jalur of ["/loket", "/loket/penjualan", "/keuangan", "/keuangan/refund", `/admin/perjalanan/${idA}`]) {
      await kru.page.goto(jalur);
      await expect(kru.page, jalur).toHaveURL(/\/staf\/tanpa-akses$/);
    }
    await kru.konteks.close();

    // Peran lain tidak bisa membuka manifes, pemindai, atau unduhannya; tanpa login dialihkan ke halaman masuk.
    for (const peran of ["loket", "keuangan"] as const) {
      const lain = await sebagai(browser, peran);
      for (const jalur of ["/kru", `/kru/perjalanan/${idA}`, `/kru/perjalanan/${idA}/pindai`]) {
        await lain.page.goto(jalur);
        await expect(lain.page, `${peran} ${jalur}`).toHaveURL(/\/staf\/tanpa-akses$/);
      }
      expect((await lain.konteks.request.get(`/kru/perjalanan/${idA}/unduh`)).status(), peran).toBe(404);
      await lain.konteks.close();
    }
    const tamu = await sebagai(browser, null);
    for (const jalur of ["/loket", "/kru", "/keuangan", `/kru/perjalanan/${idA}`]) {
      await tamu.page.goto(jalur);
      await expect(tamu.page, jalur).toHaveURL(/\/staf\/masuk\?kembali=/);
    }
    await tamu.konteks.close();
  });

  test("O-04: kru memindai QR dengan kamera; QR yang sudah dipakai, salah perjalanan, dan tidak dikenal ditolak dengan alasan", async () => {
    test.setTimeout(150_000);
    const [tiketA] = await kueri<{ token: string }>("SELECT token_qr AS token FROM tiket WHERE perjalanan_id = $1 AND nomor_kursi = '1A' AND status = 'terjual'", [idA]);
    const [tiketB] = await kueri<{ token: string }>("SELECT token_qr AS token FROM tiket WHERE perjalanan_id = $1 AND nomor_kursi = '6A' AND status = 'terjual'", [idB]);

    // Chromium memutar berkas ini sebagai kamera: yang "dilihat" kamera adalah QR tiket kursi 1A.
    const video = path.join(os.tmpdir(), `horastrans-qr-${process.pid}-${Date.now()}.y4m`);
    tulisVideoQr(tiketA!.token, video);
    const peramban = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${video}`] });
    try {
      const konteks = await peramban.newContext({ ...PONSEL, baseURL: URL_DASAR, locale: "id-ID", timezoneId: "Asia/Jakarta", storageState: berkasSesi("kru"), permissions: ["camera"] });
      const galat = pantauGalat(konteks);
      const page = await konteks.newPage();

      await page.goto(`/kru/perjalanan/${idA}`);
      await page.getByRole("link", { name: "Pindai tiket" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Pindai tiket" })).toBeVisible();
      await expect(page.getByTestId("hitung-pindai")).toHaveText("0");
      await periksaTampilan(page, "kru: pindai, kamera mati");

      const nyalakan = page.getByRole("button", { name: "Nyalakan kamera" });
      await tungguHidup(nyalakan);
      await nyalakan.click();

      // Pemindaian pertama: diterima, dengan nama, kursi, dan ruasnya.
      const hasil = page.getByTestId("hasil-pindai");
      await expect(hasil).toHaveAttribute("data-hasil", "diterima", { timeout: 30_000 });
      await expect(hasil).toContainText("Boleh naik");
      await expect(hasil).toContainText(PEMBELI.a1.penumpang);
      await expect(hasil).toContainText("1A");
      await expect(hasil).toContainText("Kualanamu ke Dolok Sanggul");
      await expect(page.getByTestId("hitung-pindai")).toHaveText("1");

      // QR yang sama masih di depan kamera: beberapa detik kemudian dibaca lagi dan ditolak karena sudah dipakai.
      await expect(hasil).toHaveAttribute("data-hasil", "ditolak", { timeout: 30_000 });
      await expect(hasil).toContainText("Ditolak");
      await expect(hasil).toContainText("Tiket ini sudah dipakai naik");
      await page.getByRole("button", { name: "Matikan kamera" }).click();
      await expect(page.getByRole("button", { name: "Nyalakan kamera" })).toBeVisible();
      await periksaTampilan(page, "kru: pindai, ditolak");

      // Tiket perjalanan lain: ditolak, tanpa menyebut nama penumpangnya.
      await isian(page, "Isi kode QR").fill(tiketB!.token);
      await page.getByRole("button", { name: "Periksa kode" }).click();
      await expect(hasil).toContainText("Tiket ini bukan untuk perjalanan ini");
      await expect(hasil).toContainText(`Tiket ini untuk keberangkatan ${formatTanggal(TANGGAL_B)}`);
      await expect(hasil).not.toContainText(PEMBELI.b1.penumpang);

      // QR yang bukan tiket.
      await isian(page, "Isi kode QR").fill("BUKANTIKET0123456789");
      await page.getByRole("button", { name: "Periksa kode" }).click();
      await expect(hasil).toContainText("QR tidak dikenali");

      // Semua pemindaian tercatat beserta alasannya; tiket 1A naik tepat satu kali.
      const catatan = await kueri<{ hasil: string; alasan: string | null; n: number }>("SELECT hasil, alasan, count(*)::int AS n FROM pindai WHERE perjalanan_id = $1 GROUP BY hasil, alasan", [idA]);
      expect(catatan.find((c) => c.hasil === "naik")?.n).toBe(1);
      expect(catatan.filter((c) => c.hasil === "ditolak").map((c) => c.alasan).sort()).toEqual(["salah_perjalanan", "sudah_dipakai", "tidak_dikenal"]);
      expect(await hitung("SELECT count(*)::int AS n FROM tiket WHERE perjalanan_id = $1 AND status_naik = 'naik'", [idA])).toBe(1);

      // Manifes mengikuti: satu sudah naik. Penumpang kursi 2A ditandai tidak hadir, lalu tandanya dibatalkan.
      await page.goto(`/kru/perjalanan/${idA}`);
      await expect(page.getByTestId("hitung-naik")).toHaveText("1");
      const tidakHadir = page.getByRole("button", { name: new RegExp(`Tidak hadir\\s*: ${PEMBELI.a2.penumpang}, kursi 2A`) });
      await tungguHidup(tidakHadir);
      await tidakHadir.click();
      await expect(page.getByTestId("hitung-tidak-hadir")).toHaveText("1");
      await page.getByRole("button", { name: new RegExp(`Batalkan tanda\\s+${PEMBELI.a2.penumpang}, kursi 2A`) }).click();
      await expect(page.getByTestId("hitung-tidak-hadir")).toHaveText("0");
      await expect(page.getByTestId("hitung-belum")).toHaveText("1");
      await periksaTampilan(page, "kru: manifes setelah pindai");

      expect(galat, `Peramban mencatat galat selama pindai:\n${galat.join("\n")}`).toEqual([]);
    } finally {
      await peramban.close();
      rmSync(video, { force: true });
    }
  });
});

test.describe("O-06 pindai tanpa sinyal", () => {
  test("O-06: manifes tersimpan di ponsel kru; tanpa sinyal halaman tetap terbuka dan memindai, lalu pindaian terkirim saat tersambung", async ({ browser }) => {
    test.setTimeout(180_000);
    const [tiket1A] = await kueri<{ token: string }>("SELECT token_qr AS token FROM tiket WHERE perjalanan_id = $1 AND nomor_kursi = '1A' AND status = 'terjual'", [idA]);
    const [tiket2A] = await kueri<{ id: string; token: string }>("SELECT id, token_qr AS token FROM tiket WHERE perjalanan_id = $1 AND nomor_kursi = '2A' AND status = 'terjual'", [idA]);
    const statusNaik = async () => (await kueri<{ s: string }>("SELECT status_naik AS s FROM tiket WHERE id = $1", [tiket2A!.id]))[0]!.s;
    const dariPonsel = () => kueri<{ hasil: string; alasan: string | null }>("SELECT hasil, alasan FROM pindai WHERE perjalanan_id = $1 AND id_klien IS NOT NULL AND disinkronkan_pada IS NOT NULL ORDER BY waktu, id", [idA]);
    expect(await statusNaik()).toBe("belum");

    const { konteks, page } = await sebagai(browser, "kru");
    const antrean = page.getByTestId("antrean-luring");
    const hasil = page.getByTestId("hasil-pindai");
    const baris2A = page.getByTestId("penumpang-luring").filter({ hasText: PEMBELI.a2.penumpang });
    const periksaKode = async (token: string) => {
      const kolom = isian(page, "Isi kode QR");
      await tungguHidup(kolom);
      await kolom.fill(token);
      await page.getByRole("button", { name: "Periksa kode" }).click();
    };

    // 1. Selagi ada sinyal: dari manifes, kru menyimpan perjalanan ke ponsel.
    await page.goto(`/kru/perjalanan/${idA}`);
    await page.getByTestId("simpan-luring").click();
    await expect(page).toHaveURL(new RegExp(`/luring\\?perjalanan=${idA}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Pindai tanpa sinyal" })).toBeVisible();
    await expect(page.getByTestId("status-sambungan")).toHaveAttribute("data-tersambung", "ya");
    await expect(page.getByTestId("status-manifes")).toContainText("2 penumpang");
    await expect(page.getByTestId("status-halaman")).toHaveAttribute("data-keadaan", "siap", { timeout: 60_000 });
    await expect(page.getByTestId("status-halaman")).toContainText("bisa dibuka tanpa sinyal");
    await expect(antrean).toHaveAttribute("data-keadaan", "0");
    await expect(page.getByTestId("penumpang-luring")).toHaveCount(2);
    await expect(baris2A).toHaveAttribute("data-status", "belum");
    await expect(page.getByTestId("hitung-pindai")).toHaveText("1");
    // Yang tersimpan di ponsel: nama dan kursi, tanpa token QR, kode booking, atau nomor telepon.
    const tersimpan = await page.evaluate(
      (id) =>
        new Promise<string>((selesai, gagal) => {
          const buka = indexedDB.open("horastrans-luring");
          buka.onerror = () => gagal(buka.error);
          buka.onsuccess = () => {
            const ambil = buka.result.transaction("paket").objectStore("paket").get(id);
            ambil.onsuccess = () => selesai(JSON.stringify(ambil.result));
            ambil.onerror = () => gagal(ambil.error);
          };
        }),
      idA,
    );
    expect(tersimpan).toContain(PEMBELI.a2.penumpang);
    for (const rahasia of [tiket1A!.token, tiket2A!.token, kode.a1!, kode.a2!, "81234567811", "81234567812"]) expect(tersimpan, rahasia).not.toContain(rahasia);
    await periksaTampilan(page, "kru: pindai tanpa sinyal, siap");

    // 2. Sinyal hilang. Halaman dimuat ulang dari simpanan ponsel dan tetap bisa memindai.
    await konteks.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Pindai tanpa sinyal" })).toBeVisible();
    await expect(page.getByTestId("status-sambungan")).toHaveAttribute("data-tersambung", "tidak");
    await expect(page.getByTestId("status-sambungan")).toContainText("Tanpa sinyal");
    await expect(page.getByTestId("penumpang-luring")).toHaveCount(2);
    await periksaKode(tiket2A!.token);
    await expect(hasil).toHaveAttribute("data-hasil", "diterima");
    await expect(hasil).toContainText("Boleh naik");
    await expect(hasil).toContainText(PEMBELI.a2.penumpang);
    await expect(hasil).toContainText("2A");
    await expect(hasil).toContainText("Kualanamu ke Dolok Sanggul");
    await expect(page.getByTestId("hitung-pindai")).toHaveText("2");
    await expect(baris2A).toHaveAttribute("data-status", "naik");
    await expect(antrean).toHaveAttribute("data-keadaan", "1");
    await expect(antrean).toContainText("1 pindaian tersimpan di ponsel");
    // Server belum tahu apa-apa.
    expect(await statusNaik()).toBe("belum");
    expect(await dariPonsel()).toEqual([]);
    await periksaTampilan(page, "kru: pindai tanpa sinyal, ada antrean");

    // 3. Sinyal kembali: antrean terkirim sendiri dan server mencatat naik dengan jam ponsel.
    await konteks.setOffline(false);
    await expect(antrean).toHaveAttribute("data-keadaan", "0", { timeout: 30_000 });
    await expect(antrean).toContainText("Semua pindaian sudah terkirim");
    expect(await statusNaik()).toBe("naik");
    expect(await dariPonsel()).toEqual([{ hasil: "naik", alasan: null }]);
    await expect(page.getByTestId("perlu-dilihat")).toHaveCount(0);

    // 4. Selagi tersambung halaman yang sama tetap dipakai: tanda yang salah dibatalkan dan langsung terkirim.
    await page.getByRole("button", { name: new RegExp(`Batalkan tanda\\s+${PEMBELI.a2.penumpang}, kursi 2A`) }).click();
    await expect(baris2A).toHaveAttribute("data-status", "belum");
    await expect.poll(statusNaik).toBe("belum");
    await expect(antrean).toHaveAttribute("data-keadaan", "0");

    // 5. Tanpa sinyal lagi: satu diterima, satu sudah dipakai, satu bukan tiket. Antrean bertahan saat halaman dimuat ulang.
    await konteks.setOffline(true);
    await periksaKode(tiket2A!.token);
    await expect(hasil).toHaveAttribute("data-hasil", "diterima");
    await periksaKode(tiket1A!.token);
    await expect(hasil).toHaveAttribute("data-hasil", "ditolak");
    await expect(hasil).toContainText("Tiket ini sudah dipakai naik");
    await expect(hasil).toContainText(PEMBELI.a1.penumpang);
    await periksaKode("BUKANTIKET0123456789");
    await expect(hasil).toContainText("tidak ada di manifes yang tersimpan");
    await expect(antrean).toHaveAttribute("data-keadaan", "3");
    await page.reload();
    await expect(antrean).toHaveAttribute("data-keadaan", "3");
    await expect(baris2A).toHaveAttribute("data-status", "naik");

    // Sementara itu ponsel kru lain yang punya sinyal sudah mencatat penumpang yang sama naik.
    await kueri("UPDATE tiket SET status_naik = 'naik', naik_pada = now() WHERE id = $1", [tiket2A!.id]);

    // 6. Tersambung: server memeriksa ulang, menolak pindaian ganda, dan ponsel menampilkan selisihnya.
    await konteks.setOffline(false);
    await expect(antrean).toHaveAttribute("data-keadaan", "0", { timeout: 30_000 });
    const tinjau = page.getByTestId("perlu-dilihat");
    await expect(tinjau).toHaveCount(1);
    await expect(tinjau).toContainText("2A");
    await expect(tinjau).toContainText(PEMBELI.a2.penumpang);
    await expect(tinjau).toContainText("sudah tercatat naik sebelumnya");
    await expect(tinjau).toContainText("ponsel tadi mengizinkan naik");
    await periksaTampilan(page, "kru: pindai tanpa sinyal, perlu dilihat");
    await tinjau.getByRole("button", { name: "Sudah dilihat" }).click();
    await expect(tinjau).toHaveCount(0);
    expect((await dariPonsel()).map((c) => [c.hasil, c.alasan])).toEqual([
      ["naik", null],
      ["batal_tanda", null],
      ["ditolak", "sudah_dipakai"],
      ["ditolak", "sudah_dipakai"],
      ["ditolak", "tidak_dikenal"],
    ]);
    expect(await hitung("SELECT count(*)::int AS n FROM tiket WHERE perjalanan_id = $1 AND status_naik = 'naik'", [idA])).toBe(2);

    // 7. Tanpa nomor perjalanan, halaman menampilkan manifes yang tersimpan di ponsel ini.
    await page.goto("/luring");
    await expect(page.getByTestId("manifes-tersimpan")).toHaveCount(1);
    await expect(page.getByTestId("manifes-tersimpan")).toContainText("2 penumpang");
    await periksaTampilan(page, "kru: manifes tersimpan di ponsel");
    await konteks.close();
  });

  test("O-06: manifes untuk ponsel hanya diberikan kepada kru yang ditugaskan, dan kiriman dari luar halaman ditolak", async ({ browser }) => {
    const kru = await sebagai(browser, "kru");
    const milikSendiri = await kru.konteks.request.get(`/kru/perjalanan/${idA}/luring`);
    expect(milikSendiri.status()).toBe(200);
    expect(milikSendiri.headers()["cache-control"]).toBe("private, no-store");
    expect(((await milikSendiri.json()) as { paket: { penumpang: unknown[] } }).paket.penumpang).toHaveLength(2);
    // Perjalanan B tidak ditugaskan kepada kru ini.
    expect((await kru.konteks.request.get(`/kru/perjalanan/${idB}/luring`)).status()).toBe(404);
    const kiriman = { pindaian: [{ idKlien: "7b0f5a52-5c0e-4d0c-9a53-2f8a8f0f4d11", cara: "manual", hasil: "tidak_hadir", alasan: null, tiketId: "7b0f5a52-5c0e-4d0c-9a53-2f8a8f0f4d12", token: null, waktu: new Date().toISOString() }] };
    expect((await kru.konteks.request.post(`/kru/perjalanan/${idB}/luring`, { data: kiriman, headers: { origin: URL_DASAR } })).status()).toBe(404);
    // Tanpa asal yang sama (misalnya formulir di situs lain): ditolak sebelum menyentuh layanan.
    expect((await kru.konteks.request.post(`/kru/perjalanan/${idA}/luring`, { data: kiriman, headers: { origin: "https://situs-lain.example" } })).status()).toBe(403);
    await kru.konteks.close();

    for (const peran of ["loket", "keuangan", "admin"] as const) {
      const lain = await sebagai(browser, peran);
      expect((await lain.konteks.request.get(`/kru/perjalanan/${idA}/luring`)).status(), peran).toBe(404);
      await lain.konteks.close();
    }
    const tamu = await sebagai(browser, null);
    const tanpaSesi = await tamu.konteks.request.get(`/kru/perjalanan/${idA}/luring`, { maxRedirects: 0 });
    expect([307, 401]).toContain(tanpaSesi.status());
    expect(await tanpaSesi.text()).not.toContain(PEMBELI.a1.penumpang);
    // Halaman /luring sendiri terbuka tanpa sesi, tetapi kosong: manifes hanya datang dari server untuk kru yang ditugaskan.
    await tamu.page.goto(`/luring?perjalanan=${idA}`);
    await expect(tamu.page.getByText("Masuk dulu untuk menyimpan manifes")).toBeVisible();
    expect(await tamu.page.locator("main").innerText()).not.toContain(PEMBELI.a1.penumpang);
    await tamu.konteks.close();
    expect(await hitung("SELECT count(*)::int AS n FROM pindai WHERE perjalanan_id = $1", [idB])).toBe(0);
  });
});

test.describe("O-05 ganti bus dan batal perjalanan", () => {
  test("O-05: ganti ke bus yang kursinya lebih sedikit menampilkan penumpang yang belum mendapat kursi tanpa menghapus tiketnya; lalu kursi pengganti, refund, dan pembatalan perjalanan", async ({ browser }) => {
    test.setTimeout(150_000);
    const { konteks, page } = await sebagai(browser, "admin");
    await page.goto("/admin/perjalanan");
    await expect(page.getByRole("link", { name: /kelola perjalanan Pagi dari Kualanamu/ }).first()).toBeVisible();

    await page.goto(`/admin/perjalanan/${idB}`);
    await expect(page.getByRole("heading", { level: 1, name: "Siang dari Kualanamu" })).toBeVisible();
    await expect(page.getByTestId("hitung-terjual")).toHaveText("2/28");
    const tokenSebelum = await kueri<{ id: string; token: string }>("SELECT id, token_qr AS token FROM tiket WHERE perjalanan_id = $1 ORDER BY nomor_kursi", [idB]);

    // Ganti ke bus 20 kursi: kursi 6A dan 7A tidak ada di sana.
    const pilihBus = isian(page, "Bus pengganti");
    await tungguHidup(pilihBus);
    await pilihBus.selectOption(String(busKecilId));
    await isian(page, "Alasan").fill("Bus semula masuk bengkel");
    await expect(page.getByText("Bus pengganti punya 20 kursi, bus sekarang 28")).toBeVisible();
    await page.getByRole("button", { name: "Ganti bus" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("tidak dihapus dan tidak dibatalkan");
    await periksaTampilan(page, "admin: dialog ganti bus");
    await dialog.getByRole("button", { name: "Ganti bus" }).click();
    await tungguPemberitahuan(page, /BK 9102 UJ/);

    await expect(page.getByTestId("bus-kini")).toHaveText("BK 9102 UJ");
    await expect(page.getByTestId("jumlah-tanpa-kursi")).toHaveText("2");
    await expect(page.getByTestId("tanpa-kursi")).toHaveCount(2);
    await expect(page.getByTestId("tanpa-kursi").nth(0)).toContainText(PEMBELI.b1.penumpang);
    await expect(page.getByTestId("tanpa-kursi").nth(1)).toContainText(PEMBELI.b2.penumpang);
    // Tiketnya tidak dihapus dan tidak dibatalkan: masih dua tiket terjual dengan QR yang sama.
    expect(await kueri("SELECT id, token_qr AS token FROM tiket WHERE perjalanan_id = $1 AND status = 'terjual' ORDER BY nomor_kursi", [idB])).toEqual(tokenSebelum);
    // Penumpang diberi tahu.
    await expect.poll(() => hitung("SELECT count(*)::int AS n FROM pesan_tiruan WHERE tujuan = $1 AND isi LIKE '%BK 9102 UJ%'", ["+6281234567813"])).toBeGreaterThanOrEqual(1);
    await periksaTampilan(page, "admin: penumpang belum mendapat kursi");

    // Kursi pengganti untuk penumpang pertama: nomor kursi berubah, QR tetap.
    const pertama = page.getByTestId("tanpa-kursi").filter({ hasText: PEMBELI.b1.penumpang });
    await isian(pertama, `Kursi pengganti untuk ${PEMBELI.b1.penumpang}`).selectOption("1A");
    await pertama.getByRole("button", { name: "Tetapkan kursi" }).click();
    await tungguPemberitahuan(page, "Kursi 6A diganti menjadi 1A. Penumpang diberi tahu.");
    await expect(page.getByTestId("jumlah-tanpa-kursi")).toHaveText("1");
    const [pindah] = await kueri<{ nomor: string; token: string }>("SELECT nomor_kursi AS nomor, token_qr AS token FROM tiket WHERE id = $1", [tokenSebelum[0]!.id]);
    expect(pindah).toEqual({ nomor: "1A", token: tokenSebelum[0]!.token });

    // Refund untuk penumpang kedua: hanya tiket itu yang dibatalkan.
    const kedua = page.getByTestId("tanpa-kursi").filter({ hasText: PEMBELI.b2.penumpang });
    await kedua.getByRole("button", { name: "Refund Rp150.000" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Refund tiket" }).click();
    await tungguPemberitahuan(page, /Tiket kursi 7A dibatalkan dan Rp150\.000 ditandai untuk dikembalikan/);
    await expect(page.getByTestId("tanpa-kursi")).toHaveCount(0);
    expect(await kueri("SELECT p.status, r.alasan, r.nilai, r.persen FROM pesanan p JOIN refund r ON r.pesanan_id = p.id WHERE p.kode_booking = $1", [kode.b2!])).toEqual([{ status: "refund", alasan: "dibatalkan_po", nilai: 150_000, persen: 100 }]);

    // Batalkan perjalanan: pesanan yang tersisa direfund 100%.
    await isian(page, "Alasan pembatalan").fill("Jalan tertutup longsor");
    await page.getByRole("button", { name: "Batalkan perjalanan" }).click();
    const tanya = page.getByRole("dialog");
    await expect(tanya).toContainText("tidak bisa dijalankan lagi");
    await tanya.getByRole("button", { name: "Batalkan perjalanan" }).click();
    await expect(page.getByText(/^Dibatalkan pada /)).toBeVisible();
    await expect(page.getByText("Alasan: Jalan tertutup longsor.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Batalkan perjalanan" })).toHaveCount(0);

    expect(await kueri("SELECT status, alasan_batal FROM perjalanan WHERE id = $1", [idB])).toEqual([{ status: "dibatalkan", alasan_batal: "Jalan tertutup longsor" }]);
    expect(await kueri("SELECT p.status, r.alasan, r.nilai FROM pesanan p JOIN refund r ON r.pesanan_id = p.id WHERE p.kode_booking = $1", [kode.b1!])).toEqual([{ status: "refund", alasan: "dibatalkan_po", nilai: 150_000 }]);
    expect(await hitung("SELECT count(*)::int AS n FROM tiket WHERE perjalanan_id = $1 AND status IN ('terkunci', 'terjual')", [idB])).toBe(0);
    await expect.poll(() => hitung("SELECT count(*)::int AS n FROM pesan_tiruan WHERE tujuan = $1 AND isi LIKE '%longsor%'", ["+6281234567813"])).toBeGreaterThanOrEqual(1);
    await periksaTampilan(page, "admin: perjalanan dibatalkan");

    // Manifes untuk admin: bisa dilihat, dengan nomor telepon pemesan, tanpa tombol pindai.
    await page.goto(`/kru/perjalanan/${idA}`);
    await expect(page.getByRole("heading", { level: 1, name: /^Manifes / })).toBeVisible();
    await expect(page.locator("main")).toContainText("0812 3456 7811");
    await expect(page.getByRole("link", { name: "Pindai tiket" })).toHaveCount(0);
    await expect(page.getByTestId("simpan-luring")).toHaveCount(0);
    await page.goto(`/kru/perjalanan/${idA}/pindai`);
    await expect(page).toHaveURL(/\/staf\/tanpa-akses$/);
    await konteks.close();
  });
});

test.describe("O-07 keuangan", () => {
  test("O-07: keuangan mencatat setoran kas sampai tanpa selisih, mencatat refund terkirim dan gagal, dan melihat transaksi", async ({ browser }) => {
    test.setTimeout(150_000);
    const { konteks, page } = await sebagai(browser, "keuangan");

    // Empat penjualan tunai (240 + 240 + 150 + 150 ribu) belum disetor: selisih kas 780 ribu.
    await page.goto("/keuangan");
    await expect(page.getByRole("heading", { level: 1, name: "Rekonsiliasi harian" })).toBeVisible();
    await expect(page.getByTestId("selisih-total")).toHaveText("Rp780.000");
    await expect(page.getByTestId("selisih-kas")).toHaveText("Rp780.000");
    await expect(page.getByTestId("selisih-gateway")).toHaveText("Cocok");
    await expect(page.getByTestId("selisih-sistem")).toHaveText("Cocok");
    await expect(page.getByTestId("baris-kas")).toContainText("Kurang setor Rp780.000");
    await expect(page.getByText("Hari ini belum berakhir, jadi uang masih bisa masuk.")).toBeVisible();
    await periksaTampilan(page, "keuangan: rekonsiliasi berselisih");

    // Setoran sebagian, lalu sisanya.
    const petugas = isian(page, "Petugas yang menyetor");
    await tungguHidup(petugas);
    await petugas.selectOption({ label: "Petugas Loket Contoh" });
    await isian(page, "Jumlah setoran").fill("500.000");
    await page.getByRole("button", { name: "Catat setoran" }).click();
    await tungguPemberitahuan(page, "Setoran Rp500.000 dari Petugas Loket Contoh dicatat.");
    await expect(page.getByTestId("selisih-kas")).toHaveText("Rp280.000");

    await petugas.selectOption({ label: "Petugas Loket Contoh" });
    await page.getByRole("button", { name: /Isi kekurangan Rp280\.000/ }).click();
    await expect(isian(page, "Jumlah setoran")).toHaveValue("280000");
    await page.getByRole("button", { name: "Catat setoran" }).click();
    await tungguPemberitahuan(page, "Setoran Rp280.000 dari Petugas Loket Contoh dicatat.");

    // Uang cocok tanpa selisih: tunai 780 ribu = tiket yang masih berlaku 480 ribu + refund 300 ribu.
    await expect(page.getByTestId("selisih-total")).toHaveText("Rp0");
    await expect(page.getByTestId("selisih-kas")).toHaveText("Cocok");
    await expect(page.getByTestId("baris-kas")).toContainText("Setoran cocok");
    const sistem = page.getByTestId("panel-sistem");
    await expect(sistem).toContainText("Uang masukRp780.000");
    await expect(sistem).toContainText("Tiket yang masih berlakuRp480.000");
    await expect(sistem).toContainText("Refund belum dikirimRp300.000");
    await periksaTampilan(page, "keuangan: rekonsiliasi cocok");

    // Refund: dua menunggu. Yang pertama dikirim tunai, yang kedua gagal dikirim.
    await page.getByRole("link", { name: "Refund", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Refund" })).toBeVisible();
    await expect(page.getByTestId("refund-belum")).toHaveText("2");
    await expect(page.getByTestId("baris-refund")).toHaveCount(2);
    await periksaTampilan(page, "keuangan: refund");

    const untuk = (k: string) => page.getByTestId("baris-refund").filter({ hasText: k });
    const kirim = untuk(kode.b2!).getByRole("button", { name: /Catat terkirim/ });
    await tungguHidup(kirim);
    await kirim.click();
    const dialog = page.getByRole("dialog");
    await expect(isian(dialog, "Dana dikembalikan lewat").locator("option:checked")).toHaveText("Uang tunai");
    await periksaTampilan(page, "keuangan: dialog refund");
    // Transfer tanpa nomor bukti ditolak.
    await isian(dialog, "Dana dikembalikan lewat").selectOption({ label: "Transfer bank" });
    await dialog.getByRole("button", { name: "Catat terkirim" }).click();
    await expect(isian(dialog, "Nomor bukti transfer")).toHaveAttribute("aria-invalid", "true");
    await isian(dialog, "Nomor bukti transfer").fill("TRF-0001");
    await dialog.getByRole("button", { name: "Catat terkirim" }).click();
    await tungguPemberitahuan(page, new RegExp(`Refund Rp150\\.000 untuk pesanan ${kode.b2} dicatat selesai`));
    await expect(page.getByTestId("refund-belum")).toHaveText("1");
    await expect(untuk(kode.b2!)).toHaveCount(0);
    expect(await kueri("SELECT r.status, r.saluran, r.referensi_bukti FROM refund r JOIN pesanan p ON p.id = r.pesanan_id WHERE p.kode_booking = $1", [kode.b2!])).toEqual([{ status: "selesai", saluran: "transfer_bank", referensi_bukti: "TRF-0001" }]);
    await expect.poll(() => hitung("SELECT count(*)::int AS n FROM pesan_tiruan WHERE tujuan = $1 AND isi LIKE '%Refund sudah dikirim%'", ["+6281234567814"])).toBe(1);

    await untuk(kode.b1!).getByRole("button", { name: /^Gagal/ }).click();
    await isian(page.getByRole("dialog"), "Apa yang membuatnya gagal").fill("Nomor rekening belum diberikan");
    await page.getByRole("dialog").getByRole("button", { name: "Tandai gagal" }).click();
    await tungguPemberitahuan(page, "Pengiriman dana ditandai gagal.");
    await expect(untuk(kode.b1!)).toContainText("Pengiriman gagal");
    await expect(page.getByTestId("refund-belum")).toHaveText("1");

    // Rekonsiliasi tetap tanpa selisih: refund yang dikirim pindah dari "belum" ke "sudah".
    await page.goto("/keuangan");
    await expect(page.getByTestId("selisih-total")).toHaveText("Rp0");
    await expect(page.getByTestId("panel-sistem")).toContainText("Refund sudah dikirimRp150.000");
    await expect(page.getByTestId("panel-sistem")).toContainText("Refund belum dikirimRp150.000");

    // Transaksi hari ini: empat pembayaran tunai, tidak ada lewat gateway.
    await page.getByRole("link", { name: "Transaksi", exact: true }).click();
    await expect(page.getByTestId("baris-transaksi")).toHaveCount(4);
    await expect(page.getByTestId("jumlah-transaksi")).toHaveText("Rp780.000");
    await periksaTampilan(page, "keuangan: transaksi");
    await page.goto("/keuangan/transaksi?jalur=gateway");
    await expect(page.getByText(/^Tidak ada transaksi lunas pada /)).toBeVisible();

    // Hari yang sudah lewat bisa ditutup tanpa penjelasan bila tidak ada selisih, lalu dibuka lagi.
    const kemarin = tambahHari(hariIniWib(), -1);
    await page.goto(`/keuangan?tanggal=${kemarin}`);
    await expect(page.getByTestId("selisih-total")).toHaveText("Rp0");
    const tutup = page.getByRole("button", { name: `Tutup ${formatTanggal(kemarin)}` });
    await tungguHidup(tutup);
    await tutup.click();
    await expect(page.getByText("Hari ini sudah ditutup. Setorannya tidak bisa diubah sampai dibuka lagi.")).toBeVisible();
    expect(await hitung("SELECT count(*)::int AS n FROM rekonsiliasi_harian WHERE tanggal = $1", [kemarin])).toBe(1);
    await periksaTampilan(page, "keuangan: hari ditutup");
    await page.getByRole("button", { name: "Buka lagi" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Buka lagi" }).click();
    await tungguPemberitahuan(page, /dibuka lagi/);
    await expect(page.getByRole("button", { name: `Tutup ${formatTanggal(kemarin)}` })).toBeVisible();
    expect(await hitung("SELECT count(*)::int AS n FROM rekonsiliasi_harian")).toBe(0);

    // Setiap aksi keuangan tercatat di log audit.
    expect(await hitung("SELECT count(*)::int AS n FROM log_audit WHERE entitas IN ('setoran_kas', 'refund', 'rekonsiliasi')")).toBeGreaterThanOrEqual(6);
    await konteks.close();

    // Peran lain tidak bisa membuka layar keuangan.
    for (const peran of ["loket", "admin"] as const) {
      const lain = await sebagai(browser, peran);
      for (const jalur of ["/keuangan", "/keuangan/refund", "/keuangan/transaksi"]) {
        await lain.page.goto(jalur);
        await expect(lain.page, `${peran} ${jalur}`).toHaveURL(/\/staf\/tanpa-akses$/);
      }
      await lain.konteks.close();
    }
  });
});

test.describe("Panel admin › Pesanan", () => {
  /** Dua keberangkatan pagi dari Kualanamu pada hari yang berbeda, jauh dari perjalanan tes lain. */
  const TANGGAL_ASAL = tambahHari(hariIniWib(), 5);
  const TANGGAL_TUJUAN = tambahHari(hariIniWib(), 6);
  let idTujuan = 0;
  let jamDigeser = false;

  test.afterAll(async () => {
    // Jam perjalanan seed dikembalikan untuk tes panel yang berjalan sesudah ini.
    if (jamDigeser) {
      await kueri("UPDATE perjalanan_kota SET tiba_pada = tiba_pada - interval '30 minutes', berangkat_pada = berangkat_pada - interval '30 minutes' WHERE perjalanan_id = $1", [idTujuan]);
      await kueri("UPDATE perjalanan SET berangkat_pada = berangkat_pada - interval '30 minutes', tiba_pada = tiba_pada - interval '30 minutes' WHERE id = $1", [idTujuan]);
    }
  });

  test("Pesanan › Ubah dan batalkan: admin mencari pesanan, membetulkan nama dan kontak, memindahkan jadwal, mengubah jam, lalu membatalkan dengan alasan", async ({ browser }) => {
    test.setTimeout(150_000);
    const pagi = async (tanggal: string) =>
      (await kueri<{ id: number }>("SELECT p.id FROM perjalanan p JOIN jadwal j ON j.id = p.jadwal_id WHERE j.nama = 'Pagi dari Kualanamu' AND p.tanggal = $1", [tanggal]))[0]!.id;
    const idAsal = await pagi(TANGGAL_ASAL);
    idTujuan = await pagi(TANGGAL_TUJUAN);

    // Petugas loket menjual satu kursi Medan–Sidikalang dengan nama yang salah ketik.
    const loket = await sebagai(browser, "loket");
    const kodeUji = await jualDiLoket(loket.page, { perjalananId: idAsal, naik: 1, turun: 2, pembeli: { nama: "Tiurma Sihombing", telepon: "081234567821", kursi: "4C", penumpang: "Tiurma Sihombng" }, uang: 150_000 });
    await loket.konteks.close();

    const { konteks, page } = await sebagai(browser, "admin");

    // Setiap daftar punya pencarian, filter, dan halaman.
    await page.goto("/admin/pesanan");
    await expect(page.getByRole("heading", { level: 1, name: "Pesanan" })).toBeVisible();
    await expect(page.getByTestId("baris-pesanan").first()).toBeVisible();
    await periksaTampilan(page, "admin: daftar pesanan");
    await page.goto(`/admin/pesanan?q=sihombing&kanal=loket&status=terbit&tanggal=${TANGGAL_ASAL}`);
    await expect(page.getByTestId("baris-pesanan")).toHaveCount(1);
    await expect(page.getByTestId("baris-pesanan")).toContainText(kodeUji);
    await page.goto("/admin/pesanan?q=tidak-ada-yang-begini");
    await expect(page.getByText("Tidak ada pesanan yang cocok")).toBeVisible();

    await page.goto(`/admin/pesanan?q=${kodeUji}`);
    await page.getByRole("link", { name: new RegExp(`^${kodeUji}`) }).click();
    await expect(page.getByRole("heading", { level: 1, name: `Pesanan ${kodeUji}` })).toBeVisible();
    await periksaTampilan(page, "admin: rincian pesanan");

    // Ubah nama penumpang: tanpa alasan ditolak di kolomnya.
    const nama = isian(page, "Penumpang kursi 4C");
    await tungguHidup(nama);
    await nama.fill("Tiurma Sihombing");
    await page.getByRole("button", { name: "Simpan nama" }).click();
    await expect(isian(page, "Alasan ubah nama")).toHaveAttribute("aria-invalid", "true");
    await isian(page, "Alasan ubah nama").fill("Salah ketik nama");
    await page.getByRole("button", { name: "Simpan nama" }).click();
    await tungguPemberitahuan(page, "1 nama penumpang disimpan.");
    await expect(page.getByTestId("tiket-pesanan")).toContainText("Tiurma Sihombing");
    await expect(page.getByTestId("riwayat-pesanan").first()).toContainText("membetulkan nama penumpang kursi 4C");

    // Ubah kontak: e-tiket dikirim ke nomor baru.
    await isian(page, "Nomor telepon").fill("0812 3456 7822");
    await isian(page, "Alasan ubah kontak").fill("Nomor salah ketik di loket");
    await page.getByRole("button", { name: "Simpan kontak" }).click();
    await tungguPemberitahuan(page, "Kontak disimpan. E-tiket dikirim ke kontak yang baru.");
    await expect.poll(() => hitung("SELECT count(*)::int AS n FROM pesan_tiruan WHERE tujuan = $1", ["+6281234567822"])).toBeGreaterThanOrEqual(1);

    // Ubah jadwal: pindah ke pagi esok harinya, kursi yang sama dipilihkan lebih dulu.
    await page.getByRole("link", { name: "Pindah jadwal" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Pindah jadwal" })).toBeVisible();
    await expect(page.getByTestId("calon-pindah").first()).toContainText("Keberangkatan pesanan ini sekarang");
    await isian(page, "Tanggal berangkat").fill(TANGGAL_TUJUAN);
    await page.getByRole("button", { name: "Tampilkan" }).click();
    await page.getByRole("link", { name: "Pilih keberangkatan 08.30" }).click();
    const kursiBaru = isian(page, "Kursi baru untuk Tiurma Sihombing");
    await tungguHidup(kursiBaru);
    await expect(kursiBaru).toHaveValue("4C");
    await kursiBaru.selectOption("5D");
    await isian(page, "Alasan").fill("Penumpang minta berangkat besoknya");
    await periksaTampilan(page, "admin: pindah jadwal");
    await page.getByRole("button", { name: "Pindahkan pesanan" }).click();
    await expect(page.getByRole("dialog")).toContainText("kursi 5D");
    await page.getByRole("dialog").getByRole("button", { name: "Pindahkan", exact: true }).click();
    await tungguPemberitahuan(page, /Pesanan dipindahkan ke/);
    await expect(page.getByRole("heading", { level: 1, name: `Pesanan ${kodeUji}` })).toBeVisible();
    expect(await kueri("SELECT t.perjalanan_id, t.nomor_kursi, t.status FROM tiket t JOIN pesanan p ON p.id = t.pesanan_id WHERE p.kode_booking = $1", [kodeUji])).toEqual([{ perjalanan_id: idTujuan, nomor_kursi: "5D", status: "terjual" }]);
    await expect.poll(() => hitung("SELECT count(*)::int AS n FROM pesan_tiruan WHERE tujuan = $1 AND isi LIKE '%dipindahkan%'", ["+6281234567822"])).toBe(1);

    // Jadwal › Ubah: jam berangkat perjalanan bertiket; admin melihat jumlah tiket yang terkena sebelum menyimpan.
    await page.goto(`/admin/perjalanan/${idTujuan}`);
    const jam = isian(page, "Jam berangkat baru");
    await tungguHidup(jam);
    await jam.fill("07:30");
    await isian(page, "Alasan ubah jam").fill("Perbaikan jalan di Sibolangit");
    await page.getByRole("button", { name: "Ubah jam berangkat" }).click();
    await expect(page.getByTestId("tiket-terkena")).toHaveText("1");
    await page.getByRole("dialog").getByRole("button", { name: "Ubah jam", exact: true }).click();
    await tungguPemberitahuan(page, /Jam berangkat diubah menjadi 07\.30\. 1 pesanan diberi tahu/);
    jamDigeser = true;
    await periksaTampilan(page, "admin: perjalanan setelah jam diubah");
    await expect.poll(() => hitung("SELECT count(*)::int AS n FROM pesan_tiruan WHERE tujuan = $1 AND isi LIKE '%Jam berangkat%refund penuh%'", ["+6281234567822"])).toBe(1);

    // Hapus tidak ada: pesanan dibatalkan dengan alasan. Karena jamnya diubah PO, refundnya penuh.
    await page.goto(`/admin/pesanan/${kodeUji}`);
    await expect(page.getByText("Jam berangkat perjalanan ini pernah diubah")).toBeVisible();
    await expect(page.getByTestId("nilai-refund")).toHaveText("Rp150.000");
    const alasanBatal = isian(page, "Alasan pembatalan");
    await tungguHidup(alasanBatal);
    await alasanBatal.fill("Jam baru tidak cocok untuk penumpang");
    await page.getByRole("button", { name: "Batalkan pesanan" }).click();
    await expect(page.getByRole("dialog")).toContainText("Refund Rp150.000 masuk ke daftar bagian keuangan");
    await page.getByRole("dialog").getByRole("button", { name: "Batalkan pesanan" }).click();
    await tungguPemberitahuan(page, /Pesanan dibatalkan\. Refund Rp150\.000/);
    await expect(page.getByRole("button", { name: "Batalkan pesanan" })).toHaveCount(0);
    await expect(page.getByTestId("riwayat-pesanan").first()).toContainText("Jam baru tidak cocok untuk penumpang");
    expect(await kueri("SELECT p.status, r.alasan, r.nilai FROM pesanan p JOIN refund r ON r.pesanan_id = p.id WHERE p.kode_booking = $1", [kodeUji])).toEqual([{ status: "refund", alasan: "dibatalkan_po", nilai: 150_000 }]);
    // Setiap perubahan tercatat di log audit atas nama admin.
    expect(await hitung("SELECT count(*)::int AS n FROM log_audit WHERE entitas = 'pesanan' AND entitas_id = $1 AND aksi IN ('ubah', 'batalkan')", [kodeUji])).toBe(4);
    await periksaTampilan(page, "admin: pesanan dibatalkan");
    await konteks.close();

    // Aturan 11: peran lain tidak bisa membuka daftar atau rincian pesanan admin.
    for (const peran of ["loket", "kru", "keuangan"] as const) {
      const lain = await sebagai(browser, peran);
      for (const jalur of ["/admin/pesanan", `/admin/pesanan/${kodeUji}`, `/admin/pesanan/${kodeUji}/pindah`]) {
        await lain.page.goto(jalur);
        await expect(lain.page, `${peran} ${jalur}`).toHaveURL(/\/staf\/tanpa-akses$/);
      }
      await lain.konteks.close();
    }
  });
});
