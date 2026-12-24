/**
 * Membuat dan membuka pesanan lewat layanan yang sama dengan halaman web
 * (P-03, P-04, P-05, P-08; Aturan 1, 2, 6, 8, 9, 10, 11).
 */
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { aturanLayanan, kota, masaJualKhusus, pengguna, peringatan, perjalanan, peristiwaPesanan, pesanan, tarif, tiket, titikNaik } from "@/db/skema";
import { GalatAksesPesanan, GalatAplikasi, GalatAturan, GalatKursiDiambil, GalatValidasi } from "@/lib/galat";
import { tambahMenit, wibKeUtc } from "@/lib/waktu";
import { TAMU, type Pemesan } from "@/server/layanan/akses";
import { mulaiPembayaran, periksaPembayaran } from "@/server/layanan/pembayaran";
import { kirimUlangTiket } from "@/server/layanan/pengiriman";
import { ambilPesanan, batalkanPesanan, buatPesanan, bukaPesananTamu, daftarPesananSaya, pratinjauBatal } from "@/server/layanan/pesanan";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, potret, type DataDasar } from "./bantuan";
import {
  akunPenumpangUji,
  bayarLunas,
  denganAkses,
  kontakUji,
  kosongkanPenjualan,
  kursiGanda,
  masukanPesan,
  mulaiBayar,
  pembayaranDari,
  pesan,
  pesananDari,
  tamu,
  tiketDari,
} from "./bantuan-penjualan";

const [KNO, MDN, SDK, DLS] = [0, 1, 2, 3] as const;
const TANGGAL = hari(5);

let dasar: DataDasar;
let perjalananId: number;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
});

beforeEach(async () => {
  // Data master dipakai ulang; yang dibersihkan hanya hasil penjualan dan penghitung percobaan.
  await kosongkanPenjualan();
  ({ perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL }));
});

