/**
 * O-08: setiap tambah, ubah, dan hapus oleh staf tercatat di log audit (Aturan 12),
 * dan aturan layanan bisa diubah admin tanpa rilis kode (PRD "Aturan bisnis").
 */
import { asc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, sebagaiGalatPg } from "@/db/klien";
import { aturanLayanan, logAudit, pengguna } from "@/db/skema";
import { GalatValidasi } from "@/lib/galat";
import type { Aktor } from "@/server/izin";
import { simpanBus, simpanDenah, simpanKelas } from "@/server/layanan/armada";
import { ambilAturan, ubahAturan } from "@/server/layanan/aturan";
import { ambilAudit, daftarAudit } from "@/server/layanan/audit";
import { buatKota, hapusKota, ubahKota } from "@/server/layanan/kota";
import { buatAktor, buatDataDasar, galatDari, hari, kosongkan, type DataDasar } from "./bantuan";

let dasar: DataDasar;
let admin: Aktor;

beforeEach(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  admin = await buatAktor("admin");
});

const ATURAN_PRD = {
  menitKunciKursi: 15,
  maksPesananBelumBayar: 2,
  hariMasaJual: 30,
  menitTutupPenjualanWeb: 60,
  jamRefundAtas: 48,
  jamRefundBawah: 24,
  persenRefundAtas: 90,
  persenRefundTengah: 75,
  persenRefundBawah: 0,
  persenRefundDibatalkanPo: 100,
};

describe("O-08 log audit", () => {
  it("setiap tambah, ubah, dan hapus mencatat pelaku, peran, waktu, dan isi sebelum serta sesudah", async () => {
    const { id } = await buatKota(admin, { nama: "Tarutung", titik: { nama: "Loket Tarutung", alamat: "Jl. X" } });
    await ubahKota(admin, { id, nama: "Tarutung Kota" });
    await hapusKota(admin, id);

    const catatan = await db.select().from(logAudit).where(eq(logAudit.entitas, "kota")).orderBy(asc(logAudit.id));

    expect(catatan.map((c) => c.aksi)).toEqual(["tambah", "ubah", "hapus"]);
    for (const c of catatan) {
      expect(c).toMatchObject({ pelakuId: admin.id, pelakuNama: admin.nama, pelakuPeran: "admin", entitasId: String(id), alamatIp: "127.0.0.1" });
      expect(Date.now() - c.waktu.getTime()).toBeLessThan(60_000);
    }
    expect(catatan[1]).toMatchObject({ sebelum: { nama: "Tarutung" }, sesudah: { nama: "Tarutung Kota" } });
    expect(catatan[1]!.ringkasan).toBe("Mengubah nama kota Tarutung menjadi Tarutung Kota.");
  });

  it("perubahan yang gagal tidak meninggalkan catatan, dan catatan tidak tersimpan tanpa perubahannya", async () => {
    const sebelum = await db.$count(logAudit);

    await galatDari(() => buatKota(admin, { nama: "Medan", titik: { nama: "Loket", alamat: "Jl. X" } })); // nama kembar
    await galatDari(() => simpanBus(admin, { nomorPolisi: "BK 7001 HT", kelasId: dasar.kelasId, denahId: dasar.denahId })); // nomor kembar

    expect(await db.$count(logAudit)).toBe(sebelum);
  });

  it("menyimpan tanpa perubahan tidak menambah catatan", async () => {
    await ubahKota(admin, { id: dasar.kotaId.Medan, nama: "Medan" });

    expect(await db.$count(logAudit)).toBe(0);
  });

  it("log audit tidak bisa diubah atau dihapus, bahkan langsung di basis data", async () => {
    await simpanKelas(admin, { nama: "Eksekutif" });
    const [catatan] = await db.select().from(logAudit);

    const ubah = sebagaiGalatPg(await galatDari(() => db.update(logAudit).set({ ringkasan: "dipalsukan" }).where(eq(logAudit.id, catatan!.id))));
    const hapus = sebagaiGalatPg(await galatDari(() => db.delete(logAudit).where(eq(logAudit.id, catatan!.id))));

    expect(ubah?.constraint_name).toBe("log_audit_hanya_tambah");
    expect(hapus?.constraint_name).toBe("log_audit_hanya_tambah");
    const [kini] = await db.select().from(logAudit);
    expect(kini?.ringkasan).toBe(catatan!.ringkasan);
  });

  it("catatan tetap terbaca dengan nama pelaku meski akunnya kelak dihapus", async () => {
    const admin2 = await buatAktor("admin", { nama: "Admin Sementara" });
    await simpanKelas(admin2, { nama: "Eksekutif" });

    await db.delete(pengguna).where(eq(pengguna.id, admin2.id));

    const [catatan] = await db.select().from(logAudit);
    expect(catatan).toMatchObject({ pelakuId: null, pelakuNama: "Admin Sementara", pelakuPeran: "admin" });
  });

  it("daftar log audit bisa dicari, disaring menurut data, aksi, dan tanggal, dan dibagi per halaman", async () => {
    for (let i = 1; i <= 22; i++) await simpanKelas(admin, { nama: `Kelas ${i}` });
    await simpanDenah(admin, { nama: "Mini", jumlahBaris: 1, jumlahKolom: 1, kursi: [{ nomor: "1A", baris: 0, kolom: 0 }] });
    await ubahKota(admin, { id: dasar.kotaId.Medan, nama: "Kota Medan" });

    const semua = await daftarAudit(admin);
    const kelas = await daftarAudit(admin, { entitas: "kelas", halaman: 2 });
    const ubah = await daftarAudit(admin, { aksi: "ubah" });
    const cari = await daftarAudit(admin, { q: "kelas 7" });
    const kemarin = await daftarAudit(admin, { sampai: hari(-1) });
    const hariIni = await daftarAudit(admin, { dari: hari(0), sampai: hari(0) });

    expect(semua.total).toBe(24);
    expect(semua.baris[0]!.ringkasan).toMatch(/Kota Medan/); // terbaru di atas
    expect(kelas).toMatchObject({ total: 22, jumlahHalaman: 2 });
    expect(kelas.baris).toHaveLength(2);
    expect(ubah.baris.map((c) => c.entitas)).toEqual(["kota"]);
    expect(cari.baris.map((c) => c.ringkasan)).toEqual(["Menambah kelas bus Kelas 7."]);
    expect(kemarin.total).toBe(0);
    expect(hariIni.total).toBe(24);
    expect((await ambilAudit(admin, semua.baris[0]!.id)).sesudah).toMatchObject({ nama: "Kota Medan" });
  });
});

