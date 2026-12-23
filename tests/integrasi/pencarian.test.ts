/** Pencarian perjalanan dan denah kursi per ruas (P-01, P-02, P-03). */
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { bus, kelas, kota, masaJualKhusus, perjalanan, tarif, titikNaik } from "@/db/skema";
import { GalatValidasi } from "@/lib/galat";
import { tambahMenit, wibKeUtc } from "@/lib/waktu";
import { cariPerjalanan, pilihanPencarian, rincianRuas } from "@/server/layanan/pencarian";
import { buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, type DataDasar } from "./bantuan";
import { bayarLunas, kosongkanPenjualan, pesan } from "./bantuan-penjualan";

const [KNO, MDN, SDK, DLS] = [0, 1, 2, 3] as const;
const TANGGAL = hari(5);
const BESOK = hari(6);

let dasar: DataDasar;
let busKedua: number;
let kelasEksekutif: number;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  // Kelas kedua dengan bus dan tarif sendiri, untuk urut harga dan saring kelas.
  const [k] = await db.insert(kelas).values({ nama: "Eksekutif" }).returning();
  kelasEksekutif = k!.id;
  const [b] = await db.insert(bus).values({ nomorPolisi: "BK 7002 HT", kelasId: k!.id, denahId: dasar.denahId }).returning();
  busKedua = b!.id;
  await db.insert(tarif).values({ kotaAsalId: dasar.kotaId.Medan, kotaTujuanId: dasar.kotaId.Sidikalang, kelasId: k!.id, harga: 120_000, berlakuDari: hari(-30) });
});

beforeEach(async () => {
  await kosongkanPenjualan();
});

const cari = (asal: keyof DataDasar["kotaId"], tujuan: keyof DataDasar["kotaId"], tanggal: string, lain: Record<string, unknown> = {}, sekarang?: Date) =>
  cariPerjalanan({ asalId: dasar.kotaId[asal], tujuanId: dasar.kotaId[tujuan], tanggal, ...lain }, { sekarang });

