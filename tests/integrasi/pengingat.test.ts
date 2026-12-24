/**
 * P-10: pengingat keberangkatan terkirim 24 jam dan 3 jam sebelum berangkat.
 *
 * Acuan waktunya jam berangkat bus dari kota naik penumpang. Pengingat memakai antrean
 * pengiriman yang sama dengan e-tiket: email dan WhatsApp, dengan SMS sebagai cadangan WhatsApp.
 */
import { asc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { pengiriman, peringatan, perjalanan, pesanan, pesanTiruan } from "@/db/skema";
import { tambahMenit, wibKeUtc } from "@/lib/waktu";
import type { Aktor } from "@/server/izin";
import { antrekanPengingat, PENGINGAT, prosesAntrean } from "@/server/layanan/pengiriman";
import { batalkanPesanan } from "@/server/layanan/pesanan";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, hari, kosongkan, type DataDasar } from "./bantuan";
import { jualLoket } from "./bantuan-operasional";
import { bayarLunas, kosongkanPenjualan, pesan, pesananDari } from "./bantuan-penjualan";

const [KNO, MDN, SDK, DSG] = [0, 1, 2, 3] as const;
const TANGGAL = hari(5);
/** Bus meninggalkan Kualanamu 07.00, Medan 08.30, dan Sidikalang 13.45. */
const BERANGKAT_KNO = wibKeUtc(TANGGAL, "07:00");
const BERANGKAT_MDN = wibKeUtc(TANGGAL, "08:30");
const BERANGKAT_SDK = wibKeUtc(TANGGAL, "13:45");
const JAM = 60;

let dasar: DataDasar;
let petugas: Aktor;
let perjalananId: number;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  petugas = await buatAktor("loket");
});

beforeEach(async () => {
  await kosongkanPenjualan();
  ({ perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL }));
});

async function pesananTerbit(naik: number, turun: number, kursi: string[], kontak?: { nama: string; email: string; telepon: string }) {
  const p = await pesan(perjalananId, naik, turun, kursi, kontak ? { kontak } : {});
  await bayarLunas(p);
  // E-tiketnya dikirim dulu, supaya antrean yang tersisa hanya pengingat.
  const id = (await pesananDari(p.kode)).id;
  await prosesAntrean({ pesananId: id });
  await db.delete(pesanTiruan);
  return { ...p, id };
}

const pengingatDari = (pesananId: string) =>
  db
    .select()
    .from(pengiriman)
    .where(eq(pengiriman.pesananId, pesananId))
    .orderBy(asc(pengiriman.id))
    .then((baris) => baris.filter((b) => b.jenis.startsWith("pengingat_")));
const kotakKeluar = () => db.select().from(pesanTiruan).orderBy(asc(pesanTiruan.id));

