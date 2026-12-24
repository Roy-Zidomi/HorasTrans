/**
 * Tahap 4: admin memilih jadwal yang dijual di web (percontohan jadwal Pagi dua arah).
 * Jadwal yang tidak dijual di web tidak muncul di pencarian web dan ditolak server saat
 * dipesan dari web; loket tetap menjualnya dari stok kursi yang sama.
 */
import { desc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { bus, jadwal, logAudit } from "@/db/skema";
import { GalatAkses, GalatAturan, GalatTidakDitemukan } from "@/lib/galat";
import type { Aktor } from "@/server/izin";
import { aturJualWeb, daftarJadwal } from "@/server/layanan/jadwal";
import { cariUntukLoket, pilihanLoket, ruasUntukLoket } from "@/server/layanan/loket";
import { cariPerjalanan, pilihanPencarian, rincianRuas } from "@/server/layanan/pencarian";
import { jalurUtama } from "@/server/layanan/publik";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, potret, type DataDasar } from "./bantuan";
import { jualLoket } from "./bantuan-operasional";
import { bayarLunas, kosongkanPenjualan, pesan, pesananDari, tiketDari } from "./bantuan-penjualan";

const [KNO, MDN, SDK, DSG] = [0, 1, 2, 3] as const;
const TANGGAL = hari(5);

let dasar: DataDasar;
let admin: Aktor;
let petugas: Aktor;
let pagi: { perjalananId: number; jadwalId: number };
let siang: { perjalananId: number; jadwalId: number };
let busSiang: number;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  admin = await buatAktor("admin");
  petugas = await buatAktor("loket");
  // Bus kedua supaya dua perjalanan pada hari yang sama tidak bentrok.
  const [b] = await db.insert(bus).values({ nomorPolisi: "BK 7002 JW", kelasId: dasar.kelasId, denahId: dasar.denahId }).returning();
  busSiang = b!.id;
});

beforeEach(async () => {
  await kosongkanPenjualan();
  pagi = await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "07:00", namaJadwal: "Pagi" });
  siang = await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "12:00", namaJadwal: "Siang", busId: busSiang });
});

const cariWeb = () => cariPerjalanan({ asalId: dasar.kotaId.Kualanamu, tujuanId: dasar.kotaId["Dolok Sanggul"], tanggal: TANGGAL });

