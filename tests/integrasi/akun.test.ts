/**
 * PRD "Panel admin: Akun staf dan peran" (O-08).
 * Tambah: nama, email, peran, kota tugas. Ubah: peran dan status aktif.
 * Hapus: dinonaktifkan; admin terakhir tidak bisa dihapus.
 */
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { buatKoneksi, db, sebagaiGalatPg } from "@/db/klien";
import { kodePemulihan, logAudit, pengguna } from "@/db/skema";
import { GalatAturan, GalatValidasi } from "@/lib/galat";
import { cocokSandi } from "@/server/auth/sandi";
import type { Aktor } from "@/server/izin";
import { aturUlangDuaLangkah, aturUlangSandi, buatAkun, daftarAkun, hapusAkun, rencanaHapusAkun, ubahAkun } from "@/server/layanan/akun";
import { buatAktor, buatDataDasar, galatDari, kosongkan, type DataDasar } from "./bantuan";

let dasar: DataDasar;
let admin: Aktor;

beforeEach(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  admin = await buatAktor("admin");
});

async function akunDb(id: string) {
  const [baris] = await db.select().from(pengguna).where(eq(pengguna.id, id));
  return baris!;
}

describe("Panel admin: akun staf dan peran", () => {
  it("O-08: menambah akun staf dengan nama, email, peran, dan kota tugas; sandi sementara wajib diganti", async () => {
    const hasil = await buatAkun(admin, { nama: "Rina Sitorus", email: "  Rina@Contoh.COM ", peran: "loket", kotaTugasId: dasar.kotaId.Medan });

    const baris = await akunDb(hasil.id);
    expect(baris).toMatchObject({ nama: "Rina Sitorus", email: "rina@contoh.com", peran: "loket", kotaTugasId: dasar.kotaId.Medan, aktif: true, wajibGantiSandi: true });
    expect(hasil.sandiSementara).toHaveLength(14);
    await expect(cocokSandi(hasil.sandiSementara, baris.kataSandiHash)).resolves.toBe(true);
    expect(baris.kataSandiHash).not.toContain(hasil.sandiSementara);
  });

  it("O-08: email ganda, email salah format, dan loket tanpa kota tugas ditolak di kolomnya", async () => {
    await buatAkun(admin, { nama: "Rina", email: "rina@contoh.com", peran: "kru", kotaTugasId: null });

    const ganda = (await galatDari(() => buatAkun(admin, { nama: "Rina Dua", email: "RINA@contoh.com", peran: "kru", kotaTugasId: null }))) as GalatValidasi;
    const salah = (await galatDari(() => buatAkun(admin, { nama: "X", email: "bukan-email", peran: "kru", kotaTugasId: null }))) as GalatValidasi;
    const tanpaKota = (await galatDari(() => buatAkun(admin, { nama: "X", email: "x@contoh.com", peran: "loket", kotaTugasId: null }))) as GalatValidasi;
    const penumpang = (await galatDari(() => buatAkun(admin, { nama: "X", email: "y@contoh.com", peran: "penumpang", kotaTugasId: null }))) as GalatValidasi;

    expect(ganda.kolom.email?.[0]).toMatch(/sudah dipakai/);
    expect(salah.kolom.email?.[0]).toMatch(/Format email/);
    expect(tanpaKota.kolom.kotaTugasId?.[0]).toMatch(/harus punya kota tugas/);
    expect(penumpang.kolom.peran?.[0]).toMatch(/Pilih peran/);
  });

  it("O-08: mengubah peran dan status mencatat log audit dan langsung mengakhiri sesi akun itu", async () => {
    const kru = await buatAktor("kru");
    const versiAwal = (await akunDb(kru.id)).versiSesi;

    await ubahAkun(admin, { id: kru.id, peran: "keuangan", kotaTugasId: null, aktif: true });

    const baris = await akunDb(kru.id);
    expect(baris.peran).toBe("keuangan");
    expect(baris.versiSesi).toBe(versiAwal + 1);
    const [catatan] = await db.select().from(logAudit).where(eq(logAudit.entitasId, kru.id));
    expect(catatan).toMatchObject({ aksi: "ubah", entitas: "akun", pelakuId: admin.id });
    expect(catatan?.ringkasan).toMatch(/peran dari Kru bus menjadi Keuangan/);
  });

  it("O-08 (tes wajib): admin terakhir tidak bisa dihapus", async () => {
    const rencana = await rencanaHapusAkun(admin, admin.id);
    expect(rencana.cara).toBe("tolak");

    const galat = await galatDari(() => hapusAkun(admin, admin.id));

    expect(galat).toBeInstanceOf(GalatAturan);
    expect((galat as GalatAturan).message).toMatch(/satu-satunya admin aktif/);
    expect(await akunDb(admin.id)).toMatchObject({ aktif: true, peran: "admin" });
  });

  it("O-08 (tes wajib): admin terakhir tidak bisa dinonaktifkan atau diturunkan perannya lewat ubah akun", async () => {
    const nonaktif = await galatDari(() => ubahAkun(admin, { id: admin.id, peran: "admin", kotaTugasId: null, aktif: false }));
    const turun = await galatDari(() => ubahAkun(admin, { id: admin.id, peran: "kru", kotaTugasId: null, aktif: true }));

    expect(nonaktif).toBeInstanceOf(GalatAturan);
    expect(turun).toBeInstanceOf(GalatAturan);
    expect(await akunDb(admin.id)).toMatchObject({ aktif: true, peran: "admin" });
  });

  it("O-08 (tes wajib): basis data sendiri menolak hilangnya admin aktif terakhir", async () => {
    const hapus = sebagaiGalatPg(await galatDari(() => db.delete(pengguna).where(eq(pengguna.id, admin.id))));
    const nonaktif = sebagaiGalatPg(await galatDari(() => db.update(pengguna).set({ aktif: false }).where(eq(pengguna.id, admin.id))));
    const turun = sebagaiGalatPg(await galatDari(() => db.update(pengguna).set({ peran: "kru" }).where(eq(pengguna.id, admin.id))));

    for (const galat of [hapus, nonaktif, turun]) {
      expect(galat?.constraint_name).toBe("pengguna_admin_terakhir");
    }
    expect(await akunDb(admin.id)).toMatchObject({ aktif: true, peran: "admin" });
  });

  it("O-08: bila ada dua admin, salah satunya boleh dinonaktifkan oleh yang lain, tetapi tidak oleh dirinya sendiri", async () => {
    const admin2 = await buatAktor("admin");

    expect(await galatDari(() => hapusAkun(admin, admin.id))).toBeInstanceOf(GalatAturan); // diri sendiri
    const hasil = await hapusAkun(admin, admin2.id);

    expect(hasil.cara).toBe("nonaktifkan");
    expect(await akunDb(admin2.id)).toMatchObject({ aktif: false });
    // Kini admin pertama menjadi yang terakhir lagi.
    expect((await rencanaHapusAkun(admin2, admin.id)).cara).toBe("tolak");
  });

  it("O-08: dua admin yang saling menonaktifkan pada saat bersamaan tidak bisa membuat panel tanpa admin", async () => {
    const admin2 = await buatAktor("admin");
    const a = buatKoneksi(process.env.DATABASE_URL!, { maks: 1 });
    const b = buatKoneksi(process.env.DATABASE_URL!, { maks: 1 });
    try {
      const hasil = await Promise.allSettled([
        a.db.update(pengguna).set({ aktif: false }).where(eq(pengguna.id, admin.id)),
        b.db.update(pengguna).set({ aktif: false }).where(eq(pengguna.id, admin2.id)),
      ]);

      expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(1);
      expect(await db.$count(pengguna, eq(pengguna.aktif, true))).toBe(1);
    } finally {
      await a.sql.end({ timeout: 5 });
      await b.sql.end({ timeout: 5 });
    }
  });

  it("O-08: akun staf tidak pernah dihapus permanen; hapus berarti nonaktif dan tercatat", async () => {
    const kru = await buatAktor("kru");

    await hapusAkun(admin, kru.id);

    expect(await akunDb(kru.id)).toMatchObject({ aktif: false });
    expect((await rencanaHapusAkun(admin, kru.id)).cara).toBe("tolak");
    expect((await daftarAkun(admin, { status: "nonaktif" })).baris.map((b) => b.id)).toEqual([kru.id]);
  });

  it("O-08: atur ulang sandi membuat sandi sementara baru, dan atur ulang dua langkah menghapus rahasianya", async () => {
    const kru = await buatAktor("kru");
    await db.update(pengguna).set({ totpRahasia: "v1.x.y.z", totpAktifPada: new Date(), totpLangkahTerakhir: 123 }).where(eq(pengguna.id, kru.id));
    await db.insert(kodePemulihan).values({ penggunaId: kru.id, kodeHash: "abc" });

    const { sandiSementara } = await aturUlangSandi(admin, kru.id);
    await aturUlangDuaLangkah(admin, kru.id);

    const baris = await akunDb(kru.id);
    await expect(cocokSandi(sandiSementara, baris.kataSandiHash)).resolves.toBe(true);
    expect(baris).toMatchObject({ wajibGantiSandi: true, totpRahasia: null, totpAktifPada: null, totpLangkahTerakhir: null });
    expect(await db.$count(kodePemulihan, eq(kodePemulihan.penggunaId, kru.id))).toBe(0);
    // Akun yang belum punya verifikasi dua langkah: tidak ada yang diatur ulang, sesi tidak diputus, log tidak ditulis.
    const versi = (await akunDb(kru.id)).versiSesi;
    const logSebelum = await db.$count(logAudit);
    expect(await galatDari(() => aturUlangDuaLangkah(admin, kru.id))).toBeInstanceOf(GalatAturan);
    expect((await akunDb(kru.id)).versiSesi).toBe(versi);
    expect(await db.$count(logAudit)).toBe(logSebelum);
    // Log audit tidak pernah memuat kata sandi.
    const catatan = await db.select().from(logAudit).where(eq(logAudit.entitasId, kru.id));
    expect(JSON.stringify(catatan)).not.toContain(sandiSementara);
  });

  it("daftar akun hanya memuat staf, bisa dicari, dan disaring menurut peran", async () => {
    await buatAktor("penumpang");
    await buatAktor("loket", { nama: "Rina Sitorus" });
    await buatAktor("kru", { nama: "Togar" });

    const semua = await daftarAkun(admin);
    const cari = await daftarAkun(admin, { q: "sitor" });
    const kru = await daftarAkun(admin, { peran: "kru" });

    expect(semua.baris.map((b) => b.peran).sort()).toEqual(["admin", "kru", "loket"]);
    expect(cari.baris.map((b) => b.nama)).toEqual(["Rina Sitorus"]);
    expect(kru.baris.map((b) => b.nama)).toEqual(["Togar"]);
    expect(semua.baris.every((b) => !("kataSandiHash" in b) && !("totpRahasia" in b))).toBe(true);
  });
});