describe("P-10 pengingat keberangkatan", () => {
  it("P-10 pengingat 24 jam diantrekan tepat 24 jam sebelum berangkat, lewat email dan WhatsApp, dan isinya memuat jam, titik naik, kursi, dan tautan tiket", async () => {
    const p = await pesananTerbit(KNO, DSG, ["3A", "3B"]);

    // Satu menit sebelum jatuh tempo: belum ada.
    expect(await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_KNO, -24 * JAM - 1) })).toEqual({ pengingat_24: 0, pengingat_3: 0 });
    expect(await pengingatDari(p.id)).toEqual([]);

    const saat = tambahMenit(BERANGKAT_KNO, -24 * JAM);
    expect(await antrekanPengingat({ sekarang: saat })).toEqual({ pengingat_24: 1, pengingat_3: 0 });
    const antre = await pengingatDari(p.id);
    expect(antre.map((b) => [b.jenis, b.kanal, b.status, b.pemicu])).toEqual([
      ["pengingat_24", "email", "antre", "otomatis"],
      ["pengingat_24", "whatsapp", "antre", "otomatis"],
    ]);
    // Bahan isi pesan tidak disimpan di antrean: isinya dibangun dari pesanan saat dikirim.
    expect(antre.every((b) => b.data === null)).toBe(true);

    expect(await prosesAntrean({ sekarang: saat })).toEqual({ terkirim: 2, gagal: 0, ditunda: 0 });
    const keluar = await kotakKeluar();
    expect(keluar.map((k) => k.kanal).sort()).toEqual(["email", "whatsapp"]);
    const email = keluar.find((k) => k.kanal === "email")!;
    expect(email.subjek).toBe(`Horas Trans ${p.kode}: Pengingat keberangkatan`);
    for (const k of keluar) {
      expect(k.isi).toContain("Pengingat: bus Kualanamu – Dolok Sanggul Anda berangkat");
      expect(k.isi).toContain("07.00 WIB");
      expect(k.isi).toContain("Titik naik: Loket Kualanamu, Jl. Contoh Kualanamu.");
      expect(k.isi).toContain("Kursi: 3A, 3B.");
      expect(k.isi).toContain(`/t/${p.kode}`);
      expect(k.lampiran).toBeNull();
    }
  });

  it("P-10 pengingat 3 jam diantrekan 3 jam sebelum berangkat, terpisah dari pengingat 24 jam", async () => {
    const p = await pesananTerbit(KNO, DSG, ["4A"]);
    await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_KNO, -24 * JAM) });
    await prosesAntrean({ sekarang: tambahMenit(BERANGKAT_KNO, -24 * JAM) });

    expect(await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_KNO, -3 * JAM - 1) })).toEqual({ pengingat_24: 0, pengingat_3: 0 });
    const saat = tambahMenit(BERANGKAT_KNO, -3 * JAM);
    expect(await antrekanPengingat({ sekarang: saat })).toEqual({ pengingat_24: 0, pengingat_3: 1 });
    expect(await prosesAntrean({ sekarang: saat })).toEqual({ terkirim: 2, gagal: 0, ditunda: 0 });

    expect((await pengingatDari(p.id)).map((b) => [b.jenis, b.kanal, b.status])).toEqual([
      ["pengingat_24", "email", "terkirim"],
      ["pengingat_24", "whatsapp", "terkirim"],
      ["pengingat_3", "email", "terkirim"],
      ["pengingat_3", "whatsapp", "terkirim"],
    ]);
  });

  it("P-10 tiap pengingat hanya sekali per pesanan, walaupun worker memeriksa berulang atau jalan ganda bersamaan", async () => {
    const p = await pesananTerbit(MDN, SDK, ["5A"]);
    const saat = tambahMenit(BERANGKAT_MDN, -24 * JAM + 5);

    const serentak = await Promise.all([antrekanPengingat({ sekarang: saat }), antrekanPengingat({ sekarang: saat }), antrekanPengingat({ sekarang: saat })]);
    expect(serentak.reduce((n, h) => n + h.pengingat_24, 0)).toBe(1);
    await prosesAntrean({ sekarang: saat });
    for (let i = 0; i < 3; i++) expect(await antrekanPengingat({ sekarang: tambahMenit(saat, i * 5) })).toEqual({ pengingat_24: 0, pengingat_3: 0 });

    expect((await pengingatDari(p.id)).map((b) => [b.jenis, b.kanal])).toEqual([
      ["pengingat_24", "email"],
      ["pengingat_24", "whatsapp"],
    ]);
    expect(await kotakKeluar()).toHaveLength(2);

    // Basis data sendiri menolak pengingat kembar, bukan hanya kode aplikasi.
    await expect(db.insert(pengiriman).values({ pesananId: p.id, kanal: "email", jenis: "pengingat_24", tujuan: "x@tes.lokal" })).rejects.toThrow();
  });

  it("P-10 acuannya jam berangkat dari kota naik penumpang, bukan dari kota pertama bus", async () => {
    const dariAwal = await pesananTerbit(KNO, MDN, ["1A"]);
    const dariTengah = await pesananTerbit(SDK, DSG, ["1B"]);

    // 24 jam sebelum bus meninggalkan Kualanamu: penumpang Sidikalang (berangkat 13.45) belum waktunya.
    await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_KNO, -24 * JAM) });
    expect(await pengingatDari(dariAwal.id)).toHaveLength(2);
    expect(await pengingatDari(dariTengah.id)).toEqual([]);

    await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_SDK, -24 * JAM) });
    expect((await pengingatDari(dariTengah.id)).map((b) => b.jenis)).toEqual(["pengingat_24", "pengingat_24"]);
    await prosesAntrean({ pesananId: dariTengah.id, sekarang: tambahMenit(BERANGKAT_SDK, -24 * JAM) });
    expect((await kotakKeluar()).find((k) => k.kanal === "whatsapp")!.isi).toContain("13.45 WIB");
  });

  it("P-10 tidak ada pengingat untuk pesanan yang belum dibayar, sudah dibatalkan, atau perjalanannya dibatalkan", async () => {
    const belumBayar = await pesan(perjalananId, MDN, SDK, ["6A"]);
    const dibatalkan = await pesananTerbit(MDN, SDK, ["6B"]);
    await batalkanPesanan(dibatalkan.pemesan, dibatalkan.kode, { nilaiDisetujui: 135_000 });
    const berlaku = await pesananTerbit(MDN, SDK, ["6C"]);

    const saat = tambahMenit(BERANGKAT_MDN, -24 * JAM);
    expect(await antrekanPengingat({ sekarang: saat })).toEqual({ pengingat_24: 1, pengingat_3: 0 });
    expect(await pengingatDari((await pesananDari(belumBayar.kode)).id)).toEqual([]);
    expect(await pengingatDari(dibatalkan.id)).toEqual([]);
    expect(await pengingatDari(berlaku.id)).toHaveLength(2);

    await db.update(perjalanan).set({ status: "dibatalkan", alasanBatal: "Uji", dibatalkanPada: new Date() }).where(eq(perjalanan.id, perjalananId));
    expect(await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_MDN, -3 * JAM) })).toEqual({ pengingat_24: 0, pengingat_3: 0 });
  });

  it("P-10 tiket yang baru terbit setelah jatuh tempo sebuah pengingat tidak menerima pengingat itu, tetapi tetap menerima yang berikutnya", async () => {
    const p = await pesananTerbit(MDN, SDK, ["7A"]);
    // Dibeli 20 jam sebelum berangkat: pengingat 24 jam sudah lewat saat tiketnya terbit.
    await db.update(pesanan).set({ terbitPada: tambahMenit(BERANGKAT_MDN, -20 * JAM) }).where(eq(pesanan.id, p.id));

    expect(await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_MDN, -19 * JAM) })).toEqual({ pengingat_24: 0, pengingat_3: 0 });
    expect(await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_MDN, -3 * JAM) })).toEqual({ pengingat_24: 0, pengingat_3: 1 });

    // Dibeli di loket 2 jam sebelum berangkat: tidak ada pengingat sama sekali.
    await db.update(pesanan).set({ terbitPada: tambahMenit(BERANGKAT_MDN, -2 * JAM) }).where(eq(pesanan.id, p.id));
    await db.delete(pengiriman).where(eq(pengiriman.pesananId, p.id));
    expect(await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_MDN, -90) })).toEqual({ pengingat_24: 0, pengingat_3: 0 });
  });

  it("P-10 worker yang terlambat masih mengirim pengingat sampai batasnya, sesudah itu dilewatkan", async () => {
    await pesananTerbit(MDN, SDK, ["2A"]);
    const batas24 = PENGINGAT.pengingat_24.batasMenit;
    const batas3 = PENGINGAT.pengingat_3.batasMenit;
    expect([batas24, batas3]).toEqual([12 * JAM, 60]);

    // Lewat batas 24 jam (kurang dari 12 jam lagi): dilewatkan.
    expect(await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_MDN, -batas24) })).toEqual({ pengingat_24: 0, pengingat_3: 0 });
    // Semenit sebelum batas itu: masih dikirim.
    await db.delete(pengiriman);
    expect(await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_MDN, -batas24 - 1) })).toEqual({ pengingat_24: 1, pengingat_3: 0 });

    expect(await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_MDN, -batas3 - 1) })).toEqual({ pengingat_24: 0, pengingat_3: 1 });
    await db.delete(pengiriman);
    expect(await antrekanPengingat({ sekarang: tambahMenit(BERANGKAT_MDN, -batas3) })).toEqual({ pengingat_24: 0, pengingat_3: 0 });
  });

  it("P-10 pengingat yang masih antre tidak dikirim bila pesanan dibatalkan atau bus sudah berangkat, tanpa SMS cadangan dan tanpa peringatan", async () => {
    const batal = await pesananTerbit(MDN, SDK, ["2B"]);
    const telat = await pesananTerbit(MDN, SDK, ["2C"]);
    const saat = tambahMenit(BERANGKAT_MDN, -3 * JAM);
    await antrekanPengingat({ sekarang: saat });
    // Pengingat 24 jam tidak ikut diuji di sini.
    await db.delete(pengiriman).where(eq(pengiriman.jenis, "pengingat_24"));

    await batalkanPesanan(batal.pemesan, batal.kode, { nilaiDisetujui: 135_000 });
    await prosesAntrean({ pesananId: batal.id, sekarang: saat });
    expect((await pengingatDari(batal.id)).map((b) => [b.kanal, b.status])).toEqual([["email", "gagal"], ["whatsapp", "gagal"]]);

    // Antrean macet sampai bus berangkat.
    await prosesAntrean({ pesananId: telat.id, sekarang: tambahMenit(BERANGKAT_MDN, 1) });
    const baris = await pengingatDari(telat.id);
    expect(baris.map((b) => [b.kanal, b.status])).toEqual([["email", "gagal"], ["whatsapp", "gagal"]]);
    expect(baris[0]!.galatTerakhir).toMatch(/sudah berangkat/);

    expect((await kotakKeluar()).filter((k) => k.isi.includes("Pengingat"))).toEqual([]);
    expect(await db.$count(peringatan)).toBe(0);
  });

  it("P-10 bila WhatsApp gagal, pengingat beralih ke SMS berisi tautan tiket; pembeli loket tanpa email hanya menerima lewat WhatsApp", async () => {
    const waGagal = await pesananTerbit(MDN, SDK, ["2D"], { nama: "Tiur Manalu", email: "tiur@tes.lokal", telepon: "+628125550000" });
    const jual = await jualLoket(petugas, perjalananId, MDN, SDK, ["3C"]);
    const loket = await pesananDari(jual.kode);
    await prosesAntrean();
    await db.delete(pesanTiruan);

    const saat = tambahMenit(BERANGKAT_MDN, -24 * JAM);
    expect(await antrekanPengingat({ sekarang: saat })).toEqual({ pengingat_24: 2, pengingat_3: 0 });
    await prosesAntrean({ sekarang: saat });
    await prosesAntrean({ sekarang: tambahMenit(saat, 30) });

    expect((await pengingatDari(waGagal.id)).map((b) => [b.kanal, b.status, b.pemicu])).toEqual([
      ["email", "terkirim", "otomatis"],
      ["whatsapp", "gagal", "otomatis"],
      ["sms", "terkirim", "cadangan"],
    ]);
    const sms = (await kotakKeluar()).find((k) => k.kanal === "sms")!;
    expect(sms.isi).toMatch(new RegExp(`^Horas Trans ${waGagal.kode}: Pengingat: bus Medan – Sidikalang Anda berangkat .*08\\.30 WIB\\. Rincian: .*/t/${waGagal.kode}`));

    expect((await pengingatDari(loket.id)).map((b) => [b.kanal, b.status])).toEqual([["whatsapp", "terkirim"]]);
  });
});