describe("P-03 kunci kursi: pesanan pertama yang tersimpan menang", () => {
  it("P-03 dua orang memesan kursi yang sama bersamaan: satu berhasil, satu diminta memilih ulang", async () => {
    const kursi = ["1A", "1B", "1C", "1D", "2A", "2B", "2C", "2D", "3A", "3B", "3C", "3D"];
    for (const nomor of kursi) {
      const hasil = await Promise.allSettled([pesan(perjalananId, MDN, SDK, [nomor]), pesan(perjalananId, MDN, SDK, [nomor])]);
      const berhasil = hasil.filter((h) => h.status === "fulfilled");
      const ditolak = hasil.filter((h): h is PromiseRejectedResult => h.status === "rejected");
      expect(berhasil, `kursi ${nomor}`).toHaveLength(1);
      expect(ditolak, `kursi ${nomor}`).toHaveLength(1);

      const galat = ditolak[0]!.reason as GalatKursiDiambil;
      expect(galat).toBeInstanceOf(GalatKursiDiambil);
      expect(galat.kode).toBe("KURSI_DIAMBIL");
      expect(galat.kolom.kursi).toEqual([nomor]);
      expect(galat.message).toContain("Pilih kursi lain");
    }
    // Yang kalah tidak meninggalkan apa pun: tepat satu pesanan dan satu tiket aktif per kursi.
    expect(await db.$count(pesanan)).toBe(kursi.length);
    expect(await db.$count(tiket, eq(tiket.status, "terkunci"))).toBe(kursi.length);
    expect(await kursiGanda()).toBe(0);
  });

  it("P-03 ruas yang tumpang tindih sebagian juga berebut: Kualanamu-Sidikalang lawan Medan-Dolok Sanggul", async () => {
    const hasil = await Promise.allSettled([pesan(perjalananId, KNO, SDK, ["4A"]), pesan(perjalananId, MDN, DLS, ["4A"])]);
    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    expect((hasil.find((h) => h.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(GalatKursiDiambil);
    expect(await kursiGanda()).toBe(0);
  });

  it("P-03 ruas yang bersambung tidak berebut: satu kursi bisa dijual Kualanamu-Medan lalu Medan-Sidikalang lalu Sidikalang-Dolok Sanggul", async () => {
    const hasil = await Promise.allSettled([pesan(perjalananId, KNO, MDN, ["5A"]), pesan(perjalananId, MDN, SDK, ["5A"]), pesan(perjalananId, SDK, DLS, ["5A"])]);
    expect(hasil.map((h) => h.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
    expect(await kursiGanda()).toBe(0);
  });

  it("P-03 pesanan beberapa kursi gagal seluruhnya bila satu kursinya sudah diambil", async () => {
    await pesan(perjalananId, MDN, SDK, ["6B"]);
    const galat = (await galatDari(() => pesan(perjalananId, KNO, DLS, ["6A", "6B", "6C"]))) as GalatKursiDiambil;
    expect(galat).toBeInstanceOf(GalatKursiDiambil);
    // Hanya kursi yang bentrok yang disebut, supaya penumpang tahu mana yang harus diganti.
    expect(galat.kolom.kursi).toEqual(["6B"]);
    expect(await db.$count(pesanan)).toBe(1);
    expect(await db.$count(tiket)).toBe(1);
  });

  it("Aturan 2: kunci habis setelah 15 menit dan kursi bisa dipesan lagi", async () => {
    const t0 = new Date();
    const pertama = await pesan(perjalananId, MDN, SDK, ["7A"], { sekarang: t0 });
    await mulaiBayar(pertama, { sekarang: t0 });
    expect(pertama.batasBayarPada.getTime() - t0.getTime()).toBe(15 * 60_000);

    // Satu milidetik sebelum 15 menit: masih terkunci.
    const hampir = new Date(t0.getTime() + 15 * 60_000 - 1);
    expect(await galatDari(() => pesan(perjalananId, MDN, SDK, ["7A"], { sekarang: hampir }))).toBeInstanceOf(GalatKursiDiambil);
    expect((await pesananDari(pertama.kode)).status).toBe("menunggu_bayar");

    // Tepat 15 menit: kunci lama dilepas di transaksi yang sama dengan pesanan baru.
    const kedua = await pesan(perjalananId, MDN, SDK, ["7A"], { sekarang: tambahMenit(t0, 15) });
    expect((await pesananDari(kedua.kode)).status).toBe("menunggu_bayar");
    expect((await pesananDari(pertama.kode)).status).toBe("kedaluwarsa");
    expect((await tiketDari(pertama.kode)).map((t) => t.status)).toEqual(["kedaluwarsa"]);
    expect((await pembayaranDari(pertama.kode)).map((b) => b.status)).toEqual(["kedaluwarsa"]);
    const riwayat = await db.select().from(peristiwaPesanan).where(eq(peristiwaPesanan.pesananId, (await pesananDari(pertama.kode)).id));
    expect(riwayat.map((r) => r.jenis)).toContain("kedaluwarsa");
    expect(await kursiGanda()).toBe(0);
  });

  it("Aturan 2: lama kunci mengikuti aturan layanan yang diubah admin", async () => {
    await db.update(aturanLayanan).set({ menitKunciKursi: 5 });
    const t0 = new Date();
    const p = await pesan(perjalananId, MDN, SDK, ["7B"], { sekarang: t0 });
    expect(p.batasBayarPada.getTime() - t0.getTime()).toBe(5 * 60_000);
    expect(await galatDari(() => pesan(perjalananId, MDN, SDK, ["7B"], { sekarang: new Date(t0.getTime() + 5 * 60_000 - 1) }))).toBeInstanceOf(GalatKursiDiambil);
    await pesan(perjalananId, MDN, SDK, ["7B"], { sekarang: tambahMenit(t0, 5) });
  });

  it("P-03 satu pesanan maksimal 4 penumpang", async () => {
    const galat = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A", "1B", "1C", "1D", "2A"]))) as GalatValidasi;
    expect(galat).toBeInstanceOf(GalatValidasi);
    expect(galat.kolom.penumpang?.[0]).toContain("maksimal 4");
    expect((await pesan(perjalananId, MDN, SDK, ["1A", "1B", "1C", "1D"])).total).toBe(600_000);
  });

  it("P-03 kursi yang sama dua kali, kursi yang tidak ada di denah, dan nama kosong ditolak", async () => {
    const kembar = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A", "1A"]))) as GalatValidasi;
    expect(kembar.kolom.penumpang?.[0]).toContain("satu penumpang");
    const takAda = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["9Z"]))) as GalatValidasi;
    expect(takAda.kolom.penumpang?.[0]).toContain("tidak ada di bus ini");
    const tanpaNama = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A", "1B"], { nama: ["Budi Sitorus", " "] }))) as GalatValidasi;
    expect(Object.keys(tanpaNama.kolom)).toEqual(["penumpang.1.nama"]);
    expect(await db.$count(pesanan)).toBe(0);
  });
});

describe("Aturan 6: harga dihitung di server dan disalin ke pesanan", () => {
  it("Aturan 6: harga diambil dari tarif ruas yang dibeli dan disimpan sebagai rupiah bulat", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A", "1B"]);
    expect(p.total).toBe(300_000);
    const baris = await pesananDari(p.kode);
    expect(baris).toMatchObject({ subtotal: 300_000, biayaLayanan: 0, total: 300_000, kanal: "web", status: "menunggu_bayar" });
    expect((await tiketDari(p.kode)).map((t) => t.harga)).toEqual([150_000, 150_000]);
  });

  it("Aturan 6: perubahan tarif sesudahnya tidak mengubah pesanan lama", async () => {
    const lama = await pesan(perjalananId, MDN, SDK, ["1A"]);
    await db.update(tarif).set({ harga: 175_000 }).where(sql`${tarif.kotaAsalId} = ${dasar.kotaId.Medan} AND ${tarif.kotaTujuanId} = ${dasar.kotaId.Sidikalang}`);
    try {
      expect(await pesananDari(lama.kode)).toMatchObject({ subtotal: 150_000, total: 150_000 });
      expect((await tiketDari(lama.kode))[0]!.harga).toBe(150_000);
      // Pesanan baru memakai tarif baru.
      expect((await pesan(perjalananId, MDN, SDK, ["1B"], { total: 175_000 })).total).toBe(175_000);
    } finally {
      await db.update(tarif).set({ harga: 150_000 }).where(sql`${tarif.kotaAsalId} = ${dasar.kotaId.Medan} AND ${tarif.kotaTujuanId} = ${dasar.kotaId.Sidikalang}`);
    }
  });

  it("Aturan 6: total kiriman peramban yang tidak sama dengan hitungan server ditolak", async () => {
    const galat = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A"], { total: 1_000 }))) as GalatAplikasi;
    expect(galat.kode).toBe("HARGA_BERUBAH");
    expect(galat.message).toContain("Rp150.000");
    expect(await db.$count(pesanan)).toBe(0);
  });

  it("Aturan 10: isi QR tiap tiket adalah token acak yang unik, tanpa data pribadi", async () => {
    const kontak = { nama: "Togar Simanjuntak", email: "togar@tes.lokal", telepon: "081234567891" };
    const p = await pesan(perjalananId, MDN, SDK, ["1A", "1B"], { kontak, nama: ["Togar Simanjuntak", "Lamria Hutagalung"] });
    const token = (await tiketDari(p.kode)).map((t) => t.tokenQr);
    expect(new Set(token).size).toBe(2);
    for (const t of token) {
      expect(t).toMatch(/^[A-Za-z0-9_-]{22}$/);
      for (const pribadi of ["togar", "simanjuntak", "lamria", "tes.lokal", "81234567891", p.kode.toLowerCase()]) {
        expect(t.toLowerCase()).not.toContain(pribadi);
      }
    }
  });
});

describe("P-05 tamu wajib mengisi email dan nomor telepon", () => {
  it("P-05 tanpa email dan nomor telepon, pesanan tamu ditolak pada isian yang bersangkutan", async () => {
    const galat = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A"], { kontak: { nama: "Budi" } }))) as GalatValidasi;
    expect(galat).toBeInstanceOf(GalatValidasi);
    expect(Object.keys(galat.kolom).sort()).toEqual(["kontak.email", "kontak.telepon"]);
    const kosong = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A"], { kontak: null }))) as GalatValidasi;
    expect(Object.keys(kosong.kolom).sort()).toEqual(["kontak.email", "kontak.nama", "kontak.telepon"]);
    expect(await db.$count(pesanan)).toBe(0);
  });

  it("P-05 format email dan nomor telepon diperiksa", async () => {
    for (const [kontak, kolom] of [
      [{ nama: "Budi", email: "bukan-email", telepon: "081234567891" }, "kontak.email"],
      [{ nama: "Budi", email: "budi@tes.lokal", telepon: "12345" }, "kontak.telepon"],
      [{ nama: "Budi", email: "budi@tes.lokal", telepon: "+1 202 555 0100" }, "kontak.telepon"],
    ] as const) {
      const galat = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A"], { kontak }))) as GalatValidasi;
      expect(Object.keys(galat.kolom), JSON.stringify(kontak)).toEqual([kolom]);
    }
  });

  it("P-05 kontak tamu disimpan seragam: email huruf kecil, nomor telepon E.164", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { kontak: { nama: "  Budi   Sitorus ", email: " Budi@Tes.Lokal ", telepon: "0812-3456-7891" } });
    expect(await pesananDari(p.kode)).toMatchObject({ namaPemesan: "Budi Sitorus", email: "budi@tes.lokal", telepon: "+6281234567891", penggunaId: null });
  });

  it("P-04 akun memakai data profil, bukan isian yang dikirim peramban", async () => {
    const akun = await akunPenumpangUji();
    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { pemesan: akun, kontak: { nama: "Orang Lain", email: "lain@tes.lokal", telepon: "081299990001" } });
    const [profil] = await db.select().from(pengguna).where(eq(pengguna.id, akun.aktor.id));
    expect(await pesananDari(p.kode)).toMatchObject({ penggunaId: akun.aktor.id, namaPemesan: profil!.nama, email: profil!.email, telepon: profil!.telepon });
  });

  it("P-04 akun tanpa nomor telepon (misalnya dari Google) diminta mengisinya, lalu nomor itu tersimpan di profil", async () => {
    const akun = await akunPenumpangUji({ telepon: null });
    const galat = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A"], { pemesan: akun, kontak: null }))) as GalatValidasi;
    expect(Object.keys(galat.kolom)).toEqual(["kontak.telepon"]);

    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { pemesan: akun, kontak: { telepon: "0813 1111 2221" } });
    expect((await pesananDari(p.kode)).telepon).toBe("+6281311112221");
    const [profil] = await db.select().from(pengguna).where(eq(pengguna.id, akun.aktor.id));
    expect(profil!.telepon).toBe("+6281311112221");
  });

  it("P-04 akun staf diperlakukan sebagai tamu di alur penjualan: wajib isi kontak, pesanan tidak menempel ke akun staf", async () => {
    const admin = await buatAktor("admin");
    const sebagaiStaf = { ...tamu(), aktor: admin };
    expect(await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A"], { pemesan: sebagaiStaf, kontak: null }))).toBeInstanceOf(GalatValidasi);
    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { pemesan: sebagaiStaf });
    expect((await pesananDari(p.kode)).penggunaId).toBeNull();
  });
});

