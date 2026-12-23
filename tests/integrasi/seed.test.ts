/**
 * Data awal (prompt "DATA AWAL", PRD "Rute awal", "Jadwal contoh", "Tarif contoh").
 * Seed yang diuji di sini sama dengan yang dijalankan `npm run db:seed`.
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { isiDataContoh, kosongkanSemua, sudahBerisi, type HasilSeed } from "@/db/seed";
import { aturanLayanan, bus, jadwal, kota, kursi, logAudit, pengguna, rute, tarif, titikNaik } from "@/db/skema";
import { cocokSandi } from "@/server/auth/sandi";
import type { Aktor } from "@/server/izin";
import { ambilAturan } from "@/server/layanan/aturan";
import { daftarJadwal } from "@/server/layanan/jadwal";
import { HARI_CAKRAWALA } from "@/server/layanan/perjalanan";
import { jalurUtama } from "@/server/layanan/publik";
import { ambilRingkasan } from "@/server/layanan/ringkasan";
import { hari } from "./bantuan";

let hasil: HasilSeed;
let admin: Aktor;

/** Jam WIB tiap kota untuk satu jadwal pada satu tanggal, sebagai "Kota tiba/berangkat". */
async function jamJadwal(nama: string, tanggal: string): Promise<string[]> {
  const baris = await db.execute<{ baris: string }>(sql`
    SELECT k.nama || ' ' || coalesce(to_char(pk.tiba_pada AT TIME ZONE 'Asia/Jakarta', 'HH24.MI'), '-') || '/' ||
           coalesce(to_char(pk.berangkat_pada AT TIME ZONE 'Asia/Jakarta', 'HH24.MI'), '-') AS baris
    FROM perjalanan p
    JOIN jadwal j ON j.id = p.jadwal_id
    JOIN perjalanan_kota pk ON pk.perjalanan_id = p.id
    JOIN kota k ON k.id = pk.kota_id
    WHERE j.nama = ${nama} AND p.tanggal = ${tanggal}
    ORDER BY pk.urutan
  `);
  return baris.map((b) => b.baris);
}

beforeAll(async () => {
  await kosongkanSemua(db);
  hasil = await isiDataContoh(db);
  const [a] = await db.select().from(pengguna).where(sql`${pengguna.peran} = 'admin'`);
  admin = { id: a!.id, nama: a!.nama, email: a!.email, peran: "admin", kotaTugasId: null };
});

