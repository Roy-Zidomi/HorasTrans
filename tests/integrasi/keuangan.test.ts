/**
 * O-07: refund dan rekonsiliasi harian antara gateway, kas loket, dan sistem.
 * PRD "Tujuan": selisih rekonsiliasi yang belum dijelaskan Rp0.
 */
import { and, desc, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { gatewayTiruan, logAudit, peringatan, peristiwaPesanan, refund, rekonsiliasiHarian, setoranKas } from "@/db/skema";
import { GalatAturan, GalatTidakDitemukan, GalatValidasi } from "@/lib/galat";
import { hariIniWib, wibKeUtc } from "@/lib/waktu";
import { pasangAdapter } from "@/server/adapter";
import { bayarDiGatewayTiruan, gerbangTiruan } from "@/server/adapter/tiruan-pembayaran";
import type { Aktor } from "@/server/izin";
import { bukaHari, catatSetoran, daftarRefund, daftarTransaksi, gagalkanRefund, hapusSetoran, rekonsiliasiHari, riwayatTutup, selesaikanRefund, tutupHari } from "@/server/layanan/keuangan";
import { batalkanPerjalanan } from "@/server/layanan/operasi";
import { batalkanPesanan } from "@/server/layanan/pesanan";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, isiPesanan, kosongkan, type DataDasar } from "./bantuan";
import { batasanDari, jualLoket, pesanUntuk } from "./bantuan-operasional";
import { bayarLunas, kirimWebhook, kontakUji, kosongkanPenjualan, mulaiBayar, pembayaranDari, pesan, pesananDari, tiketDari } from "./bantuan-penjualan";

const [KNO, MDN, SDK] = [0, 1, 2] as const;
const HARI_INI = hariIniWib();
/** Besok siang: dari sudut pandang ini, hari ini sudah berakhir dan boleh ditutup. */
const BESOK = wibKeUtc(hari(1), "12:00");

let dasar: DataDasar;
let keuangan: Aktor;
let admin: Aktor;
let sari: Aktor;
let togar: Aktor;
let perjalananId: number;
let pulihkan: (() => void) | null = null;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  keuangan = await buatAktor("keuangan", { nama: "Lina Keuangan" });
  admin = await buatAktor("admin");
  sari = await buatAktor("loket", { nama: "Sari Loket" });
  togar = await buatAktor("loket", { nama: "Togar Agen" });
});

beforeEach(async () => {
  await kosongkanPenjualan();
  ({ perjalananId } = await buatPerjalanan(dasar, { tanggal: hari(5) }));
});

afterEach(() => {
  pulihkan?.();
  pulihkan = null;
});

async function lunasWeb(kursi: string[], naik: number = MDN, turun: number = SDK) {
  const kontak = kontakUji();
  const p = await pesan(perjalananId, naik, turun, kursi, { kontak });
  const { referensi } = await bayarLunas(p);
  return { ...p, kontak, referensi };
}

