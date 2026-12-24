/**
 * O-04: manifes per perjalanan dan pemindaian QR oleh kru.
 * Tes wajib Tahap 3: kru hanya bisa membuka perjalanan yang ditugaskan kepadanya.
 */
import { and, asc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { penugasanKru, pindai, tiket } from "@/db/skema";
import { GalatAkses, GalatAturan, GalatTidakDitemukan } from "@/lib/galat";
import { formatTanggal, wibKeUtc } from "@/lib/waktu";
import type { Aktor } from "@/server/izin";
import { ambilManifes, csvManifes, perjalananKru, pindaiTiket, tandaiPenumpang } from "@/server/layanan/manifes";
import { batalkanPerjalanan } from "@/server/layanan/operasi";
import { batalkanPesanan } from "@/server/layanan/pesanan";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, potret, type DataDasar } from "./bantuan";
import { batasanDari, jualLoket, tugaskan } from "./bantuan-operasional";
import { bayarLunas, kosongkanPenjualan, pesan, tiketDari } from "./bantuan-penjualan";

const [KNO, MDN, SDK, DSG] = [0, 1, 2, 3] as const;
const TANGGAL_A = hari(5);
const TANGGAL_B = hari(6);
/** Setengah jam sebelum bus A berangkat dari Kualanamu: pemindaian A sudah dibuka, B belum. */
const SAAT_A = wibKeUtc(TANGGAL_A, "06:30");
const SAAT_B = wibKeUtc(TANGGAL_B, "06:30");

let dasar: DataDasar;
let admin: Aktor;
let petugas: Aktor;
let kruA: Aktor;
let kruB: Aktor;
let perjalananA: number;
let perjalananB: number;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  admin = await buatAktor("admin");
  petugas = await buatAktor("loket");
  kruA = await buatAktor("kru", { nama: "Jonggi Kru" });
  kruB = await buatAktor("kru", { nama: "Tigor Kru" });
});

beforeEach(async () => {
  await kosongkanPenjualan();
  perjalananA = (await buatPerjalanan(dasar, { tanggal: TANGGAL_A })).perjalananId;
  perjalananB = (await buatPerjalanan(dasar, { tanggal: TANGGAL_B })).perjalananId;
  await tugaskan(kruA, perjalananA);
  await tugaskan(kruB, perjalananB);
});

/** Pesanan web yang sudah lunas; mengembalikan tiketnya (urut nomor kursi). */
async function terbit(perjalananId: number, naik: number, turun: number, kursi: string[], nama?: string[]) {
  const p = await pesan(perjalananId, naik, turun, kursi, { nama });
  await bayarLunas(p);
  return { ...p, tiket: await tiketDari(p.kode) };
}