describe("P-01 cari perjalanan", () => {
  it("P-01 hasil sesuai asal, tujuan, tanggal, dan jumlah penumpang", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "07:00" });
    await buatPerjalanan(dasar, { tanggal: BESOK, jam: "07:00", busId: busKedua, namaJadwal: "Besok" });

    const hasil = await cari("Kualanamu", "Dolok Sanggul", TANGGAL, { penumpang: 2 });
    expect(hasil).toMatchObject({ asal: { nama: "Kualanamu" }, tujuan: { nama: "Dolok Sanggul" }, tanggal: TANGGAL, penumpang: 2, jumlahSemua: 1 });
    expect(hasil.perjalanan).toHaveLength(1);
    expect(hasil.perjalanan[0]).toMatchObject({
      perjalananId,
      urutanNaik: KNO,
      urutanTurun: DLS,
      berangkatPada: wibKeUtc(TANGGAL, "07:00"),
      tibaPada: wibKeUtc(TANGGAL, "15:45"),
      menitTempuh: 525,
      lewatHari: 0,
      kelas: "Reguler",
      harga: 240_000,
      sisaKursi: 28,
      jumlahKursi: 28,
      bisaDipesan: true,
      alasan: null,
    });
  });

  it("P-01 bus yang hanya melewati kedua kota juga muncul, dengan jam di kota penumpang", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "07:00" });
    const hasil = await cari("Medan", "Sidikalang", TANGGAL);
    expect(hasil.perjalanan).toHaveLength(1);
    expect(hasil.perjalanan[0]).toMatchObject({
      perjalananId,
      urutanNaik: MDN,
      urutanTurun: SDK,
      // Berangkat dari Medan 08.30 (tiba 08.00, singgah 30 menit), tiba di Sidikalang 13.30.
      berangkatPada: wibKeUtc(TANGGAL, "08:30"),
      tibaPada: wibKeUtc(TANGGAL, "13:30"),
      menitTempuh: 300,
      harga: 150_000,
    });
  });

  it("P-01 arah sebaliknya dan kota yang sama tidak menghasilkan perjalanan", async () => {
    await buatPerjalanan(dasar, { tanggal: TANGGAL });
    expect((await cari("Sidikalang", "Medan", TANGGAL)).perjalanan).toEqual([]);
    const galat = (await galatDari(() => cari("Medan", "Medan", TANGGAL))) as GalatValidasi;
    expect(galat).toBeInstanceOf(GalatValidasi);
    expect(Object.keys(galat.kolom)).toEqual(["tujuanId"]);
  });

  it("P-01 jadwal yang sudah lewat tidak muncul: dihitung dari jam berangkat di kota asal penumpang", async () => {
    await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "07:00" });
    const pukul0715 = wibKeUtc(TANGGAL, "07:15");
    // Bus sudah meninggalkan Kualanamu, tetapi belum meninggalkan Medan.
    expect((await cari("Kualanamu", "Medan", TANGGAL, {}, pukul0715)).perjalanan).toEqual([]);
    expect((await cari("Medan", "Sidikalang", TANGGAL, {}, pukul0715)).perjalanan).toHaveLength(1);
    // Setelah bus meninggalkan Medan, ruas itu pun hilang.
    expect((await cari("Medan", "Sidikalang", TANGGAL, {}, wibKeUtc(TANGGAL, "08:30"))).perjalanan).toEqual([]);
  });

  it("P-01 tanggal yang sudah lewat menghasilkan daftar kosong dengan penanda", async () => {
    await buatPerjalanan(dasar, { tanggal: TANGGAL });
    const hasil = await cari("Kualanamu", "Medan", hari(-1));
    expect(hasil).toMatchObject({ tanggalLewat: true, perjalanan: [] });
  });

  it("P-01 tanggal pencarian adalah tanggal berangkat di kota asal: bus malam muncul di tanggal berikutnya untuk kota tengah", async () => {
    // Berangkat Kualanamu 20.30, tiba Sidikalang 03.00 dan berangkat 03.15 keesokan harinya.
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "20:30" });
    expect((await cari("Sidikalang", "Dolok Sanggul", TANGGAL)).perjalanan).toEqual([]);
    const besok = await cari("Sidikalang", "Dolok Sanggul", BESOK);
    expect(besok.perjalanan).toMatchObject([{ perjalananId, berangkatPada: wibKeUtc(BESOK, "03:15"), tibaPada: wibKeUtc(BESOK, "05:15"), bagian: "malam", lewatHari: 0 }]);
    // Dari Kualanamu tetap di tanggal semula, dan tibanya lewat hari.
    expect((await cari("Kualanamu", "Dolok Sanggul", TANGGAL)).perjalanan).toMatchObject([{ perjalananId, lewatHari: 1 }]);
  });

  it("P-01 sisa kursi dihitung untuk ruas yang dicari, bukan untuk seluruh perjalanan", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL });
    // Dua kursi terjual Kualanamu-Medan, satu kursi terjual Sidikalang-Dolok Sanggul.
    await bayarLunas(await pesan(perjalananId, KNO, MDN, ["1A", "1B"]));
    await bayarLunas(await pesan(perjalananId, SDK, DLS, ["2A"]));

    const sisa = async (asal: keyof DataDasar["kotaId"], tujuan: keyof DataDasar["kotaId"]) => (await cari(asal, tujuan, TANGGAL)).perjalanan[0]!.sisaKursi;
    expect(await sisa("Kualanamu", "Medan")).toBe(26);
    expect(await sisa("Medan", "Sidikalang")).toBe(28);
    expect(await sisa("Sidikalang", "Dolok Sanggul")).toBe(27);
    expect(await sisa("Kualanamu", "Sidikalang")).toBe(26);
    expect(await sisa("Medan", "Dolok Sanggul")).toBe(27);
    // Ruas penuh: kursi yang terisi di bagian mana pun tidak bisa dijual.
    expect(await sisa("Kualanamu", "Dolok Sanggul")).toBe(25);
  });

  it("P-01 kursi yang sedang dikunci mengurangi sisa; kunci yang sudah habis tidak, walau belum dilepas worker", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL });
    const t0 = new Date();
    await pesan(perjalananId, MDN, SDK, ["1A", "1B"], { sekarang: t0 });
    const sisaPada = async (sekarang: Date) => (await cari("Medan", "Sidikalang", TANGGAL, {}, sekarang)).perjalanan[0]!.sisaKursi;
    expect(await sisaPada(t0)).toBe(26);
    expect(await sisaPada(new Date(t0.getTime() + 15 * 60_000 - 1))).toBe(26);
    expect(await sisaPada(tambahMenit(t0, 15))).toBe(28);
  });

  it("P-01 jumlah penumpang melebihi sisa kursi: tetap tampil, tetapi tidak bisa dipesan", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL });
    // Sisakan tiga kursi.
    const nomor = Array.from({ length: 7 }, (_, baris) => ["A", "B", "C", "D"].map((h) => `${baris + 1}${h}`)).flat();
    for (let i = 0; i < 25; i += 4) await pesan(perjalananId, MDN, SDK, nomor.slice(i, Math.min(i + 4, 25)));
    expect((await cari("Medan", "Sidikalang", TANGGAL, { penumpang: 3 })).perjalanan[0]).toMatchObject({ sisaKursi: 3, bisaDipesan: true, alasan: null });
    expect((await cari("Medan", "Sidikalang", TANGGAL, { penumpang: 4 })).perjalanan[0]).toMatchObject({ sisaKursi: 3, bisaDipesan: false, alasan: "kursi_kurang" });
  });

  it("P-01 penjualan web tutup 60 menit sebelum berangkat: tampil dengan alasannya, tidak bisa dipesan", async () => {
    await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "07:00" });
    const berangkatMedan = wibKeUtc(TANGGAL, "08:30");
    expect((await cari("Medan", "Sidikalang", TANGGAL, {}, tambahMenit(berangkatMedan, -61))).perjalanan[0]).toMatchObject({ bisaDipesan: true, alasan: null });
    expect((await cari("Medan", "Sidikalang", TANGGAL, {}, tambahMenit(berangkatMedan, -60))).perjalanan[0]).toMatchObject({ bisaDipesan: false, alasan: "tutup_web" });
  });

  it("P-01 masa jual: tanggal di luar masa jual tampil dengan tanggal mulai dijual; Kualanamu-Medan khusus 1 hari", async () => {
    await buatPerjalanan(dasar, { tanggal: hari(40) });
    expect((await cari("Medan", "Sidikalang", hari(40))).perjalanan[0]).toMatchObject({ bisaDipesan: false, alasan: "belum_dibuka", dibukaPada: hari(10) });

    await buatPerjalanan(dasar, { tanggal: TANGGAL, namaJadwal: "Dekat" });
    await db.insert(masaJualKhusus).values({ kotaAsalId: dasar.kotaId.Kualanamu, kotaTujuanId: dasar.kotaId.Medan, hari: 1 });
    expect((await cari("Kualanamu", "Medan", TANGGAL)).perjalanan[0]).toMatchObject({ bisaDipesan: false, alasan: "belum_dibuka", dibukaPada: hari(4) });
    expect((await cari("Kualanamu", "Sidikalang", TANGGAL)).perjalanan[0]).toMatchObject({ bisaDipesan: true });
  });

  it("P-01 perjalanan dibatalkan, pasangan kota tanpa tarif, dan kota nonaktif tidak muncul", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL });
    // Bus kelas Eksekutif hanya bertarif Medan-Sidikalang.
    await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "12:00", busId: busKedua, namaJadwal: "Siang" });
    expect((await cari("Medan", "Sidikalang", TANGGAL)).perjalanan).toHaveLength(2);
    expect((await cari("Kualanamu", "Medan", TANGGAL)).perjalanan.map((p) => p.kelas)).toEqual(["Reguler"]);

    await db.update(perjalanan).set({ status: "dibatalkan" }).where(eq(perjalanan.id, perjalananId));
    expect((await cari("Medan", "Sidikalang", TANGGAL)).perjalanan.map((p) => p.kelas)).toEqual(["Eksekutif"]);

    await db.update(kota).set({ aktif: false }).where(eq(kota.id, dasar.kotaId.Sidikalang));
    try {
      expect((await cari("Medan", "Sidikalang", TANGGAL)).perjalanan).toEqual([]);
      expect((await pilihanPencarian()).kota.map((k) => k.nama)).not.toContain("Sidikalang");
    } finally {
      await db.update(kota).set({ aktif: true }).where(eq(kota.id, dasar.kotaId.Sidikalang));
    }
  });

  it("P-01 pilihan kota dan pasangan asal-tujuan hanya yang benar-benar dilayani", async () => {
    await buatPerjalanan(dasar, { tanggal: TANGGAL });
    const { kota: daftar, pasangan } = await pilihanPencarian();
    expect(daftar.map((k) => k.nama)).toEqual(["Kualanamu", "Medan", "Sidikalang", "Dolok Sanggul"]);
    // Satu rute searah dengan empat kota: enam pasangan, semuanya maju.
    expect(pasangan).toHaveLength(6);
    expect(pasangan).toContainEqual([dasar.kotaId.Medan, dasar.kotaId.Sidikalang]);
    expect(pasangan).not.toContainEqual([dasar.kotaId.Sidikalang, dasar.kotaId.Medan]);
  });

  it("P-01 masukan yang tidak sah ditolak di server", async () => {
    for (const [masukan, kolom] of [
      [{ asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang, tanggal: "2026-02-30" }, "tanggal"],
      [{ asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang, tanggal: TANGGAL, penumpang: 5 }, "penumpang"],
      [{ asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang, tanggal: TANGGAL, penumpang: 0 }, "penumpang"],
      [{ asalId: "1; DROP TABLE kota", tujuanId: dasar.kotaId.Sidikalang, tanggal: TANGGAL }, "asalId"],
    ] as const) {
      const galat = (await galatDari(() => cariPerjalanan(masukan))) as GalatValidasi;
      expect(galat, JSON.stringify(masukan)).toBeInstanceOf(GalatValidasi);
      expect(Object.keys(galat.kolom)).toEqual([kolom]);
    }
  });
});

