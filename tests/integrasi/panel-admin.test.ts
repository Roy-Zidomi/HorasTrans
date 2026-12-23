/**
 * PRD "Panel admin": batas ubah dan hapus untuk tiap data master (O-01, O-02).
 * Data yang sudah dipakai tidak dihapus permanen, tetapi dinonaktifkan.
 */
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, KODE_PG, sebagaiGalatPg } from "@/db/klien";
import { bus, denahKursi, kelas, kota, kursi, logAudit, rute, tarif, tiket, titikNaik } from "@/db/skema";
import { GalatAturan, GalatValidasi } from "@/lib/galat";
import type { Aktor } from "@/server/izin";
import { aktifkanBus, ambilDenah, daftarBus, hapusBus, hapusDenah, hapusKelas, rencanaHapusBus, simpanBus, simpanDenah, simpanKelas } from "@/server/layanan/armada";
import { aktifkanKota, buatKota, daftarKota, hapusKota, hapusTitikNaik, rencanaHapusKota, rencanaHapusTitikNaik, simpanTitikNaik, ubahKota } from "@/server/layanan/kota";
import { hapusRute, rencanaHapusRute, simpanRute } from "@/server/layanan/rute";
import { buatTarif, daftarTarif, hapusTarif, rencanaHapusTarif, tarifBerlaku, ubahTarif } from "@/server/layanan/tarif";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, isiTiket, kosongkan, type DataDasar } from "./bantuan";

let dasar: DataDasar;
let admin: Aktor;

beforeEach(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  admin = await buatAktor("admin");
});

async function auditTerakhir() {
  const baris = await db.select().from(logAudit).orderBy(logAudit.id);
  return baris.at(-1);
}