describe("O-04 kru hanya membuka perjalanan yang ditugaskan kepadanya", () => {
  it("O-04 kru hanya bisa membuka manifes, mengekspor, memindai, dan menandai pada perjalanan yang ditugaskan kepadanya", async () => {
    const diA = await terbit(perjalananA, MDN, SDK, ["1A"]);
    const diB = await terbit(perjalananB, MDN, SDK, ["1A"]);

    // Perjalanan sendiri: terbuka.
    expect((await ambilManifes(kruA, perjalananA)).perjalanan.id).toBe(perjalananA);
    expect((await csvManifes(kruA, perjalananA)).isi).toContain(diA.kode);
    expect((await ambilManifes(kruB, perjalananB)).perjalanan.id).toBe(perjalananB);

    // Perjalanan orang lain: ditolak di server untuk keempat aksi, dan tidak ada satu baris pun yang berubah.
    const sebelum = await potret();
    const ditolak = [
      await galatDari(() => ambilManifes(kruA, perjalananB)),
      await galatDari(() => csvManifes(kruA, perjalananB)),
      await galatDari(() => pindaiTiket(kruA, { perjalananId: perjalananB, token: diB.tiket[0]!.tokenQr }, { sekarang: SAAT_B })),
      await galatDari(() => tandaiPenumpang(kruA, { perjalananId: perjalananB, tiketId: diB.tiket[0]!.id, tanda: "naik" }, { sekarang: SAAT_B })),
      await galatDari(() => tandaiPenumpang(kruA, { perjalananId: perjalananB, tiketId: diB.tiket[0]!.id, tanda: "tidak_hadir" }, { sekarang: SAAT_B })),
    ];
    for (const galat of ditolak) {
      expect(galat).toBeInstanceOf(GalatAkses);
      expect((galat as GalatAkses).kode).toBe("DILARANG");
    }
    expect(await potret()).toEqual(sebelum);
    expect((await tiketDari(diB.kode))[0]!.statusNaik).toBe("belum");

    // Kru B, yang memang ditugaskan, bisa.
    expect(await pindaiTiket(kruB, { perjalananId: perjalananB, token: diB.tiket[0]!.tokenQr }, { sekarang: SAAT_B })).toMatchObject({ diterima: true });
  });

  it("O-04 daftar perjalanan kru hanya berisi perjalanan yang ditugaskan kepadanya", async () => {
    await terbit(perjalananA, MDN, SDK, ["1A", "1B"]);
    const milikA = await perjalananKru(kruA);
    expect(milikA.map((p) => p.id)).toEqual([perjalananA]);
    expect(milikA[0]).toMatchObject({ tanggal: TANGGAL_A, status: "terjadwal", nomorPolisi: dasar.nomorPolisi, penumpang: 2, sudahNaik: 0 });
    expect((await perjalananKru(kruB)).map((p) => p.id)).toEqual([perjalananB]);
    // Kru tanpa penugasan: kosong.
    expect(await perjalananKru(await buatAktor("kru"))).toEqual([]);
    // Perjalanan yang sudah lama lewat tidak ditampilkan lagi.
    expect(await perjalananKru(kruA, { sekarang: wibKeUtc(hari(8), "12:00") })).toEqual([]);
  });

  it("O-04 penugasan yang dicabut langsung menutup akses, dan penugasan baru langsung membukanya", async () => {
    await db.delete(penugasanKru).where(and(eq(penugasanKru.perjalananId, perjalananA), eq(penugasanKru.penggunaId, kruA.id)));
    expect(await galatDari(() => ambilManifes(kruA, perjalananA))).toBeInstanceOf(GalatAkses);
    await tugaskan(kruA, perjalananB);
    expect((await ambilManifes(kruA, perjalananB)).kru.map((k) => k.nama)).toEqual(["Jonggi Kru", "Tigor Kru"]);
  });

  it("O-04 peran lain tidak bisa membuka manifes atau memindai; admin melihat manifes tetapi tidak memindai", async () => {
    const p = await terbit(perjalananA, MDN, SDK, ["1A"]);
    for (const peran of ["penumpang", "loket", "keuangan"] as const) {
      const aktor = await buatAktor(peran);
      expect(await galatDari(() => ambilManifes(aktor, perjalananA))).toBeInstanceOf(GalatAkses);
      expect(await galatDari(() => csvManifes(aktor, perjalananA))).toBeInstanceOf(GalatAkses);
      expect(await galatDari(() => perjalananKru(aktor))).toBeInstanceOf(GalatAkses);
      expect(await galatDari(() => pindaiTiket(aktor, { perjalananId: perjalananA, token: p.tiket[0]!.tokenQr }, { sekarang: SAAT_A }))).toBeInstanceOf(GalatAkses);
    }
    expect(await galatDari(() => ambilManifes(null, perjalananA))).toBeInstanceOf(GalatAkses);
    // Admin melihat manifes semua perjalanan (PRD "Pengguna dan peran"), tetapi memindai adalah tugas kru.
    expect((await ambilManifes(admin, perjalananA)).bolehPindai).toBe(false);
    expect((await ambilManifes(admin, perjalananB)).perjalanan.id).toBe(perjalananB);
    expect(await galatDari(() => pindaiTiket(admin, { perjalananId: perjalananA, token: p.tiket[0]!.tokenQr }, { sekarang: SAAT_A }))).toBeInstanceOf(GalatAkses);
    expect(await galatDari(() => ambilManifes(kruA, 999_999))).toBeInstanceOf(GalatAkses);
    expect(await galatDari(() => ambilManifes(admin, 999_999))).toBeInstanceOf(GalatTidakDitemukan);
  });
});

