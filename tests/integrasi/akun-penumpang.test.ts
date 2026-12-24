/**
 * Akun penumpang (P-04): daftar dan masuk dengan email + kata sandi, atau Google.
 * Akun staf tidak boleh masuk lewat jalur ini, karena jalur staf mewajibkan verifikasi dua langkah.
 */
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { akunOauth, pengguna } from "@/db/skema";
import { GalatAturan, GalatValidasi } from "@/lib/galat";
import { akunDariGoogle, buatBuktiMasuk, daftarPenumpang, masukGoogle, masukPenumpang, tukarBuktiMasuk } from "@/server/auth/penumpang";
import { hashSandi } from "@/server/auth/sandi";
import { galatDari, kosongkan } from "./bantuan";

const IP = { ip: "10.0.0.7" };
const SANDI = "naik-bus-pagi-7";
const DATA = { nama: "Rina Sitanggang", email: "Rina@Contoh.com", telepon: "0812 3456 7890", sandi: SANDI };
const PESAN_SALAH = "Email atau kata sandi salah.";

const akunDari = async (email: string) => (await db.select().from(pengguna).where(eq(pengguna.email, email)))[0];

beforeEach(async () => {
  await kosongkan();
});

describe("P-04 daftar akun penumpang", () => {
  it("P-04 pendaftaran membuat akun penumpang dan langsung bisa masuk", async () => {
    const { bukti } = await daftarPenumpang(DATA, IP);
    const akun = (await akunDari("rina@contoh.com"))!;
    expect(akun).toMatchObject({ nama: "Rina Sitanggang", email: "rina@contoh.com", telepon: "+6281234567890", peran: "penumpang", aktif: true, emailTerverifikasiPada: null });
    // Kata sandi disimpan sebagai hash, bukan teks aslinya.
    expect(akun.kataSandiHash).not.toContain(SANDI);
    expect(akun.kataSandiHash!.length).toBeGreaterThan(40);

    expect(await tukarBuktiMasuk(bukti)).toEqual({ id: akun.id, nama: "Rina Sitanggang", email: "rina@contoh.com", peran: "penumpang", versiSesi: akun.versiSesi });
    expect((await akunDari("rina@contoh.com"))!.masukTerakhirPada).not.toBeNull();
  });

  it("P-04 peran tidak bisa dipilih pendaftar: isian tambahan diabaikan", async () => {
    await daftarPenumpang({ ...DATA, peran: "admin", aktif: false, kotaTugasId: 1 }, IP);
    expect(await akunDari("rina@contoh.com")).toMatchObject({ peran: "penumpang", aktif: true, kotaTugasId: null });
  });

  it("P-04 email yang sudah terdaftar ditolak, apa pun besar kecil hurufnya", async () => {
    await daftarPenumpang(DATA, IP);
    const galat = (await galatDari(() => daftarPenumpang({ ...DATA, email: "RINA@contoh.com" }, IP))) as GalatValidasi;
    expect(galat).toBeInstanceOf(GalatValidasi);
    expect(Object.keys(galat.kolom)).toEqual(["email"]);
    expect(await db.$count(pengguna)).toBe(1);
  });

  it("P-04 isian yang tidak sah ditolak per kolom", async () => {
    for (const [ubah, kolom] of [
      [{ nama: "R" }, "nama"],
      [{ nama: "<script>alert(1)</script>" }, "nama"],
      [{ email: "bukan-email" }, "email"],
      [{ telepon: "12345" }, "telepon"],
      [{ telepon: "+15551234567" }, "telepon"],
      [{ sandi: "pendek7" }, "sandi"],
      [{ sandi: "x".repeat(300) }, "sandi"],
    ] as const) {
      const galat = (await galatDari(() => daftarPenumpang({ ...DATA, ...ubah }, IP))) as GalatValidasi;
      expect(galat, JSON.stringify(ubah)).toBeInstanceOf(GalatValidasi);
      expect(Object.keys(galat.kolom), JSON.stringify(ubah)).toEqual([kolom]);
    }
    expect(await db.$count(pengguna)).toBe(0);
  });

  it("P-04 pendaftaran dibatasi 10 kali per jam dari satu jaringan", async () => {
    for (let i = 0; i < 10; i++) await daftarPenumpang({ ...DATA, email: `orang${i}@contoh.com` }, IP);
    const galat = (await galatDari(() => daftarPenumpang({ ...DATA, email: "orang10@contoh.com" }, IP))) as GalatAturan;
    expect(galat).toBeInstanceOf(GalatAturan);
    expect(galat.message).toContain("Terlalu banyak pendaftaran");
    expect(await db.$count(pengguna)).toBe(10);
    // Jaringan lain tidak ikut terhalang.
    await daftarPenumpang({ ...DATA, email: "orang10@contoh.com" }, { ip: "10.0.0.8" });
  });
});

