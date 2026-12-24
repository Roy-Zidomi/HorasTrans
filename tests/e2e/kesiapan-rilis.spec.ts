/**
 * Tahap 4 (kesiapan rilis) di peramban: admin memilih jadwal yang dijual di web, halaman
 * pemantauan, dan draf kebijakan privasi serta syarat layanan. Pindai tanpa sinyal (O-06)
 * diuji di operasional.spec.ts, bersama alur kru lainnya.
 *
 * Aturannya diuji lebih rinci di tests/integrasi (jual-web, pemantauan, pengingat); di sini
 * yang diuji adalah layar dan sambungannya ke layanan.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { hariIniWib, tambahHari } from "@/lib/waktu";
import { hitung, kueri, padaTampilanAkhir, tanpaGeserSamping, tungguPemberitahuan } from "./bantuan";
import { berkasSesi, URL_DASAR, type PeranStaf } from "./lingkungan";
import { test } from "./uji";

const PONSEL = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true } as const;
const ATURAN_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const JADWAL = "Siang dari Kualanamu";

test.describe.configure({ mode: "serial" });

async function periksaTampilan(page: Page, nama: string): Promise<void> {
  await expect(page.getByText(/^(Memuat|Menghitung|Menyiapkan)/).filter({ visible: true })).toHaveCount(0);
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

async function sebagai(browser: Browser, peran: PeranStaf | null, ponsel = true): Promise<{ konteks: BrowserContext; page: Page }> {
  const konteks = await browser.newContext({ ...(ponsel ? PONSEL : { viewport: { width: 1280, height: 800 } }), baseURL: URL_DASAR, locale: "id-ID", timezoneId: "Asia/Jakarta", storageState: peran ? berkasSesi(peran) : undefined });
  return { konteks, page: await konteks.newPage() };
}

test.describe("Tahap 4: admin memilih jadwal yang dijual di web", () => {
  const tanggal = tambahHari(hariIniWib(), 4);
  let jadwalId = 0;
  let perjalananId = 0;
  let alamatCari = "";

  test.beforeAll(async () => {
    const [j] = await kueri<{ id: number }>("SELECT id FROM jadwal WHERE nama = $1", [JADWAL]);
    jadwalId = j!.id;
    const [p] = await kueri<{ id: number }>("SELECT id FROM perjalanan WHERE jadwal_id = $1 AND tanggal = $2", [jadwalId, tanggal]);
    perjalananId = p!.id;
    const kota = await kueri<{ id: number; nama: string }>("SELECT id, nama FROM kota WHERE nama IN ('Kualanamu', 'Dolok Sanggul')");
    alamatCari = `/cari?asal=${kota.find((k) => k.nama === "Kualanamu")!.id}&tujuan=${kota.find((k) => k.nama === "Dolok Sanggul")!.id}&tanggal=${tanggal}`;
  });

  test.afterAll(async () => {
    // Apa pun hasil tesnya, jadwal seed kembali dijual di web untuk berkas tes berikutnya.
    await kueri("UPDATE jadwal SET dijual_di_web = true WHERE id = $1", [jadwalId]);
  });

  test("Tahap 4: jadwal yang dijadikan hanya loket hilang dari pencarian web dan ditolak di halaman pesan, tetapi tetap dijual di loket", async ({ browser }) => {
    const tamu = await sebagai(browser, null);
    const keberangkatan = tamu.page.getByRole("region", { name: "Keberangkatan" }).getByRole("listitem");
    await tamu.page.goto(alamatCari);
    await expect(keberangkatan.first()).toBeVisible();
    const semula = await keberangkatan.count();
    expect(semula).toBeGreaterThanOrEqual(3);
    await expect(tamu.page.getByTestId("hanya-loket")).toHaveCount(0);

    // Admin menghentikan penjualan web jadwal Siang dari daftar jadwal.
    const admin = await sebagai(browser, "admin", false);
    await admin.page.goto("/admin/jadwal");
    const tanda = admin.page.getByTestId(`jual-web-${jadwalId}`);
    await expect(tanda).toHaveText("Dijual di web");
    await admin.page.getByRole("button", { name: new RegExp(`^Hentikan jual web\\s*${JADWAL}$`) }).click();
    await tungguPemberitahuan(admin.page, /hanya dijual di loket|tidak lagi dijual di web/i);
    await expect(tanda).toHaveText("Hanya loket");
    expect(await kueri("SELECT dijual_di_web FROM jadwal WHERE id = $1", [jadwalId])).toEqual([{ dijual_di_web: false }]);
    expect(await hitung("SELECT count(*)::int AS n FROM log_audit WHERE entitas = 'jadwal' AND entitas_id = $1 AND aksi = 'ubah' AND sesudah::text LIKE '%dijualDiWeb%'", [String(jadwalId)])).toBe(1);
    await periksaTampilan(admin.page, "admin: daftar jadwal dengan jadwal hanya loket");

    // Web: keberangkatan Siang tidak ditawarkan lagi, dengan keterangan bahwa ada yang dijual di loket.
    await tamu.page.goto(alamatCari);
    await expect(keberangkatan).toHaveCount(semula - 1);
    await expect(tamu.page.getByTestId("hanya-loket")).toHaveText("1 keberangkatan lain pada tanggal ini hanya dijual di loket");
    await periksaTampilan(tamu.page, "web: hasil cari dengan keberangkatan hanya loket");
    // Alamat halaman pesan yang diketik langsung juga ditolak, di server.
    await tamu.page.goto(`/pesan/${perjalananId}?naik=0&turun=3`);
    await expect(tamu.page.getByText("Keberangkatan ini tidak dijual di web. Tiket bisa dibeli di loket.")).toBeVisible();
    await expect(tamu.page.getByRole("group", { name: "Denah kursi" })).toHaveCount(0);

    // Loket: keberangkatan yang sama tetap bisa dijual.
    const loket = await sebagai(browser, "loket");
    await loket.page.goto(`/loket/jual/${perjalananId}?naik=0&turun=3`);
    await expect(loket.page.getByRole("group", { name: "Denah kursi" })).toBeVisible();
    await expect(loket.page.getByText("Keberangkatan ini tidak bisa dijual")).toHaveCount(0);
    await loket.konteks.close();

    // Admin mengembalikannya; web menawarkannya lagi.
    await admin.page.getByRole("button", { name: new RegExp(`^Jual di web\\s*${JADWAL}$`) }).click();
    await expect(tanda).toHaveText("Dijual di web");
    await tamu.page.goto(alamatCari);
    await expect(keberangkatan).toHaveCount(semula);
    await expect(tamu.page.getByTestId("hanya-loket")).toHaveCount(0);
    await admin.konteks.close();
    await tamu.konteks.close();
  });
});

test.describe("Tahap 4: pemantauan", () => {
  const KUNCI = "UJIE2E:tiket:email";

  test.afterAll(async () => {
    await kueri("DELETE FROM peringatan WHERE kunci = $1", [KUNCI]);
  });

  test("Tahap 4: admin melihat peringatan pengiriman tiket yang gagal dan menandainya ditangani; peran lain tidak bisa membukanya", async ({ browser }) => {
    // Peringatan seperti yang dicatat layanan pengiriman saat e-tiket menyerah (lihat tests/integrasi/pemantauan.test.ts).
    await kueri(
      "INSERT INTO peringatan (jenis, kunci, tingkat, ringkasan, data, jumlah) VALUES ('tiket_tidak_terkirim', $1, 'tinggi', 'E-tiket pesanan UJIE2E tidak terkirim lewat email setelah 5 percobaan. Belum ada kanal yang sampai; hubungi penumpang.', '{\"kode\": \"UJIE2E\", \"kanal\": \"email\"}', 2)",
      [KUNCI],
    );

    const { konteks, page } = await sebagai(browser, "admin");
    await page.goto("/admin");
    await expect(page.getByText(/peringatan sistem belum ditangani/)).toBeVisible();
    await page.getByRole("link", { name: "Buka pemantauan" }).click();
    await expect(page).toHaveURL(/\/admin\/pemantauan$/);
    await expect(page.getByRole("heading", { level: 1, name: "Pemantauan" })).toBeVisible();
    for (const petak of ["Worker", "Pesan ke penumpang", "Webhook pembayaran", "Arsip cadangan"]) await expect(page.getByText(petak, { exact: true }).first()).toBeVisible();
    const peringatan = page.getByTestId("peringatan").filter({ hasText: "UJIE2E" });
    await expect(peringatan).toHaveCount(1);
    await expect(peringatan).toContainText("hubungi penumpang");
    // Tanpa data pribadi: halaman ini tidak memuat alamat email atau nomor telepon siapa pun.
    const isi = await page.locator("main").innerText();
    expect(isi).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(isi).not.toMatch(/(\+62|\b08)\d{8,}/);
    await periksaTampilan(page, "admin: pemantauan dengan peringatan terbuka");

    await peringatan.getByRole("button", { name: /Tandai ditangani/ }).click();
    await expect(page.getByTestId("peringatan").filter({ hasText: "UJIE2E" })).toHaveCount(0);
    expect(await kueri("SELECT status, ditangani_oleh IS NOT NULL AS oleh, ditangani_pada IS NOT NULL AS pada FROM peringatan WHERE kunci = $1", [KUNCI])).toEqual([{ status: "ditangani", oleh: true, pada: true }]);
    expect(await hitung("SELECT count(*)::int AS n FROM log_audit WHERE entitas = 'peringatan' AND aksi = 'ubah'")).toBeGreaterThanOrEqual(1);
    await periksaTampilan(page, "admin: pemantauan setelah ditangani");
    await konteks.close();

    for (const peran of ["loket", "kru", "keuangan"] as const) {
      const lain = await sebagai(browser, peran);
      await lain.page.goto("/admin/pemantauan");
      await expect(lain.page, peran).toHaveURL(/\/staf\/tanpa-akses$/);
      await lain.konteks.close();
    }
  });

  test("Tahap 4: alamat kesehatan worker untuk pemantau luar menjawab tanpa sesi dan tanpa data pribadi", async ({ request }) => {
    // Tes peramban tidak menjalankan worker, jadi jawabannya 503 dengan daftar tugas kosong atau terlambat.
    const jawaban = await request.get("/api/sehat/worker");
    expect([200, 503]).toContain(jawaban.status());
    const isi = (await jawaban.json()) as { status: string };
    expect(["sehat", "terganggu"]).toContain(isi.status);
    expect(jawaban.status() === 200).toBe(isi.status === "sehat");
    expect(JSON.stringify(isi)).not.toMatch(/@|\+62/);
  });
});

test.describe("Tahap 4: draf kebijakan privasi dan syarat layanan", () => {
  test("Tahap 4: kedua dokumen terbuka dari kaki halaman, bertanda draf, dan syarat layanan memuat angka refund yang sedang berlaku", async ({ browser }) => {
    const [aturan] = await kueri<{ atas: number; bawah: number; pa: number; pt: number; pb: number; po: number; kunci: number; tutup: number }>(
      "SELECT jam_refund_atas AS atas, jam_refund_bawah AS bawah, persen_refund_atas AS pa, persen_refund_tengah AS pt, persen_refund_bawah AS pb, persen_refund_dibatalkan_po AS po, menit_kunci_kursi AS kunci, menit_tutup_penjualan_web AS tutup FROM aturan_layanan WHERE id = 1",
    );
    const { konteks, page } = await sebagai(browser, null);
    await page.goto("/");
    await page.getByRole("navigation", { name: "Tautan lain" }).getByRole("link", { name: "Syarat layanan" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Syarat layanan" })).toBeVisible();
    await expect(page.getByText("Draf untuk ditinjau, belum berlaku")).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    const refund = page.getByTestId("tabel-refund");
    await expect(refund).toContainText(`Lebih dari ${aturan!.atas} jam sebelum berangkat`);
    await expect(refund).toContainText(`${aturan!.bawah} sampai ${aturan!.atas} jam sebelum berangkat`);
    expect((await refund.locator("tbody tr td:last-child span.font-mono").allInnerTexts()).map((t) => t.trim())).toEqual([`${aturan!.pa}%`, `${aturan!.pt}%`, `${aturan!.pb}%`, `${aturan!.po}%`]);
    const batas = page.getByTestId("batas-pesan");
    await expect(batas).toContainText(`ditahan ${aturan!.kunci} menit`);
    await expect(batas).toContainText(`ditutup ${aturan!.tutup} menit sebelum bus berangkat`);
    // Bagian yang menunggu PO terlihat sebagai teks bertanda, bukan warna saja.
    expect(await page.getByTestId("isian-po").count()).toBeGreaterThanOrEqual(8);
    await expect(page.getByTestId("isian-po").first()).toContainText("[diisi PO:");
    await periksaTampilan(page, "web: syarat layanan (draf)");

    await page.getByRole("navigation", { name: "Tautan lain" }).getByRole("link", { name: "Kebijakan privasi" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Kebijakan privasi" })).toBeVisible();
    // Next menyimpan halaman sebelumnya secara tersembunyi untuk tombol kembali, jadi yang diperiksa hanya yang tampak.
    const dokumen = page.getByRole("article").filter({ visible: true });
    await expect(dokumen).toHaveCount(1);
    await expect(dokumen.getByText("Draf untuk ditinjau, belum berlaku")).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(dokumen).toContainText("Kami tidak meminta NIK");
    await expect(dokumen).toContainText("3 × 24 jam");
    expect(await dokumen.getByTestId("isian-po").count()).toBeGreaterThanOrEqual(6);
    await periksaTampilan(page, "web: kebijakan privasi (draf)");
    await konteks.close();
  });
});