describe("O-04 manifes", () => {
  it("O-04 manifes menampilkan penumpang naik dan turun di tiap kota", async () => {
    await terbit(perjalananA, KNO, SDK, ["1A"], ["Rina Kualanamu"]);
    await terbit(perjalananA, MDN, DSG, ["1C", "1B"], ["Coki Medan", "Bona Medan"]);
    await jualLoket(petugas, perjalananA, MDN, SDK, ["2A"], { nama: ["Dame Loket"] });
    // Belum dibayar dan sudah dibatalkan: tidak masuk manifes.
    await pesan(perjalananA, MDN, SDK, ["7D"]);
    const batal = await terbit(perjalananA, MDN, SDK, ["7C"]);
    await batalkanPesanan(batal.pemesan, batal.kode, { nilaiDisetujui: 135_000 });

    const m = await ambilManifes(kruA, perjalananA, { sekarang: SAAT_A });
    expect(m.perjalanan).toMatchObject({ tanggal: TANGGAL_A, status: "terjadwal", nomorPolisi: dasar.nomorPolisi, jumlahKursi: 28 });
    expect(m.hitung).toEqual({ total: 4, naik: 0, tidakHadir: 0, belum: 4, tanpaKursi: 0 });
    expect(m.penumpang.map((p) => p.nomorKursi)).toEqual(["1A", "1B", "1C", "2A"]);
    expect(m.bolehPindai).toBe(true);
    expect(m.pindaiDibuka).toBe(true);

    const ringkas = m.kota.map((k) => ({ kota: k.nama, naik: k.naik.map((p) => `${p.nomorKursi} ${p.nama}`), turun: k.turun.map((p) => `${p.nomorKursi} ${p.nama}`), diDalam: k.diDalam }));
    expect(ringkas).toEqual([
      { kota: "Kualanamu", naik: ["1A Rina Kualanamu"], turun: [], diDalam: 1 },
      { kota: "Medan", naik: ["1B Bona Medan", "1C Coki Medan", "2A Dame Loket"], turun: [], diDalam: 4 },
      { kota: "Sidikalang", naik: [], turun: ["1A Rina Kualanamu", "2A Dame Loket"], diDalam: 2 },
      { kota: "Dolok Sanggul", naik: [], turun: ["1B Bona Medan", "1C Coki Medan"], diDalam: 0 },
    ]);
    expect(m.penumpang.find((p) => p.nomorKursi === "2A")).toMatchObject({ kanal: "loket", kotaNaik: "Medan", kotaTurun: "Sidikalang", titikNaik: "Loket Medan", statusNaik: "belum", kursiAda: true });
  });

  it("O-04 kru tidak melihat nomor telepon penumpang; admin melihat nomor telepon pemesan", async () => {
    const p = await terbit(perjalananA, MDN, SDK, ["1A"]);
    expect((await ambilManifes(kruA, perjalananA)).penumpang[0]!.telepon).toBeNull();
    expect((await ambilManifes(admin, perjalananA)).penumpang[0]!.telepon).toMatch(/^\+628/);
    const csvKru = (await csvManifes(kruA, perjalananA)).isi;
    const csvAdmin = (await csvManifes(admin, perjalananA)).isi;
    expect(csvKru).not.toContain("+628");
    expect(csvKru).not.toContain("Telepon");
    expect(csvAdmin).toContain("Telepon pemesan");
    expect(csvAdmin).toContain("+628");
    // Email pemesan tidak pernah ada di manifes.
    expect(csvAdmin).not.toContain("@tes.lokal");
    expect(csvAdmin).toContain(p.kode);
  });

  it("O-04 manifes diekspor ke CSV: satu baris naik dan satu baris turun per penumpang, urut kota", async () => {
    const a = await terbit(perjalananA, KNO, SDK, ["1A"], ["Rina Kualanamu"]);
    const b = await terbit(perjalananA, MDN, DSG, ["1B"], ["Bona Medan"]);
    const berkas = await csvManifes(kruA, perjalananA);
    expect(berkas.nama).toBe(`manifes-${TANGGAL_A}-0700-BK7001HT.csv`);
    expect(berkas.isi.startsWith("\uFEFF")).toBe(true);
    const baris = berkas.isi.replace("\uFEFF", "").trimEnd().split("\r\n");
    expect(baris[0]).toBe('"Urutan kota","Kota","Jam","Kegiatan","Kursi","Nama penumpang","Kode booking","Dari","Ke","Titik naik","Status naik"');
    expect(baris.slice(1)).toEqual([
      `"1","Kualanamu","07.00","Naik","1A","Rina Kualanamu","${a.kode}","Kualanamu","Sidikalang","Loket Kualanamu","Belum naik"`,
      `"2","Medan","08.30","Naik","1B","Bona Medan","${b.kode}","Medan","Dolok Sanggul","Loket Medan","Belum naik"`,
      `"3","Sidikalang","13.45","Turun","1A","Rina Kualanamu","${a.kode}","Kualanamu","Sidikalang","Loket Kualanamu","Belum naik"`,
      `"4","Dolok Sanggul","15.45","Turun","1B","Bona Medan","${b.kode}","Medan","Dolok Sanggul","Loket Medan","Belum naik"`,
    ]);
  });

  it("O-04 isi CSV yang bisa dibaca sebagai rumus diberi tanda petik, dan tanda kutip digandakan", async () => {
    const p = await terbit(perjalananA, MDN, SDK, ["1A"]);
    // Nama seperti ini ditolak validasi; ditulis langsung ke tabel untuk menguji penjaga di ekspor.
    await db.update(tiket).set({ namaPenumpang: '=HYPERLINK("http://jahat.contoh")' }).where(eq(tiket.id, p.tiket[0]!.id));
    const isi = (await csvManifes(kruA, perjalananA)).isi;
    expect(isi).toContain(`"'=HYPERLINK(""http://jahat.contoh"")"`);
    expect(isi).not.toContain(',"=HYPERLINK');
  });
});

