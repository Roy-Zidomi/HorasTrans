/**
 * Login staf dan verifikasi dua langkah (PRD "Kebutuhan nonfungsional: Keamanan", O-08).
 * Sesi hanya bisa dibuat dengan menukar tantangan yang sudah lulus langkah kedua.
 */
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { kodePemulihan, logAudit, pengguna, tantanganMasuk } from "@/db/skema";
import { GalatAturan, GalatValidasi } from "@/lib/galat";
import { dekripsi } from "@/server/auth/enkripsi";
import { akhiriSemuaSesi, bacaTantangan, gantiSandiAwal, konfirmasiDaftarTotp, MAKS_PERCOBAAN_KODE, mulaiMasuk, tukarTantangan, verifikasiKode } from "@/server/auth/masuk";
import { cocokSandi, hashSandi } from "@/server/auth/sandi";
import { kodeTotp, kodeTotpPadaLangkah, langkahTotp } from "@/server/auth/totp";
import { galatDari, kosongkan } from "./bantuan";

const IP = { ip: "203.0.113.7" };
const SANDI = "sandi-awal-yang-panjang";

async function buatStaf(ubah: Partial<typeof pengguna.$inferInsert> = {}) {
  const [baris] = await db
    .insert(pengguna)
    .values({ nama: "Rina Sitorus", email: "rina@contoh.com", peran: "admin", kataSandiHash: await hashSandi(SANDI), ...ubah })
    .returning();
  return baris!;
}

/** Melewati pendaftaran TOTP dan mengembalikan rahasianya. */
async function daftarTotp(email = "rina@contoh.com") {
  const { token } = await mulaiMasuk({ email, sandi: SANDI }, IP);
  const keadaan = await bacaTantangan(token, "Horas Trans");
  const rahasia = keadaan!.totp!.rahasia;
  const { kodePemulihan: kode } = await konfirmasiDaftarTotp(token, { kode: kodeTotp(rahasia) }, IP);
  await tukarTantangan(token, IP);
  return { rahasia, kode };
}

beforeEach(async () => {
  await kosongkan();
});