describe("Data awal sesuai PRD", () => {
  it("empat kota berurutan, masing-masing dengan satu titik naik, dan dua rute untuk layanan dua arah", async () => {
    expect((await db.select({ nama: kota.nama }).from(kota).orderBy(kota.id)).map((k) => k.nama)).toEqual(["Kualanamu", "Medan", "Sidikalang", "Dolok Sanggul"]);
    expect(await db.$count(titikNaik)).toBe(4);
    expect((await db.select({ nama: rute.nama }).from(rute).orderBy(rute.id)).map((r) => r.nama)).toEqual(["Kualanamu – Dolok Sanggul", "Dolok Sanggul – Kualanamu"]);

    const urutan = await db.execute<{ rute: string; kota: string; tempuh: number; singgah: number }>(sql`
      SELECT r.nama AS rute, k.nama AS kota, rk.menit_tempuh AS tempuh, rk.menit_singgah AS singgah
      FROM rute_kota rk JOIN rute r ON r.id = rk.rute_id JOIN kota k ON k.id = rk.kota_id
      ORDER BY r.id, rk.urutan
    `);
    // Kualanamu-Medan 1 jam, Medan-Sidikalang 5 jam, Sidikalang-Dolok Sanggul 2 jam; singgah 30 menit di Medan, 15 di Sidikalang.
    expect(urutan.map((u) => `${u.kota}:${u.tempuh}:${u.singgah}`)).toEqual([
      "Kualanamu:0:0",
      "Medan:60:30",
      "Sidikalang:300:15",
      "Dolok Sanggul:120:0",
      "Dolok Sanggul:0:0",
      "Sidikalang:120:15",
      "Medan:300:30",
      "Kualanamu:60:0",
    ]);
  });

  it("jadwal contoh arah Kualanamu ke Dolok Sanggul cocok dengan tabel PRD", async () => {
    const besok = hari(1);
    expect(await jamJadwal("Pagi dari Kualanamu", besok)).toEqual(["Kualanamu -/07.00", "Medan 08.00/08.30", "Sidikalang 13.30/13.45", "Dolok Sanggul 15.45/-"]);
    expect(await jamJadwal("Siang dari Kualanamu", besok)).toEqual(["Kualanamu -/12.00", "Medan 13.00/13.30", "Sidikalang 18.30/18.45", "Dolok Sanggul 20.45/-"]);
    // Malam: berangkat Sidikalang 03.15 dan tiba Dolok Sanggul 05.15 hari berikutnya.
    expect(await jamJadwal("Malam dari Kualanamu", besok)).toEqual(["Kualanamu -/20.30", "Medan 21.30/22.00", "Sidikalang 03.00/03.15", "Dolok Sanggul 05.15/-"]);
  });

  it("jadwal contoh arah Dolok Sanggul ke Kualanamu cocok dengan tabel PRD", async () => {
    const besok = hari(1);
    expect(await jamJadwal("Pagi dari Dolok Sanggul", besok)).toEqual(["Dolok Sanggul -/07.00", "Sidikalang 09.00/09.15", "Medan 14.15/14.45", "Kualanamu 15.45/-"]);
    expect(await jamJadwal("Siang dari Dolok Sanggul", besok)).toEqual(["Dolok Sanggul -/12.00", "Sidikalang 14.00/14.15", "Medan 19.15/19.45", "Kualanamu 20.45/-"]);
    expect(await jamJadwal("Malam dari Dolok Sanggul", besok)).toEqual(["Dolok Sanggul -/20.00", "Sidikalang 22.00/22.15", "Medan 03.15/03.45", "Kualanamu 04.45/-"]);
  });

  it("enam jadwal berjalan setiap hari; perjalanan tersedia sampai cakrawala", async () => {
    const semua = await daftarJadwal(admin);
    expect(semua.total).toBe(6);
    expect(semua.baris.every((j) => j.hariOperasi.length === 7 && j.aktif && j.berlakuSampai === null)).toBe(true);
    expect(semua.baris.every((j) => j.tanpaTarif === 0)).toBe(true);

    const perHari = await db.execute<{ tanggal: string; n: number }>(sql`
      SELECT tanggal::text, count(*)::int AS n FROM perjalanan WHERE tanggal BETWEEN ${hari(1)} AND ${hari(HARI_CAKRAWALA)} GROUP BY tanggal ORDER BY tanggal
    `);
    expect(perHari).toHaveLength(HARI_CAKRAWALA);
    expect(perHari.every((h) => h.n === 6)).toBe(true);
    expect(hasil.perjalanan).toBeGreaterThanOrEqual(HARI_CAKRAWALA * 6);
  });

  it("tarif dua arah untuk keenam pasangan kota sesuai tabel PRD, sebagai bilangan bulat rupiah", async () => {
    const baris = await db.execute<{ a: string; b: string; harga: number }>(sql`
      SELECT a.nama AS a, b.nama AS b, t.harga FROM tarif t JOIN kota a ON a.id = t.kota_asal_id JOIN kota b ON b.id = t.kota_tujuan_id
    `);
    const peta = Object.fromEntries(baris.map((t) => [`${t.a}>${t.b}`, t.harga]));

    const harapan: [string, string, number][] = [
      ["Kualanamu", "Medan", 50_000],
      ["Sidikalang", "Dolok Sanggul", 60_000],
      ["Medan", "Sidikalang", 150_000],
      ["Kualanamu", "Sidikalang", 190_000],
      ["Medan", "Dolok Sanggul", 200_000],
      ["Kualanamu", "Dolok Sanggul", 240_000],
    ];
    expect(baris).toHaveLength(12);
    for (const [a, b, harga] of harapan) {
      expect(peta[`${a}>${b}`], `${a} ke ${b}`).toBe(harga);
      expect(peta[`${b}>${a}`], `${b} ke ${a}`).toBe(harga);
    }
    expect((await db.select().from(tarif)).every((t) => Number.isInteger(t.harga))).toBe(true);
  });

  it("enam bus satu kelas, 28 kursi susunan 2-2, dengan kursi 5A", async () => {
    expect(await db.$count(bus)).toBe(6);
    const kelasBus = await db.execute<{ n: number }>(sql`SELECT count(DISTINCT kelas_id)::int AS n FROM bus`);
    expect(kelasBus[0]?.n).toBe(1);

    const daftar = await db.select().from(kursi).orderBy(kursi.baris, kursi.kolom);
    expect(daftar).toHaveLength(28);
    expect(daftar.map((k) => k.nomor)).toContain("5A");
    // Tiap baris: dua kursi, lorong, dua kursi.
    const barisPertama = daftar.filter((k) => k.baris === 0);
    expect(barisPertama.map((k) => `${k.nomor}@${k.kolom}`)).toEqual(["1A@0", "1B@1", "1C@3", "1D@4"]);
  });

  it("enam bus dibagi ke perjalanan tanpa jadwal bertabrakan, dan tiap bus berangkat dari kota tempat ia tiba", async () => {
    // Tidak ada bus yang berada di dua perjalanan pada waktu yang bersinggungan.
    const bentrok = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM perjalanan a JOIN perjalanan b
        ON a.bus_id = b.bus_id AND a.id < b.id AND a.berangkat_pada < b.tiba_pada AND b.berangkat_pada < a.tiba_pada
    `);
    expect(bentrok[0]?.n).toBe(0);

    // Urutan perjalanan tiap bus: kota akhir perjalanan sebelumnya = kota awal perjalanan berikutnya.
    const lompat = await db.execute<{ n: number }>(sql`
      WITH urut AS (
        SELECT p.bus_id, p.berangkat_pada,
          (SELECT kota_id FROM perjalanan_kota WHERE perjalanan_id = p.id ORDER BY urutan LIMIT 1) AS awal,
          (SELECT kota_id FROM perjalanan_kota WHERE perjalanan_id = p.id ORDER BY urutan DESC LIMIT 1) AS akhir
        FROM perjalanan p
      ), berpasangan AS (
        SELECT awal, lag(akhir) OVER (PARTITION BY bus_id ORDER BY berangkat_pada) AS akhir_sebelumnya FROM urut
      )
      SELECT count(*)::int AS n FROM berpasangan WHERE akhir_sebelumnya IS NOT NULL AND akhir_sebelumnya <> awal
    `);
    expect(lompat[0]?.n).toBe(0);

    // Keenam bus terpakai, dan beban tiap bus seimbang (selisih paling banyak satu perjalanan).
    const beban = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM perjalanan WHERE tanggal BETWEEN ${hari(1)} AND ${hari(60)} GROUP BY bus_id`);
    expect(beban).toHaveLength(6);
    expect(Math.max(...beban.map((b) => b.n)) - Math.min(...beban.map((b) => b.n))).toBeLessThanOrEqual(1);
  });

  it("aturan layanan sesuai PRD, termasuk masa jual khusus Kualanamu-Medan 1 hari", async () => {
    const { aturan, masaJualKhusus } = await ambilAturan(admin);

    expect(aturan).toMatchObject({
      menitKunciKursi: 15,
      hariMasaJual: 30,
      menitTutupPenjualanWeb: 60,
      jamRefundAtas: 48,
      jamRefundBawah: 24,
      persenRefundAtas: 90,
      persenRefundTengah: 75,
      persenRefundBawah: 0,
      persenRefundDibatalkanPo: 100,
    });
    expect(masaJualKhusus.map((m) => `${m.namaAsal}>${m.namaTujuan}:${m.hari}`)).toEqual(["Kualanamu>Medan:1", "Medan>Kualanamu:1"]);
    expect(await db.$count(aturanLayanan)).toBe(1);
  });

  it("satu akun per peran dengan kata sandi acak yang berbeda-beda dan tidak tersimpan apa adanya", async () => {
    expect(hasil.akun.map((a) => a.peran).sort()).toEqual(["admin", "keuangan", "kru", "loket", "penumpang"]);
    expect(new Set(hasil.akun.map((a) => a.sandi)).size).toBe(5);

    for (const a of hasil.akun) {
      expect(a.sandi.length).toBeGreaterThanOrEqual(16);
      const [baris] = await db.select().from(pengguna).where(sql`${pengguna.email} = ${a.email}`);
      expect(baris?.peran).toBe(a.peran);
      expect(baris?.kataSandiHash).not.toContain(a.sandi);
      await expect(cocokSandi(a.sandi, baris?.kataSandiHash)).resolves.toBe(true);
    }
    const [loket] = await db.select().from(pengguna).where(sql`${pengguna.peran} = 'loket'`);
    const [medan] = await db.select().from(kota).where(sql`${kota.nama} = 'Medan'`);
    expect(loket?.kotaTugasId).toBe(medan?.id);
  });

  it("seed kedua tidak menggandakan data: basis data yang sudah berisi dikenali", async () => {
    expect(await sudahBerisi(db)).toBe(true);
    await kosongkanSemua(db);
    expect(await sudahBerisi(db)).toBe(false);
    hasil = await isiDataContoh(db);
    expect(await db.$count(kota)).toBe(4);
    expect(await db.$count(jadwal)).toBe(6);
    const [a] = await db.select().from(pengguna).where(sql`${pengguna.peran} = 'admin'`);
    admin = { id: a!.id, nama: a!.nama, email: a!.email, peran: "admin", kotaTugasId: null };
  });
});