describe("O-04 pindai QR", () => {
  const catatan = async (perjalananId: number) =>
    (await db.select().from(pindai).where(eq(pindai.perjalananId, perjalananId)).orderBy(asc(pindai.id))).map((c) => [c.cara, c.hasil, c.alasan]);

  it("O-04 QR sah diterima sekali; QR yang sudah dipakai ditolak dengan alasan", async () => {
    const p = await terbit(perjalananA, MDN, SDK, ["3A", "3B"], ["Butet Sinaga", "Ucok Sinaga"]);
    const pertama = await pindaiTiket(kruA, { perjalananId: perjalananA, token: p.tiket[0]!.tokenQr }, { sekarang: SAAT_A });
    expect(pertama).toEqual({ diterima: true, penumpang: { nama: "Butet Sinaga", nomorKursi: "3A", kotaNaik: "Medan", kotaTurun: "Sidikalang" }, peringatan: null, sudahNaik: 1, total: 2 });
    expect((await tiketDari(p.kode))[0]).toMatchObject({ statusNaik: "naik", naikPada: SAAT_A, status: "terjual" });

    const kedua = await pindaiTiket(kruA, { perjalananId: perjalananA, token: ` ${p.tiket[0]!.tokenQr} ` }, { sekarang: new Date(SAAT_A.getTime() + 60_000) });
    expect(kedua).toMatchObject({ diterima: false, alasan: "sudah_dipakai", penumpang: { nomorKursi: "3A" } });
    expect((kedua as { pesan: string }).pesan).toContain("sudah dipakai naik");
    // Waktu naik pertama tidak tertimpa.
    expect((await tiketDari(p.kode))[0]!.naikPada).toEqual(SAAT_A);

    expect(await catatan(perjalananA)).toEqual([
      ["qr", "naik", null],
      ["qr", "ditolak", "sudah_dipakai"],
    ]);
    expect((await ambilManifes(kruA, perjalananA, { sekarang: SAAT_A })).hitung).toMatchObject({ total: 2, naik: 1, belum: 1 });
  });

  it("O-04 dua pemindaian bersamaan atas QR yang sama: satu diterima, satu ditolak sudah dipakai", async () => {
    const p = await terbit(perjalananA, MDN, SDK, ["3A"]);
    await tugaskan(kruB, perjalananA);
    const hasil = await Promise.all([kruA, kruB, kruA, kruB].map((kru) => pindaiTiket(kru, { perjalananId: perjalananA, token: p.tiket[0]!.tokenQr }, { sekarang: SAAT_A })));
    expect(hasil.filter((h) => h.diterima)).toHaveLength(1);
    expect(hasil.filter((h) => !h.diterima && h.alasan === "sudah_dipakai")).toHaveLength(3);
  });

  it("O-04 QR tiket yang dibatalkan ditolak dengan alasan", async () => {
    const p = await terbit(perjalananA, MDN, SDK, ["3A"]);
    await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 135_000 });
    const hasil = await pindaiTiket(kruA, { perjalananId: perjalananA, token: p.tiket[0]!.tokenQr }, { sekarang: SAAT_A });
    expect(hasil).toMatchObject({ diterima: false, alasan: "tiket_dibatalkan" });
    expect((await tiketDari(p.kode))[0]!.statusNaik).toBe("belum");
  });

  it("O-04 QR untuk perjalanan lain ditolak dengan alasan dan menyebut keberangkatan yang benar, tanpa nama penumpang", async () => {
    const diB = await terbit(perjalananB, MDN, SDK, ["3A"], ["Nama Rahasia"]);
    const hasil = await pindaiTiket(kruA, { perjalananId: perjalananA, token: diB.tiket[0]!.tokenQr }, { sekarang: SAAT_A });
    expect(hasil).toMatchObject({ diterima: false, alasan: "salah_perjalanan", penumpang: null });
    const pesanTolak = (hasil as { pesan: string }).pesan;
    expect(pesanTolak).toContain(formatTanggal(TANGGAL_B));
    expect(pesanTolak).toContain("08.30");
    expect(pesanTolak).toContain("Medan");
    expect(pesanTolak).not.toContain("Nama Rahasia");
    // Tiket itu sendiri tidak tersentuh dan masih bisa dipakai di perjalanan yang benar.
    expect((await tiketDari(diB.kode))[0]!.statusNaik).toBe("belum");
    expect(await pindaiTiket(kruB, { perjalananId: perjalananB, token: diB.tiket[0]!.tokenQr }, { sekarang: SAAT_B })).toMatchObject({ diterima: true });
  });

  it("O-04 QR yang tidak dikenal, belum dibayar, dan perjalanan yang dibatalkan ditolak dengan alasan masing-masing", async () => {
    const belumBayar = await pesan(perjalananA, MDN, SDK, ["4A"]);
    const tokenBelumBayar = (await tiketDari(belumBayar.kode))[0]!.tokenQr;

    expect(await pindaiTiket(kruA, { perjalananId: perjalananA, token: "tokenyangtidakpernahada123" }, { sekarang: SAAT_A })).toMatchObject({ diterima: false, alasan: "tidak_dikenal", penumpang: null });
    expect(await pindaiTiket(kruA, { perjalananId: perjalananA, token: "https://contoh.com/bukan-tiket" }, { sekarang: SAAT_A })).toMatchObject({ diterima: false, alasan: "tidak_dikenal" });
    expect(await pindaiTiket(kruA, { perjalananId: perjalananA, token: "" }, { sekarang: SAAT_A })).toMatchObject({ diterima: false, alasan: "tidak_dikenal" });
    expect(await pindaiTiket(kruA, { perjalananId: perjalananA, token: tokenBelumBayar }, { sekarang: SAAT_A })).toMatchObject({ diterima: false, alasan: "belum_dibayar" });
    expect(await catatan(perjalananA)).toEqual([
      ["qr", "ditolak", "tidak_dikenal"],
      ["qr", "ditolak", "tidak_dikenal"],
      ["qr", "ditolak", "tidak_dikenal"],
      ["qr", "ditolak", "belum_dibayar"],
    ]);

    const diB = await terbit(perjalananB, MDN, SDK, ["4A"]);
    await batalkanPerjalanan(admin, { perjalananId: perjalananB, alasan: "Bus rusak di pul" });
    const hasil = await pindaiTiket(kruB, { perjalananId: perjalananB, token: diB.tiket[0]!.tokenQr }, { sekarang: SAAT_B });
    expect(hasil).toMatchObject({ diterima: false, alasan: "perjalanan_dibatalkan" });
    expect((await ambilManifes(kruB, perjalananB)).perjalanan).toMatchObject({ status: "dibatalkan", alasanBatal: "Bus rusak di pul" });
  });

  it("O-04 pemindaian hanya dibuka di sekitar waktu perjalanan", async () => {
    const p = await terbit(perjalananA, MDN, SDK, ["3A"]);
    const token = p.tiket[0]!.tokenQr;
    // Sehari sebelum berangkat: belum dibuka. Sehari setelah tiba: sudah ditutup.
    const terlaluAwal = await galatDari(() => pindaiTiket(kruA, { perjalananId: perjalananA, token }, { sekarang: wibKeUtc(hari(4), "07:00") }));
    expect(terlaluAwal).toBeInstanceOf(GalatAturan);
    expect((terlaluAwal as Error).message).toContain("dibuka mulai");
    expect(await galatDari(() => pindaiTiket(kruA, { perjalananId: perjalananA, token }, { sekarang: wibKeUtc(hari(6), "16:00") }))).toBeInstanceOf(GalatAturan);
    expect((await ambilManifes(kruA, perjalananA, { sekarang: wibKeUtc(hari(4), "07:00") })).pindaiDibuka).toBe(false);
    expect(await db.$count(pindai)).toBe(0);
    // Enam jam sebelum berangkat sudah dibuka.
    expect(await pindaiTiket(kruA, { perjalananId: perjalananA, token }, { sekarang: wibKeUtc(TANGGAL_A, "01:00") })).toMatchObject({ diterima: true });
  });

  it("O-04 kru menandai penumpang naik atau tidak hadir dengan tangan, dan bisa membatalkan tanda yang salah", async () => {
    const p = await terbit(perjalananA, MDN, SDK, ["3A", "3B"]);
    const [a, b] = p.tiket;

    expect(await tandaiPenumpang(kruA, { perjalananId: perjalananA, tiketId: a!.id, tanda: "naik" }, { sekarang: SAAT_A })).toEqual({ statusNaik: "naik", sudahNaik: 1, total: 2 });
    expect(await tandaiPenumpang(kruA, { perjalananId: perjalananA, tiketId: b!.id, tanda: "tidak_hadir" }, { sekarang: SAAT_A })).toEqual({ statusNaik: "tidak_hadir", sudahNaik: 1, total: 2 });
    expect((await tiketDari(p.kode)).map((t) => [t.statusNaik, t.naikPada])).toEqual([
      ["naik", SAAT_A],
      ["tidak_hadir", null],
    ]);
    // QR tiket yang sudah ditandai naik dengan tangan ditolak sebagai sudah dipakai.
    expect(await pindaiTiket(kruA, { perjalananId: perjalananA, token: a!.tokenQr }, { sekarang: SAAT_A })).toMatchObject({ diterima: false, alasan: "sudah_dipakai" });
    // Penumpang "tidak hadir" ternyata datang: QR-nya masih diterima.
    expect(await pindaiTiket(kruA, { perjalananId: perjalananA, token: b!.tokenQr }, { sekarang: SAAT_A })).toMatchObject({ diterima: true, sudahNaik: 2 });
    // Salah tekan: tanda dibatalkan, waktu naik dikosongkan.
    expect(await tandaiPenumpang(kruA, { perjalananId: perjalananA, tiketId: a!.id, tanda: "belum" }, { sekarang: SAAT_A })).toMatchObject({ statusNaik: "belum", sudahNaik: 1 });
    expect((await tiketDari(p.kode))[0]).toMatchObject({ statusNaik: "belum", naikPada: null });
    // Menandai dengan nilai yang sama tidak menambah catatan.
    await tandaiPenumpang(kruA, { perjalananId: perjalananA, tiketId: a!.id, tanda: "belum" }, { sekarang: SAAT_A });

    expect(await catatan(perjalananA)).toEqual([
      ["manual", "naik", null],
      ["manual", "tidak_hadir", null],
      ["qr", "ditolak", "sudah_dipakai"],
      ["qr", "naik", null],
      ["manual", "batal_tanda", null],
    ]);
    expect((await ambilManifes(kruA, perjalananA, { sekarang: SAAT_A })).hitung).toMatchObject({ total: 2, naik: 1, tidakHadir: 0, belum: 1 });

    // Tiket perjalanan lain atau tiket yang tidak berlaku tidak bisa ditandai.
    const diB = await terbit(perjalananB, MDN, SDK, ["3A"]);
    expect(await galatDari(() => tandaiPenumpang(kruA, { perjalananId: perjalananA, tiketId: diB.tiket[0]!.id, tanda: "naik" }, { sekarang: SAAT_A }))).toBeInstanceOf(GalatTidakDitemukan);
    const batal = await terbit(perjalananA, MDN, SDK, ["4A"]);
    await batalkanPesanan(batal.pemesan, batal.kode, { nilaiDisetujui: 135_000 });
    expect(await galatDari(() => tandaiPenumpang(kruA, { perjalananId: perjalananA, tiketId: batal.tiket[0]!.id, tanda: "naik" }, { sekarang: SAAT_A }))).toBeInstanceOf(GalatAturan);
  });
});