describe("O-07 rekonsiliasi harian", () => {
  it("O-07 uang di gateway, kas loket, dan sistem dibandingkan per hari; selisih nol setelah semua setoran dicatat", async () => {
    const web = await lunasWeb(["1A", "1B"]);
    await jualLoket(sari, perjalananId, MDN, SDK, ["2A"]);
    await jualLoket(togar, perjalananId, KNO, MDN, ["3A"]);

    const awal = await rekonsiliasiHari(keuangan);
    expect(awal.tanggal).toBe(HARI_INI);
    expect(awal.hariBerakhir).toBe(false);
    expect(awal.masuk).toEqual({ gateway: 300_000, loket: 200_000, total: 500_000 });
    // Gateway: dibandingkan per transaksi dengan catatan gateway sendiri.
    expect(awal.gateway).toEqual({
      baris: [{ penyedia: "tiruan", cara: "laporan", sistem: { jumlah: 1, nilai: 300_000 }, gateway: { jumlah: 1, nilai: 300_000 }, selisih: 0, beda: [], catatan: null }],
      selisih: 0,
    });
    // Kas loket: per petugas, uang tunai menurut sistem dibandingkan setoran yang diterima Keuangan.
    expect(awal.kas.baris.map((b) => ({ nama: b.nama, jumlah: b.jumlah, tunai: b.tunai, setoran: b.setoran, selisih: b.selisih }))).toEqual([
      { nama: "Sari Loket", jumlah: 1, tunai: 150_000, setoran: 0, selisih: 150_000 },
      { nama: "Togar Agen", jumlah: 1, tunai: 50_000, setoran: 0, selisih: 50_000 },
    ]);
    expect(awal.kas).toMatchObject({ tunai: 200_000, setoran: 0, selisih: 200_000 });
    expect(awal.sistem).toMatchObject({ masuk: 500_000, tiketBerlaku: 500_000, potongan: 0, refundDikirim: 0, refundBelumDikirim: 0, selisih: 0, anomali: [] });
    expect(awal.selisihTotal).toBe(200_000);
    expect(awal.tutup).toBeNull();
    expect(awal.pilihanPetugas.map((p) => p.nama)).toEqual(expect.arrayContaining(["Sari Loket", "Togar Agen"]));

    await catatSetoran(keuangan, { petugasId: sari.id, tanggal: HARI_INI, nilai: 150_000, catatan: null });
    await catatSetoran(keuangan, { petugasId: togar.id, tanggal: HARI_INI, nilai: 30_000, catatan: "Setoran pagi" });
    const kurang = await rekonsiliasiHari(keuangan);
    expect(kurang.kas.baris[1]).toMatchObject({ nama: "Togar Agen", setoran: 30_000, selisih: 20_000 });
    expect(kurang.selisihTotal).toBe(20_000);

    await catatSetoran(keuangan, { petugasId: togar.id, tanggal: HARI_INI, nilai: 20_000, catatan: "Setoran sore" });
    const cocok = await rekonsiliasiHari(keuangan);
    expect(cocok.kas).toMatchObject({ tunai: 200_000, setoran: 200_000, selisih: 0 });
    expect(cocok.kas.baris[1]!.daftarSetoran.map((s) => [s.nilai, s.catatan])).toEqual([
      [30_000, "Setoran pagi"],
      [20_000, "Setoran sore"],
    ]);
    expect(cocok.selisihTotal).toBe(0);

    // Hari lain tidak ikut terhitung.
    const kemarin = await rekonsiliasiHari(keuangan, hari(-1));
    expect(kemarin.masuk.total).toBe(0);
    expect(kemarin.kas.baris).toEqual([]);
    expect(kemarin.hariBerakhir).toBe(true);
    expect(web.kode).toBeTruthy();
  });

  it("O-07 setoran berlebih dan kurang pada dua petugas tidak saling menutupi", async () => {
    await jualLoket(sari, perjalananId, MDN, SDK, ["2A"]);
    await jualLoket(togar, perjalananId, MDN, SDK, ["2B"]);
    await catatSetoran(keuangan, { petugasId: sari.id, tanggal: HARI_INI, nilai: 200_000, catatan: null });
    await catatSetoran(keuangan, { petugasId: togar.id, tanggal: HARI_INI, nilai: 100_000, catatan: null });
    const r = await rekonsiliasiHari(keuangan);
    expect(r.kas.baris.map((b) => b.selisih)).toEqual([-50_000, 50_000]);
    // Jumlah setoran sama dengan jumlah tunai, tetapi selisihnya tetap terlihat.
    expect(r.kas).toMatchObject({ tunai: 300_000, setoran: 300_000, selisih: 100_000 });
  });

  it("O-07 dana yang sudah diterima gateway tetapi belum lunas di sistem tampil sebagai selisih sampai notifikasinya diproses", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    await bayarDiGatewayTiruan(referensi); // notifikasi gateway tidak pernah sampai

    const r = await rekonsiliasiHari(keuangan);
    expect(r.masuk.gateway).toBe(0);
    expect(r.gateway.baris[0]).toMatchObject({ penyedia: "tiruan", sistem: { jumlah: 0, nilai: 0 }, gateway: { jumlah: 1, nilai: 150_000 }, selisih: 150_000 });
    expect(r.gateway.baris[0]!.beda).toEqual([{ referensi, kode: p.kode, sistem: null, gateway: 150_000, keterangan: "Lunas di gateway, belum lunas di sistem" }]);
    expect(r.selisihTotal).toBe(150_000);

    await kirimWebhook(referensi);
    const sesudah = await rekonsiliasiHari(keuangan);
    expect(sesudah.gateway).toMatchObject({ selisih: 0 });
    expect(sesudah.gateway.baris[0]!.beda).toEqual([]);
  });

  it("O-07 transaksi yang lunas di sistem tetapi tidak lunas atau berbeda nilai di gateway tampil sebagai selisih", async () => {
    const a = await lunasWeb(["1A"]);
    const b = await lunasWeb(["1B"]);
    await db.update(gatewayTiruan).set({ status: "menunggu", dibayarPada: null }).where(eq(gatewayTiruan.referensi, a.referensi));
    await db.update(gatewayTiruan).set({ nilai: 140_000 }).where(eq(gatewayTiruan.referensi, b.referensi));

    const r = await rekonsiliasiHari(keuangan);
    expect(r.gateway.baris[0]).toMatchObject({ sistem: { jumlah: 2, nilai: 300_000 }, gateway: { jumlah: 1, nilai: 140_000 }, selisih: 160_000 });
    expect([...r.gateway.baris[0]!.beda].sort((x, y) => x.keterangan.localeCompare(y.keterangan))).toEqual([
      { referensi: a.referensi, kode: a.kode, sistem: 150_000, gateway: null, keterangan: "Lunas di sistem, tidak lunas di gateway" },
      { referensi: b.referensi, kode: b.kode, sistem: 150_000, gateway: 140_000, keterangan: "Nilai berbeda" },
    ]);
  });

  it("O-07 gateway tanpa laporan harian dibandingkan per transaksi lewat cek status", async () => {
    const lunas = await lunasWeb(["1A"]);
    const p = await pesan(perjalananId, MDN, SDK, ["1B"]);
    const hanyaDiGateway = await mulaiBayar(p);
    await bayarDiGatewayTiruan(hanyaDiGateway);
    // Gateway yang sama, tanpa kemampuan laporan harian (seperti adapter Midtrans).
    pulihkan = pasangAdapter({ pembayaran: { ...gerbangTiruan, laporanLunas: undefined } });

    const r = await rekonsiliasiHari(keuangan);
    expect(r.gateway.baris[0]).toMatchObject({ penyedia: "tiruan", cara: "cek_status", sistem: { jumlah: 1, nilai: 150_000 }, gateway: { jumlah: 2, nilai: 300_000 }, selisih: 150_000 });
    expect(r.gateway.baris[0]!.beda).toEqual([{ referensi: hanyaDiGateway, kode: p.kode, sistem: null, gateway: 150_000, keterangan: "Lunas di gateway, belum lunas di sistem" }]);
    expect(lunas.referensi).not.toBe(hanyaDiGateway);
  });

  it("O-07 pembayaran lewat gateway yang tidak terpasang tidak bisa dibandingkan dan dihitung sebagai selisih", async () => {
    // Baris yang ditulis langsung ke tabel dengan penyedia "uji": tidak ada adapter untuknya.
    await isiPesanan(perjalananId, MDN, SDK, { lunas: true, harga: 100_000 });
    const r = await rekonsiliasiHari(keuangan);
    const uji = r.gateway.baris.find((b) => b.penyedia === "uji");
    expect(uji).toMatchObject({ cara: "tidak_tersedia", sistem: { jumlah: 1, nilai: 100_000 }, selisih: 100_000 });
    expect(uji!.catatan).toContain("tidak terpasang");
  });
});