describe("Tahap 4 jual web: admin memilih jadwal yang dijual di web", () => {
  it("Tahap 4 jual web: jadwal baru dijual di web; setelah dihentikan, keberangkatannya hilang dari pencarian web dan hanya dihitung sebagai hanya loket", async () => {
    const awal = await cariWeb();
    expect(awal.perjalanan.map((p) => p.perjalananId)).toEqual([pagi.perjalananId, siang.perjalananId]);
    expect(awal.hanyaLoket).toBe(0);

    const hasil = await aturJualWeb(admin, siang.jadwalId, false);
    expect(hasil.pesan).toMatch(/tidak lagi dijual di web/);

    const sesudah = await cariWeb();
    expect(sesudah.perjalanan.map((p) => p.perjalananId)).toEqual([pagi.perjalananId]);
    expect(sesudah.jumlahSemua).toBe(1);
    expect(sesudah.hanyaLoket).toBe(1);

    // Denah masih bisa dilihat lewat tautan lama, tetapi ditandai tidak bisa dipesan beserta sebabnya.
    const ruas = await rincianRuas({ perjalananId: siang.perjalananId, urutanNaik: KNO, urutanTurun: DSG });
    expect(ruas).toMatchObject({ bisaDipesan: false, hanyaLoket: true });
    expect(await rincianRuas({ perjalananId: pagi.perjalananId, urutanNaik: KNO, urutanTurun: DSG })).toMatchObject({ bisaDipesan: true, hanyaLoket: false });
  });

  it("Tahap 4 jual web: server menolak pesanan web untuk jadwal yang tidak dijual di web, tanpa menulis apa pun", async () => {
    await aturJualWeb(admin, siang.jadwalId, false);
    const sebelum = await potret();
    const galat = await galatDari(() => pesan(siang.perjalananId, MDN, SDK, ["4A"]));
    expect(galat).toBeInstanceOf(GalatAturan);
    expect((galat as Error).message).toMatch(/tidak dijual di web/);
    expect(await potret()).toEqual(sebelum);

    // Jadwal lain tidak terpengaruh.
    const p = await pesan(pagi.perjalananId, MDN, SDK, ["4A"]);
    expect((await pesananDari(p.kode)).status).toBe("menunggu_bayar");
  });

  it("Tahap 4 jual web: loket tetap melihat dan menjual jadwal yang tidak dijual di web", async () => {
    await aturJualWeb(admin, siang.jadwalId, false);

    const cari = await cariUntukLoket(petugas, { asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang, tanggal: TANGGAL });
    expect(cari.perjalanan.map((p) => p.perjalananId)).toEqual([pagi.perjalananId, siang.perjalananId]);
    expect(cari.hanyaLoket).toBe(0);
    expect(await ruasUntukLoket(petugas, { perjalananId: siang.perjalananId, urutanNaik: MDN, urutanTurun: SDK })).toMatchObject({ bisaDipesan: true, hanyaLoket: false });

    const jual = await jualLoket(petugas, siang.perjalananId, MDN, SDK, ["5A"]);
    expect((await tiketDari(jual.kode)).map((t) => t.status)).toEqual(["terjual"]);
  });

  it("Tahap 4 jual web: pesanan web yang dibuat sebelum penjualan dihentikan tetap bisa dibayar dan tiketnya terbit", async () => {
    const p = await pesan(siang.perjalananId, MDN, SDK, ["6A"]);
    await aturJualWeb(admin, siang.jadwalId, false);

    await bayarLunas(p);
    expect((await pesananDari(p.kode)).status).toBe("terbit");
    expect((await tiketDari(p.kode)).map((t) => t.status)).toEqual(["terjual"]);
  });

  it("Tahap 4 jual web: bila semua jadwal sebuah rute hanya dijual di loket, form pencarian web tidak menawarkan kotanya dan jam berangkatnya tidak diumumkan", async () => {
    expect((await pilihanPencarian()).pasangan.length).toBeGreaterThan(0);
    expect((await jalurUtama())?.jamBerangkat).toEqual(["07:00:00", "12:00:00"]);

    await aturJualWeb(admin, siang.jadwalId, false);
    expect((await jalurUtama())?.jamBerangkat).toEqual(["07:00:00"]);

    await aturJualWeb(admin, pagi.jadwalId, false);
    expect(await pilihanPencarian()).toEqual({ kota: [], pasangan: [] });
    expect((await jalurUtama())?.jamBerangkat ?? []).toEqual([]);
    // Loket tetap ditawari semua kota.
    expect((await pilihanLoket(petugas)).pasangan.length).toBeGreaterThan(0);

    await aturJualWeb(admin, pagi.jadwalId, true);
    expect((await cariWeb()).perjalanan.map((p) => p.perjalananId)).toEqual([pagi.perjalananId]);
  });

  it("Tahap 4 jual web: perubahan dicatat di log audit, dan mengulang nilai yang sama tidak mencatat apa pun", async () => {
    await aturJualWeb(admin, siang.jadwalId, false);
    const [log] = await db.select().from(logAudit).where(eq(logAudit.entitas, "jadwal")).orderBy(desc(logAudit.id)).limit(1);
    expect(log).toMatchObject({ aksi: "ubah", entitasId: String(siang.jadwalId), pelakuId: admin.id, sebelum: { dijualDiWeb: true }, sesudah: { dijualDiWeb: false } });
    expect(log!.ringkasan).toMatch(/Menghentikan penjualan web jadwal Siang/);

    const jumlah = await db.$count(logAudit);
    expect((await aturJualWeb(admin, siang.jadwalId, false)).pesan).toMatch(/sudah tidak dijual di web/);
    expect(await db.$count(logAudit)).toBe(jumlah);

    const daftar = await daftarJadwal(admin, { web: "tidak" });
    expect(daftar.baris.map((j) => j.nama)).toEqual(["Siang"]);
    expect((await daftarJadwal(admin, { web: "ya" })).baris.map((j) => j.nama)).toEqual(["Pagi"]);
  });

  it("Tahap 4 jual web: hanya admin yang boleh mengubahnya; jadwal yang tidak ada ditolak", async () => {
    for (const peran of ["loket", "kru", "keuangan", "penumpang"] as const) {
      const galat = await galatDari(async () => aturJualWeb(await buatAktor(peran), siang.jadwalId, false));
      expect(galat, peran).toBeInstanceOf(GalatAkses);
    }
    expect(await galatDari(() => aturJualWeb(null, siang.jadwalId, false))).toBeInstanceOf(GalatAkses);
    expect(await galatDari(() => aturJualWeb(admin, 999_999, false))).toBeInstanceOf(GalatTidakDitemukan);
    const [j] = await db.select({ dijual: jadwal.dijualDiWeb }).from(jadwal).where(eq(jadwal.id, siang.jadwalId));
    expect(j!.dijual).toBe(true);
  });
});
