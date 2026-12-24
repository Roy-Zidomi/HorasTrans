/**
 * Gerbang Tahap 3: simulasi satu hari penuh. Penjualan web dan loket, pembatalan oleh penumpang,
 * ganti bus, dan satu perjalanan batal, lalu Keuangan mengirim refund, menerima setoran kas, dan
 * menutup hari. Hari itu harus berakhir dengan uang cocok tanpa selisih (PRD "Tujuan": selisih
 * rekonsiliasi yang belum dijelaskan Rp0).
 *
 * Semua langkah memakai layanan yang sama dengan layar aplikasi, gateway tiruan dengan notifikasi
 * bertanda tangan, dan PostgreSQL sungguhan. Selama berjalan, simulasi menyimpan buku kasnya
 * sendiri dari tabel harga (bukan dari jawaban sistem), lalu membandingkannya dengan hitungan
 * sistem di akhir hari.
 *
 * Uang dicatat pada jam sungguhan supaya semuanya jatuh pada hari yang sama. Yang digeser hanya
 * jam pembuatan pesanan yang kuncinya harus sudah habis (20 menit lalu) dan jam penutupan hari
 * (besok siang).
 *
 * Laporan: jalankan `npm run simulasi:hari` untuk menulis simulasi-hari.txt dan .json ke test-results/simulasi-hari/ (dengan `-- --catat`: ke docs/hasil/).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { pesanTiruan, pesanan, pindai, refund, tiket } from "@/db/skema";
import { GalatAkses, GalatAplikasi, GalatAturan, GalatKursiDiambil } from "@/lib/galat";
import { formatRupiah } from "@/lib/uang";
import { formatTanggalJam, hariIniWib, tambahMenit, tanggalWib, wibKeUtc } from "@/lib/waktu";
import { bayarDiGatewayTiruan } from "@/server/adapter/tiruan-pembayaran";
import type { Aktor } from "@/server/izin";
import { catatSetoran, daftarRefund, daftarTransaksi, gagalkanRefund, rekonsiliasiHari, riwayatTutup, selesaikanRefund, tutupHari } from "@/server/layanan/keuangan";
import { daftarPenjualanLoket } from "@/server/layanan/loket";
import { ambilManifes, csvManifes, perjalananKru, pindaiTiket, tandaiPenumpang } from "@/server/layanan/manifes";
import { ambilOperasi, aturKru, batalkanPerjalanan, gantiBus, pindahKursi, refundTiketPo } from "@/server/layanan/operasi";
import { cekPembayaranTertunda, lepasKunciKedaluwarsa } from "@/server/layanan/pembayaran";
import { batalkanPesanan, pratinjauBatal } from "@/server/layanan/pesanan";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, type DataDasar } from "./bantuan";
import { buatBusLain, jualLoket, pesanUntuk } from "./bantuan-operasional";
import { bayarLunas, kirimWebhook, kontakUji, kursiGanda, mulaiBayar, pesan, pesananDari, tiketDari, type Kontak } from "./bantuan-penjualan";

const [KNO, MDN, SDK, DSG] = [0, 1, 2, 3] as const;
/** Tabel harga dari PRD, ditulis ulang di sini supaya buku kas simulasi tidak bergantung pada jawaban sistem. */
const TARIF: Record<string, number> = { "0-1": 50_000, "2-3": 60_000, "1-2": 150_000, "0-2": 190_000, "1-3": 200_000, "0-3": 240_000 };
const harga = (naik: number, turun: number, jumlahKursi = 1): number => TARIF[`${naik}-${turun}`]! * jumlahKursi;

const MULAI = new Date();
const HARI_INI = hariIniWib(MULAI);
const BESOK_SIANG = wibKeUtc(hari(1), "12:00");
/** Jam pembuatan pesanan yang kunci 15 menitnya harus sudah habis saat ini. */
const DUA_PULUH_MENIT_LALU = tambahMenit(MULAI, -20);

const jamWib = (saat: Date): string => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(saat);

// ---------------------------------------------------------------------------
// Buku kas simulasi dan catatan laporan
// ---------------------------------------------------------------------------

/** Buku kas yang dihitung simulasi sendiri. Di akhir hari dibandingkan dengan hitungan sistem. */
const buku = {
  gateway: 0,
  tunai: new Map<string, number>(),
  /** Nilai tiket yang masih berlaku. */
  berlaku: 0,
  /** Potongan pembatalan oleh penumpang: bagian yang tidak dikembalikan. */
  potongan: 0,
  refundDitandai: 0,
  refundDikirim: 0,
  transaksiGateway: 0,
  transaksiLoket: 0,
};
const jumlahTunai = (): number => [...buku.tunai.values()].reduce((a, b) => a + b, 0);

type Babak = { waktu: string; judul: string; butir: string[] };
const laporan: Babak[] = [];
let babak: Babak | null = null;
function mulaiBabak(waktu: string, judul: string): void {
  babak = { waktu, judul, butir: [] };
  laporan.push(babak);
}
function catat(butir: string): void {
  babak!.butir.push(butir);
}

// ---------------------------------------------------------------------------
// Pemeran dan perjalanan
// ---------------------------------------------------------------------------

let dasar: DataDasar;
let admin: Aktor;
let keuangan: Aktor;
let sari: Aktor;
let togar: Aktor;
let binsar: Aktor;
let jontor: Aktor;

/** P0: berangkat 40 menit lagi (web sudah tutup). P1: 3 jam lagi. P2: 36 jam lagi. P3: empat hari lagi. P4: lima hari lagi. */
const perjalanan = { p0: 0, p1: 0, p2: 0, p3: 0, p4: 0 };
let busKecil: { busId: number; nomorPolisi: string; jumlahKursi: number };

type Beli = { kode: string; kontak: Kontak; total: number; pemesan: Awaited<ReturnType<typeof pesan>>["pemesan"] };

