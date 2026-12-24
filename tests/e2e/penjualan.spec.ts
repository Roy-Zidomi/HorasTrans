/**
 * Penjualan web dari ujung ke ujung di layar ponsel 360 px (P-01 sampai P-09).
 *
 * Yang dijalankan adalah aplikasi hasil `next build` dengan gateway dan pengirim pesan tiruan:
 * pembayaran dikonfirmasi lewat webhook bertanda tangan yang dikirim simulator gateway, bukan
 * oleh halaman peramban. Aturan kursi, kunci, dan refund diuji lebih rinci di tests/integrasi.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { hariIniWib, tambahHari } from "@/lib/waktu";
import { hitung, isian, kueri, padaTampilanAkhir, tampak, tanpaGeserSamping, tungguPemberitahuan } from "./bantuan";
import { test } from "./uji";

const PONSEL = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true } as const;
test.use(PONSEL);
// Tes berbagi satu basis data dan satu persediaan kursi, dan sebagian melanjutkan keadaan tes sebelumnya.
test.describe.configure({ mode: "serial" });

/** Tiga hari lagi: masih dalam masa jual, dan lebih dari 48 jam sebelum berangkat (refund 90%). */
const TANGGAL = tambahHari(hariIniWib(), 3);
const ATURAN_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Aksesibilitas dan lebar halaman pada keadaan yang sedang tampil. */
async function periksaTampilan(page: Page, nama: string): Promise<void> {
  await expect(page.getByText(/^Memuat/).filter({ visible: true })).toHaveCount(0);
  const hasil = await padaTampilanAkhir(page, () => new AxeBuilder({ page }).withTags(ATURAN_WCAG).analyze());
  expect(
    hasil.violations.map((v) => `${v.id} (${v.nodes.length} elemen): ${v.help}. Contoh: ${v.nodes[0]?.target.join(" ")}`),
    `pelanggaran axe di ${nama}`,
  ).toEqual([]);
  await tanpaGeserSamping(page);
}

/**
 * Menunggu React menghidupkan elemen. Tes bergerak jauh lebih cepat daripada orang: pilihan yang
 * diisi sebelum halaman hidup akan tertimpa keadaan awal komponen saat hidrasi.
 */
async function tungguHidup(elemen: Locator): Promise<void> {
  await expect.poll(() => elemen.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$")))).toBe(true);
}

async function cari(page: Page, asal: string, tujuan: string, penumpang = 1): Promise<void> {
  await page.goto("/");
  await tungguHidup(isian(page, "Dari"));
  await isian(page, "Dari").selectOption({ label: asal });
  await isian(page, "Ke").selectOption({ label: tujuan });
  await expect(isian(page, "Dari").locator("option:checked")).toHaveText(asal);
  await expect(isian(page, "Ke").locator("option:checked")).toHaveText(tujuan);
  await isian(page, "Tanggal berangkat").fill(TANGGAL);
  await isian(page, "Penumpang").selectOption(String(penumpang));
  await page.getByRole("button", { name: "Cari jadwal" }).click();
  await expect(page).toHaveURL(/\/cari\?/);
  await expect(page.getByRole("region", { name: "Keberangkatan" })).toBeVisible();
}

async function pilihJam(page: Page, jam: string): Promise<void> {
  await page.getByRole("link", { name: `Pilih kursi untuk berangkat ${jam}` }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Pilih kursi" })).toBeVisible();
}

async function pilihKursi(page: Page, kursi: string[]): Promise<void> {
  await tungguHidup(page.getByRole("group", { name: "Denah kursi" }));
  for (const k of kursi) {
    await page.getByRole("button", { name: `Kursi ${k}, kosong` }).click();
    await expect(page.getByRole("button", { name: `Kursi ${k}, pilihan Anda` })).toHaveAttribute("aria-pressed", "true");
  }
}

async function lanjutKeData(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Lanjut", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Data pemesan" })).toBeVisible();
}

type Kontak = { nama: string; email: string; telepon: string };

/** Mengisi data tamu, memeriksa ringkasan, lalu membuat pesanan. Mengembalikan kode booking. */
async function pesanSebagaiTamu(page: Page, kontak: Kontak, penumpang: Record<string, string>): Promise<string> {
  await isian(page, "Nama pemesan").fill(kontak.nama);
  await isian(page, "Email").fill(kontak.email);
  await isian(page, "Nomor telepon (WhatsApp)").fill(kontak.telepon);
  for (const [kursi, nama] of Object.entries(penumpang)) await isian(page, `Penumpang kursi ${kursi}`).fill(nama);
  await page.getByRole("button", { name: "Periksa pesanan" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Periksa sebelum membayar" })).toBeVisible();
  await page.getByRole("button", { name: "Lanjut ke pembayaran" }).click();
  return kodeDariHalaman(page);
}

async function kodeDariHalaman(page: Page): Promise<string> {
  await expect(page).toHaveURL(/\/pesanan\/[A-Z0-9]{7}$/);
  await expect(page.getByRole("heading", { level: 1, name: "Selesaikan pembayaran" })).toBeVisible();
  return new URL(page.url()).pathname.split("/")[2]!;
}

/** Alamat simulator gateway tiruan untuk pembayaran yang sedang berjalan di halaman pesanan. */
async function alamatSimulator(page: Page): Promise<string> {
  const alamat = await page.getByRole("link", { name: "Buka simulator pembayaran" }).getAttribute("href");
  expect(alamat).toMatch(/\/tiruan\/bayar\/[A-Z0-9]{7}-\d+$/);
  return alamat!;
}

/** Simulator dibuka di tab lain, seperti penumpang yang membayar dari aplikasi banknya. */
async function tekanDiSimulator(context: BrowserContext, alamat: string, tombol = "Bayar sekarang"): Promise<void> {
  const simulator = await context.newPage();
  await simulator.goto(alamat);
  await expect(simulator.getByRole("heading", { level: 1, name: "Simulator pembayaran" })).toBeVisible();
  const tekan = simulator.getByRole("button", { name: tombol });
  await tungguHidup(tekan);
  await tekan.click();
  await expect(simulator.getByText(/Jawaban webhook: HTTP 200/)).toBeVisible();
  await simulator.close();
}

const bayarDiSimulator = async (context: BrowserContext, page: Page) => tekanDiSimulator(context, await alamatSimulator(page));

async function kontekBaru(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ ...PONSEL, baseURL: test.info().project.use.baseURL, locale: "id-ID", timezoneId: "Asia/Jakarta" });
}