describe("Panel admin: kota dan titik naik", () => {
  it("O-02: menambah kota sekaligus titik naik dan titik petanya", async () => {
    const { id } = await buatKota(admin, { nama: "  Tarutung ", titik: { nama: "Loket Tarutung", alamat: "Jl. Sisingamangaraja", titikPeta: "2.0167, 98.9667" } });

    const [k] = await db.select().from(kota).where(eq(kota.id, id));
    const titik = await db.select().from(titikNaik).where(eq(titikNaik.kotaId, id));
    expect(k?.nama).toBe("Tarutung");
    expect(titik).toHaveLength(1);
    expect(titik[0]).toMatchObject({ nama: "Loket Tarutung", lintang: "2.016700", bujur: "98.966700", aktif: true });
  });

  it("O-02: isian salah ditolak dengan pesan di kolomnya", async () => {
    const galat = (await galatDari(() => buatKota(admin, { nama: "", titik: { nama: "Loket", alamat: "", titikPeta: "bukan koordinat" } }))) as GalatValidasi;

    expect(galat).toBeInstanceOf(GalatValidasi);
    expect(galat.kolom.nama?.[0]).toMatch(/wajib diisi/);
    expect(galat.kolom["titik.alamat"]?.[0]).toMatch(/wajib diisi/);
    expect(galat.kolom["titik.titikPeta"]?.[0]).toMatch(/lintang, bujur/);
  });

  it("O-02: nama kota yang sama (beda huruf besar kecil) ditolak di kolom nama", async () => {
    const galat = (await galatDari(() => buatKota(admin, { nama: "MEDAN", titik: { nama: "Loket", alamat: "Jl. X" } }))) as GalatValidasi;

    expect(galat).toBeInstanceOf(GalatValidasi);
    expect(galat.kolom.nama?.[0]).toMatch(/Sudah ada kota bernama/);
  });

  it("O-02 (tes wajib): kota yang dipakai rute hanya bisa dinonaktifkan, tidak dihapus", async () => {
    const rencana = await rencanaHapusKota(admin, dasar.kotaId.Sidikalang);
    expect(rencana.cara).toBe("nonaktifkan");

    const hasil = await hapusKota(admin, dasar.kotaId.Sidikalang);

    expect(hasil.cara).toBe("nonaktifkan");
    const [k] = await db.select().from(kota).where(eq(kota.id, dasar.kotaId.Sidikalang));
    expect(k).toBeDefined();
    expect(k?.aktif).toBe(false);
    expect((await auditTerakhir())?.aksi).toBe("nonaktifkan");
  });

  it("O-02 (tes wajib): basis data sendiri menolak penghapusan permanen kota yang dipakai rute", async () => {
    const galat = sebagaiGalatPg(await galatDari(() => db.delete(kota).where(eq(kota.id, dasar.kotaId.Sidikalang))));

    expect(galat?.code).toBe(KODE_PG.restrikDilanggar);
    expect(await db.$count(kota, eq(kota.id, dasar.kotaId.Sidikalang))).toBe(1);
  });

  it("O-02: kota nonaktif yang masih dipakai rute tidak bisa dihapus lewat percobaan kedua", async () => {
    await hapusKota(admin, dasar.kotaId.Sidikalang);

    const rencana = await rencanaHapusKota(admin, dasar.kotaId.Sidikalang);
    expect(rencana.cara).toBe("tolak");
    expect(await galatDari(() => hapusKota(admin, dasar.kotaId.Sidikalang))).toBeInstanceOf(GalatAturan);
    expect(await db.$count(kota, eq(kota.id, dasar.kotaId.Sidikalang))).toBe(1);
  });

  it("O-02: kota yang belum dipakai apa pun dihapus permanen bersama titik naiknya", async () => {
    const { id } = await buatKota(admin, { nama: "Tarutung", titik: { nama: "Loket Tarutung", alamat: "Jl. X" } });

    const hasil = await hapusKota(admin, id);

    expect(hasil.cara).toBe("hapus");
    expect(await db.$count(kota, eq(kota.id, id))).toBe(0);
    expect(await db.$count(titikNaik, eq(titikNaik.kotaId, id))).toBe(0);
  });

  it("O-02: kota dengan tiket aktif di perjalanan mendatang tidak bisa dinonaktifkan", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: hari(5) });
    await isiTiket(perjalananId, "5A", "Medan", "Sidikalang");

    const rencana = await rencanaHapusKota(admin, dasar.kotaId.Sidikalang);

    expect(rencana.cara).toBe("tolak");
    expect(rencana.penjelasan).toContain("1 tiket aktif");
    expect(await galatDari(() => hapusKota(admin, dasar.kotaId.Sidikalang))).toBeInstanceOf(GalatAturan);
    // Kota yang tidak dinaiki atau dituruni penumpang itu tetap bisa dinonaktifkan.
    expect((await rencanaHapusKota(admin, dasar.kotaId.Kualanamu)).cara).toBe("nonaktifkan");
  });

  it("O-02: kota nonaktif bisa diaktifkan lagi, dan nama kota bebas diubah", async () => {
    await hapusKota(admin, dasar.kotaId.Sidikalang);
    await aktifkanKota(admin, dasar.kotaId.Sidikalang);
    await ubahKota(admin, { id: dasar.kotaId.Sidikalang, nama: "Sidikalang Kota" });

    const [k] = await db.select().from(kota).where(eq(kota.id, dasar.kotaId.Sidikalang));
    expect(k).toMatchObject({ nama: "Sidikalang Kota", aktif: true });
  });

  it("O-02: titik naik terakhir di kota yang ada di rute aktif tidak bisa dihapus atau dinonaktifkan", async () => {
    const [titik] = await db.select().from(titikNaik).where(eq(titikNaik.kotaId, dasar.kotaId.Medan));

    expect(await galatDari(() => hapusTitikNaik(admin, titik!.id))).toBeInstanceOf(GalatAturan);
    expect(await galatDari(() => simpanTitikNaik(admin, { id: titik!.id, kotaId: dasar.kotaId.Medan, nama: titik!.nama, alamat: titik!.alamat, aktif: false }))).toBeInstanceOf(GalatAturan);

    // Setelah ada titik kedua, titik pertama boleh dihapus.
    await simpanTitikNaik(admin, { kotaId: dasar.kotaId.Medan, nama: "Loket Amplas", alamat: "Terminal Amplas" });
    await hapusTitikNaik(admin, titik!.id);
    expect(await db.$count(titikNaik, eq(titikNaik.kotaId, dasar.kotaId.Medan))).toBe(1);
  });

  it("O-02 dan Aturan 12: titik naik yang sudah tercatat di pesanan dinonaktifkan, tidak dihapus permanen", async () => {
    const [titik] = await db.select().from(titikNaik).where(eq(titikNaik.kotaId, dasar.kotaId.Medan));
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: hari(5) });
    await isiTiket(perjalananId, "5A", "Medan", "Sidikalang");

    // Selama masih satu-satunya titik aktif di kota itu, titik tidak bisa dilepas.
    const sendirian = await rencanaHapusTitikNaik(admin, titik!.id);
    expect(sendirian).toMatchObject({ cara: "tolak", judul: expect.stringContaining("belum bisa dinonaktifkan") });

    await simpanTitikNaik(admin, { kotaId: dasar.kotaId.Medan, nama: "Loket Amplas", alamat: "Terminal Amplas" });
    const rencana = await rencanaHapusTitikNaik(admin, titik!.id);
    expect(rencana.cara).toBe("nonaktifkan");
    expect(rencana.penjelasan).toContain("tercatat di 1 pesanan");
    expect(rencana.dampak).toContain("1 pesanan untuk perjalanan mendatang");

    const hasil = await hapusTitikNaik(admin, titik!.id);

    expect(hasil.cara).toBe("nonaktifkan");
    const [sesudah] = await db.select().from(titikNaik).where(eq(titikNaik.id, titik!.id));
    expect(sesudah).toMatchObject({ nama: titik!.nama, aktif: false });
    expect(await auditTerakhir()).toMatchObject({ aksi: "nonaktifkan", entitas: "titik_naik", entitasId: String(titik!.id) });

    // Titik nonaktif yang tercatat di pesanan tidak bisa dihapus sama sekali.
    expect((await rencanaHapusTitikNaik(admin, titik!.id)).cara).toBe("tolak");
    expect(await galatDari(() => hapusTitikNaik(admin, titik!.id))).toBeInstanceOf(GalatAturan);
    expect(await db.$count(titikNaik, eq(titikNaik.id, titik!.id))).toBe(1);
  });

  it("O-02: titik naik yang belum pernah dipakai pesanan tetap dihapus permanen", async () => {
    const { id } = await simpanTitikNaik(admin, { kotaId: dasar.kotaId.Medan, nama: "Loket Amplas", alamat: "Terminal Amplas" });

    expect((await rencanaHapusTitikNaik(admin, id)).cara).toBe("hapus");
    expect((await hapusTitikNaik(admin, id)).cara).toBe("hapus");
    expect(await db.$count(titikNaik, eq(titikNaik.id, id))).toBe(0);
  });

  it("O-02 dan Aturan 2: kunci kursi yang sudah habis tidak dihitung sebagai tiket aktif", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: hari(5) });
    const tiketId = await isiTiket(perjalananId, "5A", "Medan", "Sidikalang", "terkunci");
    expect((await rencanaHapusKota(admin, dasar.kotaId.Sidikalang)).cara).toBe("tolak");

    // Kuncinya habis, tetapi worker belum sempat melepasnya.
    await db.update(tiket).set({ kunciKedaluwarsaPada: sql`now() - interval '1 minute'` }).where(eq(tiket.id, tiketId));

    expect((await rencanaHapusKota(admin, dasar.kotaId.Sidikalang)).cara).toBe("nonaktifkan");
  });

  it("O-02: memindahkan titik naik dicatat di log audit dengan alamat lama dan baru", async () => {
    const [titik] = await db.select().from(titikNaik).where(eq(titikNaik.kotaId, dasar.kotaId.Medan));

    await simpanTitikNaik(admin, { id: titik!.id, kotaId: dasar.kotaId.Medan, nama: titik!.nama, alamat: "Jl. Baru No. 1", titikPeta: "3.5, 98.6", aktif: true });

    const catatan = await auditTerakhir();
    expect(catatan?.ringkasan).toMatch(/Memindahkan titik naik/);
    expect(catatan?.sebelum).toMatchObject({ alamat: "Jl. Contoh Medan" });
    expect(catatan?.sesudah).toMatchObject({ alamat: "Jl. Baru No. 1", lintang: "3.500000" });
  });

  it("daftar kota bisa dicari, disaring menurut status, dan dibagi per halaman", async () => {
    for (let i = 1; i <= 23; i++) {
      await buatKota(admin, { nama: `Kota Uji ${String(i).padStart(2, "0")}`, titik: { nama: "Loket", alamat: "Jl. X" } });
    }
    await hapusKota(admin, dasar.kotaId.Sidikalang);

    const halaman1 = await daftarKota(admin, { q: "kota uji" });
    const halaman2 = await daftarKota(admin, { q: "kota uji", halaman: 2 });
    const nonaktif = await daftarKota(admin, { status: "nonaktif" });
    const persen = await daftarKota(admin, { q: "%" });

    expect(halaman1).toMatchObject({ total: 23, jumlahHalaman: 2 });
    expect(halaman1.baris).toHaveLength(20);
    expect(halaman2.baris).toHaveLength(3);
    expect(nonaktif.baris.map((k) => k.nama)).toEqual(["Sidikalang"]);
    expect(persen.total).toBe(0); // tanda % dari ketikan bukan wildcard
    expect(halaman1.baris[0]).toMatchObject({ jumlahTitik: 1, jumlahRute: 0 });
    expect((await daftarKota(admin, { q: "medan" })).baris[0]).toMatchObject({ jumlahTitik: 1, jumlahRute: 1 });
  });
});