describe("P-02 pilih jam berangkat", () => {
  beforeEach(async () => {
    await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "07:00", namaJadwal: "Pagi" });
    await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "12:00", busId: busKedua, namaJadwal: "Siang" });
  });

  it("P-02 bawaan diurutkan menurut jam berangkat", async () => {
    const hasil = await cari("Medan", "Sidikalang", TANGGAL);
    expect(hasil.perjalanan.map((p) => [p.kelas, p.harga, p.bagian])).toEqual([
      ["Reguler", 150_000, "pagi"],
      ["Eksekutif", 120_000, "siang"],
    ]);
    expect(hasil.kelasTersedia.map((k) => k.nama)).toEqual(["Eksekutif", "Reguler"]);
  });

  it("P-02 bisa diurutkan menurut harga termurah", async () => {
    const hasil = await cari("Medan", "Sidikalang", TANGGAL, { urut: "harga" });
    expect(hasil.perjalanan.map((p) => p.harga)).toEqual([120_000, 150_000]);
  });

  it("P-02 bisa disaring menurut waktu berangkat dan kelas, dan jumlah sebelum disaring tetap diketahui", async () => {
    expect((await cari("Medan", "Sidikalang", TANGGAL, { waktu: ["siang"] })).perjalanan.map((p) => p.kelas)).toEqual(["Eksekutif"]);
    expect((await cari("Medan", "Sidikalang", TANGGAL, { waktu: ["pagi", "siang"] })).perjalanan).toHaveLength(2);
    expect((await cari("Medan", "Sidikalang", TANGGAL, { kelasId: dasar.kelasId })).perjalanan.map((p) => p.kelas)).toEqual(["Reguler"]);
    const kosong = await cari("Medan", "Sidikalang", TANGGAL, { waktu: ["malam"], kelasId: kelasEksekutif });
    expect(kosong).toMatchObject({ perjalanan: [], jumlahSemua: 2 });
  });
});

