import { describe, expect, it } from "vitest";
import { bagianHari, statusJual } from "@/lib/penjualan";
import { normalKode, samarkanEmail, samarkanTelepon, tulisTelepon } from "@/lib/pesanan";
import { tujuanPenumpang } from "@/lib/tujuan";
import { wibKeUtc } from "@/lib/waktu";

const MENIT = 60_000;
const ATURAN = { menitTutupWeb: 60, hariMasaJual: 30 };
const berangkat = wibKeUtc("2026-12-25", "07:00");
const jual = (sekarang: Date, lain: Partial<typeof ATURAN> = {}) => statusJual({ sekarang, berangkatPada: berangkat, ...ATURAN, ...lain });

describe("Batas penjualan web: tutup 60 menit sebelum berangkat dari kota naik", () => {
  it("P-01 61 menit sebelum berangkat masih dijual", () => {
    expect(jual(new Date(berangkat.getTime() - 61 * MENIT))).toEqual({ bisa: true });
  });

  it("P-01 tepat 60 menit sebelum berangkat sudah tutup di web", () => {
    expect(jual(new Date(berangkat.getTime() - 60 * MENIT))).toEqual({ bisa: false, alasan: "tutup_web" });
  });

  it("P-01 satu milidetik sebelum batas 60 menit masih dijual", () => {
    expect(jual(new Date(berangkat.getTime() - 60 * MENIT - 1))).toEqual({ bisa: true });
  });

  it("P-01 setelah bus berangkat dari kota naik: sudah berangkat, bukan sekadar tutup", () => {
    expect(jual(berangkat)).toEqual({ bisa: false, alasan: "sudah_berangkat" });
    expect(jual(new Date(berangkat.getTime() + MENIT))).toEqual({ bisa: false, alasan: "sudah_berangkat" });
  });

  it("P-01 batas menit mengikuti aturan yang diubah admin", () => {
    const sekarang = new Date(berangkat.getTime() - 45 * MENIT);
    expect(jual(sekarang, { menitTutupWeb: 30 })).toEqual({ bisa: true });
    expect(jual(sekarang, { menitTutupWeb: 0 })).toEqual({ bisa: true });
  });
});

describe("Masa jual: dihitung dalam hari kalender WIB dari tanggal berangkat di kota naik", () => {
  it("P-01 masa jual 30 hari: tepat 30 hari sebelumnya sudah dijual", () => {
    expect(jual(wibKeUtc("2026-11-25", "00:00"))).toEqual({ bisa: true });
  });

  it("P-01 masa jual 30 hari: 31 hari sebelumnya belum dibuka, dengan tanggal bukanya", () => {
    expect(jual(wibKeUtc("2026-11-24", "23:59"))).toEqual({ bisa: false, alasan: "belum_dibuka", dibukaPada: "2026-11-25" });
  });

  it("P-01 masa jual khusus 1 hari (Kualanamu-Medan): dibuka mulai sehari sebelum berangkat", () => {
    expect(jual(wibKeUtc("2026-12-23", "23:59"), { hariMasaJual: 1 })).toEqual({ bisa: false, alasan: "belum_dibuka", dibukaPada: "2026-12-24" });
    expect(jual(wibKeUtc("2026-12-24", "00:00"), { hariMasaJual: 1 })).toEqual({ bisa: true });
  });

  it("P-01 bus malam yang melewati kota naik lewat tengah malam dihitung dari tanggal di kota naik", () => {
    // Berangkat dari Sidikalang 03.15 WIB tanggal 26, walau meninggalkan Kualanamu tanggal 25.
    const diSidikalang = wibKeUtc("2026-12-26", "03:15");
    const status = statusJual({ sekarang: wibKeUtc("2026-12-24", "12:00"), berangkatPada: diSidikalang, menitTutupWeb: 60, hariMasaJual: 1 });
    expect(status).toEqual({ bisa: false, alasan: "belum_dibuka", dibukaPada: "2026-12-25" });
  });
});

describe("P-02 saringan waktu berangkat", () => {
  it("P-02 jam WIB dikelompokkan ke pagi, siang, sore, malam", () => {
    expect(bagianHari(wibKeUtc("2026-12-25", "07:00"))).toBe("pagi");
    expect(bagianHari(wibKeUtc("2026-12-25", "10:59"))).toBe("pagi");
    expect(bagianHari(wibKeUtc("2026-12-25", "12:00"))).toBe("siang");
    expect(bagianHari(wibKeUtc("2026-12-25", "15:00"))).toBe("sore");
    expect(bagianHari(wibKeUtc("2026-12-25", "20:30"))).toBe("malam");
    expect(bagianHari(wibKeUtc("2026-12-25", "03:15"))).toBe("malam");
    expect(bagianHari(wibKeUtc("2026-12-25", "04:00"))).toBe("pagi");
  });
});

describe("P-08 kode booking dan penyamaran kontak", () => {
  it("P-08 kode booking dinormalkan: huruf kecil, spasi, dan tanda hubung diterima", () => {
    expect(normalKode("k7m3q9x")).toBe("K7M3Q9X");
    expect(normalKode(" K7M 3Q9X ")).toBe("K7M3Q9X");
    expect(normalKode("K7M-3Q9X")).toBe("K7M3Q9X");
  });

  it("P-08 teks yang bukan kode booking ditolak", () => {
    for (const salah of ["", "ABC", "K7M3Q9X0", "K7M3Q91", "K7M3Q9I", "K7M3Q9O", "K7M3Q9L", "'; DROP TABLE pesanan;--", null, undefined]) {
      expect(normalKode(salah), String(salah)).toBeNull();
    }
  });

  it("P-05 kontak disamarkan tetapi tetap dikenali pemiliknya", () => {
    expect(samarkanEmail("budi.santoso@contoh.com")).toBe("bu•••@contoh.com");
    expect(samarkanEmail("a@contoh.com")).toBe("a•••@contoh.com");
    expect(samarkanTelepon("+6281234567890")).toBe("+62 812 •••• 7890");
    expect(tulisTelepon("+6281234567890")).toBe("0812 3456 7890");
  });
});

describe("P-04 tujuan setelah masuk: pilihan kursi tidak hilang, dan tidak bisa dialihkan ke situs lain", () => {
  it("P-04 jalur lokal dengan pilihan kursi diterima apa adanya", () => {
    const tujuan = "/pesan/12/data?naik=1&turun=2&kursi=3A%2C3B&tn=4&tt=7";
    expect(tujuanPenumpang(tujuan)).toBe(tujuan);
    expect(tujuanPenumpang("/pesanan/K7M3Q9X")).toBe("/pesanan/K7M3Q9X");
    expect(tujuanPenumpang("/pesanan-saya")).toBe("/pesanan-saya");
  });

  it("P-04 tujuan ke situs lain, ke area staf, atau ke halaman masuk diabaikan", () => {
    for (const jahat of [
      "https://jahat.contoh/pesan",
      "//jahat.contoh/pesan",
      "/\\jahat.contoh",
      "/admin/kota",
      "/staf/masuk",
      "/api/auth/signout",
      "/masuk?kembali=/masuk",
      "/daftar",
      "javascript:alert(1)",
      `/pesan/${"a".repeat(600)}`,
      "",
      null,
      undefined,
    ]) {
      expect(tujuanPenumpang(jahat), String(jahat)).toBe("/");
    }
  });
});