describe("Panel admin: rute", () => {
  it("O-02: menambah rute dengan urutan kota, waktu tempuh, dan lama singgah", async () => {
    const { id } = await simpanRute(admin, {
      nama: "Dolok Sanggul - Medan",
      kota: [
        { kotaId: dasar.kotaId["Dolok Sanggul"], menitTempuh: 999, menitSinggah: 50 },
        { kotaId: dasar.kotaId.Sidikalang, menitTempuh: 120, menitSinggah: 15 },
        { kotaId: dasar.kotaId.Medan, menitTempuh: 300, menitSinggah: 45 },
      ],
    });

    const baris = await db.execute<{ urutan: number; menit_tempuh: number; menit_singgah: number }>(
      /* sql */ `SELECT urutan, menit_tempuh, menit_singgah FROM rute_kota WHERE rute_id = ${id} ORDER BY urutan` as never,
    );
    // Kota pertama tidak punya waktu tempuh; kota pertama dan terakhir tidak punya singgah.
    expect([...baris]).toEqual([
      { urutan: 0, menit_tempuh: 0, menit_singgah: 0 },
      { urutan: 1, menit_tempuh: 120, menit_singgah: 15 },
      { urutan: 2, menit_tempuh: 300, menit_singgah: 0 },
    ]);
  });

  it("O-02: rute dengan kota ganda, satu kota, atau waktu tempuh nol ditolak di kolomnya", async () => {
    const m = dasar.kotaId.Medan;
    const s = dasar.kotaId.Sidikalang;
    const ganda = (await galatDari(() => simpanRute(admin, { nama: "X", kota: [{ kotaId: m, menitTempuh: 0, menitSinggah: 0 }, { kotaId: s, menitTempuh: 60, menitSinggah: 0 }, { kotaId: m, menitTempuh: 60, menitSinggah: 0 }] }))) as GalatValidasi;
    const satu = (await galatDari(() => simpanRute(admin, { nama: "X", kota: [{ kotaId: m, menitTempuh: 0, menitSinggah: 0 }] }))) as GalatValidasi;
    const nol = (await galatDari(() => simpanRute(admin, { nama: "X", kota: [{ kotaId: m, menitTempuh: 0, menitSinggah: 0 }, { kotaId: s, menitTempuh: 0, menitSinggah: 0 }] }))) as GalatValidasi;

    expect(ganda.kolom["kota.2.kotaId"]?.[0]).toMatch(/sudah ada di rute/);
    expect(satu.kolom.kota?.[0]).toMatch(/minimal punya dua kota/);
    expect(nol.kolom["kota.1.menitTempuh"]?.[0]).toMatch(/lebih dari 0 menit/);
  });

  it("O-02: kota nonaktif atau tanpa titik naik aktif tidak bisa ditambahkan ke rute baru", async () => {
    const { id: tanpaTitik } = await buatKota(admin, { nama: "Tarutung", titik: { nama: "Loket", alamat: "Jl. X" } });
    await db.update(titikNaik).set({ aktif: false }).where(eq(titikNaik.kotaId, tanpaTitik));
    const { id: nonaktif } = await buatKota(admin, { nama: "Balige", titik: { nama: "Loket", alamat: "Jl. X" } });
    await db.update(kota).set({ aktif: false }).where(eq(kota.id, nonaktif));

    const galat = (await galatDari(() =>
      simpanRute(admin, { nama: "X", kota: [{ kotaId: tanpaTitik, menitTempuh: 0, menitSinggah: 0 }, { kotaId: nonaktif, menitTempuh: 60, menitSinggah: 0 }] }),
    )) as GalatValidasi;

    expect(galat.kolom["kota.0.kotaId"]?.[0]).toMatch(/belum punya titik naik aktif/);
    expect(galat.kolom["kota.1.kotaId"]?.[0]).toMatch(/sudah nonaktif/);
  });

  it("O-02: rute yang sudah punya perjalanan dinonaktifkan, tidak dihapus; basis data menolak hapus permanen", async () => {
    const { jadwalId } = await buatPerjalanan(dasar, { tanggal: hari(-3) });
    // Jadwal masih aktif: rute belum boleh dinonaktifkan.
    expect((await rencanaHapusRute(admin, dasar.ruteId)).cara).toBe("tolak");

    await db.execute(`UPDATE jadwal SET aktif = false WHERE id = ${jadwalId}` as never);
    const hasil = await hapusRute(admin, dasar.ruteId);

    expect(hasil.cara).toBe("nonaktifkan");
    const [r] = await db.select().from(rute).where(eq(rute.id, dasar.ruteId));
    expect(r?.aktif).toBe(false);
    expect(sebagaiGalatPg(await galatDari(() => db.delete(rute).where(eq(rute.id, dasar.ruteId))))?.code).toBe(KODE_PG.restrikDilanggar);
  });

  it("O-02: rute yang belum punya jadwal atau perjalanan dihapus permanen", async () => {
    const hasil = await hapusRute(admin, dasar.ruteId);

    expect(hasil.cara).toBe("hapus");
    expect(await db.$count(rute)).toBe(0);
  });
});