describe("O-07 uang masuk terurai habis", () => {
  it("O-07 uang masuk sama dengan tiket berlaku, potongan pembatalan, dan refund; bayar ganda dan dana terlambat ikut terurai", async () => {
    // Dibatalkan penumpang lebih dari 48 jam sebelum berangkat: refund 90%, potongan 10%.
    const batal = await lunasWeb(["1A", "1B"]);
    await batalkanPesanan(batal.pemesan, batal.kode, { nilaiDisetujui: 270_000 });
    // Tetap berlaku.
    await lunasWeb(["2A"]);
    await jualLoket(sari, perjalananId, MDN, SDK, ["2B"]);
    // Terbayar dua kali: pembayaran kedua dikembalikan 100%.
    const ganda = await pesan(perjalananId, MDN, SDK, ["3A"]);
    const lama = await mulaiBayar(ganda, { metode: "va" });
    const baru = await mulaiBayar(ganda, { metode: "qris" });
    await bayarDiGatewayTiruan(baru);
    await kirimWebhook(baru);
    await bayarDiGatewayTiruan(lama, { paksa: true });
    await kirimWebhook(lama);

    const r = await rekonsiliasiHari(keuangan);
    // Masuk: 300 + 150 + 150 (loket) + 150 + 150 (ganda) = 900 ribu.
    expect(r.sistem).toEqual({ masuk: 900_000, tiketBerlaku: 450_000, potongan: 30_000, refundDikirim: 0, refundBelumDikirim: 420_000, selisih: 0, anomali: [] });
    expect(r.sistem.masuk).toBe(r.sistem.tiketBerlaku + r.sistem.potongan + r.sistem.refundDikirim + r.sistem.refundBelumDikirim);
    expect(r.refund).toEqual({ ditandai: { jumlah: 2, nilai: 420_000 }, dikirim: { jumlah: 0, nilai: 0 }, belumDikirim: { jumlah: 2, nilai: 420_000 } });
    expect(r.gateway.selisih).toBe(0);

    // Satu perjalanan dibatalkan PO: tiket berlaku menjadi refund, uraian tetap habis.
    await batalkanPerjalanan(admin, { perjalananId, alasan: "Jalan longsor" });
    const sesudah = await rekonsiliasiHari(keuangan);
    expect(sesudah.sistem).toMatchObject({ masuk: 900_000, tiketBerlaku: 0, potongan: 30_000, refundBelumDikirim: 870_000, selisih: 0 });
    expect(sesudah.refund.ditandai).toEqual({ jumlah: 5, nilai: 870_000 });
  });

  it("O-07 dana tanpa tiket dan tiket tanpa dana tampil sebagai anomali dengan kode bookingnya", async () => {
    // Dana masuk pada pesanan yang tidak pernah terbit dan tidak ditandai refund.
    await isiPesanan(perjalananId, MDN, SDK, { lunas: true, harga: 100_000 });
    // Tiket masih berlaku padahal seluruh dananya sudah ditandai kembali.
    const p = await lunasWeb(["4A"]);
    const [bayar] = await pembayaranDari(p.kode);
    await db.insert(refund).values({ pesananId: bayar!.pesananId, pembayaranId: bayar!.id, alasan: "dibatalkan_po", dasar: 150_000, persen: 100, nilai: 150_000 });

    const r = await rekonsiliasiHari(keuangan);
    expect(r.sistem.selisih).toBe(250_000);
    expect(r.sistem.anomali.map((a) => [a.keterangan, a.nilai]).sort()).toEqual([
      ["Dana masuk tanpa tiket terbit dan belum seluruhnya ditandai refund", 100_000],
      ["Tiket berlaku bernilai lebih besar daripada dana yang tersisa", 150_000],
    ]);
    expect(r.sistem.anomali.map((a) => a.kode)).toContain(p.kode);
    expect(r.selisihTotal).toBeGreaterThanOrEqual(250_000);
  });
});

