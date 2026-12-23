/**
 * O-02: jadwal berulang dibuat sekaligus dan menghasilkan perjalanan harian.
 * PRD "Panel admin: Jadwal": tambah jam, hari operasi, masa berlaku, bus; ubah dan hapus
 * dibatasi bila sudah ada tiket.
 */
import { and, asc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, KODE_PG, sebagaiGalatPg } from "@/db/klien";
import { bus, jadwal, logAudit, perjalanan, perjalananKota } from "@/db/skema";
import { GalatAturan, GalatValidasi } from "@/lib/galat";
import { formatJam, hariIso, lewatHari, rentangTanggal, tambahMenit, wibKeUtc } from "@/lib/waktu";
import type { Aktor } from "@/server/izin";
import { simpanBus } from "@/server/layanan/armada";
import { aktifkanJadwal, daftarJadwal, hapusJadwal, pratinjauJadwal, rencanaHapusJadwal, simpanJadwal } from "@/server/layanan/jadwal";
import { daftarPerjalanan, HARI_CAKRAWALA, hitungWaktuKota, perpanjangSemuaJadwal, sinkronkanJadwal } from "@/server/layanan/perjalanan";
import { simpanRute } from "@/server/layanan/rute";
import { buatAktor, buatDataDasar, buatTarifDasar, galatDari, hari, isiTiket, kosongkan, NAMA_KOTA, type DataDasar } from "./bantuan";

let dasar: DataDasar;
let admin: Aktor;

beforeEach(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  admin = await buatAktor("admin");
});

function isian(ubah: Record<string, unknown> = {}) {
  return {
    nama: "Pagi",
    ruteId: dasar.ruteId,
    jamBerangkat: "07:00",
    hariOperasi: [1, 2, 3, 4, 5, 6, 7],
    berlakuDari: hari(5),
    berlakuSampai: hari(34),
    busIds: [dasar.busId],
    ...ubah,
  };
}

async function perjalananJadwal(jadwalId: number) {
  return db.select().from(perjalanan).where(eq(perjalanan.jadwalId, jadwalId)).orderBy(asc(perjalanan.tanggal));
}

async function busBaru(nomor: string): Promise<number> {
  return (await simpanBus(admin, { nomorPolisi: nomor, kelasId: dasar.kelasId, denahId: dasar.denahId })).id;
}