describe("Panel admin: bus dan denah kursi", () => {
  it("O-01: menambah bus dengan nomor polisi, kelas, dan denah; nomor polisi dirapikan", async () => {
    const { id } = await simpanBus(admin, { nomorPolisi: "bk7002ht", kelasId: dasar.kelasId, denahId: dasar.denahId });

    const [b] = await db.select().from(bus).where(eq(bus.id, id));
    expect(b?.nomorPolisi).toBe("BK 7002 HT");
    const galat = (await galatDari(() => simpanBus(admin, { nomorPolisi: "BK 7002 HT", kelasId: dasar.kelasId, denahId: dasar.denahId }))) as GalatValidasi;
    expect(galat.kolom.nomorPolisi?.[0]).toMatch(/sudah terdaftar/);
    const salah = (await galatDari(() => simpanBus(admin, { nomorPolisi: "7002", kelasId: dasar.kelasId, denahId: dasar.denahId }))) as GalatValidasi;
    expect(salah.kolom.nomorPolisi?.[0]).toMatch(/BK 7001 HT/);
  });

  it("O-01 (tes wajib): bus yang pernah jalan hanya bisa dinonaktifkan, tidak dihapus", async () => {
    const { jadwalId } = await buatPerjalanan(dasar, { tanggal: hari(-3) });
    await db.execute(`UPDATE jadwal SET aktif = false WHERE id = ${jadwalId}` as never);

    const rencana = await rencanaHapusBus(admin, dasar.busId);
    expect(rencana.cara).toBe("nonaktifkan");
    expect(rencana.penjelasan).toContain("sudah pernah jalan");

    const hasil = await hapusBus(admin, dasar.busId);

    expect(hasil.cara).toBe("nonaktifkan");
    const [b] = await db.select().from(bus).where(eq(bus.id, dasar.busId));
    expect(b).toBeDefined();
    expect(b?.aktif).toBe(false);
    expect((await auditTerakhir())?.aksi).toBe("nonaktifkan");
  });

  it("O-01 (tes wajib): basis data sendiri menolak penghapusan permanen bus yang pernah jalan", async () => {
    await buatPerjalanan(dasar, { tanggal: hari(-3) });

    const galat = sebagaiGalatPg(await galatDari(() => db.delete(bus).where(eq(bus.id, dasar.busId))));

    expect(galat?.code).toBe(KODE_PG.restrikDilanggar);
    expect(await db.$count(bus, eq(bus.id, dasar.busId))).toBe(1);
  });

  it("O-01: bus nonaktif yang pernah jalan tetap tidak bisa dihapus, tetapi bisa diaktifkan lagi", async () => {
    const { jadwalId } = await buatPerjalanan(dasar, { tanggal: hari(-3) });
    await db.execute(`UPDATE jadwal SET aktif = false WHERE id = ${jadwalId}` as never);
    await hapusBus(admin, dasar.busId);

    expect((await rencanaHapusBus(admin, dasar.busId)).cara).toBe("tolak");
    expect(await galatDari(() => hapusBus(admin, dasar.busId))).toBeInstanceOf(GalatAturan);

    await aktifkanBus(admin, dasar.busId);
    expect((await daftarBus(admin, { status: "aktif" })).baris.map((b) => b.id)).toContain(dasar.busId);
  });

  it("O-01: bus yang masih dipakai jadwal aktif atau perjalanan mendatang belum bisa dinonaktifkan", async () => {
    await buatPerjalanan(dasar, { tanggal: hari(5) });

    const rencana = await rencanaHapusBus(admin, dasar.busId);

    expect(rencana.cara).toBe("tolak");
    expect(rencana.penjelasan).toMatch(/1 jadwal aktif dan 1 perjalanan mendatang/);
  });

  it("O-01: bus yang belum pernah dijadwalkan dihapus permanen", async () => {
    const hasil = await hapusBus(admin, dasar.busId);

    expect(hasil.cara).toBe("hapus");
    expect(await db.$count(bus)).toBe(0);
  });

  it("O-01: satu denah dipakai ulang oleh beberapa bus bertipe sama", async () => {
    await simpanBus(admin, { nomorPolisi: "BK 7002 HT", kelasId: dasar.kelasId, denahId: dasar.denahId });
    await simpanBus(admin, { nomorPolisi: "BK 7003 HT", kelasId: dasar.kelasId, denahId: dasar.denahId });

    const rincian = await ambilDenah(admin, dasar.denahId);

    expect(rincian.bus.map((b) => b.nomorPolisi)).toEqual(["BK 7001 HT", "BK 7002 HT", "BK 7003 HT"]);
    expect(rincian.kursi).toHaveLength(28);
    expect(await db.$count(kursi)).toBe(28); // kursi tidak digandakan per bus
  });

  it("O-01: denah terkunci bila ada tiket aktif; nama tetap bisa diubah", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: hari(5) });
    await isiTiket(perjalananId, "5A", "Medan", "Sidikalang", "terkunci");
    const rincian = await ambilDenah(admin, dasar.denahId);
    const tanpa7D = rincian.kursi.filter((k) => k.nomor !== "7D");

    const galat = (await galatDari(() => simpanDenah(admin, { id: dasar.denahId, nama: "28 kursi 2-2", jumlahBaris: 7, jumlahKolom: 5, kursi: tanpa7D }))) as GalatAturan;

    expect(galat).toBeInstanceOf(GalatAturan);
    expect(galat.message).toMatch(/terkunci.*1 tiket aktif/);
    expect(rincian.tiketAktif).toBe(1);
    expect(await db.$count(kursi)).toBe(28);

    await simpanDenah(admin, { id: dasar.denahId, nama: "Reguler 28", jumlahBaris: 7, jumlahKolom: 5, kursi: rincian.kursi });
    const [d] = await db.select().from(denahKursi).where(eq(denahKursi.id, dasar.denahId));
    expect(d?.nama).toBe("Reguler 28");
  });

  it("O-01: bus dengan tiket aktif tidak bisa ganti denah atau kelas (memakai fitur ganti bus)", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: hari(5) });
    await isiTiket(perjalananId, "5A", "Medan", "Sidikalang");
    const { id: denahLain } = await simpanDenah(admin, { nama: "Mini", jumlahBaris: 1, jumlahKolom: 2, kursi: [{ nomor: "1A", baris: 0, kolom: 0 }] });

    const galat = (await galatDari(() => simpanBus(admin, { id: dasar.busId, nomorPolisi: "BK 7001 HT", kelasId: dasar.kelasId, denahId: denahLain }))) as GalatAturan;

    expect(galat).toBeInstanceOf(GalatAturan);
    expect(galat.kolom?.denahId?.[0]).toMatch(/ganti bus/);
    const [b] = await db.select().from(bus).where(eq(bus.id, dasar.busId));
    expect(b?.denahId).toBe(dasar.denahId);
  });

  it("O-01: setelah tiket tidak aktif lagi, susunan denah boleh diubah", async () => {
    const { perjalananId } = await buatPerjalanan(dasar, { tanggal: hari(5) });
    await isiTiket(perjalananId, "5A", "Medan", "Sidikalang", "dibatalkan");
    const rincian = await ambilDenah(admin, dasar.denahId);

    await simpanDenah(admin, { id: dasar.denahId, nama: "27 kursi", jumlahBaris: 7, jumlahKolom: 5, kursi: rincian.kursi.filter((k) => k.nomor !== "7D") });

    expect(await db.$count(kursi)).toBe(27);
  });

  it("O-01: denah menolak nomor kursi ganda, posisi ganda, dan kursi di luar ukuran", async () => {
    const galat = (await galatDari(() =>
      simpanDenah(admin, {
        nama: "Salah",
        jumlahBaris: 2,
        jumlahKolom: 2,
        kursi: [
          { nomor: "1a", baris: 0, kolom: 0 },
          { nomor: "1A", baris: 0, kolom: 1 },
          { nomor: "2A", baris: 5, kolom: 0 },
        ],
      }),
    )) as GalatValidasi;

    expect(galat.kolom["kursi.1.nomor"]?.[0]).toMatch(/dipakai dua kali/);
    expect(galat.kolom.kursi?.join(" ")).toMatch(/di luar ukuran denah/);
  });

  it("O-01: denah dan kelas yang dipakai bus aktif tidak bisa dihapus; yang tidak dipakai dihapus permanen", async () => {
    expect(await galatDari(() => hapusDenah(admin, dasar.denahId))).toBeInstanceOf(GalatAturan);
    expect(await galatDari(() => hapusKelas(admin, dasar.kelasId))).toBeInstanceOf(GalatAturan);

    const { id: kelasBaru } = await simpanKelas(admin, { nama: "Eksekutif" });
    await hapusKelas(admin, kelasBaru);
    expect(await db.$count(kelas, eq(kelas.id, kelasBaru))).toBe(0);
  });
});