describe("Panel admin: aturan layanan", () => {
  it("nilai awal sesuai PRD: kunci 15 menit, masa jual 30 hari, tutup 60 menit, refund 90/75/0/100", async () => {
    const { aturan } = await ambilAturan(admin);

    expect(aturan).toMatchObject(ATURAN_PRD);
  });

  it("admin mengubah angka dan pengecualian masa jual tanpa rilis kode, dan perubahannya tercatat", async () => {
    await ubahAturan(admin, {
      ...ATURAN_PRD,
      menitKunciKursi: 10,
      persenRefundTengah: 50,
      masaJualKhusus: [
        { kotaAsalId: dasar.kotaId.Kualanamu, kotaTujuanId: dasar.kotaId.Medan, hari: 1 },
        { kotaAsalId: dasar.kotaId.Medan, kotaTujuanId: dasar.kotaId.Kualanamu, hari: 1 },
      ],
    });

    const { aturan, masaJualKhusus } = await ambilAturan(admin);
    expect(aturan).toMatchObject({ menitKunciKursi: 10, persenRefundTengah: 50, diubahOleh: admin.id });
    expect(masaJualKhusus.map((m) => `${m.namaAsal}>${m.namaTujuan}:${m.hari}`)).toEqual(["Kualanamu>Medan:1", "Medan>Kualanamu:1"]);
    const [catatan] = await db.select().from(logAudit).where(eq(logAudit.entitas, "aturan_layanan"));
    expect(catatan?.sebelum).toMatchObject({ menitKunciKursi: 15, persenRefundTengah: 75, masaJualKhusus: [] });
    expect(catatan?.sesudah).toMatchObject({ menitKunciKursi: 10, persenRefundTengah: 50 });
  });

  it("admin mengubah batas pesanan belum dibayar per pemesan (1 sampai 20), dan perubahannya tercatat", async () => {
    await ubahAturan(admin, { ...ATURAN_PRD, maksPesananBelumBayar: 3 });

    expect((await ambilAturan(admin)).aturan.maksPesananBelumBayar).toBe(3);
    const [catatan] = await db.select().from(logAudit).where(eq(logAudit.entitas, "aturan_layanan"));
    expect(catatan?.sebelum).toMatchObject({ maksPesananBelumBayar: 2 });
    expect(catatan?.sesudah).toMatchObject({ maksPesananBelumBayar: 3 });

    for (const nilai of [0, 21, null]) {
      const galat = (await galatDari(() => ubahAturan(admin, { ...ATURAN_PRD, maksPesananBelumBayar: nilai }))) as GalatValidasi;
      expect(galat.kolom.maksPesananBelumBayar, String(nilai)).toHaveLength(1);
    }
    expect((await ambilAturan(admin)).aturan.maksPesananBelumBayar).toBe(3);
  });

  it("angka di luar batas atau bukan bilangan bulat ditolak di kolomnya", async () => {
    const galat = (await galatDari(() =>
      ubahAturan(admin, { ...ATURAN_PRD, menitKunciKursi: 0, hariMasaJual: 1.5, persenRefundDibatalkanPo: 140, menitTutupPenjualanWeb: "60" }),
    )) as GalatValidasi;

    expect(galat.kolom.menitKunciKursi?.[0]).toMatch(/minimal 1/);
    expect(galat.kolom.hariMasaJual?.[0]).toMatch(/bilangan bulat/);
    expect(galat.kolom.persenRefundDibatalkanPo?.[0]).toMatch(/maksimal 100/);
    expect(galat.kolom.menitTutupPenjualanWeb?.[0]).toMatch(/harus berupa angka/);
    expect((await ambilAturan(admin)).aturan).toMatchObject(ATURAN_PRD);
  });

  it("aturan yang saling bertentangan ditolak: batas jam terbalik, refund lebih besar untuk pembatalan lebih mepet", async () => {
    // Zod baru memeriksa aturan lintas kolom setelah tiap angka berbentuk benar.
    const galat = (await galatDari(() =>
      ubahAturan(admin, {
        ...ATURAN_PRD,
        jamRefundAtas: 24,
        jamRefundBawah: 24,
        persenRefundAtas: 50,
        persenRefundTengah: 80,
        persenRefundBawah: 90,
        masaJualKhusus: [
          { kotaAsalId: dasar.kotaId.Medan, kotaTujuanId: dasar.kotaId.Medan, hari: 1 },
          { kotaAsalId: dasar.kotaId.Kualanamu, kotaTujuanId: dasar.kotaId.Medan, hari: 1 },
          { kotaAsalId: dasar.kotaId.Kualanamu, kotaTujuanId: dasar.kotaId.Medan, hari: 2 },
        ],
      }),
    )) as GalatValidasi;

    expect(galat.kolom.jamRefundAtas?.[0]).toMatch(/lebih besar dari batas bawah/);
    expect(galat.kolom.persenRefundTengah?.[0]).toMatch(/lebih awal/);
    expect(galat.kolom.persenRefundBawah?.[0]).toMatch(/lebih awal/);
    expect(galat.kolom["masaJualKhusus.0.kotaTujuanId"]?.[0]).toMatch(/berbeda dari kota asal/);
    expect(galat.kolom["masaJualKhusus.2.kotaTujuanId"]?.[0]).toMatch(/sudah ada di daftar/);
    expect((await ambilAturan(admin)).aturan).toMatchObject(ATURAN_PRD);
  });

  it("aturan layanan tidak bisa ditambah atau dihapus: basis data hanya menerima satu baris", async () => {
    const tambah = sebagaiGalatPg(await galatDari(() => db.insert(aturanLayanan).values({ id: 2 })));

    expect(tambah?.constraint_name).toBe("aturan_layanan_satu_baris");
    expect(await db.$count(aturanLayanan)).toBe(1);
  });
});