describe("O-07 refund", () => {
  it("O-07 Keuangan melihat refund yang belum dikirim, mencatat pengirimannya, dan penumpang diberi tahu", async () => {
    const p = await lunasWeb(["1A", "1B"]);
    await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 270_000 });

    const daftar = await daftarRefund(keuangan);
    expect(daftar).toMatchObject({ saring: "belum", total: 1, belumDikirim: { jumlah: 1, nilai: 270_000 } });
    expect(daftar.baris[0]).toMatchObject({
      kode: p.kode,
      namaPemesan: "Pemesan Uji",
      telepon: p.kontak.telepon,
      email: p.kontak.email,
      kanal: "web",
      alasan: "dibatalkan_penumpang",
      kursi: null,
      persen: 90,
      nilai: 270_000,
      status: "menunggu",
      metodeAsal: "qris",
      referensiAsal: p.referensi,
      // Dibayar lewat gateway tiruan: keuangan diperingatkan bahwa tidak ada uang yang perlu dikirim.
      tanpaUang: true,
      saluran: null,
    });
    const id = daftar.baris[0]!.id;

    // Transfer dan gateway wajib bernomor bukti.
    const tanpaBukti = await galatDari(() => selesaikanRefund(keuangan, { id, saluran: "transfer_bank", referensiBukti: "", catatan: null }));
    expect(tanpaBukti).toBeInstanceOf(GalatValidasi);
    expect((tanpaBukti as GalatValidasi).kolom.referensiBukti).toBeDefined();
    expect(await galatDari(() => selesaikanRefund(keuangan, { id, saluran: "bitcoin", referensiBukti: "X123" }))).toBeInstanceOf(GalatValidasi);

    const hasil = await selesaikanRefund(keuangan, { id, saluran: "transfer_bank", referensiBukti: "TRF-20261224-001", catatan: "BCA a.n. pemesan" });
    expect(hasil.pesan).toContain("270.000");
    const [r] = await db.select().from(refund).where(eq(refund.id, id));
    expect(r).toMatchObject({ status: "selesai", saluran: "transfer_bank", referensiBukti: "TRF-20261224-001", catatan: "BCA a.n. pemesan", diprosesOleh: keuangan.id });
    expect(r!.diselesaikanPada).not.toBeNull();

    // Penumpang diberi tahu lewat email dan WhatsApp.
    for (const tujuan of [p.kontak.email, p.kontak.telepon]) {
      const kabar = (await pesanUntuk(tujuan)).filter((m) => m.isi.includes("Refund sudah dikirim"));
      expect(kabar).toHaveLength(1);
      expect(kabar[0]!.isi).toContain("270.000");
      expect(kabar[0]!.isi).toContain("transfer bank");
      expect(kabar[0]!.isi).toContain("TRF-20261224-001");
    }

    expect(await daftarRefund(keuangan)).toMatchObject({ total: 0, belumDikirim: { jumlah: 0, nilai: 0 } });
    expect((await daftarRefund(keuangan, { status: "selesai" })).baris[0]).toMatchObject({ kode: p.kode, status: "selesai", diprosesOleh: "Lina Keuangan" });
    expect((await daftarRefund(keuangan, { status: "semua", q: p.kode.slice(0, 4).toLowerCase() })).total).toBe(1);
    expect((await daftarRefund(keuangan, { status: "semua", q: "TIDAKADA" })).total).toBe(0);

    const rekon = await rekonsiliasiHari(keuangan);
    expect(rekon.refund).toEqual({ ditandai: { jumlah: 1, nilai: 270_000 }, dikirim: { jumlah: 1, nilai: 270_000 }, belumDikirim: { jumlah: 0, nilai: 0 } });
    expect(rekon.sistem).toMatchObject({ masuk: 300_000, potongan: 30_000, refundDikirim: 270_000, refundBelumDikirim: 0, selisih: 0 });

    // Refund yang sudah selesai tidak bisa dicatat lagi, digagalkan, atau diubah lewat jalur mana pun.
    expect(await galatDari(() => selesaikanRefund(keuangan, { id, saluran: "tunai" }))).toBeInstanceOf(GalatAturan);
    expect(await galatDari(() => gagalkanRefund(keuangan, { id, catatan: "Salah catat" }))).toBeInstanceOf(GalatAturan);
    expect(await batasanDari(() => db.update(refund).set({ status: "menunggu" }).where(eq(refund.id, id)))).toBe("refund_selesai_tetap");
    expect(await batasanDari(() => db.update(refund).set({ nilai: 1 }).where(eq(refund.id, id)))).toBe("refund_selesai_tetap");

    const [log] = await db
      .select()
      .from(logAudit)
      .where(and(eq(logAudit.entitas, "refund"), eq(logAudit.entitasId, p.kode)))
      .orderBy(desc(logAudit.id))
      .limit(1);
    expect(log).toMatchObject({ aksi: "ubah", pelakuId: keuangan.id, sesudah: { status: "selesai", saluran: "transfer_bank", nilai: 270_000 } });
  });

  it("O-07 pengiriman dana yang gagal tetap terhitung belum dikirim dan bisa diselesaikan kemudian, juga tunai tanpa nomor bukti", async () => {
    const telepon = kontakUji().telepon;
    const jual = await jualLoket(sari, perjalananId, MDN, SDK, ["2A"], { pembeli: { nama: "Pak Loket", telepon, email: null } });
    await batalkanPerjalanan(admin, { perjalananId, alasan: "Bus rusak" });
    const [baris] = (await daftarRefund(keuangan)).baris;
    expect(baris).toMatchObject({ kode: jual.kode, kanal: "loket", alasan: "dibatalkan_po", nilai: 150_000, metodeAsal: "tunai", email: null });

    expect(await galatDari(() => gagalkanRefund(keuangan, { id: baris!.id, catatan: "" }))).toBeInstanceOf(GalatValidasi);
    await gagalkanRefund(keuangan, { id: baris!.id, catatan: "Nomor telepon tidak aktif" });
    expect(await daftarRefund(keuangan)).toMatchObject({ total: 1, belumDikirim: { jumlah: 1, nilai: 150_000 } });
    expect((await daftarRefund(keuangan)).baris[0]).toMatchObject({ status: "gagal", catatan: "Nomor telepon tidak aktif" });

    await selesaikanRefund(keuangan, { id: baris!.id, saluran: "tunai", referensiBukti: null, catatan: null });
    expect((await db.select().from(refund))[0]).toMatchObject({ status: "selesai", saluran: "tunai", referensiBukti: null, catatan: "Nomor telepon tidak aktif" });
    const kabar = (await pesanUntuk(telepon)).filter((m) => m.isi.includes("Refund sudah dikirim"));
    expect(kabar.map((m) => m.kanal)).toEqual(["whatsapp"]);
    expect(kabar[0]!.isi).toContain("uang tunai");
    expect(await galatDari(() => selesaikanRefund(keuangan, { id: "00000000-0000-4000-8000-000000000000", saluran: "tunai" }))).toBeInstanceOf(GalatTidakDitemukan);
  });
});

