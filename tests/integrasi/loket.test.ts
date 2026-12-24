/**
 * O-03: penjualan tunai di loket dan agen dengan stok kursi yang sama dengan web.
 * Tes wajib Tahap 3: loket dan web berebut kursi yang sama, hanya satu yang berhasil.
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { logAudit, pembayaran, pengiriman, pesanan, tiket } from "@/db/skema";
import { GalatAplikasi, GalatAturan, GalatKursiDiambil, GalatTidakDitemukan, GalatValidasi } from "@/lib/galat";
import { wibKeUtc } from "@/lib/waktu";
import type { Aktor } from "@/server/izin";
import { ambilPenjualanLoket, cariUntukLoket, daftarPenjualanLoket, jualDiLoket, pilihanLoket, ruasUntukLoket } from "@/server/layanan/loket";
import { mulaiPembayaran } from "@/server/layanan/pembayaran";
import { cariPerjalanan, rincianRuas } from "@/server/layanan/pencarian";
import { ambilPesanan, bukaPesananTamu } from "@/server/layanan/pesanan";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, potret, type DataDasar } from "./bantuan";
import { jualLoket, masukanLoket, pesanUntuk } from "./bantuan-operasional";
import { denganAkses, kontakUji, kosongkanPenjualan, kursiGanda, pembayaranDari, pesan, pesananDari, tamu, tiketDari } from "./bantuan-penjualan";

const [KNO, MDN, SDK, DSG] = [0, 1, 2, 3] as const;
const TANGGAL = hari(5);
const MENIT = 60_000;
/** Bus meninggalkan Medan 08.30 dan Sidikalang 13.45. */
const BERANGKAT_MEDAN = wibKeUtc(TANGGAL, "08:30");
const BERANGKAT_SIDIKALANG = wibKeUtc(TANGGAL, "13:45");

let dasar: DataDasar;
let petugas: Aktor;
let petugasLain: Aktor;
let admin: Aktor;
let perjalananId: number;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  petugas = await buatAktor("loket", { nama: "Sari Loket" });
  petugasLain = await buatAktor("loket", { nama: "Togar Agen" });
  admin = await buatAktor("admin");
});

beforeEach(async () => {
  await kosongkanPenjualan();
  ({ perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL }));
});

