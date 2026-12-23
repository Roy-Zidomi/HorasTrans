import { describe, expect, it } from "vitest";
import {
  formatDurasi,
  formatJam,
  formatTanggal,
  formatTanggalJam,
  hariIso,
  hariIniWib,
  lewatHari,
  rentangTanggal,
  selisihHari,
  tambahHari,
  tambahMenit,
  tanggalSah,
  tanggalWib,
  wibKeUtc,
} from "@/lib/waktu";

describe("Aturan 7: waktu disimpan UTC dan ditampilkan WIB", () => {
  it("jam 07.00 WIB disimpan sebagai 00.00 UTC pada hari yang sama", () => {
    expect(wibKeUtc("2026-12-23", "07:00").toISOString()).toBe("2026-12-23T00:00:00.000Z");
  });

  it("jam 03.15 WIB disimpan sebagai 20.15 UTC hari sebelumnya", () => {
    expect(wibKeUtc("2026-12-24", "03:15").toISOString()).toBe("2026-12-23T20:15:00.000Z");
  });

  it("saat UTC ditampilkan sebagai jam dan tanggal WIB", () => {
    const saat = new Date("2026-12-23T20:15:00.000Z");
    expect(formatJam(saat)).toBe("03.15");
    expect(tanggalWib(saat)).toBe("2026-12-24");
    expect(formatTanggalJam(saat)).toBe("24 Des 2026, 03.15 WIB");
  });

  it("hari ini WIB sudah berganti saat UTC masih pukul 17.00 ke atas", () => {
    expect(hariIniWib(new Date("2026-12-23T16:59:59Z"))).toBe("2026-12-23");
    expect(hariIniWib(new Date("2026-12-23T17:00:00Z"))).toBe("2026-12-24");
  });

  it("O-02: jadwal Malam 20.30 dari Kualanamu tiba 05.15 esok harinya (+1 hari)", () => {
    const berangkat = wibKeUtc("2026-12-23", "20:30");
    const tiba = tambahMenit(berangkat, 60 + 30 + 300 + 15 + 120);
    expect(formatJam(tiba)).toBe("05.15");
    expect(lewatHari(berangkat, tiba)).toBe(1);
  });
});

describe("hitungan tanggal", () => {
  it("menambah hari melewati akhir bulan dan tahun", () => {
    expect(tambahHari("2026-12-31", 1)).toBe("2027-01-01");
    expect(tambahHari("2028-02-28", 1)).toBe("2028-02-29");
    expect(tambahHari("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("menghitung selisih hari dan hari ISO", () => {
    expect(selisihHari("2026-12-23", "2027-01-22")).toBe(30);
    expect(hariIso("2026-12-23")).toBe(3); // Rabu
    expect(hariIso("2026-12-27")).toBe(7); // Minggu
  });

  it("rentang tanggal memuat kedua ujungnya", () => {
    expect([...rentangTanggal("2027-01-30", "2027-02-02")]).toEqual(["2027-01-30", "2027-01-31", "2027-02-01", "2027-02-02"]);
    expect([...rentangTanggal("2027-01-01", "2027-01-31")]).toHaveLength(31);
  });

  it("menolak tanggal yang tidak ada di kalender", () => {
    expect(tanggalSah("2027-02-29")).toBe(false);
    expect(tanggalSah("2027-13-01")).toBe(false);
    expect(tanggalSah("23-12-2026")).toBe(false);
    expect(tanggalSah("2028-02-29")).toBe(true);
  });

  it("menulis tanggal dan durasi dengan gaya Indonesia", () => {
    expect(formatTanggal("2026-12-23")).toBe("23 Des 2026");
    expect(formatDurasi(525)).toBe("8 jam 45 mnt");
    expect(formatDurasi(60)).toBe("1 jam");
    expect(formatDurasi(45)).toBe("45 mnt");
  });
});