describe("O-07 dana yang dikembalikan gateway (audit temuan 12)", () => {
  const peringatanTarik = async () => (await db.select().from(peringatan).where(eq(peringatan.jenis, "dana_ditarik_gateway"))).map((b) => ({ kunci: b.kunci, tingkat: b.tingkat, jumlah: b.jumlah, ringkasan: b.ringkasan }));
  const kabarKembali = async (kode: string) => (await db.select().from(peristiwaPesanan).where(and(eq(peristiwaPesanan.pesananId, (await pesananDari(kode)).id), eq(peristiwaPesanan.jenis, "gateway_dikembalikan")))).map((b) => b.keterangan);

  it("O-07 dan Aturan 4: dana ditarik gateway tanpa refund tercatat sekali, admin diperingatkan, dan rekonsiliasi berselisih sampai refund lewat gateway dicatat", async () => {
    const p = await lunasWeb(["1A"]);
    await db.delete(peringatan);
    expect((await rekonsiliasiHari(keuangan)).selisihTotal).toBe(0);

    // Chargeback: gateway mengabari dua kali (kiriman ulang).
    expect(await kirimWebhook(p.referensi, { status: "dikembalikan" })).toMatchObject({ kode: 200 });
    const [pertama] = await pembayaranDari(p.kode);
    expect(pertama).toMatchObject({ status: "lunas" });
    expect(pertama!.dikembalikanGatewayPada).not.toBeNull();
    expect(await kirimWebhook(p.referensi, { status: "dikembalikan" })).toMatchObject({ kode: 200 });
    expect((await pembayaranDari(p.kode))[0]!.dikembalikanGatewayPada).toEqual(pertama!.dikembalikanGatewayPada);
    expect(await kabarKembali(p.kode)).toEqual([expect.stringContaining("padahal sistem tidak mencatat refund")]);

    // Tiket tidak dibatalkan otomatis: itu keputusan orang, dan admin diberi tahu dengan tingkat tinggi.
    expect((await pesananDari(p.kode)).status).toBe("terbit");
    expect((await tiketDari(p.kode)).map((t) => t.status)).toEqual(["terjual"]);
    const catatan = await peringatanTarik();
    expect(catatan).toEqual([{ kunci: p.referensi, tingkat: "tinggi", jumlah: 1, ringkasan: expect.stringContaining(`pesanan ${p.kode}`) }]);
    expect(catatan[0]!.ringkasan).toContain("Tiketnya masih berlaku");
    expect(JSON.stringify(catatan)).not.toMatch(/Pemesan Uji|@|\+62/);

    // Uangnya sudah keluar dari gateway: rekonsiliasi hari itu tidak boleh "cocok".
    const r = await rekonsiliasiHari(keuangan);
    expect(r.gateway.selisih).toBe(150_000);
    expect(r.gateway.baris[0]!.beda).toEqual([{ referensi: p.referensi, kode: p.kode, sistem: 150_000, gateway: null, keterangan: "Gateway mengembalikan dana ini, tetapi belum ada refund lewat gateway yang tercatat selesai" }]);
    expect(r.selisihTotal).toBe(150_000);

    // Admin membatalkan pesanannya; refund yang muncul ditandai supaya dananya tidak dikirim dua kali.
    await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 135_000 });
    const daftar = await daftarRefund(keuangan);
    expect(daftar.baris[0]).toMatchObject({ kode: p.kode, nilai: 135_000, status: "menunggu", sudahDikembalikanGateway: true });
    await selesaikanRefund(keuangan, { id: daftar.baris[0]!.id, saluran: "gateway", referensiBukti: "CB-0001", catatan: "Chargeback bank penerbit" });
    const sesudah = await rekonsiliasiHari(keuangan);
    expect(sesudah.gateway.selisih).toBe(0);
    expect(sesudah.gateway.baris[0]!.beda).toEqual([]);
  });

  it("O-07: kabar dikembalikan untuk refund yang memang sedang diproses Keuangan tidak membunyikan peringatan", async () => {
    const p = await lunasWeb(["1A"]);
    await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 135_000 });
    await db.delete(peringatan);

    // Keuangan mengembalikan dana di dasbor gateway; kabarnya tiba sebelum refund ditandai selesai.
    await kirimWebhook(p.referensi, { status: "dikembalikan" });
    expect(await peringatanTarik()).toEqual([]);
    expect(await kabarKembali(p.kode)).toEqual(["Gateway melaporkan dana transaksi ini dikembalikan."]);
    const daftar = await daftarRefund(keuangan);
    expect(daftar.baris[0]).toMatchObject({ status: "menunggu", sudahDikembalikanGateway: true });
    // Selama belum dicatat selesai lewat gateway, hari itu masih berselisih: pengingat untuk mencatatnya.
    expect((await rekonsiliasiHari(keuangan)).gateway.selisih).toBe(150_000);
    await selesaikanRefund(keuangan, { id: daftar.baris[0]!.id, saluran: "gateway", referensiBukti: "RF-0002" });
    expect((await rekonsiliasiHari(keuangan)).gateway.selisih).toBe(0);
    // Pembayaran yang tidak pernah dikembalikan gateway tidak ditandai.
    const lain = await lunasWeb(["2A"]);
    await batalkanPesanan(lain.pemesan, lain.kode, { nilaiDisetujui: 135_000 });
    expect((await daftarRefund(keuangan)).baris.find((b) => b.kode === lain.kode)).toMatchObject({ sudahDikembalikanGateway: false });
  });
});