describe("O-03 penjualan tunai di loket", () => {
  it("O-03 penjualan loket langsung terbit: uang tunai dicatat atas nama petugas, tiket terjual, harga dihitung server", async () => {
    const jual = await jualLoket(petugas, perjalananId, MDN, SDK, ["3B", "3A"], { nama: ["Butet Sinaga", "Ucok Sinaga"], uang: 500_000 });
    expect(jual).toMatchObject({ total: 300_000, uangDiterima: 500_000, kembalian: 200_000, kursi: ["3A", "3B"] });

    const p = await pesananDari(jual.kode);
    expect(p).toMatchObject({ kanal: "loket", status: "terbit", petugasId: petugas.id, penggunaId: null, email: null, subtotal: 300_000, biayaLayanan: 0, total: 300_000 });
    expect(p.terbitPada).not.toBeNull();

    // ATURAN 3 untuk loket: konfirmasi dari petugas yang mencatat uang tunai.
    expect(await pembayaranDari(jual.kode)).toMatchObject([{ penyedia: "loket", metode: "tunai", nilai: 300_000, status: "lunas", sumberKonfirmasi: "loket", petugasId: petugas.id }]);
    const daftar = await tiketDari(jual.kode);
    expect(daftar.map((t) => [t.nomorKursi, t.namaPenumpang, t.status, t.harga, t.kunciKedaluwarsaPada])).toEqual([
      ["3A", "Ucok Sinaga", "terjual", 150_000, null],
      ["3B", "Butet Sinaga", "terjual", 150_000, null],
    ]);
    // ATURAN 10: isi QR token acak, berbeda per tiket.
    expect(new Set(daftar.map((t) => t.tokenQr)).size).toBe(2);
    expect(daftar.every((t) => /^[A-Za-z0-9_-]{16,}$/.test(t.tokenQr))).toBe(true);
  });

  it("O-03 kursi yang terjual di loket langsung tertutup di web untuk ruas yang tumpang tindih, dan tetap dijual di ruas lain", async () => {
    await jualLoket(petugas, perjalananId, MDN, SDK, ["1A"]);

    // Denah di web: 1A terisi untuk ruas yang bersinggungan dengan Medan-Sidikalang.
    const terisi = async (naik: number, turun: number) => (await rincianRuas({ perjalananId, urutanNaik: naik, urutanTurun: turun }))!.denah.kursi.find((k) => k.nomor === "1A")!.terisi;
    expect(await terisi(MDN, SDK)).toBe(true);
    expect(await terisi(KNO, DSG)).toBe(true);
    expect(await terisi(KNO, MDN)).toBe(false);
    expect(await terisi(SDK, DSG)).toBe(false);

    expect(await galatDari(() => pesan(perjalananId, KNO, DSG, ["1A"]))).toBeInstanceOf(GalatKursiDiambil);
    expect(await galatDari(() => pesan(perjalananId, MDN, SDK, ["1A"]))).toBeInstanceOf(GalatKursiDiambil);
    // Ruas yang tidak bersinggungan: kursi yang sama masih bisa dijual, di web maupun di loket.
    await pesan(perjalananId, KNO, MDN, ["1A"]);
    await jualLoket(petugasLain, perjalananId, SDK, DSG, ["1A"]);
    expect(await kursiGanda(perjalananId)).toBe(0);

    // Sisa kursi di hasil pencarian web ikut berkurang.
    const cari = await cariPerjalanan({ asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang, tanggal: TANGGAL });
    expect(cari.perjalanan[0]).toMatchObject({ sisaKursi: 27, jumlahKursi: 28 });
  });

  it("O-03 loket dan web berebut kursi yang sama: hanya satu yang berhasil", async () => {
    const menang = { loket: 0, web: 0 };
    // Tujuh putaran: satu kursi per baris denah (1C sampai 7C).
    for (let putaran = 0; putaran < 7; putaran++) {
      const kursi = `${putaran + 1}C`;
      // Selang-seling siapa yang berangkat lebih dulu, supaya kedua urutan teruji.
      const lomba = [() => jualLoket(petugas, perjalananId, MDN, SDK, [kursi]), () => pesan(perjalananId, KNO, SDK, [kursi])];
      const [a, b] = await Promise.allSettled(putaran % 2 === 0 ? [lomba[0]!(), lomba[1]!()] : [lomba[1]!(), lomba[0]!()]);
      const [loket, web] = putaran % 2 === 0 ? [a!, b!] : [b!, a!];

      expect([loket.status, web.status].filter((s) => s === "fulfilled")).toHaveLength(1);
      const kalah = loket.status === "rejected" ? loket : web.status === "rejected" ? web : null;
      expect(kalah?.reason).toBeInstanceOf(GalatKursiDiambil);
      menang[loket.status === "fulfilled" ? "loket" : "web"] += 1;

      // Tepat satu tiket aktif untuk kursi itu, dan tidak ada baris yatim dari pihak yang kalah.
      const aktif = (await db.select().from(tiket).where(eq(tiket.nomorKursi, kursi))).filter((t) => t.status === "terkunci" || t.status === "terjual");
      expect(aktif).toHaveLength(1);
      expect(aktif[0]!.status).toBe(loket.status === "fulfilled" ? "terjual" : "terkunci");
    }
    expect(menang.loket + menang.web).toBe(7);
    expect(await db.$count(pesanan)).toBe(7);
    expect(await db.$count(pembayaran, eq(pembayaran.penyedia, "loket"))).toBe(menang.loket);
    expect(await kursiGanda(perjalananId)).toBe(0);
  });

  it("O-03 banyak loket dan banyak pembeli web berebut satu kursi sekaligus: tepat satu yang berhasil", async () => {
    const hasil = await Promise.allSettled([
      ...Array.from({ length: 6 }, (_, i) => jualLoket(i % 2 === 0 ? petugas : petugasLain, perjalananId, MDN, DSG, ["5D"])),
      ...Array.from({ length: 6 }, () => pesan(perjalananId, KNO, SDK, ["5D"])),
    ]);
    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    for (const h of hasil) if (h.status === "rejected") expect(h.reason).toBeInstanceOf(GalatKursiDiambil);
    expect(await db.$count(pesanan)).toBe(1);
    expect(await kursiGanda(perjalananId)).toBe(0);
  });

  it("O-03 loket tetap menjual setelah penjualan web tutup, sampai bus meninggalkan kota naik", async () => {
    // 30 menit sebelum bus meninggalkan Medan: web sudah tutup (batas 60 menit), loket masih menjual.
    const sekarang = new Date(BERANGKAT_MEDAN.getTime() - 30 * MENIT);
    expect(await galatDari(() => pesan(perjalananId, MDN, SDK, ["2A"], { sekarang }))).toBeInstanceOf(GalatAturan);
    const cariWeb = await cariPerjalanan({ asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang, tanggal: TANGGAL }, { sekarang });
    expect(cariWeb.perjalanan[0]).toMatchObject({ bisaDipesan: false, alasan: "tutup_web" });
    const cariLoket = await cariUntukLoket(petugas, { asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang, tanggal: TANGGAL }, { sekarang });
    expect(cariLoket.perjalanan[0]).toMatchObject({ bisaDipesan: true, alasan: null });
    expect((await ruasUntukLoket(petugas, { perjalananId, urutanNaik: MDN, urutanTurun: SDK }, { sekarang }))!.bisaDipesan).toBe(true);

    const jual = await jualLoket(petugas, perjalananId, MDN, SDK, ["2A"], { sekarang });
    expect((await pesananDari(jual.kode)).status).toBe("terbit");

    // Satu menit sebelum berangkat masih bisa; tepat saat bus berangkat dari Medan tidak lagi.
    await jualLoket(petugas, perjalananId, MDN, SDK, ["2B"], { sekarang: new Date(BERANGKAT_MEDAN.getTime() - MENIT) });
    const terlambat = await galatDari(() => jualLoket(petugas, perjalananId, MDN, SDK, ["2C"], { sekarang: BERANGKAT_MEDAN }));
    expect(terlambat).toBeInstanceOf(GalatAturan);
    // Bus belum sampai Sidikalang: loket di sana masih menjual ruas Sidikalang-Dolok Sanggul.
    await jualLoket(petugasLain, perjalananId, SDK, DSG, ["2C"], { sekarang: new Date(BERANGKAT_MEDAN.getTime() + 60 * MENIT) });
    expect(await galatDari(() => jualLoket(petugasLain, perjalananId, SDK, DSG, ["2D"], { sekarang: new Date(BERANGKAT_SIDIKALANG.getTime() + MENIT) }))).toBeInstanceOf(GalatAturan);
  });

  it("O-03 masa jual, kursi di luar denah, dan titik naik kota lain tetap ditolak di loket", async () => {
    // Masa jual 30 hari berlaku juga di loket.
    const jauh = await buatPerjalanan(dasar, { tanggal: hari(45), jam: "12:00" });
    expect(await galatDari(() => jualLoket(petugas, jauh.perjalananId, MDN, SDK, ["1A"]))).toBeInstanceOf(GalatAturan);
    expect(await galatDari(() => jualLoket(petugas, perjalananId, MDN, SDK, ["9Z"]))).toBeInstanceOf(GalatValidasi);
    const salahTitik = { ...(await masukanLoket(perjalananId, MDN, SDK, ["1A"])), titikNaikId: (await masukanLoket(perjalananId, KNO, SDK, ["1A"])).titikNaikId };
    expect(await galatDari(() => jualDiLoket(petugas, salahTitik))).toBeInstanceOf(GalatValidasi);
    expect(await galatDari(() => jualLoket(petugas, perjalananId, MDN, SDK, ["1A", "1A"]))).toBeInstanceOf(GalatValidasi);
    expect(await galatDari(() => jualLoket(petugas, perjalananId, MDN, SDK, ["1A", "1B", "1C", "1D", "2A"]))).toBeInstanceOf(GalatValidasi);
    expect(await db.$count(pesanan)).toBe(0);
  });

  it("O-03 uang kurang dan total yang berbeda dari hitungan server ditolak tanpa menyimpan apa pun", async () => {
    const sebelum = await potret();
    const kurang = await galatDari(() => jualLoket(petugas, perjalananId, MDN, SDK, ["4A"], { uang: 100_000 }));
    expect(kurang).toBeInstanceOf(GalatValidasi);
    expect((kurang as GalatValidasi).kolom.uangDiterima?.[0]).toContain("kurang");

    // ATURAN 6: harga dihitung server. Total kiriman layar yang tidak cocok ditolak.
    const beda = await galatDari(() => jualLoket(petugas, perjalananId, MDN, SDK, ["4A"], { total: 1_000, uang: 1_000 }));
    expect(beda).toBeInstanceOf(GalatAplikasi);
    expect((beda as GalatAplikasi).kode).toBe("HARGA_BERUBAH");
    expect(await potret()).toEqual(sebelum);
  });

  it("O-03 tombol jual yang tertekan dua kali hanya membuat satu penjualan", async () => {
    const masukan = await masukanLoket(perjalananId, MDN, SDK, ["6A"], { kunciIdempoten: randomUUID() });
    const [a, b] = await Promise.all([jualDiLoket(petugas, masukan), jualDiLoket(petugas, masukan)]);
    expect(a.kode).toBe(b.kode);
    const lagi = await jualDiLoket(petugas, masukan);
    expect(lagi.kode).toBe(a.kode);
    expect(await db.$count(pesanan)).toBe(1);
    expect(await db.$count(pembayaran)).toBe(1);
    expect(await db.$count(tiket)).toBe(1);
    // Kunci yang sama dipakai petugas lain bukan kiriman ulang: ditolak.
    expect(await galatDari(() => jualDiLoket(petugasLain, masukan))).toBeInstanceOf(GalatValidasi);
  });

  it("O-03 e-tiket loket dikirim ke WhatsApp, dan ke email hanya bila pembeli memberikannya", async () => {
    const tanpaEmail = kontakUji();
    const satu = await jualLoket(petugas, perjalananId, MDN, SDK, ["6B"], { pembeli: { nama: "Pak Sihombing", telepon: tanpaEmail.telepon, email: null } });
    const kirimSatu = await db.select().from(pengiriman).where(eq(pengiriman.pesananId, (await pesananDari(satu.kode)).id));
    expect(kirimSatu.map((k) => [k.kanal, k.jenis, k.status])).toEqual([["whatsapp", "tiket", "terkirim"]]);
    expect((await pesanUntuk(tanpaEmail.telepon)).map((m) => m.kanal)).toEqual(["whatsapp"]);

    const denganEmail = kontakUji();
    const dua = await jualLoket(petugas, perjalananId, MDN, SDK, ["6C"], { pembeli: { nama: "Bu Nainggolan", telepon: denganEmail.telepon, email: `  ${denganEmail.email.toUpperCase()} ` } });
    expect((await pesananDari(dua.kode)).email).toBe(denganEmail.email);
    const kirimDua = await db.select().from(pengiriman).where(eq(pengiriman.pesananId, (await pesananDari(dua.kode)).id));
    expect(kirimDua.map((k) => k.kanal).sort()).toEqual(["email", "whatsapp"]);
    expect(await pesanUntuk(denganEmail.email)).toHaveLength(1);

    // Email yang salah bentuk ditolak, nomor telepon wajib.
    expect(await galatDari(() => jualLoket(petugas, perjalananId, MDN, SDK, ["6D"], { pembeli: { nama: "Salah Email", telepon: kontakUji().telepon, email: "bukan-email" } }))).toBeInstanceOf(GalatValidasi);
    expect(await galatDari(() => jualLoket(petugas, perjalananId, MDN, SDK, ["6D"], { pembeli: { nama: "Tanpa Telepon", telepon: "", email: null } }))).toBeInstanceOf(GalatValidasi);
  });

  it("O-03 petugas hanya melihat penjualannya sendiri; admin melihat semua petugas", async () => {
    const milikSari = await jualLoket(petugas, perjalananId, MDN, SDK, ["1A", "1B"]);
    const milikTogar = await jualLoket(petugasLain, perjalananId, KNO, MDN, ["7A"]);
    const dariAdmin = await jualLoket(admin, perjalananId, SDK, DSG, ["7B"]);

    const sari = await daftarPenjualanLoket(petugas);
    expect(sari).toMatchObject({ semuaPetugas: false, jumlahTiket: 2, tunai: 300_000 });
    expect(sari.baris.map((b) => b.kode)).toEqual([milikSari.kode]);
    expect(sari.baris[0]).toMatchObject({ kotaNaik: "Medan", kotaTurun: "Sidikalang", kursi: ["1A", "1B"], total: 300_000, status: "terbit", petugas: "Sari Loket" });

    const togar = await daftarPenjualanLoket(petugasLain);
    expect(togar.baris.map((b) => b.kode)).toEqual([milikTogar.kode]);
    expect(togar.tunai).toBe(50_000);

    const semua = await daftarPenjualanLoket(admin);
    expect(semua).toMatchObject({ semuaPetugas: true, jumlahTiket: 4, tunai: 410_000 });
    expect(semua.baris.map((b) => b.kode).sort()).toEqual([milikSari.kode, milikTogar.kode, dariAdmin.kode].sort());
    // Tanggal lain: kosong.
    expect((await daftarPenjualanLoket(petugas, { tanggal: hari(-1) })).baris).toEqual([]);

    // Rincian untuk cetak: milik sendiri bisa, milik petugas lain dijawab seperti tidak ada.
    const cetak = await ambilPenjualanLoket(petugas, milikSari.kode.toLowerCase());
    expect(cetak).toMatchObject({ kode: milikSari.kode, kanal: "loket", status: "terbit", metodeLunas: "tunai", total: 300_000 });
    expect(cetak.tiket.map((t) => t.nomorKursi)).toEqual(["1A", "1B"]);
    expect(await galatDari(() => ambilPenjualanLoket(petugas, milikTogar.kode))).toBeInstanceOf(GalatTidakDitemukan);
    expect(await galatDari(() => ambilPenjualanLoket(petugas, "TIDAKADA"))).toBeInstanceOf(GalatTidakDitemukan);
    expect((await ambilPenjualanLoket(admin, milikTogar.kode)).kode).toBe(milikTogar.kode);

    // Pesanan web tidak bisa dibuka lewat layar loket.
    const web = await pesan(perjalananId, MDN, SDK, ["2A"]);
    expect(await galatDari(() => ambilPenjualanLoket(admin, web.kode))).toBeInstanceOf(GalatTidakDitemukan);
  });

  it("O-03 pilihan kota loket memuat kota tugas petugas sebagai kota asal bawaan", async () => {
    const pilihan = await pilihanLoket({ ...petugas, kotaTugasId: dasar.kotaId.Medan });
    expect(pilihan.kotaTugasId).toBe(dasar.kotaId.Medan);
    expect(pilihan.kota.map((k) => k.nama)).toContain("Sidikalang");
    // Kota tugas bukan pembatas: petugas Medan tetap bisa menjual ruas dari kota lain (agen).
    await jualLoket({ ...petugas, kotaTugasId: dasar.kotaId.Medan }, perjalananId, SDK, DSG, ["4D"]);
  });

  it("O-03 pesanan loket dibuka penumpang dengan kode booking dan nomor telepon, dan tidak bisa dibayar lewat gateway", async () => {
    const pembeli = kontakUji();
    const jual = await jualLoket(petugas, perjalananId, MDN, SDK, ["5A"], { pembeli: { nama: "Pak Purba", telepon: pembeli.telepon, email: null } });
    const bukti = await bukaPesananTamu({ kode: jual.kode, kontak: pembeli.telepon }, { ip: "10.0.0.9" });
    expect(bukti.kode).toBe(jual.kode);
    // Tanpa email di pesanan, membuka dengan email apa pun ditolak.
    expect(await galatDari(() => bukaPesananTamu({ kode: jual.kode, kontak: "siapa@tes.lokal" }, { ip: "10.0.0.9" }))).toBeInstanceOf(GalatAturan);

    const pemilik = denganAkses(tamu(), { kode: bukti.kode, versiAkses: bukti.versi });
    const rincian = await ambilPesanan(pemilik, jual.kode);
    expect(rincian).toMatchObject({ kanal: "loket", status: "terbit", email: null, metodeLunas: "tunai" });
    expect(await galatDari(() => mulaiPembayaran(pemilik, jual.kode, { metode: "qris" }))).toBeInstanceOf(GalatAplikasi);
    expect(await db.$count(pembayaran)).toBe(1);
  });

  it("O-03 penjualan loket tercatat di log audit atas nama petugasnya", async () => {
    const jual = await jualLoket(petugas, perjalananId, MDN, SDK, ["7C"]);
    const log = await db.select().from(logAudit).where(eq(logAudit.entitasId, jual.kode));
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ aksi: "tambah", entitasId: jual.kode, pelakuId: petugas.id, pelakuPeran: "loket" });
    expect(log[0]!.ringkasan).toContain("Medan – Sidikalang");
    expect(log[0]!.sesudah).toMatchObject({ kursi: ["7C"], total: 150_000 });
  });
});

