/**
 * O-06: pindai tanpa sinyal. Manifes ringkas disimpan di ponsel kru, ponsel memutuskan
 * sementara (`@/lib/luring`), lalu server memeriksa ulang tiap pindaian saat tersambung.
 * Tes ini memakai keputusan ponsel yang sama dengan halaman /luring, jadi alurnya utuh:
 * unduh, pindai tanpa server, kirim.
 */
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { peringatan, perjalanan, pindai, tiket as tiketTabel } from "@/db/skema";
import { GalatAkses, GalatValidasi } from "@/lib/galat";
import { catatanTanda, hitungLokal, keadaanLokal, perluDilihat, putuskanPindai, sidikToken, type CatatanLuring, type PaketLuring } from "@/lib/luring";
import { wibKeUtc } from "@/lib/waktu";
import type { Aktor } from "@/server/izin";
import { ambilManifes, paketLuring, pindaiTiket, sinkronLuring } from "@/server/layanan/manifes";
import { batalkanPerjalanan } from "@/server/layanan/operasi";
import { batalkanPesanan } from "@/server/layanan/pesanan";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, potret, type DataDasar } from "./bantuan";
import { batasanDari, tugaskan } from "./bantuan-operasional";
import { bayarLunas, kosongkanPenjualan, pesan, tiketDari } from "./bantuan-penjualan";

const [MDN, SDK] = [1, 2] as const;
const TANGGAL_A = hari(5);
const TANGGAL_B = hari(6);
/** Manifes disimpan setengah jam sebelum berangkat, saat masih ada sinyal di pul. */
const SAAT_UNDUH = wibKeUtc(TANGGAL_A, "06:30");
/** Pindaian terjadi di jalan, tanpa sinyal. */
const SAAT_PINDAI = wibKeUtc(TANGGAL_A, "08:20");
/** Sinyal kembali dua jam kemudian. */
const SAAT_SINKRON = wibKeUtc(TANGGAL_A, "10:30");
const menit = (dasar: Date, n: number) => new Date(dasar.getTime() + n * 60_000);

let dasar: DataDasar;
let admin: Aktor;
let kruA: Aktor;
let kruB: Aktor;
let perjalananA: number;
let perjalananB: number;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  admin = await buatAktor("admin");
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

async function terbit(perjalananId: number, kursi: string[], nama?: string[]) {
  const p = await pesan(perjalananId, MDN, SDK, kursi, { nama });
  await bayarLunas(p);
  return { ...p, tiket: await tiketDari(p.kode) };
}

/** Ponsel tiruan: menyimpan paket dan antrean, memutuskan dengan `@/lib/luring` tanpa menyentuh server. */
function ponsel(paket: PaketLuring) {
  const antrean: CatatanLuring[] = [];
  return {
    antrean,
    async pindai(token: string, waktu: Date) {
      const sidik = /^[A-Za-z0-9_-]{10,64}$/.test(token) ? await sidikToken(paket.garam, token) : null;
      const putusan = putuskanPindai(paket, keadaanLokal(paket, antrean), { token, sidik }, waktu);
      if (putusan.catatan) antrean.push({ ...putusan.catatan, idKlien: randomUUID(), waktu: waktu.toISOString() });
      return putusan;
    },
    tandai(tiketId: string, tanda: "naik" | "tidak_hadir" | "belum", waktu: Date) {
      const c = catatanTanda(paket, keadaanLokal(paket, antrean), tiketId, tanda);
      if (c) antrean.push({ ...c, idKlien: randomUUID(), waktu: waktu.toISOString() });
    },
    hitung: () => hitungLokal(paket, keadaanLokal(paket, antrean)),
  };
}

const catatanServer = async (perjalananId: number) =>
  (await db.select().from(pindai).where(eq(pindai.perjalananId, perjalananId)).orderBy(asc(pindai.id))).map((c) => [c.cara, c.hasil, c.alasan]);