describe("O-02 jadwal berulang menghasilkan perjalanan harian", () => {
  it("O-02 (gerbang Tahap 1): jadwal sebulan setiap hari membuat satu perjalanan per hari, 30 perjalanan", async () => {
    const hasil = await simpanJadwal(admin, isian());

    const daftar = await perjalananJadwal(hasil.id);
    expect(hasil.sinkron.dibuat).toBe(30);
    expect(daftar.map((p) => p.tanggal)).toEqual([...rentangTanggal(hari(5), hari(34))]);
    expect(new Set(daftar.map((p) => p.busId))).toEqual(new Set([dasar.busId]));
    expect(daftar.every((p) => p.status === "terjadwal")).toBe(true);
  });

  it("O-02: jam di tiap kota mengikuti waktu tempuh dan lama singgah rute (jadwal contoh PRD, Pagi)", async () => {
    const { id } = await simpanJadwal(admin, isian());

    const [pertama] = await perjalananJadwal(id);
    const kota = await db.select().from(perjalananKota).where(eq(perjalananKota.perjalananId, pertama!.id)).orderBy(asc(perjalananKota.urutan));

    expect(formatJam(pertama!.berangkatPada)).toBe("07.00");
    expect(formatJam(pertama!.tibaPada)).toBe("15.45");
    expect(kota.map((k) => [k.tibaPada && formatJam(k.tibaPada), k.berangkatPada && formatJam(k.berangkatPada)])).toEqual([
      [null, "07.00"],
      ["08.00", "08.30"],
      ["13.30", "13.45"],
      ["15.45", null],
    ]);
    // Waktu disimpan UTC: 07.00 WIB = 00.00 UTC.
    expect(pertama!.berangkatPada.toISOString()).toBe(`${hari(5)}T00:00:00.000Z`);
  });

  it("O-02: jadwal Malam 20.30 tiba 05.15 esok harinya, sesuai jadwal contoh PRD", () => {
    const perhentian = [
      { kotaId: 1, menitTempuh: 0, menitSinggah: 0 },
      { kotaId: 2, menitTempuh: 60, menitSinggah: 30 },
      { kotaId: 3, menitTempuh: 300, menitSinggah: 15 },
      { kotaId: 4, menitTempuh: 120, menitSinggah: 0 },
    ];
    const waktu = hitungWaktuKota(perhentian, "2026-12-23", "20:30");

    expect(waktu.kota.map((k) => (k.berangkat ?? k.tiba) && formatJam((k.berangkat ?? k.tiba)!))).toEqual(["20.30", "22.00", "03.15", "05.15"]);
    expect(formatJam(waktu.kota[2]!.tiba!)).toBe("03.00");
    expect(lewatHari(waktu.berangkat, waktu.tiba)).toBe(1);
    expect(waktu.tiba).toEqual(tambahMenit(wibKeUtc("2026-12-23", "20:30"), 525));
  });

  it("O-02: hari operasi dipatuhi; jadwal Senin sampai Jumat tidak membuat perjalanan akhir pekan", async () => {
    const { id } = await simpanJadwal(admin, isian({ hariOperasi: [5, 1, 2, 3, 4, 5] }));

    const daftar = await perjalananJadwal(id);
    const harapan = [...rentangTanggal(hari(5), hari(34))].filter((t) => hariIso(t) <= 5);
    expect(daftar.map((p) => p.tanggal)).toEqual(harapan);
    const [j] = await db.select().from(jadwal).where(eq(jadwal.id, id));
    expect(j?.hariOperasi).toEqual([1, 2, 3, 4, 5]);
  });

  it("O-02: menyimpan ulang jadwal yang sama tidak menggandakan perjalanan", async () => {
    const { id } = await simpanJadwal(admin, isian());

    const kedua = await simpanJadwal(admin, { ...isian(), id });

    expect(kedua.sinkron).toMatchObject({ dibuat: 0, diubah: 0, dihapus: 0 });
    expect(await db.$count(perjalanan, eq(perjalanan.jadwalId, id))).toBe(30);
  });

  it("O-02: jadwal tanpa batas akhir disiapkan sampai cakrawala, lalu worker memperpanjangnya tiap hari", async () => {
    const { id } = await simpanJadwal(admin, isian({ berlakuDari: hari(1), berlakuSampai: null }));
    const awal = await perjalananJadwal(id);
    expect(awal).toHaveLength(HARI_CAKRAWALA);
    expect(awal.at(-1)!.tanggal).toBe(hari(HARI_CAKRAWALA));

    // Tiga hari kemudian worker berjalan: tiga tanggal baru muncul di ujung.
    const tigaHariLagi = wibKeUtc(hari(3), "02:00");
    const hasil = await perpanjangSemuaJadwal(tigaHariLagi);

    expect(hasil).toMatchObject({ jadwal: 1, dibuat: 3, gagal: [] });
    const kini = await perjalananJadwal(id);
    expect(kini.at(-1)!.tanggal).toBe(hari(HARI_CAKRAWALA + 3));
    // Perjalanan yang sudah lewat tidak dihapus oleh worker.
    expect(kini[0]!.tanggal).toBe(hari(1));
  });

  it("O-02: bus bergilir tiap hari menurut urutan, dan pasangan jadwal dua arah tidak bertabrakan", async () => {
    const busKedua = await busBaru("BK 7002 HT");
    const balik = await simpanRute(admin, {
      nama: "Dolok Sanggul - Kualanamu",
      kota: [...NAMA_KOTA].reverse().map((nama, i) => ({ kotaId: dasar.kotaId[nama], menitTempuh: [0, 120, 300, 60][i]!, menitSinggah: [0, 15, 30, 0][i]! })),
    });

    const maju = await simpanJadwal(admin, isian({ nama: "Pagi dari Kualanamu", busIds: [dasar.busId, busKedua] }));
    const mundur = await simpanJadwal(admin, isian({ nama: "Pagi dari Dolok Sanggul", ruteId: balik.id, busIds: [busKedua, dasar.busId] }));

    const a = await perjalananJadwal(maju.id);
    const b = await perjalananJadwal(mundur.id);
    expect(a.slice(0, 4).map((p) => p.busId)).toEqual([dasar.busId, busKedua, dasar.busId, busKedua]);
    expect(b.slice(0, 4).map((p) => p.busId)).toEqual([busKedua, dasar.busId, busKedua, dasar.busId]);
    // Bus yang tiba di Dolok Sanggul hari ini berangkat dari sana besok.
    expect(a[0]!.busId).toBe(b[1]!.busId);
  });

  it("O-02: bus yang sama pada jam yang bertabrakan ditolak dengan pesan di isian bus", async () => {
    await simpanJadwal(admin, isian());

    const galat = (await galatDari(() => simpanJadwal(admin, isian({ nama: "Siang", jamBerangkat: "12:00" })))) as GalatAturan;

    expect(galat).toBeInstanceOf(GalatAturan);
    expect(galat.kolom?.busIds?.[0]).toMatch(/BK 7001 HT.*sudah dipakai jadwal Pagi/);
    expect((await daftarJadwal(admin)).total).toBe(1); // jadwal Siang tidak tersimpan sama sekali
    expect(await db.$count(perjalanan)).toBe(30);
  });

  it("O-02: basis data sendiri menolak satu bus di dua perjalanan yang bertabrakan", async () => {
    const { id } = await simpanJadwal(admin, isian());
    const [p] = await perjalananJadwal(id);
    const { id: jadwalLain } = await simpanJadwal(admin, isian({ nama: "Lain", busIds: [await busBaru("BK 7002 HT")], berlakuDari: hari(40), berlakuSampai: hari(40) }));

    const galat = sebagaiGalatPg(
      await galatDari(() =>
        db.insert(perjalanan).values({ jadwalId: jadwalLain, ruteId: dasar.ruteId, busId: dasar.busId, tanggal: p!.tanggal, berangkatPada: tambahMenit(p!.berangkatPada, 120), tibaPada: tambahMenit(p!.tibaPada, 120) }),
      ),
    );

    expect(galat?.code).toBe(KODE_PG.eksklusiDilanggar);
    expect(galat?.constraint_name).toBe("perjalanan_bus_tidak_bentrok");
  });

  it("O-02: isian jadwal yang salah ditolak di kolomnya", async () => {
    const galat = (await galatDari(() =>
      simpanJadwal(admin, isian({ nama: "", jamBerangkat: "25:00", hariOperasi: [], berlakuDari: hari(10), berlakuSampai: hari(5), busIds: [] })),
    )) as GalatValidasi;

    expect(galat.kolom.nama?.[0]).toMatch(/wajib diisi/);
    expect(galat.kolom.jamBerangkat?.[0]).toMatch(/JJ:MM/);
    expect(galat.kolom.hariOperasi?.[0]).toMatch(/minimal satu hari/);
    expect(galat.kolom.berlakuSampai?.[0]).toMatch(/tidak boleh lebih awal/);
    expect(galat.kolom.busIds?.[0]).toMatch(/Pilih bus/);

    const lampau = (await galatDari(() => simpanJadwal(admin, isian({ berlakuDari: hari(-2) })))) as GalatValidasi;
    expect(lampau.kolom.berlakuDari?.[0]).toMatch(/sebelum hari ini/);
    const kepanjangan = (await galatDari(() => simpanJadwal(admin, isian({ berlakuSampai: hari(400) })))) as GalatValidasi;
    expect(kepanjangan.kolom.berlakuSampai?.[0]).toMatch(/paling lama satu tahun/);
  });

  it("O-02: bus atau rute nonaktif tidak bisa dipakai jadwal baru", async () => {
    await db.update(bus).set({ aktif: false }).where(eq(bus.id, dasar.busId));

    const galat = (await galatDari(() => simpanJadwal(admin, isian()))) as GalatValidasi;

    expect(galat.kolom.busIds?.[0]).toMatch(/sudah nonaktif/);
  });

  it("O-02: pratinjau menghitung hal yang sama dengan penyimpanan tanpa menulis apa pun", async () => {
    const pratinjau = await pratinjauJadwal(admin, isian());

    expect(pratinjau).toMatchObject({ jumlahPerjalanan: 30, dibuat: 30, tanggalPertama: hari(5), tanggalTerakhir: hari(34), bergulir: false, bentrok: null, tanpaTarif: [] });
    expect(pratinjau.contoh.map((k) => k.nama)).toEqual([...NAMA_KOTA]);
    expect(await db.$count(jadwal)).toBe(0);
    expect(await db.$count(perjalanan)).toBe(0);

    await simpanJadwal(admin, isian());
    const bentrok = await pratinjauJadwal(admin, isian({ nama: "Siang", jamBerangkat: "12:00" }));
    expect(bentrok.bentrok).toMatch(/BK 7001 HT/);
  });

  it("O-02: pratinjau dan daftar jadwal menandai pasangan kota yang belum bertarif", async () => {
    await db.execute(`DELETE FROM tarif WHERE kota_asal_id = ${dasar.kotaId.Medan} AND kota_tujuan_id = ${dasar.kotaId.Sidikalang}` as never);

    const pratinjau = await pratinjauJadwal(admin, isian());
    await simpanJadwal(admin, isian());

    expect(pratinjau.tanpaTarif.map((p) => `${p.namaAsal}>${p.namaTujuan}`)).toEqual(["Medan>Sidikalang"]);
    expect((await daftarJadwal(admin)).baris[0]).toMatchObject({ tanpaTarif: 1, perjalananMendatang: 30 });
  });
});