describe("O-03 batasan basis data untuk uang tunai", () => {
  const batasanDari = async (aksi: () => Promise<unknown>) => {
    const galat = (await galatDari(aksi)) as { cause?: { constraint_name?: string }; constraint_name?: string };
    return galat.cause?.constraint_name ?? galat.constraint_name;
  };

  it("O-03 uang tunai hanya bisa dicatat lewat loket atas nama petugas, dan pesanan loket wajib punya petugas", async () => {
    const jual = await jualLoket(petugas, perjalananId, MDN, SDK, ["1D"]);
    const p = await pesananDari(jual.kode);
    const dasarBayar = { pesananId: p.id, nilai: 150_000, status: "lunas" as const, kedaluwarsaPada: new Date(), lunasPada: new Date() };
    // Tunai lewat gateway, tunai tanpa petugas, dan gateway yang mengaku dikonfirmasi loket: semuanya ditolak.
    expect(await batasanDari(() => db.insert(pembayaran).values({ ...dasarBayar, penyedia: "tiruan", metode: "tunai", referensi: "X-1", sumberKonfirmasi: "webhook" }))).toBe("pembayaran_tunai_loket");
    expect(await batasanDari(() => db.insert(pembayaran).values({ ...dasarBayar, penyedia: "loket", metode: "tunai", referensi: "X-2", sumberKonfirmasi: "loket" }))).toBe("pembayaran_tunai_loket");
    expect(await batasanDari(() => db.insert(pembayaran).values({ ...dasarBayar, penyedia: "tiruan", metode: "qris", referensi: "X-3", sumberKonfirmasi: "loket" }))).toBe("pembayaran_sumber_loket");
    expect(await batasanDari(() => db.update(pesanan).set({ petugasId: null }).where(eq(pesanan.id, p.id)))).toBe("pesanan_loket_berpetugas");
    // Pesanan web wajib beremail (Aturan 8); hanya loket yang boleh tanpa email.
    const web = await pesan(perjalananId, MDN, SDK, ["2D"]);
    expect(await batasanDari(() => db.update(pesanan).set({ email: null }).where(eq(pesanan.kodeBooking, web.kode)))).toBe("pesanan_web_beremail");
  });
});