describe("Batas pesanan belum dibayar per kontak dan per perangkat", () => {
  it("per kontak: pesanan ketiga dengan email yang sama ditolak walau dari perangkat lain", async () => {
    const kontak = kontakUji();
    await pesan(perjalananId, MDN, SDK, ["1A"], { kontak });
    await pesan(perjalananId, MDN, SDK, ["1B"], { kontak: { ...kontak, telepon: "081277770001" } });
    const galat = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["1C"], { kontak: { ...kontak, telepon: "081277770002" } }))) as GalatAplikasi;
    expect(galat.kode).toBe("BATAS_BELUM_BAYAR");
    expect(galat.message).toContain("belum dibayar");
    expect(await db.$count(pesanan)).toBe(2);
  });

  it("per kontak: nomor telepon yang sama dengan email berbeda juga dihitung", async () => {
    const telepon = "081266660001";
    await pesan(perjalananId, MDN, SDK, ["1A"], { kontak: { nama: "Budi", email: "a@tes.lokal", telepon } });
    await pesan(perjalananId, MDN, SDK, ["1B"], { kontak: { nama: "Budi", email: "b@tes.lokal", telepon } });
    expect(((await galatDari(() => pesan(perjalananId, MDN, SDK, ["1C"], { kontak: { nama: "Budi", email: "c@tes.lokal", telepon } }))) as GalatAplikasi).kode).toBe("BATAS_BELUM_BAYAR");
  });

  it("per perangkat: pesanan ketiga dari perangkat yang sama ditolak walau kontaknya berbeda", async () => {
    const perangkat = tamu();
    await pesan(perjalananId, MDN, SDK, ["1A"], { pemesan: perangkat });
    await pesan(perjalananId, MDN, SDK, ["1B"], { pemesan: perangkat });
    expect(((await galatDari(() => pesan(perjalananId, MDN, SDK, ["1C"], { pemesan: perangkat }))) as GalatAplikasi).kode).toBe("BATAS_BELUM_BAYAR");
    // Perangkat lain dengan kontak lain tidak terpengaruh.
    await pesan(perjalananId, MDN, SDK, ["1C"]);
  });

  it("per alamat: skrip yang mengarang kontak dan membuang cookie tetap berhenti di batas per alamat, dan admin diberi peringatan", async () => {
    // Tanpa cookie perangkat, kontak berbeda tiap permintaan, tetapi semuanya dari satu alamat.
    const skrip = (): Pemesan => ({ aktor: null, perangkatHash: null, akses: [], ip: "203.0.113.50" });
    const kursi = ["1A", "1B", "1C", "1D", "2A", "2B", "2C"];
    const hasil: string[] = [];
    for (const nomor of kursi) {
      hasil.push(
        await pesan(perjalananId, MDN, SDK, [nomor], { pemesan: skrip() }).then(
          () => "dibuat",
          (g: unknown) => (g as GalatAplikasi).kode,
        ),
      );
    }
    // Batas per kontak 2, jadi batas per alamat 3.
    expect(hasil).toEqual(["dibuat", "dibuat", "dibuat", "BATAS_JARINGAN", "BATAS_JARINGAN", "BATAS_JARINGAN", "BATAS_JARINGAN"]);
    expect(await db.$count(tiket, eq(tiket.status, "terkunci"))).toBe(3);
    // Alamat lain tidak terpengaruh.
    await pesan(perjalananId, MDN, SDK, ["3A"], { pemesan: { aktor: null, perangkatHash: null, akses: [], ip: "203.0.113.51" } });
    // Yang disimpan bukan alamatnya.
    const baris = await db.select({ alamatHash: pesanan.alamatHash }).from(pesanan);
    expect(baris.every((b) => b.alamatHash !== null && !b.alamatHash.includes("203.0.113"))).toBe(true);
    const [amaran] = await db.select().from(peringatan).where(eq(peringatan.jenis, "kursi_dikunci_massal"));
    expect(amaran?.jumlah).toBe(4);
    expect(JSON.stringify(amaran)).not.toContain("203.0.113");
  });

  it("per alamat: permintaan bersamaan dari satu alamat tidak bisa menembus batas", async () => {
    const hasil = await Promise.allSettled(
      ["1A", "1B", "1C", "1D", "2A", "2B", "2C", "2D"].map((nomor) => pesan(perjalananId, MDN, SDK, [nomor], { pemesan: { aktor: null, perangkatHash: null, akses: [], ip: "203.0.113.60" } })),
    );
    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(3);
    expect(await db.$count(pesanan)).toBe(3);
  });

  it("per alamat: pesanan yang sudah lunas atau habis waktunya tidak dihitung, dan alamat yang tidak diketahui tidak dibatasi", async () => {
    const dari = (): Pemesan => ({ aktor: null, perangkatHash: null, akses: [], ip: "203.0.113.70" });
    const lunas = await pesan(perjalananId, MDN, SDK, ["1A"], { pemesan: dari() });
    await bayarLunas(lunas);
    await pesan(perjalananId, MDN, SDK, ["1B"], { pemesan: dari(), sekarang: tambahMenit(new Date(), -20) });
    for (const nomor of ["1C", "1D", "2A"]) await pesan(perjalananId, MDN, SDK, [nomor], { pemesan: dari() });
    expect(((await galatDari(() => pesan(perjalananId, MDN, SDK, ["2B"], { pemesan: dari() }))) as GalatAplikasi).kode).toBe("BATAS_JARINGAN");
    for (const nomor of ["3A", "3B", "3C", "3D"]) await pesan(perjalananId, MDN, SDK, [nomor], { pemesan: { aktor: null, perangkatHash: null, akses: [], ip: null } });
  });

  it("yang dihitung hanya pesanan yang masih menunggu bayar: lunas, dibatalkan, dan kedaluwarsa tidak dihitung", async () => {
    const perangkat = tamu();
    const kontak = kontakUji();
    const lunas = await pesan(perjalananId, MDN, SDK, ["1A"], { pemesan: perangkat, kontak });
    await bayarLunas(lunas);
    const batal = await pesan(perjalananId, MDN, SDK, ["1B"], { pemesan: perangkat, kontak });
    await batalkanPesanan(batal.pemesan, batal.kode, { nilaiDisetujui: 0 });
    // Kedaluwarsa: dibuat 20 menit yang lalu, jadi batas bayarnya sudah lewat.
    await pesan(perjalananId, MDN, SDK, ["1C"], { pemesan: perangkat, kontak, sekarang: tambahMenit(new Date(), -20) });

    await pesan(perjalananId, MDN, SDK, ["2A"], { pemesan: perangkat, kontak });
    await pesan(perjalananId, MDN, SDK, ["2B"], { pemesan: perangkat, kontak });
    expect(((await galatDari(() => pesan(perjalananId, MDN, SDK, ["2C"], { pemesan: perangkat, kontak }))) as GalatAplikasi).kode).toBe("BATAS_BELUM_BAYAR");
  });

  it("angka batas mengikuti aturan layanan yang diubah admin", async () => {
    await db.update(aturanLayanan).set({ maksPesananBelumBayar: 1 });
    const kontak = kontakUji();
    await pesan(perjalananId, MDN, SDK, ["1A"], { kontak });
    expect(((await galatDari(() => pesan(perjalananId, MDN, SDK, ["1B"], { kontak }))) as GalatAplikasi).kode).toBe("BATAS_BELUM_BAYAR");
  });

  it("permintaan bersamaan dari kontak yang sama tidak bisa menembus batas", async () => {
    await db.update(aturanLayanan).set({ maksPesananBelumBayar: 1 });
    const kontak = kontakUji();
    const hasil = await Promise.allSettled(["1A", "1B", "1C", "1D", "2A", "2B"].map((nomor) => pesan(perjalananId, MDN, SDK, [nomor], { kontak })));
    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    for (const h of hasil.filter((x): x is PromiseRejectedResult => x.status === "rejected")) {
      expect((h.reason as GalatAplikasi).kode).toBe("BATAS_BELUM_BAYAR");
    }
    expect(await db.$count(pesanan)).toBe(1);
  });

  it("tombol yang tertekan dua kali (kunci idempoten sama) menghasilkan satu pesanan", async () => {
    const pemesan = tamu();
    const masukan = await masukanPesan(perjalananId, MDN, SDK, ["3A"], { kunciIdempoten: randomUUID() });
    const [a, b] = await Promise.all([buatPesanan(pemesan, masukan), buatPesanan(pemesan, masukan)]);
    expect(a.kode).toBe(b.kode);
    expect((await buatPesanan(pemesan, masukan)).kode).toBe(a.kode);
    expect(await db.$count(pesanan)).toBe(1);
    expect(await db.$count(tiket)).toBe(1);
  });
});