describe("O-07 setoran kas dan penutupan hari", () => {
  it("O-07 setoran hanya dari petugas yang menjual, untuk tanggal yang sudah terjadi, dan bisa dihapus bila salah catat", async () => {
    await jualLoket(sari, perjalananId, MDN, SDK, ["2A"]);
    expect(await galatDari(() => catatSetoran(keuangan, { petugasId: keuangan.id, tanggal: HARI_INI, nilai: 10_000 }))).toBeInstanceOf(GalatValidasi);
    expect(await galatDari(() => catatSetoran(keuangan, { petugasId: sari.id, tanggal: hari(1), nilai: 10_000 }))).toBeInstanceOf(GalatValidasi);
    expect(await galatDari(() => catatSetoran(keuangan, { petugasId: sari.id, tanggal: HARI_INI, nilai: 0 }))).toBeInstanceOf(GalatValidasi);
    expect(await galatDari(() => catatSetoran(keuangan, { petugasId: sari.id, tanggal: "2026-02-30", nilai: 10_000 }))).toBeInstanceOf(GalatValidasi);
    expect(await db.$count(setoranKas)).toBe(0);

    const salah = await catatSetoran(keuangan, { petugasId: sari.id, tanggal: HARI_INI, nilai: 1_500_000, catatan: "Salah ketik" });
    expect((await rekonsiliasiHari(keuangan)).kas.baris[0]).toMatchObject({ setoran: 1_500_000, selisih: -1_350_000 });
    await hapusSetoran(keuangan, salah.id);
    expect(await db.$count(setoranKas)).toBe(0);
    expect(await galatDari(() => hapusSetoran(keuangan, salah.id))).toBeInstanceOf(GalatTidakDitemukan);

    const log = await db.select().from(logAudit).where(eq(logAudit.entitas, "setoran_kas")).orderBy(desc(logAudit.id)).limit(2);
    expect(log.map((l) => l.aksi)).toEqual(["hapus", "tambah"]);
    expect(log[0]!.sebelum).toMatchObject({ petugas: "Sari Loket", nilai: 1_500_000 });
  });

  it("O-07 hari ditutup setelah berakhir: selisih wajib dijelaskan, dan hari yang ditutup tidak bisa diubah setorannya", async () => {
    await lunasWeb(["1A"]);
    await jualLoket(sari, perjalananId, MDN, SDK, ["2A"]);
    await catatSetoran(keuangan, { petugasId: sari.id, tanggal: HARI_INI, nilai: 140_000, catatan: null });

    // Hari yang masih berjalan belum boleh ditutup.
    expect(await galatDari(() => tutupHari(keuangan, { tanggal: HARI_INI, penjelasan: null }))).toBeInstanceOf(GalatAturan);
    expect(await galatDari(() => tutupHari(keuangan, { tanggal: hari(3), penjelasan: null }, { sekarang: BESOK }))).toBeInstanceOf(GalatAturan);

    // Selisih kas 10.000 tanpa penjelasan: ditolak. Penjelasan terlalu pendek: ditolak.
    const tanpa = await galatDari(() => tutupHari(keuangan, { tanggal: HARI_INI, penjelasan: null }, { sekarang: BESOK }));
    expect(tanpa).toBeInstanceOf(GalatValidasi);
    expect((tanpa as GalatValidasi).kolom.penjelasan?.[0]).toContain("10.000");
    expect(await galatDari(() => tutupHari(keuangan, { tanggal: HARI_INI, penjelasan: "kurang" }, { sekarang: BESOK }))).toBeInstanceOf(GalatValidasi);
    expect(await db.$count(rekonsiliasiHarian)).toBe(0);

    const tutup = await tutupHari(keuangan, { tanggal: HARI_INI, penjelasan: "Uang kembalian Rp10.000 belum disetor, dijanjikan besok." }, { sekarang: BESOK });
    expect(tutup.selisih).toBe(10_000);
    const [baris] = await db.select().from(rekonsiliasiHarian);
    expect(baris).toMatchObject({ tanggal: HARI_INI, selisihGateway: 0, selisihKas: 10_000, ditutupOleh: keuangan.id });
    expect(baris!.ringkasan).toMatchObject({ masukGateway: 150_000, masukLoket: 150_000, menurutGateway: 150_000, setoranKas: 140_000, selisihKas: 10_000, selisihSistem: 0 });
    expect((await rekonsiliasiHari(keuangan, HARI_INI, { sekarang: BESOK })).tutup).toMatchObject({ oleh: "Lina Keuangan", selisihKas: 10_000 });
    expect(await riwayatTutup(keuangan)).toMatchObject([{ tanggal: HARI_INI, selisih: 10_000, oleh: "Lina Keuangan" }]);

    // Hari yang sudah ditutup: setoran tidak bisa ditambah atau dihapus, dan tidak bisa ditutup dua kali.
    expect(await galatDari(() => catatSetoran(keuangan, { petugasId: sari.id, tanggal: HARI_INI, nilai: 10_000 }))).toBeInstanceOf(GalatAturan);
    const [setoran] = await db.select().from(setoranKas);
    expect(await galatDari(() => hapusSetoran(keuangan, setoran!.id))).toBeInstanceOf(GalatAturan);
    expect(await galatDari(() => tutupHari(keuangan, { tanggal: HARI_INI, penjelasan: "Ditutup lagi untuk kedua kalinya" }, { sekarang: BESOK }))).toBeInstanceOf(GalatAturan);

    // Dibuka lagi, setoran dilengkapi, lalu ditutup tanpa selisih dan tanpa penjelasan.
    await bukaHari(keuangan, { tanggal: HARI_INI });
    expect(await galatDari(() => bukaHari(keuangan, { tanggal: HARI_INI }))).toBeInstanceOf(GalatAturan);
    await catatSetoran(keuangan, { petugasId: sari.id, tanggal: HARI_INI, nilai: 10_000, catatan: "Susulan" });
    const bersih = await tutupHari(keuangan, { tanggal: HARI_INI, penjelasan: null }, { sekarang: BESOK });
    expect(bersih).toMatchObject({ selisih: 0 });
    expect(bersih.pesan).toContain("tanpa selisih");

    const log = await db.select().from(logAudit).where(eq(logAudit.entitas, "rekonsiliasi")).orderBy(desc(logAudit.id)).limit(3);
    expect(log.map((l) => l.aksi)).toEqual(["tambah", "hapus", "tambah"]);
  });

  it("O-07 basis data menolak hari yang ditutup dengan selisih tanpa penjelasan", async () => {
    expect(await batasanDari(() => db.insert(rekonsiliasiHarian).values({ tanggal: hari(-3), selisihGateway: 0, selisihKas: 5_000, ringkasan: {} }))).toBe("rekonsiliasi_selisih_dijelaskan");
    expect(await batasanDari(() => db.insert(rekonsiliasiHarian).values({ tanggal: hari(-3), selisihGateway: 1, selisihKas: 0, penjelasan: "pendek", ringkasan: {} }))).toBe("rekonsiliasi_selisih_dijelaskan");
    await db.insert(rekonsiliasiHarian).values({ tanggal: hari(-3), selisihGateway: 0, selisihKas: 0, ringkasan: {} });
  });
});