describe("Login staf langkah 1: email dan kata sandi", () => {
  it("kata sandi benar membuat tantangan, belum sesi", async () => {
    await buatStaf();

    const { token, tahap } = await mulaiMasuk({ email: " RINA@contoh.com ", sandi: SANDI }, IP);

    expect(tahap).toBe("daftar_totp");
    // Tantangan yang belum lulus langkah kedua tidak bisa ditukar menjadi sesi.
    expect(await tukarTantangan(token, IP)).toBeNull();
    // Token tidak disimpan apa adanya di basis data.
    const [baris] = await db.select().from(tantanganMasuk);
    expect(baris?.tokenHash).not.toBe(token);
  });

  it("email tidak dikenal dan sandi salah dijawab dengan pesan yang sama", async () => {
    await buatStaf();

    const salahSandi = (await galatDari(() => mulaiMasuk({ email: "rina@contoh.com", sandi: "salah-salah-salah" }, IP))) as GalatAturan;
    const takDikenal = (await galatDari(() => mulaiMasuk({ email: "siapa@contoh.com", sandi: SANDI }, IP))) as GalatAturan;

    expect(salahSandi.message).toBe("Email atau kata sandi salah.");
    expect(takDikenal.message).toBe(salahSandi.message);
    expect(await db.$count(tantanganMasuk)).toBe(0);
  });

  it("akun penumpang dan akun nonaktif tidak bisa masuk ke area staf", async () => {
    await buatStaf({ email: "penumpang@contoh.com", peran: "penumpang" });
    await buatStaf({ email: "lama@contoh.com", aktif: false, peran: "kru" });

    const penumpang = (await galatDari(() => mulaiMasuk({ email: "penumpang@contoh.com", sandi: SANDI }, IP))) as GalatAturan;
    const nonaktif = (await galatDari(() => mulaiMasuk({ email: "lama@contoh.com", sandi: SANDI }, IP))) as GalatAturan;

    expect(penumpang.message).toBe("Email atau kata sandi salah.");
    expect(nonaktif.message).toMatch(/dinonaktifkan/);
  });

  it("lima sandi salah dari satu alamat menutup email itu untuk alamat tersebut, termasuk untuk sandi yang benar", async () => {
    await buatStaf();
    for (let i = 0; i < 5; i++) {
      await galatDari(() => mulaiMasuk({ email: "rina@contoh.com", sandi: "salah-salah-salah" }, { ip: "198.51.100.1" }));
    }

    const galat = (await galatDari(() => mulaiMasuk({ email: "rina@contoh.com", sandi: SANDI }, { ip: "198.51.100.1" }))) as GalatAturan;

    expect(galat.message).toMatch(/Terlalu banyak percobaan gagal untuk email ini/);
    const gagal = await db.select().from(logAudit).where(eq(logAudit.aksi, "masuk_gagal"));
    expect(gagal).toHaveLength(5);
    expect(gagal[0]?.alamatIp).toBe("198.51.100.1");
  });

  it("orang luar tidak bisa mengunci staf: sesudah lima sandi salah dari alamat lain, pemilik akun tetap bisa masuk dari alamatnya", async () => {
    await buatStaf();
    for (let i = 0; i < 5; i++) {
      await galatDari(() => mulaiMasuk({ email: "rina@contoh.com", sandi: "salah-salah-salah" }, { ip: "198.51.100.1" }));
    }
    // Penyerang yang berganti-ganti alamat juga tidak menutup pintu pemilik akun.
    for (let i = 0; i < 12; i++) {
      await galatDari(() => mulaiMasuk({ email: "rina@contoh.com", sandi: "salah-salah-salah" }, { ip: `198.51.100.${i + 10}` }));
    }

    const hasil = await mulaiMasuk({ email: "rina@contoh.com", sandi: SANDI }, IP);

    expect(hasil.token).toBeTruthy();
    // Setiap kegagalan tetap tercatat di log audit, lengkap dengan alamatnya.
    expect(await db.select().from(logAudit).where(eq(logAudit.aksi, "masuk_gagal"))).toHaveLength(17);
  });

  it("satu alamat IP dibatasi dua puluh percobaan per jendela, apa pun emailnya", async () => {
    for (let i = 0; i < 20; i++) {
      await galatDari(() => mulaiMasuk({ email: `orang${i}@contoh.com`, sandi: "salah-salah-salah" }, IP));
    }

    const galat = (await galatDari(() => mulaiMasuk({ email: "lain@contoh.com", sandi: "apa-saja-boleh" }, IP))) as GalatAturan;

    expect(galat.message).toMatch(/Terlalu banyak percobaan masuk/);
  });
});