describe("O-06 manifes tersimpan di ponsel kru", () => {
  it("O-06 paket manifes hanya untuk kru yang ditugaskan, dan mengunduhnya tidak mengubah data", async () => {
    await terbit(perjalananA, ["1A"]);
    const sebelum = await potret();
    expect((await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH })).perjalananId).toBe(perjalananA);
    for (const [aktor, kode] of [[kruB, "DILARANG"], [admin, "DILARANG"], [null, "BELUM_MASUK"]] as const) {
      const galat = await galatDari(() => paketLuring(aktor, perjalananA, { sekarang: SAAT_UNDUH }));
      expect(galat).toBeInstanceOf(GalatAkses);
      expect((galat as GalatAkses).kode).toBe(kode);
    }
    expect(await potret()).toEqual(sebelum);
  });

  it("O-06 paket memuat nama, kursi, dan kota; tanpa token QR, telepon, email, atau kode booking", async () => {
    const kontak = { nama: "Pemesan Rahasia", email: "pemesan.rahasia@tes.lokal", telepon: "+6281377712345" };
    const dipesan = await pesan(perjalananA, MDN, SDK, ["1A", "1B"], { nama: ["Butet Sinaga", "Ucok Sinaga"], kontak });
    await bayarLunas(dipesan);
    const p = { ...dipesan, tiket: await tiketDari(dipesan.kode) };
    const belumBayar = await pesan(perjalananA, MDN, SDK, ["2A"]);
    const paket = await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH });

    expect(paket.penumpang.map((x) => [x.nama, x.nomorKursi, x.kotaNaik, x.kotaTurun, x.statusNaik])).toEqual([
      ["Butet Sinaga", "1A", "Medan", "Sidikalang", "belum"],
      ["Ucok Sinaga", "1B", "Medan", "Sidikalang", "belum"],
    ]);
    expect(Object.keys(paket.penumpang[0]!).sort()).toEqual(["kotaNaik", "kotaTurun", "kursiAda", "naikPada", "nama", "nomorKursi", "sidik", "statusNaik", "tiketId", "urutanNaik"]);
    expect(new Date(paket.pindaiMulai) < SAAT_UNDUH && new Date(paket.pindaiSampai) > SAAT_SINKRON).toBe(true);

    const teks = JSON.stringify(paket);
    for (const rahasia of [...p.tiket.map((t) => t.tokenQr), p.kode, belumBayar.kode, kontak.nama, kontak.email, kontak.telepon, kontak.telepon.slice(3)]) {
      expect(rahasia.length).toBeGreaterThan(5);
      expect(teks).not.toContain(rahasia);
    }
    // Sidik bisa dicocokkan ponsel dari isi QR, dan berbeda tiap unduhan.
    expect(paket.penumpang[0]!.sidik).toBe(await sidikToken(paket.garam, p.tiket[0]!.tokenQr));
    const lagi = await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH });
    expect(lagi.garam).not.toBe(paket.garam);
    expect(lagi.penumpang[0]!.sidik).not.toBe(paket.penumpang[0]!.sidik);
  });
});