describe("O-07 daftar transaksi", () => {
  it("O-07 transaksi lunas per hari, lewat gateway dan tunai, dengan jumlahnya", async () => {
    const web = await lunasWeb(["1A"]);
    const loket = await jualLoket(sari, perjalananId, KNO, MDN, ["2A"]);
    await pesan(perjalananId, MDN, SDK, ["3A"]); // belum dibayar: tidak masuk daftar

    const semua = await daftarTransaksi(keuangan);
    expect(semua).toMatchObject({ tanggal: HARI_INI, jalur: "semua", total: 2, jumlahNilai: 200_000 });
    expect(semua.baris.map((b) => b.kode).sort()).toEqual([web.kode, loket.kode].sort());
    expect(semua.baris.find((b) => b.kode === loket.kode)).toMatchObject({ kanal: "loket", penyedia: "loket", metode: "tunai", nilai: 50_000, sumberKonfirmasi: "loket", petugas: "Sari Loket", statusPesanan: "terbit" });
    expect(semua.baris.find((b) => b.kode === web.kode)).toMatchObject({ kanal: "web", penyedia: "tiruan", metode: "qris", nilai: 150_000, sumberKonfirmasi: "webhook", petugas: null, referensi: web.referensi });

    expect(await daftarTransaksi(keuangan, { jalur: "gateway" })).toMatchObject({ total: 1, jumlahNilai: 150_000 });
    expect(await daftarTransaksi(keuangan, { jalur: "loket" })).toMatchObject({ total: 1, jumlahNilai: 50_000 });
    expect(await daftarTransaksi(keuangan, { tanggal: hari(-1) })).toMatchObject({ total: 0, jumlahNilai: 0, baris: [] });
    expect((await pesananDari(web.kode)).status).toBe("terbit");
  });
});