describe("Panel admin: tarif", () => {
  beforeEach(async () => {
    await buatTarifDasar(dasar);
  });

  it("O-02: menambah tarif per pasangan kota, kelas, dan tanggal; dua arah sekaligus", async () => {
    await db.delete(tarif);

    const hasil = await buatTarif(admin, { kotaAsalId: dasar.kotaId.Medan, kotaTujuanId: dasar.kotaId.Sidikalang, kelasId: dasar.kelasId, harga: 150_000, berlakuDari: hari(0), berlakuSampai: null, duaArah: true });

    expect(hasil.jumlah).toBe(2);
    const baris = (await daftarTarif(admin)).baris;
    expect(baris.map((t) => `${t.namaAsal}>${t.namaTujuan}:${t.harga}`).sort()).toEqual(["Medan>Sidikalang:150000", "Sidikalang>Medan:150000"]);
  });

  it("Aturan 7: tarif harus bilangan bulat rupiah; pecahan dan nol ditolak", async () => {
    const isi = { kotaAsalId: dasar.kotaId.Medan, kotaTujuanId: dasar.kotaId.Sidikalang, kelasId: dasar.kelasId, berlakuDari: hari(60), berlakuSampai: null };
    const pecahan = (await galatDari(() => buatTarif(admin, { ...isi, harga: 150_000.5 }))) as GalatValidasi;
    const nol = (await galatDari(() => buatTarif(admin, { ...isi, harga: 0 }))) as GalatValidasi;
    const teks = (await galatDari(() => buatTarif(admin, { ...isi, harga: "150000" }))) as GalatValidasi;

    expect(pecahan.kolom.harga?.[0]).toMatch(/bilangan bulat/);
    expect(nol.kolom.harga?.[0]).toMatch(/minimal/);
    expect(teks.kolom.harga?.[0]).toMatch(/harus berupa angka/);
  });

  it("O-02: tanggal akhir sebelum tanggal mulai, dan asal sama dengan tujuan, ditolak di kolomnya", async () => {
    const galat = (await galatDari(() =>
      buatTarif(admin, { kotaAsalId: dasar.kotaId.Medan, kotaTujuanId: dasar.kotaId.Medan, kelasId: dasar.kelasId, harga: 50_000, berlakuDari: hari(10), berlakuSampai: hari(5) }),
    )) as GalatValidasi;

    expect(galat.kolom.kotaTujuanId?.[0]).toMatch(/berbeda dari kota asal/);
    expect(galat.kolom.berlakuSampai?.[0]).toMatch(/tidak boleh lebih awal/);
  });

  it("O-02: tarif khusus bertanggal menimpa tarif dasar hanya pada masanya", async () => {
    const pasangan = { kotaAsalId: dasar.kotaId.Medan, kotaTujuanId: dasar.kotaId.Sidikalang, kelasId: dasar.kelasId };
    await buatTarif(admin, { ...pasangan, harga: 180_000, berlakuDari: hari(10), berlakuSampai: hari(20) });

    expect((await tarifBerlaku(db, { ...pasangan, tanggal: hari(9) }))?.harga).toBe(150_000);
    expect((await tarifBerlaku(db, { ...pasangan, tanggal: hari(10) }))?.harga).toBe(180_000);
    expect((await tarifBerlaku(db, { ...pasangan, tanggal: hari(20) }))?.harga).toBe(180_000);
    expect((await tarifBerlaku(db, { ...pasangan, tanggal: hari(21) }))?.harga).toBe(150_000);
    expect(await tarifBerlaku(db, { ...pasangan, tanggal: hari(-31) })).toBeNull();
  });

  it("O-02: menghapus tarif ditolak bila jadwal aktif jadi tidak bertarif", async () => {
    await buatPerjalanan(dasar, { tanggal: hari(5), namaJadwal: "Pagi" });
    const [t] = (await daftarTarif(admin, { asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang })).baris;

    const rencana = await rencanaHapusTarif(admin, t!.id);

    expect(rencana.cara).toBe("tolak");
    expect(rencana.penjelasan).toContain("Pagi");
    expect(await galatDari(() => hapusTarif(admin, t!.id))).toBeInstanceOf(GalatAturan);
    expect(await db.$count(tarif, eq(tarif.id, t!.id))).toBe(1);
  });

  it("O-02: tarif boleh dihapus bila ada tarif lain yang menutup masa jadwal, atau arahnya tidak dilayani", async () => {
    await buatPerjalanan(dasar, { tanggal: hari(5) });
    const pasangan = { kotaAsalId: dasar.kotaId.Medan, kotaTujuanId: dasar.kotaId.Sidikalang, kelasId: dasar.kelasId };
    const [dasarnya] = (await daftarTarif(admin, { asalId: pasangan.kotaAsalId, tujuanId: pasangan.kotaTujuanId })).baris;
    await buatTarif(admin, { ...pasangan, harga: 160_000, berlakuDari: hari(0), berlakuSampai: null });

    await hapusTarif(admin, dasarnya!.id);
    expect((await tarifBerlaku(db, { ...pasangan, tanggal: hari(5) }))?.harga).toBe(160_000);

    // Arah sebaliknya (Sidikalang ke Medan) tidak ada di rute jadwal mana pun: bebas dihapus.
    const [balik] = (await daftarTarif(admin, { asalId: dasar.kotaId.Sidikalang, tujuanId: dasar.kotaId.Medan })).baris;
    expect((await rencanaHapusTarif(admin, balik!.id)).cara).toBe("hapus");
  });

  it("O-02: memendekkan masa berlaku ditolak bila jadwal aktif jadi tidak bertarif", async () => {
    await buatPerjalanan(dasar, { tanggal: hari(5) });
    const [t] = (await daftarTarif(admin, { asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang })).baris;

    const galat = (await galatDari(() => ubahTarif(admin, { id: t!.id, harga: t!.harga, berlakuDari: t!.berlakuDari, berlakuSampai: hari(2) }))) as GalatAturan;

    expect(galat).toBeInstanceOf(GalatAturan);
    expect(galat.kolom?.berlakuSampai?.[0]).toMatch(/tanpa tarif/);
  });

  it("Aturan 6: mengubah harga tarif dicatat di log audit dengan harga lama dan baru", async () => {
    const [t] = (await daftarTarif(admin, { asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang })).baris;

    await ubahTarif(admin, { id: t!.id, harga: 165_000, berlakuDari: t!.berlakuDari, berlakuSampai: null });

    const catatan = await auditTerakhir();
    expect(catatan).toMatchObject({ aksi: "ubah", entitas: "tarif", pelakuId: admin.id });
    expect(catatan?.ringkasan).toContain("Rp150.000 menjadi Rp165.000");
    expect(catatan?.sebelum).toMatchObject({ harga: 150_000 });
    expect(catatan?.sesudah).toMatchObject({ harga: 165_000 });
  });
});