describe("P-04 masuk dengan email dan kata sandi", () => {
  beforeEach(async () => {
    await daftarPenumpang(DATA, IP);
  });

  it("P-04 email dan kata sandi yang benar menghasilkan sesi; email tidak peka huruf besar", async () => {
    const { bukti } = await masukPenumpang({ email: " RINA@contoh.com ", sandi: SANDI }, IP);
    expect(await tukarBuktiMasuk(bukti)).toMatchObject({ email: "rina@contoh.com", peran: "penumpang" });
  });

  it("P-04 sandi salah dan email tidak terdaftar dijawab dengan pesan yang sama", async () => {
    const salah = (await galatDari(() => masukPenumpang({ email: "rina@contoh.com", sandi: "sandi-yang-salah" }, IP))) as GalatAturan;
    const asing = (await galatDari(() => masukPenumpang({ email: "tidak-ada@contoh.com", sandi: SANDI }, IP))) as GalatAturan;
    expect(salah).toBeInstanceOf(GalatAturan);
    expect(salah.message).toBe(PESAN_SALAH);
    expect(asing.message).toBe(PESAN_SALAH);
    expect(asing.kolom).toEqual(salah.kolom);
  });

  it("P-04 akun staf tidak bisa masuk lewat jalur penumpang, walau sandinya benar", async () => {
    await db.insert(pengguna).values({ nama: "Admin Uji", email: "admin@contoh.com", peran: "admin", kataSandiHash: await hashSandi(SANDI) });
    const galat = (await galatDari(() => masukPenumpang({ email: "admin@contoh.com", sandi: SANDI }, IP))) as GalatAturan;
    expect(galat.message).toBe(PESAN_SALAH);
  });

  it("P-04 akun yang dinonaktifkan tidak bisa masuk", async () => {
    await db.update(pengguna).set({ aktif: false }).where(eq(pengguna.email, "rina@contoh.com"));
    const galat = (await galatDari(() => masukPenumpang({ email: "rina@contoh.com", sandi: SANDI }, IP))) as GalatAturan;
    expect(galat).toBeInstanceOf(GalatAturan);
    expect(galat.message).toContain("dinonaktifkan");
  });

  it("P-04 lima kali gagal dari satu alamat mengunci email itu untuk alamat tersebut, juga untuk sandi yang benar; email lain tidak terpengaruh", async () => {
    await daftarPenumpang({ ...DATA, email: "lain@contoh.com" }, IP);
    for (let i = 0; i < 5; i++) await galatDari(() => masukPenumpang({ email: "rina@contoh.com", sandi: "salah-terus" }, IP));
    const galat = (await galatDari(() => masukPenumpang({ email: "rina@contoh.com", sandi: SANDI }, IP))) as GalatAturan;
    expect(galat.message).toContain("Terlalu banyak percobaan gagal");
    await masukPenumpang({ email: "lain@contoh.com", sandi: SANDI }, IP);
  });

  it("P-04 orang luar tidak bisa mengunci akun: lima sandi salah dari alamat lain tidak menghalangi pemiliknya", async () => {
    for (let i = 0; i < 5; i++) await galatDari(() => masukPenumpang({ email: "rina@contoh.com", sandi: "salah-terus" }, { ip: "198.51.100.1" }));
    expect((await masukPenumpang({ email: "rina@contoh.com", sandi: SANDI }, IP)).bukti).toBeTruthy();
  });

  it("P-04 tebakan dari banyak alamat tetap berhenti: 50 kali gagal untuk satu email menutupnya sementara dari alamat mana pun", async () => {
    for (let i = 0; i < 50; i++) await galatDari(() => masukPenumpang({ email: "rina@contoh.com", sandi: "salah-terus" }, { ip: `198.51.100.${i + 1}` }));
    const galat = (await galatDari(() => masukPenumpang({ email: "rina@contoh.com", sandi: SANDI }, { ip: "198.51.100.200" }))) as GalatAturan;
    expect(galat.message).toContain("Terlalu banyak percobaan gagal untuk email ini. Coba lagi");
  });

  it("P-04 masuk yang berhasil menghapus hitungan gagal email itu", async () => {
    for (let i = 0; i < 4; i++) await galatDari(() => masukPenumpang({ email: "rina@contoh.com", sandi: "salah-terus" }, IP));
    await masukPenumpang({ email: "rina@contoh.com", sandi: SANDI }, IP);
    for (let i = 0; i < 4; i++) await galatDari(() => masukPenumpang({ email: "rina@contoh.com", sandi: "salah-terus" }, IP));
    await masukPenumpang({ email: "rina@contoh.com", sandi: SANDI }, IP);
  });

  it("P-04 percobaan masuk dibatasi 20 kali per 15 menit dari satu jaringan", async () => {
    for (let i = 0; i < 20; i++) await galatDari(() => masukPenumpang({ email: `tebak${i}@contoh.com`, sandi: "tebakan" }, IP));
    const galat = (await galatDari(() => masukPenumpang({ email: "rina@contoh.com", sandi: SANDI }, IP))) as GalatAturan;
    expect(galat.message).toContain("Terlalu banyak percobaan masuk");
    await masukPenumpang({ email: "rina@contoh.com", sandi: SANDI }, { ip: "10.0.0.9" });
  });
});