describe("Panel admin: ubah dan hapus jadwal", () => {
  it("O-02: mengubah jam menggeser semua perjalanan mendatang yang belum punya tiket", async () => {
    const { id } = await simpanJadwal(admin, isian());

    const hasil = await simpanJadwal(admin, { ...isian({ jamBerangkat: "09:30" }), id });

    expect(hasil.sinkron).toMatchObject({ dibuat: 0, diubah: 30, dihapus: 0, dibiarkan: 0 });
    const daftar = await perjalananJadwal(id);
    expect(new Set(daftar.map((p) => formatJam(p.berangkatPada)))).toEqual(new Set(["09.30"]));
    expect(formatJam(daftar[0]!.tibaPada)).toBe("18.15");
  });

  it("O-02: memendekkan masa berlaku menghapus perjalanan di luar masa; memperpanjang menambahnya", async () => {
    const { id } = await simpanJadwal(admin, isian());

    const pendek = await simpanJadwal(admin, { ...isian({ berlakuSampai: hari(14) }), id });
    expect(pendek.sinkron).toMatchObject({ dihapus: 20, dibuat: 0 });
    expect(await db.$count(perjalanan, eq(perjalanan.jadwalId, id))).toBe(10);

    const panjang = await simpanJadwal(admin, { ...isian({ berlakuSampai: hari(44) }), id });
    expect(panjang.sinkron).toMatchObject({ dibuat: 30, dihapus: 0 });
  });

  it("O-02: perjalanan yang sudah punya tiket aktif tidak diubah, dan jumlahnya dilaporkan", async () => {
    const { id } = await simpanJadwal(admin, isian());
    const daftar = await perjalananJadwal(id);
    await isiTiket(daftar[2]!.id, "5A", "Medan", "Sidikalang");
    await isiTiket(daftar[2]!.id, "5B", "Medan", "Sidikalang", "terkunci");

    const pratinjau = await pratinjauJadwal(admin, { ...isian({ jamBerangkat: "09:30" }), id });
    const hasil = await simpanJadwal(admin, { ...isian({ jamBerangkat: "09:30" }), id });

    expect(pratinjau).toMatchObject({ diubah: 29, dibiarkan: 1, tiketDibiarkan: 2 });
    expect(hasil.sinkron).toMatchObject({ diubah: 29, dibiarkan: 1, tiketDibiarkan: 2 });
    expect(hasil.pesan).toMatch(/1 perjalanan bertiket tidak diubah/);
    const sesudah = await perjalananJadwal(id);
    expect(formatJam(sesudah[2]!.berangkatPada)).toBe("07.00"); // bertiket: tetap
    expect(formatJam(sesudah[3]!.berangkatPada)).toBe("09.30");
  });

  it("O-02: perubahan rute berlaku untuk perjalanan yang belum punya tiket saja", async () => {
    const { id } = await simpanJadwal(admin, isian());
    const daftar = await perjalananJadwal(id);
    await isiTiket(daftar[0]!.id, "1A", "Kualanamu", "Medan");

    const hasil = await simpanRute(admin, {
      id: dasar.ruteId,
      nama: "Kualanamu - Dolok Sanggul",
      kota: NAMA_KOTA.map((nama, i) => ({ kotaId: dasar.kotaId[nama], menitTempuh: [0, 90, 300, 120][i]!, menitSinggah: [0, 30, 15, 0][i]! })),
    });

    expect(hasil.sinkron).toMatchObject({ diubah: 29, dibiarkan: 1 });
    const sesudah = await perjalananJadwal(id);
    expect(formatJam(sesudah[0]!.tibaPada)).toBe("15.45"); // bertiket: jam lama
    expect(formatJam(sesudah[1]!.tibaPada)).toBe("16.15"); // tanpa tiket: Kualanamu-Medan kini 90 menit
  });

  it("O-02: rute jadwal tidak bisa diganti setelah perjalanan dibuat", async () => {
    const { id } = await simpanJadwal(admin, isian());
    const lain = await simpanRute(admin, { nama: "Medan - Sidikalang", kota: [{ kotaId: dasar.kotaId.Medan, menitTempuh: 0, menitSinggah: 0 }, { kotaId: dasar.kotaId.Sidikalang, menitTempuh: 300, menitSinggah: 0 }] });

    const galat = (await galatDari(() => simpanJadwal(admin, { ...isian({ ruteId: lain.id }), id }))) as GalatValidasi;

    expect(galat.kolom.ruteId?.[0]).toMatch(/tidak bisa diganti/);
  });

  it("O-02: jadwal yang sudah punya tiket tidak bisa dihapus; perjalanannya harus dibatalkan lebih dulu", async () => {
    const { id } = await simpanJadwal(admin, isian());
    const daftar = await perjalananJadwal(id);
    await isiTiket(daftar[4]!.id, "5A", "Medan", "Sidikalang");

    const rencana = await rencanaHapusJadwal(admin, id);

    expect(rencana.cara).toBe("tolak");
    expect(rencana.penjelasan).toMatch(/1 tiket aktif di 1 perjalanan/);
    expect(await galatDari(() => hapusJadwal(admin, id))).toBeInstanceOf(GalatAturan);
    expect(await db.$count(perjalanan, eq(perjalanan.jadwalId, id))).toBe(30);
  });

  it("O-02: jadwal tanpa tiket dan tanpa riwayat dihapus permanen bersama perjalanan mendatangnya", async () => {
    const { id } = await simpanJadwal(admin, isian());

    const hasil = await hapusJadwal(admin, id);

    expect(hasil.cara).toBe("hapus");
    expect(await db.$count(jadwal)).toBe(0);
    expect(await db.$count(perjalanan)).toBe(0);
  });

  it("O-02: jadwal yang punya riwayat dinonaktifkan; perjalanan yang pernah bertiket dibatalkan, bukan dihapus", async () => {
    const { id } = await simpanJadwal(admin, isian());
    const daftar = await perjalananJadwal(id);
    await isiTiket(daftar[1]!.id, "5A", "Medan", "Sidikalang", "kedaluwarsa");

    const hasil = await hapusJadwal(admin, id);

    expect(hasil.cara).toBe("nonaktifkan");
    const sisa = await perjalananJadwal(id);
    expect(sisa).toHaveLength(1);
    expect(sisa[0]).toMatchObject({ id: daftar[1]!.id, status: "dibatalkan" });
    const [j] = await db.select().from(jadwal).where(eq(jadwal.id, id));
    expect(j?.aktif).toBe(false);

    // Jadwal nonaktif bisa diaktifkan lagi; perjalanan yang dibatalkan tidak dihidupkan.
    await aktifkanJadwal(admin, id);
    expect(await db.$count(perjalanan, and(eq(perjalanan.jadwalId, id), eq(perjalanan.status, "terjadwal")))).toBe(29);
  });

  it("O-08: menambah dan mengubah jadwal mencatat pelaku, waktu, dan jumlah perjalanan di log audit", async () => {
    const { id } = await simpanJadwal(admin, isian());
    await simpanJadwal(admin, { ...isian({ jamBerangkat: "09:30" }), id });

    const catatan = await db.select().from(logAudit).where(eq(logAudit.entitas, "jadwal")).orderBy(asc(logAudit.id));
    expect(catatan.map((c) => c.aksi)).toEqual(["tambah", "ubah"]);
    expect(catatan[0]).toMatchObject({ pelakuId: admin.id, pelakuNama: admin.nama, pelakuPeran: "admin", entitasId: String(id) });
    expect(catatan[0]!.ringkasan).toMatch(/30 perjalanan dibuat/);
    expect(catatan[1]!.sebelum).toMatchObject({ jamBerangkat: "07:00" });
    expect(catatan[1]!.sesudah).toMatchObject({ jamBerangkat: "09:30" });
    expect(Date.now() - catatan[1]!.waktu.getTime()).toBeLessThan(60_000);
  });

  it("daftar perjalanan bisa disaring menurut tanggal, bus, dan status, dan dibagi per halaman", async () => {
    const { id } = await simpanJadwal(admin, isian());
    await sinkronkanJadwalUlang(id);

    const semua = await daftarPerjalanan(admin, { dari: hari(5), sampai: hari(34) });
    const seminggu = await daftarPerjalanan(admin, { dari: hari(5), sampai: hari(11), busId: dasar.busId, status: "terjadwal" });
    const halaman2 = await daftarPerjalanan(admin, { jadwalId: id, halaman: 2 });

    expect(semua).toMatchObject({ total: 30, jumlahHalaman: 2 });
    expect(seminggu.total).toBe(7);
    expect(halaman2.baris).toHaveLength(10);
    expect(semua.baris[0]).toMatchObject({ namaJadwal: "Pagi", nomorPolisi: "BK 7001 HT", kursi: 28, terisi: 0 });
    expect(semua.baris[0]!.kota.map((k) => k.nama)).toEqual([...NAMA_KOTA]);
    // Pencarian teks: nama jadwal, nama rute, atau nomor polisi tanpa spasi.
    expect((await daftarPerjalanan(admin, { q: "pagi" })).total).toBe(30);
    expect((await daftarPerjalanan(admin, { q: "bk7001" })).total).toBe(30);
    expect((await daftarPerjalanan(admin, { q: "dolok" })).total).toBe(30);
    expect((await daftarPerjalanan(admin, { q: "tidak ada" })).total).toBe(0);
  });
});

/** Sinkron kedua kali di dalam transaksi tidak boleh mengubah apa pun. */
async function sinkronkanJadwalUlang(id: number) {
  const hasil = await db.transaction((tx) => sinkronkanJadwal(tx, id));
  expect(hasil).toMatchObject({ dibuat: 0, diubah: 0, dihapus: 0, dibatalkan: 0 });
}