describe("O-04 batasan basis data", () => {
  it("O-04 hanya tiket terjual yang bisa ditandai naik, catatan pindai tidak bisa diubah, dan hanya akun kru yang bisa ditugaskan", async () => {
    const belumBayar = await pesan(perjalananA, MDN, SDK, ["5A"]);
    const [t] = await tiketDari(belumBayar.kode);
    expect(await batasanDari(() => db.update(tiket).set({ statusNaik: "naik", naikPada: new Date() }).where(eq(tiket.id, t!.id)))).toBe("tiket_naik_hanya_terjual");

    const lunas = await terbit(perjalananA, MDN, SDK, ["5B"]);
    expect(await batasanDari(() => db.update(tiket).set({ statusNaik: "naik" }).where(eq(tiket.id, lunas.tiket[0]!.id)))).toBe("tiket_naik_berwaktu");

    await pindaiTiket(kruA, { perjalananId: perjalananA, token: lunas.tiket[0]!.tokenQr }, { sekarang: SAAT_A });
    expect(await batasanDari(() => db.update(pindai).set({ hasil: "ditolak", alasan: "sudah_dipakai" }))).toBe("pindai_hanya_tambah");
    expect(await batasanDari(() => db.insert(pindai).values({ perjalananId: perjalananA, cara: "qr", hasil: "ditolak" }))).toBe("pindai_tolak_beralasan");

    expect(await batasanDari(() => db.insert(penugasanKru).values({ perjalananId: perjalananA, penggunaId: petugas.id }))).toBe("penugasan_kru_hanya_kru");
    expect(await batasanDari(() => db.insert(penugasanKru).values({ perjalananId: perjalananA, penggunaId: admin.id }))).toBe("penugasan_kru_hanya_kru");
  });
});