describe("O-06 pindai tanpa sinyal lalu sinkron", () => {
  it("O-06 pindaian tanpa sinyal diputuskan ponsel, lalu tercatat di server dengan jam ponsel saat tersambung", async () => {
    const p = await terbit(perjalananA, ["3A", "3B", "3C"], ["Butet Sinaga", "Ucok Sinaga", "Tiur Sinaga"]);
    const hp = ponsel(await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH }));
    const sebelum = await potret();

    // Semua ini terjadi tanpa server.
    expect(await hp.pindai(p.tiket[0]!.tokenQr, SAAT_PINDAI)).toMatchObject({ diterima: true, penumpang: { nama: "Butet Sinaga", nomorKursi: "3A" } });
    expect(await hp.pindai(p.tiket[0]!.tokenQr, menit(SAAT_PINDAI, 1))).toMatchObject({ diterima: false, alasan: "sudah_dipakai", penumpang: { nomorKursi: "3A" } });
    expect(await hp.pindai("https://contoh.com/bukan-tiket", menit(SAAT_PINDAI, 2))).toMatchObject({ diterima: false, alasan: "tidak_dikenal" });
    hp.tandai(p.tiket[1]!.id, "tidak_hadir", menit(SAAT_PINDAI, 3));
    expect(hp.hitung()).toEqual({ total: 3, naik: 1, tidakHadir: 1, belum: 1 });
    expect(await potret()).toEqual(sebelum);
    // Isi QR asing tidak ikut disimpan.
    expect(JSON.stringify(hp.antrean)).not.toContain("contoh.com");

    const hasil = await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: hp.antrean }, { sekarang: SAAT_SINKRON });
    expect(hasil.jawaban.map((j) => [j.status, j.alasan])).toEqual([
      ["diterima", null],
      ["ditolak", "sudah_dipakai"],
      ["ditolak", "tidak_dikenal"],
      ["diterima", null],
    ]);
    expect(hasil.jawaban.map((j) => j.idKlien)).toEqual(hp.antrean.map((c) => c.idKlien));

    expect((await tiketDari(p.kode)).map((t) => [t.statusNaik, t.naikPada])).toEqual([
      ["naik", SAAT_PINDAI],
      ["tidak_hadir", null],
      ["belum", null],
    ]);
    const baris = await db.select().from(pindai).where(eq(pindai.perjalananId, perjalananA)).orderBy(asc(pindai.id));
    expect(baris.map((b) => [b.cara, b.hasil, b.alasan, b.waktu, b.disinkronkanPada, b.kruId])).toEqual([
      ["qr", "naik", null, SAAT_PINDAI, SAAT_SINKRON, kruA.id],
      ["qr", "ditolak", "sudah_dipakai", menit(SAAT_PINDAI, 1), SAAT_SINKRON, kruA.id],
      ["qr", "ditolak", "tidak_dikenal", menit(SAAT_PINDAI, 2), SAAT_SINKRON, kruA.id],
      ["manual", "tidak_hadir", null, menit(SAAT_PINDAI, 3), SAAT_SINKRON, kruA.id],
    ]);
    expect(baris.map((b) => b.idKlien)).toEqual(hp.antrean.map((c) => c.idKlien));

    // Paket balasan sudah memuat keadaan terbaru, dan manifes tersambung menghitung sama.
    expect(hasil.paket.penumpang.map((x) => x.statusNaik)).toEqual(["naik", "tidak_hadir", "belum"]);
    expect((await ambilManifes(kruA, perjalananA, { sekarang: SAAT_SINKRON })).hitung).toMatchObject({ total: 3, naik: 1, tidakHadir: 1, belum: 1 });
  });

  it("O-06 kiriman yang terulang atau bersamaan tidak mencatat dua kali", async () => {
    const p = await terbit(perjalananA, ["3A", "3B"]);
    const hp = ponsel(await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH }));
    await hp.pindai(p.tiket[0]!.tokenQr, SAAT_PINDAI);
    await hp.pindai(p.tiket[1]!.tokenQr, menit(SAAT_PINDAI, 1));
    await hp.pindai(p.tiket[1]!.tokenQr, menit(SAAT_PINDAI, 2));
    const kiriman = { perjalananId: perjalananA, pindaian: hp.antrean };

    const pertama = await sinkronLuring(kruA, kiriman, { sekarang: SAAT_SINKRON });
    const sesudah = await potret();
    // Jawaban pertama hilang di jalan, ponsel mengirim lagi: hasil sama, tidak ada baris baru.
    const kedua = await sinkronLuring(kruA, kiriman, { sekarang: menit(SAAT_SINKRON, 5) });
    expect(kedua.jawaban).toEqual(pertama.jawaban);
    expect(await potret()).toEqual(sesudah);
    expect((await tiketDari(p.kode))[0]!.naikPada).toEqual(SAAT_PINDAI);

    // Empat kiriman sekaligus dari antrean baru.
    await kosongkanPenjualan();
    perjalananA = (await buatPerjalanan(dasar, { tanggal: TANGGAL_A })).perjalananId;
    await tugaskan(kruA, perjalananA);
    const q = await terbit(perjalananA, ["4A"]);
    const hp2 = ponsel(await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH }));
    await hp2.pindai(q.tiket[0]!.tokenQr, SAAT_PINDAI);
    const serentak = await Promise.all([1, 2, 3, 4].map(() => sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: hp2.antrean }, { sekarang: SAAT_SINKRON })));
    expect(serentak.map((h) => h.jawaban[0]!.status)).toEqual(["diterima", "diterima", "diterima", "diterima"]);
    expect(await catatanServer(perjalananA)).toEqual([["qr", "naik", null]]);
  });

  it("O-06 tiket yang dibatalkan setelah manifes disimpan: ponsel mengizinkan naik, server menolak dan melaporkan selisihnya", async () => {
    const p = await terbit(perjalananA, ["3A"], ["Butet Sinaga"]);
    const hp = ponsel(await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH }));
    await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 135_000 });

    expect(await hp.pindai(p.tiket[0]!.tokenQr, SAAT_PINDAI)).toMatchObject({ diterima: true });
    const hasil = await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: hp.antrean }, { sekarang: SAAT_SINKRON });
    expect(hasil.jawaban[0]).toMatchObject({ status: "ditolak", alasan: "tiket_dibatalkan", penumpang: { nama: "Butet Sinaga", nomorKursi: "3A" } });
    expect(hasil.jawaban[0]!.pesan).toContain("dibatalkan");
    expect((await tiketDari(p.kode))[0]).toMatchObject({ status: "dibatalkan", statusNaik: "belum", naikPada: null });
    expect(await catatanServer(perjalananA)).toEqual([["qr", "ditolak", "tiket_dibatalkan"]]);
    // Ponsel menandainya sebagai selisih yang harus dilihat kru, dan paket baru tidak memuat tiket itu lagi.
    expect(perluDilihat({ ...hp.antrean[0]!, terkirim: true, jawaban: hasil.jawaban[0]!, dilihat: false })).toBe(true);
    expect(hasil.paket.penumpang).toEqual([]);
  });

  it("O-06 tiket yang sudah naik lewat ponsel lain ditolak sebagai sudah dipakai saat sinkron, dan jam naik pertama tidak tertimpa", async () => {
    const p = await terbit(perjalananA, ["3A"]);
    await tugaskan(kruB, perjalananA);
    const hpA = ponsel(await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH }));
    const hpB = ponsel(await paketLuring(kruB, perjalananA, { sekarang: SAAT_UNDUH }));
    // Dua ponsel, dua garam, QR yang sama: keduanya mengizinkan naik.
    expect(await hpA.pindai(p.tiket[0]!.tokenQr, SAAT_PINDAI)).toMatchObject({ diterima: true });
    expect(await hpB.pindai(p.tiket[0]!.tokenQr, menit(SAAT_PINDAI, 4))).toMatchObject({ diterima: true });

    expect((await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: hpA.antrean }, { sekarang: SAAT_SINKRON })).jawaban[0]).toMatchObject({ status: "diterima" });
    const kedua = await sinkronLuring(kruB, { perjalananId: perjalananA, pindaian: hpB.antrean }, { sekarang: menit(SAAT_SINKRON, 1) });
    expect(kedua.jawaban[0]).toMatchObject({ status: "ditolak", alasan: "sudah_dipakai" });
    expect((await tiketDari(p.kode))[0]).toMatchObject({ statusNaik: "naik", naikPada: SAAT_PINDAI });
    // Tersambung pun sama: QR itu sekarang ditolak.
    expect(await pindaiTiket(kruA, { perjalananId: perjalananA, token: p.tiket[0]!.tokenQr }, { sekarang: SAAT_SINKRON })).toMatchObject({ diterima: false, alasan: "sudah_dipakai" });
  });

  it("O-06 tiket yang dibeli setelah manifes disimpan ditolak ponsel, lalu dilaporkan server untuk ditinjau tanpa menaikkannya", async () => {
    await terbit(perjalananA, ["3A"]);
    const hp = ponsel(await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH }));
    const baru = await terbit(perjalananA, ["5A"], ["Pembeli Terlambat"]);
    const diB = await terbit(perjalananB, ["5A"], ["Nama Rahasia"]);

    expect(await hp.pindai(baru.tiket[0]!.tokenQr, SAAT_PINDAI)).toMatchObject({ diterima: false, alasan: "tidak_di_manifes", penumpang: null });
    expect(await hp.pindai(diB.tiket[0]!.tokenQr, menit(SAAT_PINDAI, 1))).toMatchObject({ diterima: false, alasan: "tidak_di_manifes" });
    expect(await hp.pindai("tokenyangtidakpernahada123", menit(SAAT_PINDAI, 2))).toMatchObject({ diterima: false, alasan: "tidak_di_manifes" });

    const hasil = await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: hp.antrean }, { sekarang: SAAT_SINKRON });
    expect(hasil.jawaban.map((j) => [j.status, j.alasan, j.penumpang?.nama ?? null])).toEqual([
      ["perlu_ditinjau", "tidak_di_manifes", "Pembeli Terlambat"],
      ["ditolak", "salah_perjalanan", null],
      ["ditolak", "tidak_dikenal", null],
    ]);
    expect(JSON.stringify(hasil)).not.toContain("Nama Rahasia");
    // Tidak ada yang dinaikkan otomatis; kru memutuskan dari manifes terbaru.
    expect((await tiketDari(baru.kode))[0]!.statusNaik).toBe("belum");
    expect((await tiketDari(diB.kode))[0]!.statusNaik).toBe("belum");
    expect(hasil.paket.penumpang.map((x) => x.nama)).toContain("Pembeli Terlambat");
    expect(perluDilihat({ ...hp.antrean[0]!, terkirim: true, jawaban: hasil.jawaban[0]!, dilihat: false })).toBe(true);
    expect(perluDilihat({ ...hp.antrean[1]!, terkirim: true, jawaban: hasil.jawaban[1]!, dilihat: false })).toBe(false);
  });

  it("O-06 penandaan dengan tangan tanpa sinyal mengikuti urutan jam ponsel, termasuk tanda yang dibatalkan", async () => {
    const p = await terbit(perjalananA, ["3A", "3B"]);
    const hp = ponsel(await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH }));
    hp.tandai(p.tiket[0]!.id, "naik", SAAT_PINDAI);
    hp.tandai(p.tiket[0]!.id, "naik", menit(SAAT_PINDAI, 1)); // tidak mengubah apa pun, tidak dicatat
    hp.tandai(p.tiket[0]!.id, "belum", menit(SAAT_PINDAI, 2));
    hp.tandai(p.tiket[1]!.id, "tidak_hadir", menit(SAAT_PINDAI, 3));
    await hp.pindai(p.tiket[1]!.tokenQr, menit(SAAT_PINDAI, 4)); // ternyata datang
    expect(hp.antrean).toHaveLength(4);
    expect(hp.hitung()).toEqual({ total: 2, naik: 1, tidakHadir: 0, belum: 1 });

    // Dikirim dengan urutan terbalik: server tetap mengurutkan menurut jam ponsel.
    const hasil = await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: [...hp.antrean].reverse() }, { sekarang: SAAT_SINKRON });
    expect(hasil.jawaban.every((j) => j.status === "diterima")).toBe(true);
    expect(await catatanServer(perjalananA)).toEqual([
      ["manual", "naik", null],
      ["manual", "batal_tanda", null],
      ["manual", "tidak_hadir", null],
      ["qr", "naik", null],
    ]);
    expect((await tiketDari(p.kode)).map((t) => [t.statusNaik, t.naikPada])).toEqual([
      ["belum", null],
      ["naik", menit(SAAT_PINDAI, 4)],
    ]);
  });

  it("O-06 jam ponsel yang mendahului server dipotong ke jam server, dan jam di luar jendela pindai ditolak", async () => {
    const p = await terbit(perjalananA, ["3A", "3B"]);
    const paket = await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH });
    const kirim = (t: { id: string; tokenQr: string }, waktu: Date) =>
      sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: [{ idKlien: randomUUID(), cara: "qr", hasil: "naik", alasan: null, tiketId: t.id, token: t.tokenQr, waktu: waktu.toISOString() }] }, { sekarang: SAAT_SINKRON });

    // Jam ponsel satu jam terlalu cepat.
    expect((await kirim(p.tiket[0]!, menit(SAAT_SINKRON, 60))).jawaban[0]).toMatchObject({ status: "diterima" });
    expect((await tiketDari(p.kode))[0]!.naikPada).toEqual(SAAT_SINKRON);
    // Jam ponsel dua hari yang lalu: di luar jendela, tidak dinaikkan.
    const basi = await kirim(p.tiket[1]!, wibKeUtc(hari(3), "08:00"));
    expect(basi.jawaban[0]).toMatchObject({ status: "ditolak", alasan: "di_luar_jendela" });
    expect((await tiketDari(p.kode))[1]!.statusNaik).toBe("belum");

    // Ponsel sendiri juga menolak memindai di luar jendela, tanpa mencatat apa pun.
    const hp = ponsel(paket);
    expect(await hp.pindai(p.tiket[1]!.tokenQr, wibKeUtc(hari(3), "08:00"))).toMatchObject({ diterima: false, alasan: "di_luar_jendela", catatan: null });
    expect(hp.antrean).toEqual([]);
  });

  it("O-06 perjalanan yang dibatalkan setelah manifes disimpan: pindaian tanpa sinyal ditolak saat sinkron", async () => {
    const p = await terbit(perjalananA, ["3A"]);
    const hp = ponsel(await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH }));
    await batalkanPerjalanan(admin, { perjalananId: perjalananA, alasan: "Jalan longsor" });
    await hp.pindai(p.tiket[0]!.tokenQr, SAAT_PINDAI);
    const hasil = await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: hp.antrean }, { sekarang: SAAT_SINKRON });
    expect(hasil.jawaban[0]).toMatchObject({ status: "ditolak", alasan: "perjalanan_dibatalkan" });
    expect(hasil.paket.perjalanan.status).toBe("dibatalkan");
    // Paket baru membuat ponsel menolak pindaian berikutnya tanpa perlu server.
    const hpBaru = ponsel(hasil.paket);
    expect(await hpBaru.pindai(p.tiket[0]!.tokenQr, SAAT_SINKRON)).toMatchObject({ diterima: false, alasan: "perjalanan_dibatalkan" });
  });
});