describe("P-04 bukti masuk hanya bisa dibuat server", () => {
  it("P-04 bukti berlaku 60 detik, tidak bisa diubah, dan gugur bila sesi akun diputus", async () => {
    await daftarPenumpang(DATA, IP);
    const akun = (await akunDari("rina@contoh.com"))!;
    const t0 = new Date();
    const bukti = buatBuktiMasuk(akun, t0);

    expect(await tukarBuktiMasuk(bukti, new Date(t0.getTime() + 59_000))).toMatchObject({ id: akun.id });
    expect(await tukarBuktiMasuk(bukti, new Date(t0.getTime() + 60_000))).toBeNull();

    // Id, versi, atau masa berlaku yang diganti membuat tanda tangannya tidak cocok.
    const [id, versi, habis, tanda] = bukti.split(".") as [string, string, string, string];
    const lain = "00000000-0000-4000-8000-000000000000";
    for (const palsu of [`${lain}.${versi}.${habis}.${tanda}`, `${id}.${Number(versi) + 1}.${habis}.${tanda}`, `${id}.${versi}.${Number(habis) + 3600}.${tanda}`, `${id}.${versi}.${habis}.${"A".repeat(tanda.length)}`, `${id}.${versi}.${habis}`, "", "a.b.c.d"]) {
      expect(await tukarBuktiMasuk(palsu, t0), palsu).toBeNull();
    }

    await db.update(pengguna).set({ versiSesi: akun.versiSesi + 1 }).where(eq(pengguna.id, akun.id));
    expect(await tukarBuktiMasuk(bukti, t0)).toBeNull();
  });

  it("P-04 bukti untuk akun staf atau akun nonaktif tidak bisa ditukar menjadi sesi", async () => {
    const [staf] = await db.insert(pengguna).values({ nama: "Admin Uji", email: "admin@contoh.com", peran: "admin" }).returning();
    expect(await tukarBuktiMasuk(buatBuktiMasuk(staf!))).toBeNull();

    await daftarPenumpang(DATA, IP);
    const akun = (await akunDari("rina@contoh.com"))!;
    await db.update(pengguna).set({ aktif: false }).where(eq(pengguna.id, akun.id));
    expect(await tukarBuktiMasuk(buatBuktiMasuk(akun))).toBeNull();
  });
});