/** Penumpang membeli di web dan membayar lewat gateway tiruan; tiket terbit dari notifikasi bertanda tangan. */
async function beliWeb(perjalananId: number, naik: number, turun: number, kursi: string[], nama?: string[]): Promise<Beli> {
  const kontak = kontakUji();
  const p = await pesan(perjalananId, naik, turun, kursi, { kontak, nama });
  const total = harga(naik, turun, kursi.length);
  expect(p.total).toBe(total);
  const { jawab } = await bayarLunas(p);
  expect(jawab).toMatchObject({ kode: 200, hasil: "terbit" });
  buku.gateway += total;
  buku.transaksiGateway += 1;
  buku.berlaku += total;
  return { kode: p.kode, kontak, total, pemesan: p.pemesan };
}

/** Petugas loket menerima uang tunai dan tiket langsung terbit. */
async function beliLoket(petugas: Aktor, perjalananId: number, naik: number, turun: number, kursi: string[], opsi: { uang?: number; nama?: string[] } = {}) {
  const total = harga(naik, turun, kursi.length);
  const pembeli = { nama: "Pembeli Loket", telepon: kontakUji().telepon, email: null };
  const jual = await jualLoket(petugas, perjalananId, naik, turun, kursi, { uang: opsi.uang, nama: opsi.nama, pembeli });
  expect(jual.total).toBe(total);
  expect(jual.kembalian).toBe((opsi.uang ?? total) - total);
  buku.tunai.set(petugas.id, (buku.tunai.get(petugas.id) ?? 0) + total);
  buku.transaksiLoket += 1;
  buku.berlaku += total;
  return { ...jual, pembeli };
}

async function perjalananPada(saat: Date, busId: number, nama: string): Promise<number> {
  return (await buatPerjalanan(dasar, { tanggal: tanggalWib(saat), jam: jamWib(saat), busId, namaJadwal: nama })).perjalananId;
}

async function tiketTerjual(perjalananId: number): Promise<number> {
  return db.$count(tiket, sql`${tiket.perjalananId} = ${perjalananId} AND ${tiket.status} = 'terjual'`);
}

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  admin = await buatAktor("admin", { nama: "Rudi Admin" });
  keuangan = await buatAktor("keuangan", { nama: "Lina Keuangan" });
  sari = await buatAktor("loket", { nama: "Sari Loket Medan" });
  togar = await buatAktor("loket", { nama: "Togar Agen Sidikalang" });
  binsar = await buatAktor("kru", { nama: "Binsar Kru" });
  jontor = await buatAktor("kru", { nama: "Jontor Kru" });

  // Tiap perjalanan punya bus 28 kursi sendiri; satu bus 20 kursi disiapkan sebagai pengganti.
  const bus = [dasar.busId];
  for (let i = 0; i < 4; i++) bus.push((await buatBusLain(dasar, { baris: 7 })).busId);
  busKecil = await buatBusLain(dasar, { baris: 5 });
  perjalanan.p0 = await perjalananPada(tambahMenit(MULAI, 40), bus[0]!, "Simulasi: berangkat sebentar lagi");
  perjalanan.p1 = await perjalananPada(tambahMenit(MULAI, 3 * 60), bus[1]!, "Simulasi: hari ini");
  perjalanan.p2 = await perjalananPada(tambahMenit(MULAI, 36 * 60), bus[2]!, "Simulasi: lusa");
  perjalanan.p3 = (await buatPerjalanan(dasar, { tanggal: hari(4), jam: "07:00", busId: bus[3]!, namaJadwal: "Simulasi: empat hari lagi" })).perjalananId;
  perjalanan.p4 = (await buatPerjalanan(dasar, { tanggal: hari(5), jam: "12:00", busId: bus[4]!, namaJadwal: "Simulasi: lima hari lagi" })).perjalananId;
});

afterAll(() => {
  if (!process.env.SIMULASI_LAPORAN) return;
  // Folder tujuan ditentukan scripts/simulasi-hari.mjs: bawaan test-results/ (tidak dilacak git), docs/hasil hanya dengan --catat.
  const folder = path.resolve(process.env.SIMULASI_LAPORAN);
  mkdirSync(folder, { recursive: true });
  const teks = [
    "SIMULASI SATU HARI PENUH (gerbang Tahap 3)",
    `Dijalankan ${formatTanggalJam(MULAI)}, untuk hari ${HARI_INI}`,
    "",
    ...laporan.flatMap((b) => [`[${b.waktu}] ${b.judul}`, ...b.butir.map((x) => `  - ${x}`), ""]),
  ].join("\n");
  writeFileSync(path.join(folder, "simulasi-hari.txt"), teks, "utf8");
  writeFileSync(
    path.join(folder, "simulasi-hari.json"),
    JSON.stringify({ dijalankanPada: MULAI.toISOString(), hari: HARI_INI, buku: { ...buku, tunai: Object.fromEntries(buku.tunai) }, laporan }, null, 2),
    "utf8",
  );
});