describe("Kapan sebuah ruas boleh dipesan di web", () => {
  it("penjualan web tutup 60 menit sebelum berangkat dari kota naik, bukan dari kota pertama", async () => {
    // Bus meninggalkan Kualanamu 07.00 dan Medan 08.30. Penumpang naik di Medan.
    const berangkatMedan = wibKeUtc(TANGGAL, "08:30");
    const tutup = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A"], { sekarang: tambahMenit(berangkatMedan, -60) }))) as GalatAturan;
    expect(tutup).toBeInstanceOf(GalatAturan);
    expect(tutup.message).toContain("loket");
    // 61 menit sebelum berangkat dari Medan masih bisa, walau bus sudah kurang dari 60 menit dari jam berangkat Kualanamu.
    await pesan(perjalananId, MDN, SDK, ["1A"], { sekarang: tambahMenit(berangkatMedan, -61) });
    // Untuk yang naik di Kualanamu, saat yang sama sudah lewat jam berangkatnya.
    const lewat = (await galatDari(() => pesan(perjalananId, KNO, MDN, ["1B"], { sekarang: tambahMenit(berangkatMedan, -61) }))) as GalatAturan;
    expect(lewat.message).toContain("sudah berangkat");
  });

  it("masa jual: tanggal di luar 30 hari belum bisa dipesan", async () => {
    const jauh = await buatPerjalanan(dasar, { tanggal: hari(40), namaJadwal: "Jauh" });
    const galat = (await galatDari(() => pesan(jauh.perjalananId, MDN, SDK, ["1A"]))) as GalatAturan;
    expect(galat.message).toContain("baru dijual mulai");
  });

  it("masa jual khusus Kualanamu-Medan 1 hari: ruas itu belum dijual, ruas lain di bus yang sama sudah", async () => {
    await db.insert(masaJualKhusus).values({ kotaAsalId: dasar.kotaId.Kualanamu, kotaTujuanId: dasar.kotaId.Medan, hari: 1 });
    expect(((await galatDari(() => pesan(perjalananId, KNO, MDN, ["1A"]))) as GalatAturan).message).toContain("baru dijual mulai");
    await pesan(perjalananId, KNO, SDK, ["1A"]);
  });

  it("perjalanan yang dibatalkan, kota yang dinonaktifkan, dan titik naik kota lain ditolak", async () => {
    const [titikSidikalang] = await db.select().from(titikNaik).where(eq(titikNaik.kotaId, dasar.kotaId.Sidikalang));
    const salahTitik = (await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A"], { titikNaikId: titikSidikalang!.id }))) as GalatValidasi;
    expect(Object.keys(salahTitik.kolom)).toEqual(["titikNaikId"]);

    await db.update(kota).set({ aktif: false }).where(eq(kota.id, dasar.kotaId.Sidikalang));
    try {
      expect(((await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A"]))) as GalatAturan).message).toContain("tidak dilayani");
    } finally {
      await db.update(kota).set({ aktif: true }).where(eq(kota.id, dasar.kotaId.Sidikalang));
    }

    await db.update(perjalanan).set({ status: "dibatalkan" }).where(eq(perjalanan.id, perjalananId));
    expect(((await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A"]))) as GalatAturan).message).toContain("dibatalkan");
    expect(await db.$count(pesanan)).toBe(0);
  });
});

describe("Aturan 9 dan 11: hanya pemilik yang bisa membuka pesanan", () => {
  it("Aturan 11: pesanan orang lain tidak bisa dilihat, dibayar, dibatalkan, atau dikirim ulang, dan jawabannya sama dengan kode yang tidak ada", async () => {
    const milik = await pesan(perjalananId, MDN, SDK, ["1A"]);
    await bayarLunas(milik);
    // Tamu tanpa cookie, tamu lain, akun penumpang lain, akun admin, dan bukti akses dengan versi yang salah.
    const orangLain = [TAMU, tamu(), await akunPenumpangUji(), { ...tamu(), aktor: await buatAktor("admin") }, { ...tamu(), akses: [{ kode: milik.kode, versi: milik.versiAkses + 1 }] }];
    const sebelum = await potret();

    for (const pemesan of orangLain) {
      for (const kode of [milik.kode, "ZZZZZZZ"]) {
        const semua = [
          () => ambilPesanan(pemesan, kode),
          () => mulaiPembayaran(pemesan, kode, { metode: "qris" }),
          () => periksaPembayaran(pemesan, kode),
          () => pratinjauBatal(pemesan, kode),
          () => batalkanPesanan(pemesan, kode, { nilaiDisetujui: 0 }),
          () => kirimUlangTiket(pemesan, kode, { kanal: "email" }),
        ];
        for (const aksi of semua) {
          const galat = (await galatDari(aksi)) as GalatAksesPesanan;
          expect(galat).toBeInstanceOf(GalatAksesPesanan);
          expect(galat.kode).toBe("PERLU_BUKTI");
        }
      }
    }
    expect(await potret()).toEqual(sebelum);
    // Pemiliknya sendiri tetap bisa.
    expect((await ambilPesanan(milik.pemesan, milik.kode)).status).toBe("terbit");
  });

  it("Aturan 11: akun pemilik bisa membuka pesanannya dari peramban mana pun; akun lain tidak", async () => {
    const akun = await akunPenumpangUji();
    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { pemesan: akun });
    // Peramban lain: tanpa cookie akses, hanya sesi akun.
    expect((await ambilPesanan({ ...tamu(), aktor: akun.aktor }, p.kode)).kode).toBe(p.kode);
    expect(await galatDari(async () => ambilPesanan(await akunPenumpangUji(), p.kode))).toBeInstanceOf(GalatAksesPesanan);
  });

  it("P-08 tamu membuka pesanan dengan kode booking ditambah email, atau ditambah nomor telepon", async () => {
    const kontak = { nama: "Budi Sitorus", email: "budi@tes.lokal", telepon: "081234567891" };
    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { kontak });
    const ip = { ip: "10.0.0.1" };

    expect(await bukaPesananTamu({ kode: p.kode.toLowerCase(), kontak: " Budi@Tes.Lokal " }, ip)).toEqual({ kode: p.kode, versi: p.versiAkses });
    expect(await bukaPesananTamu({ kode: `${p.kode.slice(0, 3)} ${p.kode.slice(3)}`, kontak: "0812 3456 7891" }, ip)).toEqual({ kode: p.kode, versi: p.versiAkses });
    expect(await bukaPesananTamu({ kode: p.kode, kontak: "+6281234567891" }, ip)).toEqual({ kode: p.kode, versi: p.versiAkses });

    // Bukti itu yang membuka pesanan untuk tamu.
    const bukti = await bukaPesananTamu({ kode: p.kode, kontak: kontak.email }, ip);
    expect((await ambilPesanan({ ...tamu(), akses: [bukti] }, p.kode)).email).toBe("budi@tes.lokal");
  });

  it("Aturan 9: kontak yang salah dan kode yang tidak ada dijawab dengan pesan yang sama", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const salahKontak = (await galatDari(() => bukaPesananTamu({ kode: p.kode, kontak: "lain@tes.lokal" }, { ip: "10.0.0.2" }))) as GalatAturan;
    const salahKode = (await galatDari(() => bukaPesananTamu({ kode: "ZZZZZZZ", kontak: "lain@tes.lokal" }, { ip: "10.0.0.3" }))) as GalatAturan;
    expect(salahKontak).toBeInstanceOf(GalatAturan);
    expect(salahKontak.message).toBe(salahKode.message);
    expect(salahKontak.kolom).toEqual(salahKode.kolom);
  });

  it("Aturan 9: percobaan dibatasi per kode booking dari satu alamat: setelah 5 kali salah, kontak yang benar pun ditolak sementara dari alamat itu", async () => {
    const kontak = kontakUji();
    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { kontak });
    for (let i = 0; i < 5; i++) {
      expect(((await galatDari(() => bukaPesananTamu({ kode: p.kode, kontak: `tebak${i}@tes.lokal` }, { ip: "10.1.0.1" }))) as GalatAturan).message).toContain("tidak cocok");
    }
    const tertutup = (await galatDari(() => bukaPesananTamu({ kode: p.kode, kontak: kontak.email }, { ip: "10.1.0.1" }))) as GalatAturan;
    expect(tertutup.message).toContain("Terlalu banyak percobaan untuk kode ini");
  });

  it("Aturan 9: orang yang hanya tahu kode booking tidak bisa mengunci pemiliknya: sesudah 5 tebakan salah dari alamat lain, pemilik tetap bisa membuka", async () => {
    const kontak = kontakUji();
    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { kontak });
    for (let i = 0; i < 5; i++) await galatDari(() => bukaPesananTamu({ kode: p.kode, kontak: `tebak${i}@tes.lokal` }, { ip: "10.1.0.1" }));
    expect((await bukaPesananTamu({ kode: p.kode, kontak: kontak.email }, { ip: "10.1.0.99" })).kode).toBe(p.kode);
  });

  it("Aturan 9: tebakan dari banyak alamat tetap berhenti: 50 kali salah untuk satu kode menutupnya sementara dari alamat mana pun", async () => {
    const kontak = kontakUji();
    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { kontak });
    for (let i = 0; i < 50; i++) {
      expect(((await galatDari(() => bukaPesananTamu({ kode: p.kode, kontak: `tebak${i}@tes.lokal` }, { ip: `10.1.${1 + Math.floor(i / 200)}.${i + 1}` }))) as GalatAturan).message).toContain("tidak cocok");
    }
    const tertutup = (await galatDari(() => bukaPesananTamu({ kode: p.kode, kontak: kontak.email }, { ip: "10.1.9.99" }))) as GalatAturan;
    expect(tertutup.message).toContain("Terlalu banyak percobaan untuk kode ini. Coba lagi");
  });

  it("Aturan 9: percobaan dibatasi per alamat IP: 10 percobaan dalam 15 menit", async () => {
    for (let i = 0; i < 10; i++) {
      await galatDari(() => bukaPesananTamu({ kode: `ABCDEF${"23456789AB"[i]}`, kontak: "tebak@tes.lokal" }, { ip: "10.2.0.1" }));
    }
    const galat = (await galatDari(() => bukaPesananTamu({ kode: "ABCDEFG", kontak: "tebak@tes.lokal" }, { ip: "10.2.0.1" }))) as GalatAturan;
    expect(galat.message).toContain("Terlalu banyak percobaan. Coba lagi dalam");
    // Alamat lain tidak ikut terkunci.
    expect(((await galatDari(() => bukaPesananTamu({ kode: "ABCDEFG", kontak: "tebak@tes.lokal" }, { ip: "10.2.0.2" }))) as GalatAturan).message).toContain("tidak cocok");
  });

  it("P-08 riwayat akun hanya berisi pesanan akun itu", async () => {
    const akun = await akunPenumpangUji();
    const a = await pesan(perjalananId, MDN, SDK, ["1A", "1B"], { pemesan: akun });
    await pesan(perjalananId, MDN, SDK, ["2A"]);
    await pesan(perjalananId, MDN, SDK, ["3A"], { pemesan: await akunPenumpangUji() });

    const riwayat = await daftarPesananSaya(akun);
    expect(riwayat).toHaveLength(1);
    expect(riwayat[0]).toMatchObject({ kode: a.kode, status: "menunggu_bayar", kotaNaik: "Medan", kotaTurun: "Sidikalang", jumlahKursi: 2, total: 300_000 });
    expect(riwayat[0]!.berangkatPada).toEqual(wibKeUtc(TANGGAL, "08:30"));
    expect(await galatDari(() => daftarPesananSaya(tamu()))).toMatchObject({ kode: "BELUM_MASUK" });
  });

  it("P-07 rincian pesanan: QR hanya ada setelah tiket terbit", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const sebelum = await ambilPesanan(p.pemesan, p.kode);
    expect(sebelum.status).toBe("menunggu_bayar");
    expect(sebelum.tiket.map((t) => t.tokenQr)).toEqual([null]);

    await bayarLunas(p);
    const sesudah = await ambilPesanan(denganAkses(tamu(), p), p.kode);
    expect(sesudah.status).toBe("terbit");
    expect(sesudah.tiket[0]!.tokenQr).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(sesudah).toMatchObject({
      kotaNaik: { nama: "Medan" },
      kotaTurun: { nama: "Sidikalang" },
      titikNaik: { nama: "Loket Medan" },
      titikTurun: { nama: "Loket Sidikalang" },
      berangkatPada: wibKeUtc(TANGGAL, "08:30"),
      tibaPada: wibKeUtc(TANGGAL, "13:30"),
      total: 150_000,
      metodeLunas: "qris",
    });
  });
});