describe("P-04 masuk dengan Google", () => {
  const PROFIL = { sub: "google-sub-1", email: "Rina@Contoh.com", emailTerverifikasi: true, nama: "Rina dari Google" };

  it("P-04 akun Google baru membuat akun penumpang dengan email terverifikasi", async () => {
    const hasil = await masukGoogle(PROFIL);
    expect(hasil).toMatchObject({ ok: true, akun: { email: "rina@contoh.com", nama: "Rina dari Google", peran: "penumpang" } });
    const akun = (await akunDari("rina@contoh.com"))!;
    expect(akun.emailTerverifikasiPada).not.toBeNull();
    expect(akun.kataSandiHash).toBeNull();
    expect(await db.select().from(akunOauth)).toMatchObject([{ penyedia: "google", idPenyedia: "google-sub-1", penggunaId: akun.id }]);
    expect(await akunDariGoogle("google-sub-1")).toMatchObject({ id: akun.id });
    expect(await akunDariGoogle("google-sub-lain")).toBeNull();
  });

  it("P-04 akun Google dikenali dari id-nya, bukan dari email: email berganti tetap akun yang sama", async () => {
    const pertama = await masukGoogle(PROFIL);
    const kedua = await masukGoogle({ ...PROFIL, email: "rina.baru@contoh.com" });
    expect(pertama.ok && kedua.ok && kedua.akun.id === pertama.akun.id).toBe(true);
    expect(await db.$count(pengguna)).toBe(1);
    expect(await db.$count(akunOauth)).toBe(1);
  });

  it("P-04 email yang belum diverifikasi Google ditolak dan tidak membuat akun", async () => {
    expect(await masukGoogle({ ...PROFIL, emailTerverifikasi: false })).toEqual({ ok: false, kode: "email_belum_verifikasi" });
    expect(await db.$count(pengguna)).toBe(0);
  });

  it("P-04 akun bersandi yang emailnya belum terbukti: Google mengambil alih, sandi lama dan sesi lamanya gugur", async () => {
    // Seseorang lebih dulu mendaftar memakai email korban, berharap korban kelak masuk dengan Google.
    const { bukti: buktiPenyusup } = await daftarPenumpang(DATA, IP);
    const sebelum = (await akunDari("rina@contoh.com"))!;

    const hasil = await masukGoogle(PROFIL);
    expect(hasil).toMatchObject({ ok: true, akun: { id: sebelum.id, versiSesi: sebelum.versiSesi + 1 } });
    const sesudah = (await akunDari("rina@contoh.com"))!;
    expect(sesudah.kataSandiHash).toBeNull();
    expect(sesudah.emailTerverifikasiPada).not.toBeNull();
    expect(await tukarBuktiMasuk(buktiPenyusup)).toBeNull();
    expect(((await galatDari(() => masukPenumpang({ email: "rina@contoh.com", sandi: SANDI }, IP))) as GalatAturan).message).toBe(PESAN_SALAH);
  });

  it("P-04 akun staf tidak bisa masuk dengan Google, dan tidak tersambung diam-diam", async () => {
    await db.insert(pengguna).values({ nama: "Admin Uji", email: "rina@contoh.com", peran: "admin" });
    expect(await masukGoogle(PROFIL)).toEqual({ ok: false, kode: "akun_staf" });
    expect(await db.$count(akunOauth)).toBe(0);
  });

  it("P-04 akun yang dinonaktifkan tidak bisa masuk dengan Google", async () => {
    await masukGoogle(PROFIL);
    await db.update(pengguna).set({ aktif: false }).where(eq(pengguna.email, "rina@contoh.com"));
    expect(await masukGoogle(PROFIL)).toEqual({ ok: false, kode: "akun_nonaktif" });
    expect(await akunDariGoogle("google-sub-1")).toBeNull();
  });
});