describe("Verifikasi dua langkah staf", () => {
  it("login pertama: staf mendaftarkan TOTP, menerima delapan kode pemulihan, lalu sesi dibuat", async () => {
    const staf = await buatStaf();
    const { token } = await mulaiMasuk({ email: staf.email, sandi: SANDI }, IP);
    const keadaan = await bacaTantangan(token, "Horas Trans");
    expect(keadaan).toMatchObject({ tahap: "daftar_totp", email: staf.email });
    expect(keadaan!.totp!.uri).toContain("otpauth://totp/Horas%20Trans:rina%40contoh.com");

    const { kodePemulihan: kode } = await konfirmasiDaftarTotp(token, { kode: kodeTotp(keadaan!.totp!.rahasia) }, IP);
    const sesi = await tukarTantangan(token, IP);

    expect(kode).toHaveLength(8);
    expect(new Set(kode).size).toBe(8);
    expect(sesi).toMatchObject({ id: staf.id, email: staf.email, peran: "admin" });
    const [baris] = await db.select().from(pengguna).where(eq(pengguna.id, staf.id));
    // Rahasia disimpan terenkripsi, dan hanya hash kode pemulihan yang disimpan.
    expect(baris!.totpRahasia).not.toContain(keadaan!.totp!.rahasia);
    expect(dekripsi(baris!.totpRahasia!)).toBe(keadaan!.totp!.rahasia);
    const tersimpan = await db.select().from(kodePemulihan);
    expect(tersimpan.map((k) => k.kodeHash)).not.toContain(kode[0]);
    // Audit temuan 15: bukan SHA-256 polos, yang bisa ditebak-coba dari salinan basis data (kodenya hanya 50 bit).
    const polos = kode.map((k) => createHash("sha256").update(k).digest("hex"));
    expect(tersimpan).toHaveLength(8);
    for (const k of tersimpan) {
      expect(k.kodeHash).toMatch(/^h2:[0-9a-f]{64}$/);
      expect(polos).not.toContain(k.kodeHash.slice(3));
    }
    expect(baris!.masukTerakhirPada).not.toBeNull();
  });

  it("tantangan yang sudah ditukar tidak bisa dipakai lagi", async () => {
    const staf = await buatStaf();
    const { token } = await mulaiMasuk({ email: staf.email, sandi: SANDI }, IP);
    const keadaan = await bacaTantangan(token, "Horas Trans");
    await konfirmasiDaftarTotp(token, { kode: kodeTotp(keadaan!.totp!.rahasia) }, IP);

    expect(await tukarTantangan(token, IP)).not.toBeNull();
    expect(await tukarTantangan(token, IP)).toBeNull();
    expect(await tukarTantangan("token-karangan", IP)).toBeNull();
    expect(await tukarTantangan("", IP)).toBeNull();
  });

  it("login berikutnya: kode TOTP benar meluluskan tantangan; kode yang sama tidak bisa dipakai dua kali", async () => {
    const staf = await buatStaf();
    const { rahasia } = await daftarTotp();
    // Kode dari langkah waktu berikutnya masih dalam toleransi dan belum pernah dipakai.
    const kode = kodeTotpPadaLangkah(rahasia, langkahTotp() + 1);

    const pertama = await mulaiMasuk({ email: staf.email, sandi: SANDI }, IP);
    expect(pertama.tahap).toBe("totp");
    await verifikasiKode(pertama.token, { kode }, IP);
    expect(await tukarTantangan(pertama.token, IP)).toMatchObject({ id: staf.id });

    const kedua = await mulaiMasuk({ email: staf.email, sandi: SANDI }, IP);
    const galat = (await galatDari(() => verifikasiKode(kedua.token, { kode }, IP))) as GalatValidasi;
    expect(galat).toBeInstanceOf(GalatValidasi);
    expect(galat.kolom.kode?.[0]).toMatch(/Kode tidak cocok/);
    expect(await tukarTantangan(kedua.token, IP)).toBeNull();
  });

  it("kode salah lima kali menghanguskan tantangan; harus mulai lagi dari kata sandi", async () => {
    const staf = await buatStaf();
    await daftarTotp();
    const { token } = await mulaiMasuk({ email: staf.email, sandi: SANDI }, IP);

    for (let i = 1; i < MAKS_PERCOBAAN_KODE; i++) {
      const galat = (await galatDari(() => verifikasiKode(token, { kode: "000000" }, IP))) as GalatValidasi;
      expect(galat.kolom.kode?.[0]).toContain(`Sisa ${MAKS_PERCOBAAN_KODE - i} percobaan`);
    }
    const terakhir = (await galatDari(() => verifikasiKode(token, { kode: "000000" }, IP))) as GalatAturan;

    expect(terakhir).toBeInstanceOf(GalatAturan);
    expect(terakhir.message).toMatch(/Ulangi dari email dan kata sandi/);
    expect(await bacaTantangan(token, "Horas Trans")).toBeNull();
  });

  it("kode salah dibatasi per akun lintas tantangan: memulai login ulang tidak memberi jatah tebakan baru", async () => {
    const staf = await buatStaf();
    const { rahasia } = await daftarTotp();

    // Dua tantangan, masing-masing lima kode salah: sepuluh tebakan dalam jendela yang sama.
    for (let putaran = 0; putaran < 2; putaran++) {
      const { token } = await mulaiMasuk({ email: staf.email, sandi: SANDI }, { ip: `203.0.113.${putaran}` });
      for (let i = 0; i < MAKS_PERCOBAAN_KODE; i++) await galatDari(() => verifikasiKode(token, { kode: "000000" }, IP));
    }

    // Tantangan ketiga ditolak bahkan untuk kode yang benar, sampai jendelanya lewat.
    const ketiga = await mulaiMasuk({ email: staf.email, sandi: SANDI }, { ip: "203.0.113.9" });
    const galat = (await galatDari(() => verifikasiKode(ketiga.token, { kode: kodeTotpPadaLangkah(rahasia, langkahTotp() + 1) }, IP))) as GalatAturan;

    expect(galat).toBeInstanceOf(GalatAturan);
    expect(galat.message).toMatch(/Terlalu banyak kode salah untuk akun ini/);
    expect(await tukarTantangan(ketiga.token, IP)).toBeNull();
  });

  it("keluar menaikkan versi sesi, sehingga cookie sesi lama di perangkat mana pun tidak berlaku lagi", async () => {
    const staf = await buatStaf();

    await akhiriSemuaSesi(staf.id);

    const [baris] = await db.select().from(pengguna).where(eq(pengguna.id, staf.id));
    expect(baris?.versiSesi).toBe(staf.versiSesi + 1);
  });

  it("kode pemulihan menggantikan TOTP sekali saja dan pemakaiannya tercatat", async () => {
    const staf = await buatStaf();
    const { kode } = await daftarTotp();

    const pertama = await mulaiMasuk({ email: staf.email, sandi: SANDI }, IP);
    await verifikasiKode(pertama.token, { kode: kode[0]!.toLowerCase().replace("-", " ") }, IP);
    expect(await tukarTantangan(pertama.token, IP)).not.toBeNull();

    const kedua = await mulaiMasuk({ email: staf.email, sandi: SANDI }, IP);
    expect(await galatDari(() => verifikasiKode(kedua.token, { kode: kode[0]! }, IP))).toBeInstanceOf(GalatValidasi);
    const catatan = await db.select().from(logAudit).where(eq(logAudit.aksi, "keamanan"));
    expect(catatan.map((c) => c.ringkasan).join(" ")).toMatch(/masuk memakai kode pemulihan/);
  });

  it("audit temuan 15: sidik kode pemulihan digarami per akun, dan kode lama ber-SHA-256 polos masih bisa dipakai sekali", async () => {
    const staf = await buatStaf();
    const { kode } = await daftarTotp();
    // Sidik akun ini disalin ke akun lain (misalnya lewat basis data yang bocor lalu ditulis ulang):
    // kode yang sama tidak membuka akun lain, karena sidiknya digarami id akun.
    const lain = await buatStaf({ email: "staf.lain@tes.lokal" });
    const [asal] = await db.select().from(pengguna).where(eq(pengguna.id, staf.id));
    await db.update(pengguna).set({ totpRahasia: asal!.totpRahasia, totpAktifPada: new Date() }).where(eq(pengguna.id, lain.id));
    const milik = await db.select().from(kodePemulihan).where(eq(kodePemulihan.penggunaId, staf.id));
    await db.insert(kodePemulihan).values(milik.map((k) => ({ penggunaId: lain.id, kodeHash: k.kodeHash })));
    const coba = await mulaiMasuk({ email: lain.email, sandi: SANDI }, IP);
    expect(await galatDari(() => verifikasiKode(coba.token, { kode: kode[0]! }, IP))).toBeInstanceOf(GalatValidasi);
    expect((await db.select().from(kodePemulihan).where(eq(kodePemulihan.penggunaId, lain.id))).every((k) => k.dipakaiPada === null)).toBe(true);

    // Kode yang terbit sebelum perubahan ini (SHA-256 polos) tetap membuka akun, sekali.
    const lama = "ABCDE-23456";
    await db.insert(kodePemulihan).values({ penggunaId: staf.id, kodeHash: createHash("sha256").update(lama).digest("hex") });
    const masuk = await mulaiMasuk({ email: staf.email, sandi: SANDI }, IP);
    await verifikasiKode(masuk.token, { kode: lama }, IP);
    expect(await tukarTantangan(masuk.token, IP)).not.toBeNull();
    const lagi = await mulaiMasuk({ email: staf.email, sandi: SANDI }, IP);
    expect(await galatDari(() => verifikasiKode(lagi.token, { kode: lama }, IP))).toBeInstanceOf(GalatValidasi);
  });

  it("akun baru dari admin harus mengganti sandi sementara sebelum mendaftarkan TOTP", async () => {
    const staf = await buatStaf({ wajibGantiSandi: true });
    const { token, tahap } = await mulaiMasuk({ email: staf.email, sandi: SANDI }, IP);
    expect(tahap).toBe("ganti_sandi");

    const pendek = (await galatDari(() => gantiSandiAwal(token, { sandiBaru: "pendek", ulangi: "pendek" }, IP))) as GalatValidasi;
    const beda = (await galatDari(() => gantiSandiAwal(token, { sandiBaru: "kata-sandi-baru-saya", ulangi: "kata-sandi-lain-lagi" }, IP))) as GalatValidasi;
    const sama = (await galatDari(() => gantiSandiAwal(token, { sandiBaru: SANDI, ulangi: SANDI }, IP))) as GalatValidasi;
    expect(pendek.kolom.sandiBaru?.[0]).toMatch(/minimal 10 karakter/);
    expect(beda.kolom.ulangi?.[0]).toMatch(/belum sama/);
    expect(sama.kolom.sandiBaru?.[0]).toMatch(/harus berbeda/);

    const lanjut = await gantiSandiAwal(token, { sandiBaru: "kata-sandi-baru-saya", ulangi: "kata-sandi-baru-saya" }, IP);

    expect(lanjut.tahap).toBe("daftar_totp");
    const [baris] = await db.select().from(pengguna).where(eq(pengguna.id, staf.id));
    expect(baris).toMatchObject({ wajibGantiSandi: false, versiSesi: staf.versiSesi + 1 });
    await expect(cocokSandi("kata-sandi-baru-saya", baris!.kataSandiHash)).resolves.toBe(true);
    // Sandi baru saja tidak cukup: sesi tetap belum bisa dibuat sebelum TOTP didaftarkan.
    expect(await tukarTantangan(token, IP)).toBeNull();
  });

  it("akun yang dinonaktifkan di tengah proses login tidak mendapat sesi", async () => {
    const staf = await buatStaf({ email: "kru@contoh.com", peran: "kru" });
    await buatStaf({ email: "admin-lain@contoh.com" });
    const { token } = await mulaiMasuk({ email: staf.email, sandi: SANDI }, IP);
    const keadaan = await bacaTantangan(token, "Horas Trans");
    await konfirmasiDaftarTotp(token, { kode: kodeTotp(keadaan!.totp!.rahasia) }, IP);

    await db.update(pengguna).set({ aktif: false }).where(eq(pengguna.id, staf.id));

    expect(await tukarTantangan(token, IP)).toBeNull();
  });

  it("masuk yang berhasil tercatat di log audit dengan pelaku dan alamat IP", async () => {
    const staf = await buatStaf();
    await daftarTotp();

    const [catatan] = await db.select().from(logAudit).where(eq(logAudit.aksi, "masuk"));
    expect(catatan).toMatchObject({ pelakuId: staf.id, pelakuNama: staf.nama, entitas: "akun", alamatIp: IP.ip });
  });
});