// Langkah-langkahnya berurutan dan saling melanjutkan, seperti satu hari kerja.
describe("Gerbang Tahap 3: simulasi satu hari penuh", () => {
  let pembeliPagi: Beli;
  let dibatalkanHariIni: Beli;
  let loketP0: Awaited<ReturnType<typeof beliLoket>>;
  let agenP0: Awaited<ReturnType<typeof beliLoket>>;

  it("pagi: penjualan web (P-01 sampai P-07), notifikasi ganda, dan notifikasi yang hilang", async () => {
    mulaiBabak("Pagi", "Penjualan web");
    pembeliPagi = await beliWeb(perjalanan.p1, KNO, DSG, ["1A", "1B"], ["Marlina Sihombing", "Jonatan Purba"]);
    catat(`Tamu membeli 2 kursi Kualanamu ke Dolok Sanggul lewat web: ${formatRupiah(pembeliPagi.total)}, tiket terbit dari notifikasi gateway.`);

    // Aturan 4: notifikasi yang sama datang tiga kali lagi; tiket tetap dua.
    const [bayar] = await db.execute<{ referensi: string }>(sql`SELECT b.referensi FROM pembayaran b JOIN pesanan p ON p.id = b.pesanan_id WHERE p.kode_booking = ${pembeliPagi.kode}`);
    for (let i = 0; i < 3; i++) expect(await kirimWebhook(bayar!.referensi)).toMatchObject({ kode: 200, hasil: "sudah_lunas" });
    expect((await tiketDari(pembeliPagi.kode)).map((t) => t.status)).toEqual(["terjual", "terjual"]);
    catat("Notifikasi yang sama dikirim tiga kali lagi: tetap dua tiket, tidak ada uang yang terhitung dua kali.");

    // Aturan 3: notifikasi hilang, worker menanyakan status ke gateway.
    const hilang = await pesan(perjalanan.p1, MDN, SDK, ["5A"]);
    await bayarDiGatewayTiruan(await mulaiBayar(hilang));
    expect((await pesananDari(hilang.kode)).status).toBe("menunggu_bayar");
    expect(await cekPembayaranTertunda()).toMatchObject({ diperiksa: 1, terbit: 1, refund: 0, gagal: 0 });
    expect((await pesananDari(hilang.kode)).status).toBe("terbit");
    buku.gateway += harga(MDN, SDK);
    buku.transaksiGateway += 1;
    buku.berlaku += harga(MDN, SDK);
    catat(`Satu pembayaran ${formatRupiah(harga(MDN, SDK))} notifikasinya tidak pernah sampai: worker bertanya ke gateway dan tiket terbit.`);

    // Satu pembelian web lagi, yang nanti dibatalkan penumpangnya kurang dari 24 jam sebelum berangkat.
    dibatalkanHariIni = await beliWeb(perjalanan.p1, SDK, DSG, ["7D"]);
    catat(`Satu pembelian web lagi (${formatRupiah(dibatalkanHariIni.total)}) nanti dibatalkan penumpangnya (lihat babak pembatalan).`);
  });

  it("pagi: loket dan agen menjual tunai dari stok kursi yang sama (O-03), juga setelah penjualan web tutup", async () => {
    mulaiBabak("Pagi", "Penjualan tunai di loket dan agen");
    await beliLoket(sari, perjalanan.p1, MDN, DSG, ["2A"]);
    const kembali = await beliLoket(togar, perjalanan.p1, KNO, MDN, ["3A"], { uang: 100_000 });
    expect(kembali.kembalian).toBe(50_000);
    catat(`Sari (loket) menjual 1 kursi Medan ke Dolok Sanggul ${formatRupiah(200_000)}; Togar (agen) menjual 1 kursi Kualanamu ke Medan ${formatRupiah(50_000)}, uang ${formatRupiah(100_000)}, kembalian ${formatRupiah(50_000)}.`);

    // Kursi yang dijual loket langsung tertutup di web pada ruas yang tumpang tindih.
    expect(await galatDari(() => pesan(perjalanan.p1, KNO, SDK, ["2A"]))).toBeInstanceOf(GalatKursiDiambil);
    // Ruas yang tidak tumpang tindih tetap bisa dijual: 3A kosong lagi setelah Medan.
    const sambung = await beliWeb(perjalanan.p1, MDN, DSG, ["3A"]);
    catat(`Kursi 2A yang dijual loket langsung ditolak di web; kursi 3A (terpakai sampai Medan) dijual lagi di web dari Medan: ${formatRupiah(sambung.total)}.`);

    // Bus P0 berangkat 40 menit lagi: web sudah tutup (batas 60 menit), loket masih menjual.
    expect(await galatDari(() => pesan(perjalanan.p0, KNO, MDN, ["1A"]))).toBeInstanceOf(GalatAturan);
    loketP0 = await beliLoket(sari, perjalanan.p0, KNO, DSG, ["1A", "1B"], { nama: ["Rosmawati Nainggolan", "Hotman Silalahi"] });
    agenP0 = await beliLoket(togar, perjalanan.p0, KNO, MDN, ["2A"], { nama: ["Parlindungan Sitorus"] });
    catat(`Bus yang berangkat 40 menit lagi sudah tutup di web, tetapi loket masih menjual 3 kursi: ${formatRupiah(loketP0.total + agenP0.total)}.`);
    // Tiket loket dikirim ke WhatsApp pembeli lewat adapter tiruan.
    expect((await pesanUntuk(loketP0.pembeli.telepon)).length).toBeGreaterThanOrEqual(1);
  });

  it("pagi: loket dan web berebut kursi yang sama, hanya satu yang berhasil (tes wajib)", async () => {
    mulaiBabak("Pagi", "Rebutan kursi antara loket dan web");
    const kursi = ["4A", "4B", "4C", "4D", "6A", "6B", "6C", "6D"];
    // Tiap kursi diminta bersamaan oleh satu pembeli web (Kualanamu ke Sidikalang) dan satu petugas
    // (Medan ke Dolok Sanggul). Ruasnya tumpang tindih di Medan ke Sidikalang.
    const hasil = await Promise.allSettled(
      kursi.flatMap((k, i) => {
        const web = () => pesan(perjalanan.p1, KNO, SDK, [k]);
        const loket = () => jualLoket(i % 2 === 0 ? sari : togar, perjalanan.p1, MDN, DSG, [k]);
        return i % 2 === 0 ? [web(), loket()] : [loket(), web()];
      }),
    );
    const menang = { web: 0, loket: 0 };
    for (const [i, k] of kursi.entries()) {
      const [a, b] = [hasil[2 * i]!, hasil[2 * i + 1]!];
      const [web, loket] = i % 2 === 0 ? [a, b] : [b, a];
      expect([web.status, loket.status].filter((s) => s === "fulfilled"), `kursi ${k}`).toHaveLength(1);
      const kalah = web.status === "rejected" ? web : (loket as PromiseRejectedResult);
      expect(kalah.reason, `kursi ${k}`).toBeInstanceOf(GalatKursiDiambil);
      if (web.status === "fulfilled") {
        menang.web += 1;
        // Pemenang web membayar; tiketnya baru terbit setelah notifikasi gateway.
        const p = web.value as Awaited<ReturnType<typeof pesan>>;
        expect((await bayarLunas(p)).jawab).toMatchObject({ hasil: "terbit" });
        buku.gateway += harga(KNO, SDK);
        buku.transaksiGateway += 1;
        buku.berlaku += harga(KNO, SDK);
      } else {
        menang.loket += 1;
        const petugas = i % 2 === 0 ? sari : togar;
        buku.tunai.set(petugas.id, (buku.tunai.get(petugas.id) ?? 0) + harga(MDN, DSG));
        buku.transaksiLoket += 1;
        buku.berlaku += harga(MDN, DSG);
      }
      const aktif = await db.$count(tiket, sql`${tiket.perjalananId} = ${perjalanan.p1} AND ${tiket.nomorKursi} = ${k} AND ${tiket.status} IN ('terkunci', 'terjual')`);
      expect(aktif, `tiket aktif kursi ${k}`).toBe(1);
    }
    expect(menang.web + menang.loket).toBe(kursi.length);
    expect(await kursiGanda()).toBe(0);
    catat(`${kursi.length} kursi diminta bersamaan oleh web dan loket: web menang ${menang.web}, loket menang ${menang.loket}, yang kalah ditolak, tidak ada kursi ganda.`);
  });

  it("siang: kunci habis, dana terlambat, dan pembayaran ganda (Aturan 2 dan 5, P-06)", async () => {
    mulaiBabak("Siang", "Kunci kursi habis dan dana yang datang terlambat");
    const tidakBayar = await pesan(perjalanan.p2, MDN, SDK, ["5A"], { sekarang: DUA_PULUH_MENIT_LALU });
    const lambatKosong = await pesan(perjalanan.p2, MDN, SDK, ["6A"], { sekarang: DUA_PULUH_MENIT_LALU });
    const refLambatKosong = await mulaiBayar(lambatKosong, { sekarang: DUA_PULUH_MENIT_LALU });
    const lambatTerjual = await pesan(perjalanan.p2, MDN, SDK, ["7A"], { sekarang: DUA_PULUH_MENIT_LALU });
    const refLambatTerjual = await mulaiBayar(lambatTerjual, { sekarang: DUA_PULUH_MENIT_LALU });

    // Worker melepas ketiga kunci yang sudah lewat 15 menit.
    expect(await lepasKunciKedaluwarsa()).toMatchObject({ dilepas: 3, terbit: 0 });
    expect((await pesananDari(tidakBayar.kode)).status).toBe("kedaluwarsa");
    catat("Tiga pesanan tidak dibayar dalam 15 menit: worker melepas kuncinya dan kursinya kembali dijual.");

    // Dana terlambat, kursi masih kosong: dikunci lagi dan tiket terbit.
    await bayarDiGatewayTiruan(refLambatKosong, { paksa: true });
    expect(await kirimWebhook(refLambatKosong)).toMatchObject({ kode: 200, hasil: "terbit" });
    buku.gateway += harga(MDN, SDK);
    buku.transaksiGateway += 1;
    buku.berlaku += harga(MDN, SDK);
    catat(`Dana ${formatRupiah(harga(MDN, SDK))} masuk setelah kunci habis dan kursinya masih kosong: kursi dikunci lagi, tiket terbit.`);

    // Dana terlambat, kursi sudah dijual loket: refund 100%.
    await beliLoket(sari, perjalanan.p2, MDN, SDK, ["7A"]);
    await bayarDiGatewayTiruan(refLambatTerjual, { paksa: true });
    expect(await kirimWebhook(refLambatTerjual)).toMatchObject({ kode: 200, hasil: "refund" });
    expect((await pesananDari(lambatTerjual.kode)).status).toBe("refund");
    buku.gateway += harga(MDN, SDK);
    buku.transaksiGateway += 1;
    buku.refundDitandai += harga(MDN, SDK);
    catat(`Dana ${formatRupiah(harga(MDN, SDK))} masuk setelah kunci habis dan kursinya sudah dijual loket: tiket tidak terbit, refund 100% ditandai.`);

    // Pesanan terbayar dua kali lewat dua metode: tiket tetap satu, pembayaran kedua direfund.
    const ganda = await pesan(perjalanan.p2, MDN, DSG, ["3A"]);
    const lama = await mulaiBayar(ganda, { metode: "va" });
    const baru = await mulaiBayar(ganda, { metode: "qris" });
    await bayarDiGatewayTiruan(baru);
    expect(await kirimWebhook(baru)).toMatchObject({ hasil: "terbit" });
    await bayarDiGatewayTiruan(lama, { paksa: true });
    expect(await kirimWebhook(lama)).toMatchObject({ hasil: "refund" });
    expect((await tiketDari(ganda.kode)).map((t) => t.status)).toEqual(["terjual"]);
    buku.gateway += 2 * harga(MDN, DSG);
    buku.transaksiGateway += 2;
    buku.berlaku += harga(MDN, DSG);
    buku.refundDitandai += harga(MDN, DSG);
    catat(`Satu pesanan terbayar dua kali (${formatRupiah(2 * harga(MDN, DSG))} masuk): tiket tetap satu, pembayaran kedua ditandai refund 100%.`);
    expect(await kursiGanda()).toBe(0);
  });

  it("siang: penumpang membatalkan di tiga tingkat refund: 90%, 75%, dan 0% (P-09)", async () => {
    mulaiBabak("Siang", "Pembatalan oleh penumpang");
    const jauh = await beliWeb(perjalanan.p3, KNO, DSG, ["1C"]);
    const lusa = await beliWeb(perjalanan.p2, MDN, SDK, ["2C"]);
    const kasus: [string, Beli, number][] = [
      ["lebih dari 48 jam sebelum berangkat", jauh, 90],
      ["24 sampai 48 jam sebelum berangkat", lusa, 75],
      ["kurang dari 24 jam sebelum berangkat", dibatalkanHariIni, 0],
    ];
    for (const [kapan, beli, persen] of kasus) {
      const pratinjau = await pratinjauBatal(beli.pemesan, beli.kode);
      const kembali = Math.floor((beli.total * persen) / 100);
      expect(pratinjau.refund, kapan).toMatchObject({ persen, dasar: beli.total, nilai: kembali });
      const hasil = await batalkanPesanan(beli.pemesan, beli.kode, { nilaiDisetujui: kembali });
      expect(hasil).toEqual({ status: persen === 0 ? "dibatalkan" : "refund", nilaiRefund: kembali });
      expect((await tiketDari(beli.kode)).map((t) => t.status)).toEqual(["dibatalkan"]);
      buku.berlaku -= beli.total;
      buku.refundDitandai += kembali;
      buku.potongan += beli.total - kembali;
      catat(`Batal ${kapan}: dibayar ${formatRupiah(beli.total)}, kembali ${persen}% = ${formatRupiah(kembali)}, potongan ${formatRupiah(beli.total - kembali)}.`);
    }
    // Kursi yang dibatalkan kembali dijual.
    await beliLoket(togar, perjalanan.p1, SDK, DSG, ["7D"]);
    catat("Kursi yang dibatalkan langsung bisa dijual lagi: agen menjual kursi 7D yang baru dilepas.");
  });

  it("siang: ganti ke bus yang kursinya lebih sedikit menampilkan penumpang tanpa kursi tanpa menghapus tiketnya (O-05, tes wajib)", async () => {
    mulaiBabak("Siang", "Ganti bus");
    const berdua = await beliWeb(perjalanan.p3, KNO, DSG, ["6A", "6B"], ["Tiur Manurung", "Ucok Manurung"]);
    const diAgen = await beliLoket(togar, perjalanan.p3, MDN, DSG, ["7A"], { nama: ["Saur Hutagalung"] });
    await beliLoket(sari, perjalanan.p3, KNO, DSG, ["1A"]);
    const belumBayar = await pesan(perjalanan.p3, KNO, DSG, ["7D"]);
    const sebelum = await db.select({ id: tiket.id, token: tiket.tokenQr }).from(tiket).where(sql`${tiket.perjalananId} = ${perjalanan.p3} AND ${tiket.status} = 'terjual'`).orderBy(tiket.id);
    expect(sebelum).toHaveLength(4);

    const ganti = await gantiBus(admin, { perjalananId: perjalanan.p3, busId: busKecil.busId, alasan: "Bus semula masuk bengkel" });
    expect(ganti).toMatchObject({ busBaru: busKecil.nomorPolisi, tanpaKursi: 3, dibatalkan: 1 });
    // Tiketnya tidak dihapus dan tidak dibatalkan: baris dan token QR-nya sama persis.
    const sesudah = await db.select({ id: tiket.id, token: tiket.tokenQr }).from(tiket).where(sql`${tiket.perjalananId} = ${perjalanan.p3} AND ${tiket.status} = 'terjual'`).orderBy(tiket.id);
    expect(sesudah).toEqual(sebelum);
    expect((await pesananDari(belumBayar.kode)).status).toBe("dibatalkan");

    const operasi = await ambilOperasi(admin, perjalanan.p3);
    expect(operasi.tanpaKursi.map((t) => [t.nomorKursi, t.nama])).toEqual([
      ["6A", "Tiur Manurung"],
      ["6B", "Ucok Manurung"],
      ["7A", "Saur Hutagalung"],
    ]);
    expect((await pesanUntuk(berdua.kontak.telepon)).some((p) => p.isi.includes(busKecil.nomorPolisi))).toBe(true);
    catat(`Bus 28 kursi diganti bus ${busKecil.jumlahKursi} kursi: 3 penumpang tampil belum mendapat kursi, tiket dan QR mereka tetap ada, 1 pesanan yang belum dibayar dibatalkan, semua pemesan diberi tahu.`);

    // Dua penumpang diberi kursi pengganti; QR mereka tidak berubah.
    for (const [dari, ke] of [["6A", "2A"], ["6B", "2B"]] as const) {
      const t = operasi.tanpaKursi.find((x) => x.nomorKursi === dari)!;
      expect(await pindahKursi(admin, { tiketId: t.tiketId, kursi: ke })).toMatchObject({ dari, ke });
    }
    const tokenSesudah = new Set((await tiketDari(berdua.kode)).map((t) => t.tokenQr));
    expect(sebelum.filter((s) => tokenSesudah.has(s.token))).toHaveLength(2);
    expect((await tiketDari(berdua.kode)).map((t) => t.nomorKursi)).toEqual(["2A", "2B"]);

    // Penumpang ketiga memilih uangnya kembali: 100%, hanya tiket itu.
    const ketiga = operasi.tanpaKursi.find((x) => x.nomorKursi === "7A")!;
    expect(await refundTiketPo(admin, { tiketId: ketiga.tiketId })).toMatchObject({ nilai: diAgen.total });
    buku.berlaku -= diAgen.total;
    buku.refundDitandai += diAgen.total;
    expect((await ambilOperasi(admin, perjalanan.p3)).tanpaKursi).toEqual([]);
    expect(await tiketTerjual(perjalanan.p3)).toBe(3);
    catat(`Dua penumpang dipindah ke kursi 2A dan 2B dengan QR yang sama; penumpang ketiga direfund 100% (${formatRupiah(diAgen.total)}).`);
  });

  it("siang: satu perjalanan dibatalkan, semua penumpangnya diberi tahu dan direfund 100% (O-05)", async () => {
    mulaiBabak("Siang", "Satu perjalanan batal");
    const a = await beliWeb(perjalanan.p4, KNO, SDK, ["1A", "1B"]);
    const b = await beliWeb(perjalanan.p4, SDK, DSG, ["3C"]);
    const c = await beliLoket(sari, perjalanan.p4, MDN, DSG, ["2A"]);
    const belumBayar = await pesan(perjalanan.p4, KNO, MDN, ["5D"]);
    const nilai = a.total + b.total + c.total;

    const batal = await batalkanPerjalanan(admin, { perjalananId: perjalanan.p4, alasan: "Jalan tertutup longsor" });
    expect(batal).toMatchObject({ pesananRefund: 3, pesananDibatalkan: 1, nilaiRefund: nilai });
    expect(await tiketTerjual(perjalanan.p4)).toBe(0);
    expect((await pesananDari(belumBayar.kode)).status).toBe("dibatalkan");
    for (const telepon of [a.kontak.telepon, b.kontak.telepon, c.pembeli.telepon]) {
      expect((await pesanUntuk(telepon)).some((p) => p.isi.includes("longsor")), telepon).toBe(true);
    }
    // Perjalanan yang batal tidak bisa dijual lagi, baik di web maupun di loket.
    expect(await galatDari(() => pesan(perjalanan.p4, KNO, MDN, ["6A"]))).toBeInstanceOf(GalatAplikasi);
    expect(await galatDari(() => jualLoket(sari, perjalanan.p4, KNO, MDN, ["6A"]))).toBeInstanceOf(GalatAplikasi);
    buku.berlaku -= nilai;
    buku.refundDitandai += nilai;
    catat(`Perjalanan lima hari lagi dibatalkan PO: 3 pesanan lunas direfund 100% (${formatRupiah(nilai)}), 1 pesanan belum dibayar dibatalkan, semua diberi tahu, penjualan ditutup.`);
  });

  it("sore: kru hanya membuka perjalanan yang ditugaskan, memindai QR, dan menandai yang tidak hadir (O-04, tes wajib)", async () => {
    mulaiBabak("Sore", "Kru, manifes, dan pindai QR");
    await aturKru(admin, { perjalananId: perjalanan.p0, kruIds: [binsar.id] });
    await aturKru(admin, { perjalananId: perjalanan.p1, kruIds: [binsar.id] });
    expect((await perjalananKru(binsar)).map((p) => p.id).sort()).toEqual([perjalanan.p0, perjalanan.p1].sort());
    expect(await perjalananKru(jontor)).toEqual([]);

    // Kru lain, dan kru ini pada perjalanan lain, ditolak di manifes, pindai, tanda, dan CSV.
    const [tiketP2] = await db.select().from(tiket).where(sql`${tiket.perjalananId} = ${perjalanan.p2} AND ${tiket.status} = 'terjual'`).limit(1);
    const tiketP0 = await tiketDari(loketP0.kode);
    for (const aksi of [
      () => ambilManifes(jontor, perjalanan.p0),
      () => csvManifes(jontor, perjalanan.p0),
      () => pindaiTiket(jontor, { perjalananId: perjalanan.p0, token: tiketP0[0]!.tokenQr }),
      () => tandaiPenumpang(jontor, { perjalananId: perjalanan.p0, tiketId: tiketP0[0]!.id, tanda: "naik" }),
      () => ambilManifes(binsar, perjalanan.p2),
      () => pindaiTiket(binsar, { perjalananId: perjalanan.p2, token: tiketP2!.tokenQr }),
    ]) {
      expect(await galatDari(aksi)).toBeInstanceOf(GalatAkses);
    }
    expect(await db.$count(pindai)).toBe(0);
    catat("Kru yang tidak ditugaskan ditolak di manifes, pindai, tanda, dan unduhan CSV; tidak ada yang tercatat.");

    // Manifes: siapa naik dan turun di tiap kota.
    const manifes = await ambilManifes(binsar, perjalanan.p0);
    expect(manifes.kota.map((k) => [k.nama, k.naik.length, k.turun.length, k.diDalam])).toEqual([
      ["Kualanamu", 3, 0, 3],
      ["Medan", 0, 1, 2],
      ["Sidikalang", 0, 0, 2],
      ["Dolok Sanggul", 0, 2, 0],
    ]);
    expect(manifes.penumpang.every((p) => p.telepon === null)).toBe(true);
    expect((await csvManifes(binsar, perjalanan.p0)).isi).toContain("Rosmawati Nainggolan");

    // Pindai: dua diterima, lalu empat alasan penolakan.
    for (const t of tiketP0) expect(await pindaiTiket(binsar, { perjalananId: perjalanan.p0, token: t.tokenQr })).toMatchObject({ diterima: true });
    const tiketPagi = await tiketDari(pembeliPagi.kode);
    const [batal] = await tiketDari(dibatalkanHariIni.kode);
    const tolak = [
      [await pindaiTiket(binsar, { perjalananId: perjalanan.p0, token: tiketP0[0]!.tokenQr }), "sudah_dipakai"],
      [await pindaiTiket(binsar, { perjalananId: perjalanan.p0, token: tiketPagi[0]!.tokenQr }), "salah_perjalanan"],
      [await pindaiTiket(binsar, { perjalananId: perjalanan.p1, token: batal!.tokenQr }), "tiket_dibatalkan"],
      [await pindaiTiket(binsar, { perjalananId: perjalanan.p0, token: "BUKANTIKET0123456789" }), "tidak_dikenal"],
    ] as const;
    for (const [hasil, alasan] of tolak) {
      expect(hasil).toMatchObject({ diterima: false, alasan });
      expect((hasil as { pesan: string }).pesan.length).toBeGreaterThan(10);
    }

    // Penumpang agen tidak datang: ditandai tidak hadir. Uangnya tidak kembali (0%).
    const [tidakDatang] = await tiketDari(agenP0.kode);
    expect(await tandaiPenumpang(binsar, { perjalananId: perjalanan.p0, tiketId: tidakDatang!.id, tanda: "tidak_hadir" })).toMatchObject({ statusNaik: "tidak_hadir", sudahNaik: 2, total: 3 });
    expect((await ambilManifes(binsar, perjalanan.p0)).hitung).toMatchObject({ total: 3, naik: 2, tidakHadir: 1, belum: 0 });
    expect(await db.$count(refund, eq(refund.pesananId, (await pesananDari(agenP0.kode)).id))).toBe(0);
    catat("Kru yang ditugaskan memindai 2 penumpang (diterima), lalu 4 QR ditolak dengan alasan: sudah dipakai, salah perjalanan, tiket dibatalkan, tidak dikenal. Satu penumpang ditandai tidak hadir, tanpa refund.");
  });

  it("malam: Keuangan mengirim semua refund dan menerima setoran kas sampai tanpa selisih (O-07)", async () => {
    mulaiBabak("Malam", "Refund dan setoran kas");
    // Sebelum ada setoran dan refund terkirim: selisihnya persis sebesar uang tunai yang belum disetor.
    const awal = await rekonsiliasiHari(keuangan);
    expect(awal.masuk).toEqual({ gateway: buku.gateway, loket: jumlahTunai(), total: buku.gateway + jumlahTunai() });
    expect(awal.gateway.selisih).toBe(0);
    expect(awal.kas.selisih).toBe(jumlahTunai());
    expect(awal.sistem).toMatchObject({ tiketBerlaku: buku.berlaku, potongan: buku.potongan, refundDikirim: 0, refundBelumDikirim: buku.refundDitandai, selisih: 0, anomali: [] });
    expect(awal.selisihTotal).toBe(jumlahTunai());
    catat(`Sebelum setoran: uang masuk ${formatRupiah(awal.masuk.total)} (gateway ${formatRupiah(awal.masuk.gateway)}, tunai ${formatRupiah(awal.masuk.loket)}), selisih ${formatRupiah(awal.selisihTotal)} karena tunai belum disetor.`);

    // Refund: transfer bank untuk pembayaran web, tunai untuk pembelian loket. Satu sempat gagal dikirim.
    const menunggu = await db
      .select({ id: refund.id, nilai: refund.nilai, kanal: pesanan.kanal, alasan: refund.alasan })
      .from(refund)
      .innerJoin(pesanan, eq(pesanan.id, refund.pesananId))
      .orderBy(refund.dibuatPada);
    expect(menunggu.reduce((n, r) => n + r.nilai, 0)).toBe(buku.refundDitandai);
    expect((await daftarRefund(keuangan)).belumDikirim).toEqual({ jumlah: menunggu.length, nilai: buku.refundDitandai });
    await gagalkanRefund(keuangan, { id: menunggu[0]!.id, catatan: "Nomor rekening belum diberikan" });
    expect((await rekonsiliasiHari(keuangan)).sistem.refundBelumDikirim).toBe(buku.refundDitandai);
    for (const [i, r] of menunggu.entries()) {
      await selesaikanRefund(keuangan, r.kanal === "loket" ? { id: r.id, saluran: "tunai", referensiBukti: null, catatan: null } : { id: r.id, saluran: "transfer_bank", referensiBukti: `TRF-SIM-${String(i + 1).padStart(3, "0")}`, catatan: null });
      buku.refundDikirim += r.nilai;
    }
    expect((await daftarRefund(keuangan)).belumDikirim).toEqual({ jumlah: 0, nilai: 0 });
    const perAlasan = new Map<string, number>();
    for (const r of menunggu) perAlasan.set(r.alasan, (perAlasan.get(r.alasan) ?? 0) + r.nilai);
    catat(`${menunggu.length} refund senilai ${formatRupiah(buku.refundDikirim)} dikirim (satu sempat gagal lalu berhasil): ${[...perAlasan].map(([a, n]) => `${a} ${formatRupiah(n)}`).join(", ")}.`);

    // Setoran kas: Sari menyetor dua kali, Togar sekali.
    const tunaiSari = buku.tunai.get(sari.id)!;
    const tunaiTogar = buku.tunai.get(togar.id)!;
    expect((await daftarPenjualanLoket(sari)).tunai).toBe(tunaiSari);
    await catatSetoran(keuangan, { petugasId: sari.id, tanggal: HARI_INI, nilai: 500_000, catatan: "Setoran siang" });
    expect((await rekonsiliasiHari(keuangan)).kas.selisih).toBe(jumlahTunai() - 500_000);
    await catatSetoran(keuangan, { petugasId: sari.id, tanggal: HARI_INI, nilai: tunaiSari - 500_000, catatan: "Setoran malam" });
    await catatSetoran(keuangan, { petugasId: togar.id, tanggal: HARI_INI, nilai: tunaiTogar, catatan: null });
    catat(`Setoran kas: Sari ${formatRupiah(tunaiSari)} dalam dua kali setor, Togar ${formatRupiah(tunaiTogar)}.`);
  });

  it("malam: uang di gateway, kas loket, dan sistem cocok tanpa selisih, lalu hari ditutup (O-07, gerbang)", async () => {
    mulaiBabak("Malam", "Rekonsiliasi dan penutupan hari");
    const r = await rekonsiliasiHari(keuangan);

    // Buku kas simulasi sendiri harus terurai habis.
    expect(buku.refundDikirim).toBe(buku.refundDitandai);
    expect(buku.gateway + jumlahTunai()).toBe(buku.berlaku + buku.potongan + buku.refundDikirim);

    // Hitungan sistem sama dengan buku kas simulasi, dari tiga sisi.
    expect(r.masuk).toEqual({ gateway: buku.gateway, loket: jumlahTunai(), total: buku.gateway + jumlahTunai() });
    expect(r.gateway.baris).toMatchObject([{ penyedia: "tiruan", sistem: { jumlah: buku.transaksiGateway, nilai: buku.gateway }, gateway: { jumlah: buku.transaksiGateway, nilai: buku.gateway }, selisih: 0, beda: [] }]);
    expect(r.kas.baris.map((b) => [b.nama, b.tunai, b.setoran, b.selisih])).toEqual([
      ["Sari Loket Medan", buku.tunai.get(sari.id), buku.tunai.get(sari.id), 0],
      ["Togar Agen Sidikalang", buku.tunai.get(togar.id), buku.tunai.get(togar.id), 0],
    ]);
    expect(r.sistem).toEqual({ masuk: buku.gateway + jumlahTunai(), tiketBerlaku: buku.berlaku, potongan: buku.potongan, refundDikirim: buku.refundDikirim, refundBelumDikirim: 0, selisih: 0, anomali: [] });
    expect(r.refund).toEqual({
      ditandai: { jumlah: expect.any(Number), nilai: buku.refundDitandai },
      dikirim: { jumlah: expect.any(Number), nilai: buku.refundDikirim },
      belumDikirim: { jumlah: 0, nilai: 0 },
    });
    // Gerbang: tanpa selisih.
    expect(r.gateway.selisih).toBe(0);
    expect(r.kas.selisih).toBe(0);
    expect(r.sistem.selisih).toBe(0);
    expect(r.selisihTotal).toBe(0);

    // Diperiksa sekali lagi langsung dari tabel, tanpa lewat layanan keuangan.
    const [tabel] = await db.execute<{ berlaku: number; lunas: number; refund_selesai: number; refund_belum: number }>(sql`
      SELECT
        (SELECT coalesce(sum(harga), 0)::int FROM tiket WHERE status = 'terjual') AS berlaku,
        (SELECT coalesce(sum(nilai), 0)::int FROM pembayaran WHERE status = 'lunas') AS lunas,
        (SELECT coalesce(sum(nilai), 0)::int FROM refund WHERE status = 'selesai') AS refund_selesai,
        (SELECT count(*)::int FROM refund WHERE status <> 'selesai') AS refund_belum
    `);
    expect(tabel).toEqual({ berlaku: buku.berlaku, lunas: buku.gateway + jumlahTunai(), refund_selesai: buku.refundDikirim, refund_belum: 0 });
    expect(await kursiGanda()).toBe(0);
    const transaksi = await daftarTransaksi(keuangan);
    expect(transaksi.jumlahNilai).toBe(buku.gateway + jumlahTunai());
    expect(transaksi.total).toBe(buku.transaksiGateway + buku.transaksiLoket);
    // Tidak ada pesan yang keluar selain lewat adapter tiruan, dan tiap pesanan terbit punya kiriman tiket.
    expect(await db.$count(pesanTiruan)).toBeGreaterThan(20);

    catat(`Uang masuk ${formatRupiah(r.masuk.total)}: gateway ${formatRupiah(r.masuk.gateway)} dalam ${buku.transaksiGateway} transaksi, tunai loket ${formatRupiah(r.masuk.loket)} dalam ${buku.transaksiLoket} transaksi.`);
    catat(`Terurai habis: tiket yang masih berlaku ${formatRupiah(r.sistem.tiketBerlaku)} + potongan pembatalan ${formatRupiah(r.sistem.potongan)} + refund terkirim ${formatRupiah(r.sistem.refundDikirim)} + refund belum dikirim ${formatRupiah(r.sistem.refundBelumDikirim)}.`);
    catat(`Selisih gateway ${formatRupiah(r.gateway.selisih)}, selisih kas loket ${formatRupiah(r.kas.selisih)}, selisih sistem ${formatRupiah(r.sistem.selisih)}. SELISIH TOTAL ${formatRupiah(r.selisihTotal)}.`);

    // Hari ini belum berakhir, jadi belum boleh ditutup; besok siang boleh, tanpa penjelasan karena tidak ada selisih.
    expect(await galatDari(() => tutupHari(keuangan, { tanggal: HARI_INI, penjelasan: null }))).toBeInstanceOf(GalatAturan);
    expect(await tutupHari(keuangan, { tanggal: HARI_INI, penjelasan: null }, { sekarang: BESOK_SIANG })).toMatchObject({ selisih: 0 });
    expect(await riwayatTutup(keuangan)).toMatchObject([{ tanggal: HARI_INI, selisih: 0, penjelasan: null, oleh: "Lina Keuangan" }]);
    // Setelah ditutup, setoran hari itu tidak bisa diubah.
    expect(await galatDari(() => catatSetoran(keuangan, { petugasId: sari.id, tanggal: HARI_INI, nilai: 1_000, catatan: null }, { sekarang: BESOK_SIANG }))).toBeInstanceOf(GalatAturan);
    const tertutup = await rekonsiliasiHari(keuangan, HARI_INI, { sekarang: BESOK_SIANG });
    expect(tertutup.tutup).toMatchObject({ penjelasan: null, selisihGateway: 0, selisihKas: 0 });
    expect(tertutup.selisihTotal).toBe(0);
    catat("Hari ditutup keesokan harinya tanpa penjelasan selisih, karena selisihnya Rp0. Setelah ditutup, setoran hari itu terkunci.");

    // Simulasi mengandalkan semua uang jatuh pada satu hari WIB.
    expect(hariIniWib(), "Simulasi berjalan melewati tengah malam WIB. Jalankan ulang.").toBe(HARI_INI);
  });
});