describe("P-03 pilih kursi: denah per ruas", () => {
  it("P-03 denah mengikuti tipe bus: 28 kursi 2-2 dengan lorong di tengah", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL });
    const r = (await rincianRuas({ perjalananId, urutanNaik: MDN, urutanTurun: SDK }))!;
    expect(r.denah).toMatchObject({ jumlahBaris: 7, jumlahKolom: 5 });
    expect(r.denah.kursi).toHaveLength(28);
    expect(r.denah.kursi.slice(0, 4).map((k) => [k.nomor, k.baris, k.kolom])).toEqual([["1A", 0, 0], ["1B", 0, 1], ["1C", 0, 3], ["1D", 0, 4]]);
    // Kolom 2 kosong di semua baris: itulah lorongnya.
    expect(r.denah.kursi.some((k) => k.kolom === 2)).toBe(false);
    expect(r).toMatchObject({ harga: 150_000, sisaKursi: 28, bisaDipesan: true, menitKunci: 15, tanggal: TANGGAL, jual: { bisa: true } });
    expect(r.ruas).toMatchObject({ kotaNaik: { nama: "Medan" }, kotaTurun: { nama: "Sidikalang" }, kelas: "Reguler", berangkatPada: wibKeUtc(TANGGAL, "08:30") });
    expect(r.perhentian.map((p) => p.nama)).toEqual(["Kualanamu", "Medan", "Sidikalang", "Dolok Sanggul"]);
  });

  it("P-03 kursi yang terisi atau terkunci di sebagian ruas tidak bisa dipilih; di ruas yang tidak bersinggungan tetap bisa", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL });
    await bayarLunas(await pesan(perjalananId, KNO, MDN, ["1A"])); // terjual di ruas pertama
    await pesan(perjalananId, SDK, DLS, ["1B"]); // terkunci di ruas terakhir

    const terisi = async (naik: number, turun: number) =>
      (await rincianRuas({ perjalananId, urutanNaik: naik, urutanTurun: turun }))!.denah.kursi.filter((k) => k.terisi).map((k) => k.nomor);
    expect(await terisi(KNO, MDN)).toEqual(["1A"]);
    expect(await terisi(MDN, SDK)).toEqual([]);
    expect(await terisi(SDK, DLS)).toEqual(["1B"]);
    expect(await terisi(KNO, SDK)).toEqual(["1A"]);
    expect(await terisi(MDN, DLS)).toEqual(["1B"]);
    expect(await terisi(KNO, DLS)).toEqual(["1A", "1B"]);
  });

  it("P-03 titik naik dan titik turun yang ditawarkan hanya yang aktif di kota itu", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL });
    const [tambahan] = await db.insert(titikNaik).values({ kotaId: dasar.kotaId.Medan, nama: "Agen Amplas", alamat: "Jl. Sisingamangaraja" }).returning();
    const [mati] = await db.insert(titikNaik).values({ kotaId: dasar.kotaId.Medan, nama: "Agen Lama", alamat: "Jl. Tutup", aktif: false }).returning();
    try {
      const r = (await rincianRuas({ perjalananId, urutanNaik: MDN, urutanTurun: SDK }))!;
      expect(r.titikNaik.map((t) => t.nama)).toEqual(["Agen Amplas", "Loket Medan"]);
      expect(r.titikTurun.map((t) => t.nama)).toEqual(["Loket Sidikalang"]);
    } finally {
      await db.delete(titikNaik).where(eq(titikNaik.id, tambahan!.id));
      await db.delete(titikNaik).where(eq(titikNaik.id, mati!.id));
    }
  });

  it("P-03 ruas yang tidak ada, terbalik, atau masukan yang bukan angka dijawab kosong", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL });
    expect(await rincianRuas({ perjalananId, urutanNaik: SDK, urutanTurun: MDN })).toBeNull();
    expect(await rincianRuas({ perjalananId, urutanNaik: MDN, urutanTurun: 9 })).toBeNull();
    expect(await rincianRuas({ perjalananId: 999_999, urutanNaik: MDN, urutanTurun: SDK })).toBeNull();
    expect(await rincianRuas({ perjalananId: "1 OR 1=1", urutanNaik: MDN, urutanTurun: SDK })).toBeNull();
  });

  it("P-03 ruas yang penjualannya sudah tutup tetap bisa dilihat, tetapi ditandai tidak bisa dipesan", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL });
    const r = (await rincianRuas({ perjalananId, urutanNaik: MDN, urutanTurun: SDK }, { sekarang: tambahMenit(wibKeUtc(TANGGAL, "08:30"), -30) }))!;
    expect(r).toMatchObject({ bisaDipesan: false, jual: { bisa: false, alasan: "tutup_web" } });
  });
});