const statusPesanan = async (kode: string) => (await kueri<{ status: string }>("SELECT status FROM pesanan WHERE kode_booking = $1", [kode]))[0]?.status;
const statusTiket = async (kode: string) =>
  (await kueri<{ nomor_kursi: string; status: string }>("SELECT t.nomor_kursi, t.status FROM tiket t JOIN pesanan p ON p.id = t.pesanan_id WHERE p.kode_booking = $1 ORDER BY t.nomor_kursi", [kode])).map((t) => `${t.nomor_kursi}:${t.status}`);

// Keadaan yang dibawa dari satu tes ke tes berikutnya.
let kodeTamu = "";
const TAMU: Kontak = { nama: "Rina Sitorus", email: "rina.sitorus@contoh.com", telepon: "0812 3456 7801" };
const AKUN = { nama: "Tigor Manalu", email: "tigor.manalu@contoh.com", telepon: "081234567802", sandi: "sandi-uji-e2e-2026" };
let kodeAkun = "";

test.describe("Alur tamu (P-01 sampai P-08)", () => {
  test("P-01 P-02 P-03 P-05 P-06 P-07: tamu mencari, memilih jam dan kursi, mengisi data, membayar, dan menerima e-tiket", async ({ page, context, browser }) => {
    // P-01: cari perjalanan.
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Pesan tiket bus Horas Trans" })).toBeVisible();
    await periksaTampilan(page, "halaman awal");
    await cari(page, "Medan", "Sidikalang", 2);

    // P-02: tiga keberangkatan, urut jam; sisa kursi dihitung untuk ruas yang dicari.
    const daftar = page.getByRole("region", { name: "Keberangkatan" });
    await expect(daftar.getByRole("link", { name: /^Pilih kursi untuk berangkat/ })).toHaveCount(3);
    await expect(daftar.getByRole("link", { name: /^Pilih kursi untuk berangkat/ }).first()).toHaveAccessibleName("Pilih kursi untuk berangkat 08.30");
    await expect(tampak(daftar, /Sisa kursi dihitung untuk ruas Medan ke Sidikalang/)).toBeVisible();
    await expect(tampak(daftar, "Rp150.000").first()).toBeVisible();
    await periksaTampilan(page, "halaman jadwal");

    // P-03: denah kursi, titik naik, dan titik turun.
    await pilihJam(page, "08.30");
    await expect(page.getByRole("group", { name: "Denah kursi" }).getByRole("button")).toHaveCount(28);
    await pilihKursi(page, ["3A", "3B"]);
    await expect(page.getByRole("radio", { name: /Loket Medan/ })).toBeChecked();
    await expect(page.getByRole("radio", { name: /Loket Sidikalang/ })).toBeChecked();
    await expect(tampak(page, "Rp300.000")).toBeVisible();
    await periksaTampilan(page, "halaman pilih kursi");
    await lanjutKeData(page);

    // P-05: email dan nomor telepon wajib dan harus berformat benar.
    await page.getByRole("button", { name: "Periksa pesanan" }).click();
    await expect(isian(page, "Email")).toHaveAttribute("aria-invalid", "true");
    await expect(isian(page, "Nomor telepon (WhatsApp)")).toHaveAccessibleDescription(/Nomor telepon belum benar/);
    await isian(page, "Nama pemesan").fill(TAMU.nama);
    await isian(page, "Email").fill("rina.sitorus@contoh");
    await isian(page, "Nomor telepon (WhatsApp)").fill("12345");
    await isian(page, "Penumpang kursi 3A").fill("Rina Sitorus");
    await isian(page, "Penumpang kursi 3B").fill("Jonatan Sitorus");
    await page.getByRole("button", { name: "Periksa pesanan" }).click();
    await expect(isian(page, "Email")).toHaveAccessibleDescription(/Format email belum benar/);
    await periksaTampilan(page, "form data penumpang");

    // P-05: kontak ditampilkan ulang untuk dicek sebelum bayar.
    await isian(page, "Email").fill(TAMU.email);
    await isian(page, "Nomor telepon (WhatsApp)").fill(TAMU.telepon);
    await page.getByRole("button", { name: "Periksa pesanan" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Periksa sebelum membayar" })).toBeVisible();
    await expect(tampak(page, TAMU.email)).toBeVisible();
    await expect(tampak(page, "0812 3456 7801")).toBeVisible();
    await expect(tampak(page, "Jonatan Sitorus")).toBeVisible();
    // Belum ada pesanan sebelum penumpang menyetujui ringkasan.
    expect(await hitung("SELECT count(*)::int AS n FROM pesanan")).toBe(0);
    await periksaTampilan(page, "ringkasan sebelum bayar");
    await page.getByRole("button", { name: "Lanjut ke pembayaran" }).click();

    // P-06: total akhir terlihat, kursi terkunci 15 menit.
    kodeTamu = await kodeDariHalaman(page);
    await expect(tampak(page, "Rp300.000").first()).toBeVisible();
    await expect(page.getByRole("timer")).toHaveText(/^1[345]\.\d\d$/);
    expect(await statusPesanan(kodeTamu)).toBe("menunggu_bayar");
    expect(await statusTiket(kodeTamu)).toEqual(["3A:terkunci", "3B:terkunci"]);
    await periksaTampilan(page, "halaman pilih metode bayar");

    await page.getByRole("button", { name: "Bayar Rp300.000" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Bayar dengan QRIS" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Kode QRIS untuk pembayaran ini" })).toBeVisible();
    await periksaTampilan(page, "halaman instruksi bayar");

    // Aturan 3: membuka halaman pesanan saja tidak menerbitkan tiket.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Selesaikan pembayaran" })).toBeVisible();
    expect(await statusPesanan(kodeTamu)).toBe("menunggu_bayar");

    // Selama gateway masih tiruan, setiap halaman mengatakannya, dan simulatornya hanya terbuka bagi
    // pemegang pesanan: orang lain yang tahu alamatnya tidak bisa "melunasi" pesanan ini tanpa uang.
    await expect(page.getByTestId("pita-uji-coba")).toContainText("Mode uji coba");
    const alamatSim = await alamatSimulator(page);
    expect(await (await page.request.get(alamatSim)).text()).toContain("Status di gateway");
    const penyusup = await kontekBaru(browser);
    try {
      const isi = await (await penyusup.request.get(alamatSim)).text();
      expect(isi).not.toContain("Status di gateway");
      expect(isi).not.toContain("Rp300.000");
    } finally {
      await penyusup.close();
    }
    expect(await statusPesanan(kodeTamu)).toBe("menunggu_bayar");

    // P-06: status berubah sendiri setelah gateway mengonfirmasi; halaman tidak dimuat ulang oleh tes.
    await bayarDiSimulator(context, page);
    await expect(page.getByRole("heading", { level: 1, name: "E-tiket Anda" })).toBeVisible({ timeout: 20_000 });

    // P-07: kode booking, QR per penumpang, kursi, jam, dan titik naik.
    await expect(tampak(page, kodeTamu).first()).toBeVisible();
    await expect(page.getByRole("img", { name: "Kode QR tiket kursi 3A atas nama Rina Sitorus" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Kode QR tiket kursi 3B atas nama Jonatan Sitorus" })).toBeVisible();
    await expect(tampak(page, "Naik di Loket Medan")).toBeVisible();
    await expect(tampak(page, "08.30").first()).toBeVisible();
    expect(await statusPesanan(kodeTamu)).toBe("terbit");
    expect(await statusTiket(kodeTamu)).toEqual(["3A:terjual", "3B:terjual"]);

    // P-07: e-tiket dikirim ke email dan WhatsApp.
    const kirim = page.getByRole("region", { name: "Pengiriman e-tiket" });
    await expect(kirim.getByText(/^Terkirim/)).toHaveCount(2, { timeout: 40_000 });
    const pesanKeluar = await kueri<{ kanal: string; tujuan: string; isi: string }>("SELECT kanal::text AS kanal, tujuan, isi FROM pesan_tiruan WHERE berhasil ORDER BY kanal");
    expect(pesanKeluar.map((p) => [p.kanal, p.tujuan])).toEqual([["email", TAMU.email], ["whatsapp", "+6281234567801"]]);
    expect(pesanKeluar.every((p) => p.isi.includes(kodeTamu))).toBe(true);
    await periksaTampilan(page, "halaman e-tiket");

    // Aturan 10: QR hanya berisi token acak.
    const token = await kueri<{ token_qr: string }>("SELECT t.token_qr FROM tiket t JOIN pesanan p ON p.id = t.pesanan_id WHERE p.kode_booking = $1", [kodeTamu]);
    for (const t of token) {
      expect(t.token_qr).toMatch(/^[A-Za-z0-9_-]{20,}$/);
      expect(t.token_qr).not.toContain(kodeTamu);
    }
  });

  test("P-02 P-03: sisa kursi dan denah dihitung untuk ruas yang dicari, bukan untuk seluruh perjalanan", async ({ page }) => {
    // Bus yang sama (berangkat Kualanamu 07.00, Medan 08.30, Sidikalang 13.45). Kursi 3A dan 3B
    // baru terjual untuk Medan ke Sidikalang saja.
    const kartu = (jam: string) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name: `Pilih kursi untuk berangkat ${jam}` }) });

    // Ruas yang tidak bersinggungan: semua kursi masih kosong, termasuk 3A dan 3B.
    await cari(page, "Sidikalang", "Dolok Sanggul");
    await expect(kartu("13.45")).toContainText("Sisa 28 dari 28 kursi");
    await pilihJam(page, "13.45");
    await expect(page.getByRole("button", { name: "Kursi 3A, kosong" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Kursi 3B, kosong" })).toBeVisible();
    await expect(tampak(page, /Sisa 28 kursi untuk ruas Sidikalang ke Dolok Sanggul/)).toBeVisible();

    // Ruas yang melewati Medan ke Sidikalang kehilangan dua kursi itu.
    await cari(page, "Kualanamu", "Dolok Sanggul");
    await expect(kartu("07.00")).toContainText("Sisa 26 dari 28 kursi");
    // Bus lain pada hari yang sama tidak terpengaruh.
    await expect(kartu("12.00")).toContainText("Sisa 28 dari 28 kursi");
    await pilihJam(page, "07.00");
    await expect(page.getByRole("img", { name: "Kursi 3A, terisi" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Kursi 3B, terisi" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Kursi 3C, kosong" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Denah kursi" }).getByRole("button")).toHaveCount(26);
    await expect(tampak(page, /Sisa 26 kursi untuk ruas Kualanamu ke Dolok Sanggul/)).toBeVisible();

    // Ruas yang sama dengan yang terjual.
    await cari(page, "Medan", "Sidikalang");
    await expect(kartu("08.30")).toContainText("Sisa 26 dari 28 kursi");
  });

  test("P-08: unduh PDF, kirim ulang, dan buka pesanan dari perangkat lain dengan kode booking + kontak", async ({ page, browser }) => {
    // Perangkat ini tidak punya cookie pesanan itu: halaman pesanan meminta bukti, bukan menampilkan isinya.
    await page.goto(`/pesanan/${kodeTamu}`);
    await expect(page.getByRole("heading", { level: 1, name: "Buka pesanan" })).toBeVisible();
    await expect(page.getByText("Rina Sitorus")).toHaveCount(0);
    expect((await page.request.get(`/pesanan/${kodeTamu}/unduh`)).status()).toBe(404);

    // Aturan 9: kontak yang salah ditolak tanpa membedakan "kode tidak ada" dan "kontak salah".
    await page.goto("/cek-pesanan");
    await periksaTampilan(page, "halaman cek pesanan");
    await isian(page, "Kode booking").fill(kodeTamu.toLowerCase());
    const kontak = isian(page, "Email atau nomor telepon pemesan");
    await kontak.fill("orang.lain@contoh.com");
    await page.getByRole("button", { name: "Buka pesanan" }).click();
    await expect(kontak).toHaveAccessibleDescription(/Kode booking atau kontak tidak cocok/);
    await expect(kontak).toBeFocused();
    await isian(page, "Kode booking").fill("ZZZZ999");
    await page.getByRole("button", { name: "Buka pesanan" }).click();
    // Pesannya sama dengan percobaan pertama dan masih tampil, jadi bukan tanda jawaban kedua sudah
    // tiba. Tandanya: fokus, yang tadi pindah ke tombol, kembali ke isian yang salah.
    await expect(kontak).toBeFocused();
    await expect(kontak).toHaveAccessibleDescription(/Kode booking atau kontak tidak cocok/);

    // Nomor telepon dalam format lokal diterima.
    await isian(page, "Kode booking").fill(kodeTamu);
    await kontak.fill("081234567801");
    await page.getByRole("button", { name: "Buka pesanan" }).click();
    await expect(page).toHaveURL(new RegExp(`/pesanan/${kodeTamu}$`));
    await expect(page.getByRole("heading", { level: 1, name: "E-tiket Anda" })).toBeVisible();

    // Unduh PDF.
    const unduhan = await page.request.get(`/pesanan/${kodeTamu}/unduh`);
    expect(unduhan.status()).toBe(200);
    expect(unduhan.headers()["content-type"]).toBe("application/pdf");
    expect((await unduhan.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    await expect(page.getByRole("link", { name: "Unduh e-tiket (PDF)" })).toHaveAttribute("href", `/pesanan/${kodeTamu}/unduh`);

    // Kirim ulang ke email.
    await page.getByRole("button", { name: "Kirim ulang ke email" }).click();
    await tungguPemberitahuan(page, /E-tiket dikirim ke ri•••@contoh\.com/);
    expect(await hitung("SELECT count(*)::int AS n FROM pesan_tiruan WHERE kanal = 'email' AND tujuan = $1", [TAMU.email])).toBe(2);

    // Tautan tiket di pesan membuka pesanan di perangkat mana pun, tanpa memuat data pribadi di alamatnya.
    const [pesan] = await kueri<{ isi: string }>("SELECT isi FROM pesan_tiruan WHERE kanal = 'whatsapp' ORDER BY id LIMIT 1");
    const tautan = /https?:\/\/\S+\/t\/[A-Z0-9]{7}-[A-Za-z0-9_-]+/.exec(pesan!.isi)?.[0];
    expect(tautan).toBeTruthy();
    expect(tautan).not.toContain("contoh.com");
    const lain = await kontekBaru(browser);
    try {
      const halaman = await lain.newPage();
      await halaman.goto(tautan!);
      await expect(halaman).toHaveURL(new RegExp(`/pesanan/${kodeTamu}$`));
      await expect(halaman.getByRole("img", { name: /Kode QR tiket kursi 3A/ })).toBeVisible();
      // Tautan yang diubah tidak membuka apa pun.
      await halaman.goto(`${tautan!.slice(0, -4)}AAAA`);
      await expect(halaman).toHaveURL(/\/cek-pesanan\?tautan=tidak-berlaku$/);
      await expect(tampak(halaman, "Tautan tiket itu tidak berlaku")).toBeVisible();

      // Pesan berisi tautan bisa diteruskan: pemegang tautan saja boleh melihat tiket, tetapi tidak
      // bisa membatalkan pesanan atau mematikan tautan.
      await halaman.goto(tautan!);
      await expect(halaman.getByRole("heading", { level: 1, name: "E-tiket Anda" })).toBeVisible();
      await expect(halaman.getByRole("button", { name: "Matikan tautan lama" })).toHaveCount(0);
      await halaman.goto(`/pesanan/${kodeTamu}/batalkan`);
      await expect(tampak(halaman, "Buktikan dulu bahwa Anda pemesannya")).toBeVisible();
      await expect(halaman.getByRole("button", { name: /^Batalkan/ })).toHaveCount(0);
      await periksaTampilan(halaman, "halaman batal yang dibuka lewat tautan tiket");

      // Pemesan, yang sudah terbukti lewat kode booking + kontak, mematikan tautan yang beredar.
      await page.getByRole("button", { name: "Matikan tautan lama" }).click();
      await periksaTampilan(page, "konfirmasi mematikan tautan");
      await page.getByRole("button", { name: "Ya, matikan tautan lama" }).click();
      await tungguPemberitahuan(page, /Tautan lama sudah dimatikan/);
      await halaman.goto(tautan!);
      await expect(halaman).toHaveURL(/\/cek-pesanan\?tautan=tidak-berlaku$/);
      // Peramban yang tadi masuk lewat tautan ikut kehilangan akses; pemesan tidak, dan tiketnya tetap berlaku.
      await halaman.goto(`/pesanan/${kodeTamu}`);
      await expect(halaman.getByRole("heading", { level: 1, name: "Buka pesanan" })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: "E-tiket Anda" })).toBeVisible();
      expect(await statusTiket(kodeTamu)).toEqual(["3A:terjual", "3B:terjual"]);
    } finally {
      await lain.close();
    }
  });

  test("P-07: halaman sukses tetap menampilkan tiket walaupun email, WhatsApp, dan SMS gagal terkirim", async ({ page, context }) => {
    await cari(page, "Medan", "Sidikalang");
    await pilihJam(page, "08.30");
    // P-03: kursi yang sudah terjual di ruas ini tidak bisa dipilih.
    await expect(page.getByRole("img", { name: "Kursi 3A, terisi" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Kursi 3A/ })).toHaveCount(0);
    await pilihKursi(page, ["4A"]);
    await lanjutKeData(page);
    // Pengirim tiruan menggagalkan email ber-"+gagal" dan nomor berakhiran 00000 (WhatsApp dan SMS).
    const kode = await pesanSebagaiTamu(page, { nama: "Sahat Purba", email: "sahat+gagal@contoh.com", telepon: "081200000000" }, { "4A": "Sahat Purba" });
    await page.getByText("Virtual account", { exact: true }).click();
    await page.getByRole("button", { name: "Bayar Rp150.000" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Bayar dengan Virtual account" })).toBeVisible();
    await bayarDiSimulator(context, page);

    await expect(page.getByRole("heading", { level: 1, name: "E-tiket Anda" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("img", { name: "Kode QR tiket kursi 4A atas nama Sahat Purba" })).toBeVisible();
    const kirim = page.getByRole("region", { name: "Pengiriman e-tiket" });
    await expect(kirim.getByText("E-tiket belum berhasil dikirim")).toBeVisible({ timeout: 60_000 });
    await expect(kirim.getByText("Gagal terkirim")).toHaveCount(3);
    await expect(page.getByRole("img", { name: /Kode QR tiket kursi 4A/ })).toBeVisible();
    expect(await statusPesanan(kode)).toBe("terbit");
    // Tiket tetap bisa diunduh.
    expect((await page.request.get(`/pesanan/${kode}/unduh`)).status()).toBe(200);
    await periksaTampilan(page, "halaman e-tiket dengan pengiriman gagal");
  });
});

test.describe("Alur login (P-04, P-09)", () => {
  test("P-04: pilihan kursi tidak hilang saat mendaftar di tengah pemesanan; data pemesan diambil dari profil", async ({ page, context }) => {
    await cari(page, "Medan", "Sidikalang");
    await pilihJam(page, "08.30");
    await pilihKursi(page, ["5A"]);

    // Masuk dari kepala halaman selagi kursi sudah dipilih.
    const masuk = page.getByRole("navigation", { name: "Akun dan pesanan" }).getByRole("link", { name: "Masuk" });
    await expect(masuk).toHaveAttribute("href", /kursi%3D5A/);
    await masuk.click();
    await expect(page.getByRole("heading", { level: 1, name: "Masuk" })).toBeVisible();
    await expect(tampak(page, /Pilihan kursi Anda tetap tersimpan/)).toBeVisible();
    await periksaTampilan(page, "halaman masuk");
    await page.getByRole("link", { name: "Daftar", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Buat akun" })).toBeVisible();
    await periksaTampilan(page, "halaman daftar");

    // Isian yang salah ditolak di kolomnya.
    await isian(page, "Nama lengkap").fill(AKUN.nama);
    await isian(page, "Email").fill(AKUN.email);
    await isian(page, "Nomor telepon (WhatsApp)").fill(AKUN.telepon);
    await isian(page, "Kata sandi").fill("pendek");
    await page.getByRole("button", { name: "Buat akun" }).click();
    await expect(isian(page, "Kata sandi")).toHaveAccessibleDescription(/minimal 8 karakter/);
    await isian(page, "Kata sandi").fill(AKUN.sandi);
    await page.getByRole("button", { name: "Buat akun" }).click();

    // Kembali ke denah dengan kursi yang sama masih terpilih.
    await expect(page).toHaveURL(/\/pesan\/\d+\?.*kursi=5A/);
    await expect(page.getByRole("button", { name: "Kursi 5A, pilihan Anda" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("navigation", { name: "Akun dan pesanan" }).getByRole("link", { name: "Pesanan saya" })).toBeVisible();

    // Data pemesan berasal dari profil; tidak ada isian email atau telepon.
    await lanjutKeData(page);
    await expect(tampak(page, /Diambil dari profil akun Anda/)).toBeVisible();
    await expect(tampak(page, AKUN.email)).toBeVisible();
    await expect(page.getByLabel("Email", { exact: true }).filter({ visible: true })).toHaveCount(0);
    await page.getByRole("checkbox", { name: "Sama dengan pemesan" }).check();
    await expect(isian(page, "Penumpang kursi 5A")).toHaveValue(AKUN.nama);
    await page.getByRole("button", { name: "Periksa pesanan" }).click();
    // P-05 berlaku juga untuk akun: kontak profil ditampilkan ulang sebelum bayar.
    await expect(tampak(page, AKUN.email)).toBeVisible();
    await expect(tampak(page, "0812 3456 7802")).toBeVisible();
    await page.getByRole("button", { name: "Lanjut ke pembayaran" }).click();
    kodeAkun = await kodeDariHalaman(page);

    await page.getByText("E-wallet", { exact: true }).click();
    await page.getByRole("button", { name: "Bayar Rp150.000" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Bayar dengan E-wallet" })).toBeVisible();
    await bayarDiSimulator(context, page);
    await expect(page.getByRole("heading", { level: 1, name: "E-tiket Anda" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("img", { name: `Kode QR tiket kursi 5A atas nama ${AKUN.nama}` })).toBeVisible();

    // Pesanan tercatat atas akun itu dan muncul di riwayatnya.
    expect(await hitung("SELECT count(*)::int AS n FROM pesanan p JOIN pengguna u ON u.id = p.pengguna_id WHERE p.kode_booking = $1 AND u.email = $2 AND u.peran = 'penumpang'", [kodeAkun, AKUN.email])).toBe(1);
    await page.getByRole("link", { name: "Pesanan saya" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Pesanan saya" })).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(`Tiket terbit.*${kodeAkun}`) })).toBeVisible();
    await periksaTampilan(page, "halaman pesanan saya");
  });

  test("P-04: masuk dengan email dan kata sandi di langkah data penumpang tanpa kehilangan kursi; pesanan akun terbuka di perangkat lain", async ({ page }) => {
    await cari(page, "Medan", "Sidikalang");
    await pilihJam(page, "13.30");
    await pilihKursi(page, ["6A", "6B"]);
    await lanjutKeData(page);
    await isian(page, "Penumpang kursi 6B").fill("Marta Manalu");

    await page.getByRole("main").getByRole("link", { name: "Masuk", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Masuk" })).toBeVisible();
    // Kata sandi salah: pesan umum di isiannya, tetap di halaman masuk.
    await isian(page, "Email").fill(AKUN.email);
    await isian(page, "Kata sandi").fill("bukan-sandinya");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(isian(page, "Kata sandi")).toHaveAccessibleDescription(/Email atau kata sandi salah/);
    await isian(page, "Kata sandi").fill(AKUN.sandi);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();

    // Kembali ke langkah data dengan kursi yang sama, profil terisi, dan nama yang sudah diketik masih ada.
    await expect(page).toHaveURL(/\/pesan\/\d+\/data\?.*kursi=6A%2C6B/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Medan");
    await expect(tampak(page, /Diambil dari profil akun Anda/)).toBeVisible();
    await expect(tampak(page, /Kursi\s*6A, 6B/).first()).toBeVisible();
    await expect(isian(page, "Penumpang kursi 6B")).toHaveValue("Marta Manalu");

    // Pesanan yang dibuat dengan akun terbuka tanpa kode + kontak, karena pemiliknya sedang masuk.
    await page.goto(`/pesanan/${kodeAkun}`);
    await expect(page.getByRole("heading", { level: 1, name: "E-tiket Anda" })).toBeVisible();
  });

  test("P-04: keluar mematikan sesi di semua perangkat; cookie sesi yang tersalin sebelum keluar tidak bisa dipakai lagi", async ({ page, context, browser }) => {
    await page.goto("/masuk");
    await tungguHidup(isian(page, "Email"));
    await isian(page, "Email").fill(AKUN.email);
    await isian(page, "Kata sandi").fill(AKUN.sandi);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    const keluar = page.getByRole("button", { name: "Keluar" });
    await expect(keluar).toBeVisible();

    // Cookie sesi disalin ke peramban lain, seperti cookie yang dicuri atau perangkat kedua.
    const salinan = await browser.newContext({ ...PONSEL, storageState: { cookies: await context.cookies(), origins: [] } });
    try {
      const lain = await salinan.newPage();
      await lain.goto(`/pesanan/${kodeAkun}`);
      await expect(lain.getByRole("heading", { level: 1, name: "E-tiket Anda" })).toBeVisible();

      await tungguHidup(keluar);
      await keluar.click();
      await expect(page.getByRole("banner").getByRole("link", { name: "Masuk", exact: true })).toBeVisible();

      // Sesudah keluar, salinan itu tidak lagi dikenali: riwayat dan pesanan akun tertutup.
      await lain.goto("/pesanan-saya");
      await expect(lain).toHaveURL(/\/masuk/);
      await lain.goto(`/pesanan/${kodeAkun}`);
      await expect(lain.getByRole("heading", { level: 1, name: "E-tiket Anda" })).toHaveCount(0);
      await expect(lain.getByRole("banner").getByRole("button", { name: "Keluar" })).toHaveCount(0);
    } finally {
      await salinan.close();
    }
  });

  test("P-09: nilai refund terlihat sebelum disetujui; setelah disetujui kursi dijual lagi", async ({ page }) => {
    // Masuk lagi di konteks baru (tes sebelumnya memakai halaman lain).
    await page.goto(`/masuk?kembali=${encodeURIComponent(`/pesanan/${kodeAkun}`)}`);
    await isian(page, "Email").fill(AKUN.email);
    await isian(page, "Kata sandi").fill(AKUN.sandi);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "E-tiket Anda" })).toBeVisible();

    await page.getByRole("link", { name: "Batalkan pesanan" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Batalkan pesanan" })).toBeVisible();
    // Lebih dari 48 jam sebelum berangkat dari Medan: 90% dari Rp150.000.
    const nilai = page.getByRole("region", { name: "Dana yang kembali bila dibatalkan sekarang" });
    await expect(nilai.getByText("Rp135.000", { exact: true })).toBeVisible();
    await expect(nilai.getByText(/90% dari Rp150\.000/)).toBeVisible();
    await expect(nilai.getByText("Rp15.000", { exact: true })).toBeVisible();
    await expect(tampak(page, "Berlaku sekarang")).toHaveCount(1);
    await expect(tampak(page, /Batas waktu dihitung dari jam berangkat di Medan/)).toBeVisible();
    await periksaTampilan(page, "halaman pembatalan");

    // Melihat nilai refund tidak mengubah apa pun, dan tombolnya terkunci sampai penumpang menyetujui.
    expect(await statusPesanan(kodeAkun)).toBe("terbit");
    expect(await hitung("SELECT count(*)::int AS n FROM refund")).toBe(0);
    const tombol = page.getByRole("button", { name: "Batalkan dan terima Rp135.000" });
    await expect(tombol).toBeDisabled();
    await page.getByRole("checkbox", { name: /Saya setuju pesanan dibatalkan dengan refund Rp135\.000/ }).check();
    await tombol.click();

    await expect(page).toHaveURL(new RegExp(`/pesanan/${kodeAkun}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Pesanan dibatalkan" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Refund" }).getByText("Rp135.000", { exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: /Kode QR tiket/ })).toHaveCount(0);
    expect(await statusPesanan(kodeAkun)).toBe("refund");
    expect(await statusTiket(kodeAkun)).toEqual(["5A:dibatalkan"]);
    const refund = await kueri("SELECT alasan::text AS alasan, persen, dasar, nilai, status::text AS status FROM refund");
    expect(refund.map((r) => ({ ...r }))).toEqual([{ alasan: "dibatalkan_penumpang", persen: 90, dasar: 150_000, nilai: 135_000, status: "menunggu" }]);
    await periksaTampilan(page, "halaman pesanan dibatalkan");

    // Kursi 5A bisa dipilih lagi.
    await cari(page, "Medan", "Sidikalang");
    await pilihJam(page, "08.30");
    await expect(page.getByRole("button", { name: "Kursi 5A, kosong" })).toBeVisible();
  });
});

test.describe("Kursi yang diperebutkan dan konfirmasi pembayaran", () => {
  test("PRD kunci kursi: dua orang menekan bayar untuk kursi yang sama pada saat bersamaan; satu berhasil, satu diminta memilih ulang", async ({ browser }) => {
    const [satu, dua] = [await kontekBaru(browser), await kontekBaru(browser)];
    try {
      const pembeli = [
        { halaman: await satu.newPage(), nama: "Pembeli Pertama", email: "pertama@contoh.com", telepon: "081234567811" },
        { halaman: await dua.newPage(), nama: "Pembeli Kedua", email: "kedua@contoh.com", telepon: "081234567812" },
      ];
      // Keduanya sampai di ringkasan dengan kursi 7C, belum ada yang menekan "Lanjut ke pembayaran".
      for (const { halaman, ...kontak } of pembeli) {
        await cari(halaman, "Sidikalang", "Dolok Sanggul");
        await pilihJam(halaman, "13.45");
        await pilihKursi(halaman, ["7C"]);
        await lanjutKeData(halaman);
        await isian(halaman, "Nama pemesan").fill(kontak.nama);
        await isian(halaman, "Email").fill(kontak.email);
        await isian(halaman, "Nomor telepon (WhatsApp)").fill(kontak.telepon);
        await isian(halaman, "Penumpang kursi 7C").fill(kontak.nama);
        await halaman.getByRole("button", { name: "Periksa pesanan" }).click();
        await expect(halaman.getByRole("heading", { level: 2, name: "Periksa sebelum membayar" })).toBeVisible();
      }

      // Keduanya menekan tombol pada saat yang sama; siapa yang menang ditentukan basis data.
      await Promise.all(pembeli.map(({ halaman }) => halaman.getByRole("button", { name: "Lanjut ke pembayaran" }).click()));
      const nasib = await Promise.all(
        pembeli.map(async ({ halaman }) => {
          const menang = halaman.getByRole("heading", { level: 1, name: "Selesaikan pembayaran" });
          const ditolak = halaman.getByRole("alert").filter({ hasText: "Kursi 7C sudah tidak tersedia" });
          await expect(menang.or(ditolak)).toBeVisible();
          return (await menang.isVisible()) ? "menang" : "ditolak";
        }),
      );
      expect([...nasib].sort()).toEqual(["ditolak", "menang"]);
      const pemenang = pembeli[nasib.indexOf("menang")]!;
      const kalah = pembeli[nasib.indexOf("ditolak")]!;

      // Hanya satu pesanan yang memegang kursi itu, dan yang kalah tidak punya pesanan sama sekali.
      const kodeMenang = await kodeDariHalaman(pemenang.halaman);
      expect(await hitung("SELECT count(*)::int AS n FROM tiket WHERE nomor_kursi = '7C' AND status IN ('terkunci', 'terjual')")).toBe(1);
      expect(await statusTiket(kodeMenang)).toEqual(["7C:terkunci"]);
      expect(await hitung("SELECT count(*)::int AS n FROM pesanan WHERE email = $1", [pemenang.email])).toBe(1);
      expect(await hitung("SELECT count(*)::int AS n FROM pesanan WHERE email = $1", [kalah.email])).toBe(0);

      // Yang kalah tetap di langkah data, diberi tahu kursi mana yang hilang, dan diminta memilih ulang.
      const b = kalah.halaman;
      await expect(b).toHaveURL(/\/data\?/);
      const peringatan = b.getByRole("alert").filter({ hasText: "Kursi 7C sudah tidak tersedia" });
      await expect(peringatan).toContainText("Pilih kursi lain untuk melanjutkan");
      await expect(b.getByRole("button", { name: "Lanjut ke pembayaran" })).toHaveCount(0);
      await periksaTampilan(b, "peringatan kursi sudah diambil");

      // Di denah, 7C sudah terisi dan kursi lain masih bisa dipilih.
      await peringatan.getByRole("link", { name: "Pilih kursi lain" }).click();
      await expect(b.getByRole("img", { name: "Kursi 7C, terisi" })).toBeVisible();
      await pilihKursi(b, ["7D"]);
      await lanjutKeData(b);
      // Data yang sudah diketik tidak hilang.
      await expect(isian(b, "Nama pemesan")).toHaveValue(kalah.nama);
      await expect(isian(b, "Email")).toHaveValue(kalah.email);
    } finally {
      await satu.close();
      await dua.close();
    }
  });

  test("Aturan 3 dan 4: webhook bertanda tangan salah ditolak; notifikasi ganda hanya menerbitkan satu tiket", async ({ page, context, request }) => {
    await cari(page, "Sidikalang", "Dolok Sanggul");
    await pilihJam(page, "13.45");
    await pilihKursi(page, ["2A"]);
    await lanjutKeData(page);
    const kode = await pesanSebagaiTamu(page, { nama: "Lasma Hutagalung", email: "lasma@contoh.com", telepon: "081234567821" }, { "2A": "Lasma Hutagalung" });
    await page.getByRole("button", { name: "Bayar Rp60.000" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Bayar dengan QRIS" })).toBeVisible();

    // Siapa pun bisa mengirim permintaan ke alamat webhook; tanpa tanda tangan yang benar tidak ada yang berubah.
    // Isi notifikasi palsu ini benar semua (nomor referensi dan nilainya), hanya tanda tangannya yang tidak sah.
    const [bayar] = await kueri<{ referensi: string }>("SELECT b.referensi FROM pembayaran b JOIN pesanan p ON p.id = b.pesanan_id WHERE p.kode_booking = $1", [kode]);
    const palsu = { referensi: bayar!.referensi, status: "lunas", nilai: 60_000, metode: "qris", id_transaksi: `TIRUAN-${bayar!.referensi}` };
    const tandaPalsu: Record<string, string>[] = [{}, { "x-tanda-tangan": "0".repeat(64) }, { "x-tanda-tangan": "bukan-heksadesimal" }];
    for (const header of tandaPalsu) {
      const jawab = await request.post("/api/webhook/pembayaran/tiruan", { data: palsu, headers: header });
      expect(jawab.status(), `tanda tangan ${JSON.stringify(header)}`).toBe(401);
    }
    expect((await request.post("/api/webhook/pembayaran/tidak-ada", { data: palsu })).status()).toBe(404);
    expect(await statusPesanan(kode)).toBe("menunggu_bayar");
    expect(await statusTiket(kode)).toEqual(["2A:terkunci"]);

    // Gateway mengirim notifikasi lunas, lalu mengirim notifikasi yang sama dua kali lagi.
    const simulator = await alamatSimulator(page);
    await tekanDiSimulator(context, simulator);
    await tekanDiSimulator(context, simulator, "Kirim notifikasi dua kali");
    await page.goto(`/pesanan/${kode}`);
    await expect(page.getByRole("heading", { level: 1, name: "E-tiket Anda" })).toBeVisible();
    await expect(page.getByRole("img", { name: /Kode QR tiket/ })).toHaveCount(1);
    expect(await statusTiket(kode)).toEqual(["2A:terjual"]);
    expect(await hitung("SELECT count(*)::int AS n FROM pembayaran b JOIN pesanan p ON p.id = b.pesanan_id WHERE p.kode_booking = $1 AND b.status = 'lunas'", [kode])).toBe(1);
    expect(await hitung("SELECT count(*)::int AS n FROM peristiwa_pesanan e JOIN pesanan p ON p.id = e.pesanan_id WHERE p.kode_booking = $1 AND e.jenis = 'terbit'", [kode])).toBe(1);
  });

  test("P-06 batas bayar lewat: halaman memberi tahu, pembayaran tidak bisa dimulai, dan kursinya bisa dipesan orang lain", async ({ page, browser }) => {
    await cari(page, "Sidikalang", "Dolok Sanggul");
    await pilihJam(page, "13.45");
    await pilihKursi(page, ["2B"]);
    await lanjutKeData(page);
    const kode = await pesanSebagaiTamu(page, { nama: "Darwin Sinaga", email: "darwin@contoh.com", telepon: "081234567831" }, { "2B": "Darwin Sinaga" });

    // Lima belas menit berlalu: batas bayar dan kunci kursi digeser ke masa lalu langsung di basis data.
    await kueri("UPDATE pesanan SET dibuat_pada = dibuat_pada - interval '16 minutes', batas_bayar_pada = batas_bayar_pada - interval '16 minutes' WHERE kode_booking = $1", [kode]);
    await kueri("UPDATE tiket SET kunci_kedaluwarsa_pada = kunci_kedaluwarsa_pada - interval '16 minutes' WHERE pesanan_id = (SELECT id FROM pesanan WHERE kode_booking = $1)", [kode]);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Batas bayar sudah lewat" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Bayar Rp/ })).toHaveCount(0);
    await periksaTampilan(page, "halaman pesanan kedaluwarsa");

    // Orang lain memesan kursi yang sama walaupun worker belum sempat melepas kuncinya (Aturan 2).
    const lain = await kontekBaru(browser);
    try {
      const halaman = await lain.newPage();
      await cari(halaman, "Sidikalang", "Dolok Sanggul");
      await pilihJam(halaman, "13.45");
      await pilihKursi(halaman, ["2B"]);
      await lanjutKeData(halaman);
      const kodeBaru = await pesanSebagaiTamu(halaman, { nama: "Ester Nainggolan", email: "ester@contoh.com", telepon: "081234567832" }, { "2B": "Ester Nainggolan" });
      expect(await statusTiket(kodeBaru)).toEqual(["2B:terkunci"]);
      expect(await statusPesanan(kode)).toBe("kedaluwarsa");
      expect(await statusTiket(kode)).toEqual(["2B:kedaluwarsa"]);
    } finally {
      await lain.close();
    }
  });

  test("P-01 (kecepatan): hasil pencarian tampil di bawah 2 detik pada jaringan 4G lambat tiruan", async ({ page, browser, browserName }) => {
    test.skip(browserName !== "chromium", "Peniruan jaringan memakai protokol DevTools milik Chromium.");

    /** Jaringan 4G lambat: latensi 150 ms, unduh 1,6 Mbps, unggah 750 kbps. */
    const LATENSI_MS = 150;
    async function perlambat(halaman: Page): Promise<void> {
      const cdp = await halaman.context().newCDPSession(halaman);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: LATENSI_MS, downloadThroughput: 200_000, uploadThroughput: 93_750 });
    }
    const hasilPertama = (halaman: Page) => halaman.getByRole("link", { name: /^Pilih kursi untuk berangkat/ }).first();

    // 1. Dari beranda: form sudah terisi, penumpang menekan "Cari jadwal".
    await page.goto("/");
    await tungguHidup(isian(page, "Dari"));
    await isian(page, "Dari").selectOption({ label: "Medan" });
    await isian(page, "Ke").selectOption({ label: "Sidikalang" });
    await isian(page, "Tanggal berangkat").fill(TANGGAL);
    await perlambat(page);
    const mulaiCari = Date.now();
    await page.getByRole("button", { name: "Cari jadwal" }).click();
    await hasilPertama(page).waitFor();
    const dariBeranda = Date.now() - mulaiCari;

    // 2. Alamat hasil pencarian dibuka langsung di peramban yang belum pernah memuat situs ini.
    const alamat = page.url();
    const lain = await kontekBaru(browser);
    let bukaLangsung: number;
    try {
      const halaman = await lain.newPage();
      await perlambat(halaman);
      const mulaiBuka = Date.now();
      await halaman.goto(alamat, { waitUntil: "commit" });
      await hasilPertama(halaman).waitFor();
      bukaLangsung = Date.now() - mulaiBuka;
    } finally {
      await lain.close();
    }

    console.info(`[kecepatan] hasil pencarian pada jaringan 4G lambat tiruan: ${dariBeranda} ms dari beranda, ${bukaLangsung} ms dibuka langsung`);
    // Peniruan jaringan benar-benar aktif: tidak ada jawaban yang datang lebih cepat dari latensinya.
    expect(Math.min(dariBeranda, bukaLangsung)).toBeGreaterThanOrEqual(LATENSI_MS);
    expect(dariBeranda).toBeLessThan(2000);
    expect(bukaLangsung).toBeLessThan(2000);
  });
});