describe("O-06 sinkron dijaga di server", () => {
  // Bentuk kiriman ponsel untuk QR yang diterimanya: nomor tiket beserta isi QR yang dipindai.
  const satu = (t: { id: string; tokenQr: string }, tambahan: Record<string, unknown> = {}) => ({ idKlien: randomUUID(), cara: "qr", hasil: "naik", alasan: null, tiketId: t.id, token: t.tokenQr, waktu: SAAT_PINDAI.toISOString(), ...tambahan });

  it("O-06 kru hanya bisa mengirim pindaian untuk perjalanan yang ditugaskan, dan tiket perjalanan lain tidak ikut berubah", async () => {
    const diA = await terbit(perjalananA, ["3A"]);
    const diB = await terbit(perjalananB, ["3A"], ["Nama Rahasia"]);
    const sebelum = await potret();
    for (const [aktor, kode] of [[kruB, "DILARANG"], [admin, "DILARANG"], [null, "BELUM_MASUK"]] as const) {
      const galat = await galatDari(() => sinkronLuring(aktor, { perjalananId: perjalananA, pindaian: [satu(diA.tiket[0]!)] }, { sekarang: SAAT_SINKRON }));
      expect((galat as GalatAkses).kode).toBe(kode);
    }
    expect(await potret()).toEqual(sebelum);

    // Kru A menyelipkan tiket perjalanan B (lewat nomor tiket maupun token): tidak dinaikkan, tidak membocorkan nama.
    const hasil = await sinkronLuring(
      kruA,
      { perjalananId: perjalananA, pindaian: [satu(diB.tiket[0]!), satu(diB.tiket[0]!, { hasil: "ditolak", alasan: "tidak_di_manifes", tiketId: null, token: diB.tiket[0]!.tokenQr, waktu: menit(SAAT_PINDAI, 1).toISOString() })] },
      { sekarang: SAAT_SINKRON },
    );
    expect(hasil.jawaban.map((j) => [j.status, j.alasan, j.penumpang])).toEqual([
      ["ditolak", "tidak_dikenal", null],
      ["ditolak", "salah_perjalanan", null],
    ]);
    expect(JSON.stringify(hasil)).not.toContain("Nama Rahasia");
    expect((await tiketDari(diB.kode))[0]!.statusNaik).toBe("belum");

    // Nomor pindaian yang sudah dipakai perjalanan A tidak bisa dipakai membaca atau menimpa dari perjalanan B.
    const milikA = satu(diA.tiket[0]!);
    await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: [milikA] }, { sekarang: SAAT_SINKRON });
    const dariB = await sinkronLuring(kruB, { perjalananId: perjalananB, pindaian: [{ ...milikA, tiketId: diB.tiket[0]!.id, waktu: wibKeUtc(TANGGAL_B, "08:20").toISOString() }] }, { sekarang: wibKeUtc(TANGGAL_B, "09:00") });
    expect(dariB.jawaban[0]).toMatchObject({ status: "ditolak", alasan: "tidak_dikenal", penumpang: null });
    expect((await tiketDari(diB.kode))[0]!.statusNaik).toBe("belum");
  });

  it("O-06 kiriman yang bentuknya salah ditolak seluruhnya tanpa mengubah data", async () => {
    const p = await terbit(perjalananA, ["3A"]);
    const sebelum = await potret();
    const salah: unknown[] = [
      [],
      "bukan daftar",
      [satu(p.tiket[0]!, { idKlien: "bukan-uuid" })],
      [satu(p.tiket[0]!, { waktu: "kemarin" })],
      [satu(p.tiket[0]!, { hasil: "ditolak" })], // ditolak tanpa alasan
      [satu(p.tiket[0]!, { alasan: "sudah_dipakai" })], // naik tetapi beralasan
      [satu(p.tiket[0]!, { tiketId: null })], // naik tanpa tiket
      [satu(p.tiket[0]!, { token: null })], // naik tanpa isi QR: hanya pengakuan ponsel
      [satu(p.tiket[0]!, { token: "" })],
      [satu(p.tiket[0]!, { cara: "manual", hasil: "ditolak", alasan: "tidak_dikenal" })],
      [satu(p.tiket[0]!, { hasil: "tidak_hadir" })], // QR tidak menghasilkan tidak hadir
      [satu(p.tiket[0]!, { hasil: "terjual" })],
      Array.from({ length: 101 }, () => satu(p.tiket[0]!)),
    ];
    for (const pindaian of salah) {
      expect(await galatDari(() => sinkronLuring(kruA, { perjalananId: perjalananA, pindaian }, { sekarang: SAAT_SINKRON })), JSON.stringify(pindaian).slice(0, 80)).toBeInstanceOf(GalatValidasi);
    }
    expect(await potret()).toEqual(sebelum);
  });

  const peringatanBentrok = async () =>
    (await db.select().from(peringatan).where(eq(peringatan.jenis, "pindai_luring_bentrok")).orderBy(asc(peringatan.id))).map((b) => ({ kunci: b.kunci, jumlah: b.jumlah, ringkasan: b.ringkasan }));

  it("O-06 (audit temuan 11): pindaian yang diterima ponsel hanya dicatat bila isi QR-nya cocok dengan tiketnya", async () => {
    const p = await terbit(perjalananA, ["3A", "3B"], ["Butet Sinaga", "Jonatan Purba"]);
    await db.delete(peringatan);
    // Ponsel yang diubah mengaku memindai kursi 3A dengan QR kursi 3B, atau dengan teks karangan.
    const hasil = await sinkronLuring(
      kruA,
      { perjalananId: perjalananA, pindaian: [satu(p.tiket[0]!, { token: p.tiket[1]!.tokenQr }), satu(p.tiket[0]!, { token: "karangan-ponsel-0123456789", waktu: menit(SAAT_PINDAI, 1).toISOString() })] },
      { sekarang: SAAT_SINKRON },
    );
    expect(hasil.jawaban.map((j) => [j.status, j.alasan])).toEqual([
      ["ditolak", "qr_tidak_cocok"],
      ["ditolak", "qr_tidak_cocok"],
    ]);
    expect((await tiketDari(p.kode)).map((t) => t.statusNaik)).toEqual(["belum", "belum"]);
    // Admin diberi tahu, tanpa nama penumpang di peringatannya.
    const catatan = await peringatanBentrok();
    expect(catatan).toEqual([{ kunci: `${perjalananA}:${p.tiket[0]!.id}`, jumlah: 2, ringkasan: expect.stringContaining("kursi 3A") }]);
    expect(JSON.stringify(catatan)).not.toMatch(/Butet|Sinaga/);

    // Dengan QR yang benar pindaiannya diterima; penandaan tanpa QR tetap lewat jalan "manual" dan tercatat begitu.
    const sah = await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: [satu(p.tiket[0]!, { waktu: menit(SAAT_PINDAI, 2).toISOString() })] }, { sekarang: SAAT_SINKRON });
    expect(sah.jawaban[0]).toMatchObject({ status: "diterima" });
    expect((await tiketDari(p.kode))[0]!.statusNaik).toBe("naik");
  });

  it("O-06 (audit temuan 11): dua ponsel tanpa sinyal menerima QR yang sama; yang kedua ditolak saat sinkron dan admin diberi tahu sekali", async () => {
    const p = await terbit(perjalananA, ["3A"], ["Butet Sinaga"]);
    await tugaskan(kruB, perjalananA);
    await db.delete(peringatan);
    const hpA = ponsel(await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH }));
    const hpB = ponsel(await paketLuring(kruB, perjalananA, { sekarang: SAAT_UNDUH }));
    // Tiket yang sama (misalnya tangkapan layar yang dibagikan) diterima kedua ponsel.
    expect((await hpA.pindai(p.tiket[0]!.tokenQr, SAAT_PINDAI)).diterima).toBe(true);
    expect((await hpB.pindai(p.tiket[0]!.tokenQr, menit(SAAT_PINDAI, 3))).diterima).toBe(true);
    // Isi QR ikut dalam antrean supaya server bisa memeriksanya.
    expect(hpA.antrean[0]).toMatchObject({ cara: "qr", hasil: "naik", tiketId: p.tiket[0]!.id, token: p.tiket[0]!.tokenQr });

    expect((await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: hpA.antrean }, { sekarang: SAAT_SINKRON })).jawaban[0]).toMatchObject({ status: "diterima" });
    expect(await peringatanBentrok()).toEqual([]);
    const kedua = await sinkronLuring(kruB, { perjalananId: perjalananA, pindaian: hpB.antrean }, { sekarang: SAAT_SINKRON });
    expect(kedua.jawaban[0]).toMatchObject({ status: "ditolak", alasan: "sudah_dipakai" });
    // Kiriman yang terulang (sinyal putus saat menunggu jawaban) tidak menambah hitungan peringatan.
    await sinkronLuring(kruB, { perjalananId: perjalananA, pindaian: hpB.antrean }, { sekarang: menit(SAAT_SINKRON, 1) });
    const catatan = await peringatanBentrok();
    expect(catatan).toEqual([{ kunci: `${perjalananA}:${p.tiket[0]!.id}`, jumlah: 1, ringkasan: expect.stringMatching(/kursi 3A.*sudah dipakai naik lewat pindaian lain/) }]);
    expect(JSON.stringify(catatan)).not.toMatch(/Butet|Sinaga/);
    // Tetap satu penumpang naik, pada jam pindaian yang pertama.
    expect((await tiketDari(p.kode)).map((t) => [t.statusNaik, t.naikPada])).toEqual([["naik", SAAT_PINDAI]]);
  });

  it("O-06 (audit temuan 11): tiket yang dibatalkan setelah manifes disimpan tetap lolos di ponsel, lalu ditolak saat sinkron dan admin diberi tahu", async () => {
    const p = await terbit(perjalananA, ["3A"]);
    await db.delete(peringatan);
    const hp = ponsel(await paketLuring(kruA, perjalananA, { sekarang: SAAT_UNDUH }));
    await db.update(tiketTabel).set({ status: "dibatalkan" }).where(eq(tiketTabel.id, p.tiket[0]!.id));
    expect((await hp.pindai(p.tiket[0]!.tokenQr, SAAT_PINDAI)).diterima).toBe(true);
    const hasil = await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: hp.antrean }, { sekarang: SAAT_SINKRON });
    expect(hasil.jawaban[0]).toMatchObject({ status: "ditolak", alasan: "tiket_dibatalkan" });
    expect(await peringatanBentrok()).toEqual([{ kunci: `${perjalananA}:${p.tiket[0]!.id}`, jumlah: 1, ringkasan: expect.stringContaining("tiket sudah dibatalkan") }]);
    // Pindaian yang ditolak ponsel sendiri (QR asing) bukan bentrok dan tidak membunyikan peringatan.
    await hp.pindai("bukan-token-tiket", menit(SAAT_PINDAI, 1));
    await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: hp.antrean.slice(1) }, { sekarang: SAAT_SINKRON });
    expect(await peringatanBentrok()).toHaveLength(1);
  });

  it("O-06 (audit temuan 11): jam ponsel tidak dipercaya bila kirimannya baru tiba lebih dari 48 jam setelah jam pemindaian ditutup", async () => {
    const p = await terbit(perjalananA, ["3A", "3B"]);
    const [jalan] = await db.select({ tibaPada: perjalanan.tibaPada }).from(perjalanan).where(eq(perjalanan.id, perjalananA));
    // Jam pemindaian ditutup 12 jam setelah bus tiba.
    const tutup = menit(jalan!.tibaPada, 12 * 60);

    // Ponsel yang baru mendapat sinyal keesokan harinya: masih diterima, dengan jam naik dari ponsel.
    const esok = await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: [satu(p.tiket[0]!)] }, { sekarang: menit(tutup, 48 * 60) });
    expect(esok.jawaban[0]).toMatchObject({ status: "diterima" });
    expect((await tiketDari(p.kode))[0]).toMatchObject({ statusNaik: "naik", naikPada: SAAT_PINDAI });

    // Semenit lewat batas: jam ponsel yang mengaku "di dalam jendela" tidak cukup lagi.
    const telat = await sinkronLuring(kruA, { perjalananId: perjalananA, pindaian: [satu(p.tiket[1]!), satu(p.tiket[1]!, { cara: "manual", token: null, waktu: menit(SAAT_PINDAI, 1).toISOString() })] }, { sekarang: menit(tutup, 48 * 60 + 1) });
    expect(telat.jawaban.map((j) => [j.status, j.alasan])).toEqual([
      ["ditolak", "terlambat_sinkron"],
      ["ditolak", "terlambat_sinkron"],
    ]);
    expect(telat.jawaban[0]!.pesan).toMatch(/lebih dari 48 jam/);
    expect((await tiketDari(p.kode))[1]!.statusNaik).toBe("belum");
    // Tetap tercatat sebagai pindaian yang ditolak, dengan jam ponsel dan jam sampainya.
    expect((await catatanServer(perjalananA)).slice(-2)).toEqual([
      ["qr", "ditolak", "terlambat_sinkron"],
      ["manual", "ditolak", "terlambat_sinkron"],
    ]);
  });

  it("O-06 batasan basis data: nomor pindaian unik, dan jam sinkron hanya ada pada pindaian dari ponsel", async () => {
    const p = await terbit(perjalananA, ["3A"]);
    const idKlien = randomUUID();
    const baris = { perjalananId: perjalananA, kruId: kruA.id, cara: "qr" as const, hasil: "ditolak" as const, alasan: "tidak_dikenal", tiketId: p.tiket[0]!.id, waktu: SAAT_PINDAI };
    await db.insert(pindai).values({ ...baris, idKlien, disinkronkanPada: SAAT_SINKRON });
    expect(await batasanDari(() => db.insert(pindai).values({ ...baris, idKlien, disinkronkanPada: SAAT_SINKRON }))).toBe("pindai_id_klien_unik");
    expect(await batasanDari(() => db.insert(pindai).values({ ...baris, idKlien: randomUUID() }))).toBe("pindai_luring_lengkap");
    expect(await batasanDari(() => db.insert(pindai).values({ ...baris, disinkronkanPada: SAAT_SINKRON }))).toBe("pindai_luring_lengkap");
  });
});