describe("Ringkasan dan jalur publik dari data awal", () => {
  it("jalur publik memuat urutan kota dan jam berangkat rute dengan jadwal terbanyak", async () => {
    const jalur = await jalurUtama();

    expect(jalur).toMatchObject({ kota: ["Kualanamu", "Medan", "Sidikalang", "Dolok Sanggul"], jamBerangkat: ["07:00:00", "12:00:00", "20:30:00"] });
  });

  it("ringkasan menghitung data aktif, menampilkan keberangkatan mendatang, dan mengingatkan admin tunggal", async () => {
    const r = await ambilRingkasan(admin);

    expect(r.hitung).toEqual({ kota: 4, rute: 2, jadwal: 6, bus: 6 });
    expect(r.keberangkatan).toHaveLength(8);
    expect(r.keberangkatan.every((p) => p.berangkat > new Date() && p.kursi === 28 && p.terisi === 0)).toBe(true);
    expect(r.keberangkatan.map((p) => p.berangkat.getTime())).toEqual([...r.keberangkatan.map((p) => p.berangkat.getTime())].sort((a, b) => a - b));
    expect(r.perhatian.map((p) => p.pesan).join(" ")).toMatch(/Hanya ada satu admin aktif/);
    expect(await db.$count(logAudit)).toBeGreaterThan(0);
  });

  it("ringkasan mengingatkan bila jadwal aktif kehilangan tarif atau segera berakhir", async () => {
    await db.execute(sql`DELETE FROM tarif WHERE kota_asal_id = (SELECT id FROM kota WHERE nama = 'Medan') AND kota_tujuan_id = (SELECT id FROM kota WHERE nama = 'Sidikalang')`);
    await db.execute(sql`UPDATE jadwal SET berlaku_sampai = ${hari(3)} WHERE nama = 'Pagi dari Kualanamu'`);

    const pesan = (await ambilRingkasan(admin)).perhatian.map((p) => p.pesan);

    // Tiga jadwal searah Kualanamu ke Dolok Sanggul melewati Medan lalu Sidikalang.
    expect(pesan.filter((p) => /1 pasangan kota belum bertarif/.test(p))).toHaveLength(3);
    expect(pesan.some((p) => /Jadwal Pagi dari Kualanamu berakhir/.test(p))).toBe(true);
  });
});
