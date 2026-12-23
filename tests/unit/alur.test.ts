/**
 * Alamat halaman alur pemesanan (P-01, P-03, P-04) dan bentuk nomor telepon (P-05).
 * Pilihan penumpang dibawa di alamat halaman, jadi yang diuji di sini adalah: alamat yang
 * dibuat bisa dibaca kembali persis sama, dan isi alamat yang dikarang orang tidak dipercaya.
 */
import { describe, expect, it } from "vitest";
import { alamatCari, alamatData, alamatKursi, alamatMasuk, bacaCari, bacaKursi, bacaRuas, bacaTitik } from "@/lib/alur";
import { normalTelepon, tulisTelepon } from "@/lib/pesanan";
import { tujuanPenumpang } from "@/lib/tujuan";

/** Parameter alamat seperti yang diterima halaman dari Next.js. */
function parameter(alamat: string): Record<string, string> {
  return Object.fromEntries(new URL(alamat, "http://contoh.lokal").searchParams);
}

describe("P-01 alamat pencarian", () => {
  it("P-01 pencarian tanpa parameter memakai nilai bawaan: satu penumpang, urut jam, tanpa saringan", () => {
    expect(bacaCari({})).toEqual({ asal: null, tujuan: null, tanggal: null, penumpang: 1, urut: "jam", waktu: [], kelas: null });
  });

  it("P-01 dan P-02 alamat pencarian dibaca kembali persis sama, saringan waktu dalam urutan hari", () => {
    const cari = { asal: 2, tujuan: 3, tanggal: "2026-12-27", penumpang: 3, urut: "harga" as const, waktu: ["pagi" as const, "malam" as const], kelas: 1 };

    const alamat = alamatCari({ ...cari, waktu: ["malam", "pagi"] });

    expect(alamat).toBe("/cari?asal=2&tujuan=3&tanggal=2026-12-27&penumpang=3&urut=harga&waktu=malam%2Cpagi&kelas=1");
    expect(bacaCari(parameter(alamat))).toEqual(cari);
  });

  it("P-01 nilai bawaan tidak ditulis ke alamat", () => {
    expect(alamatCari({ asal: 2, tujuan: 3, tanggal: "2026-12-27", penumpang: 1, urut: "jam", waktu: [], kelas: null })).toBe("/cari?asal=2&tujuan=3&tanggal=2026-12-27");
    expect(alamatCari({})).toBe("/cari");
  });

  it("P-01 isi alamat yang tidak masuk akal diabaikan, bukan dipercaya", () => {
    const hasil = bacaCari({ asal: "2abc", tujuan: "0", tanggal: "2026-02-30", penumpang: "9", urut: "acak", waktu: "subuh,siang,siang", kelas: "-1" });

    expect(hasil).toEqual({ asal: null, tujuan: null, tanggal: null, penumpang: 1, urut: "jam", waktu: ["siang"], kelas: null });
  });

  it("P-01 parameter yang muncul dua kali dibaca dari yang pertama", () => {
    expect(bacaCari({ asal: ["2", "3"], penumpang: ["4", "1"] })).toMatchObject({ asal: 2, penumpang: 4 });
  });
});

describe("P-03 dan P-04 pilihan kursi dibawa di alamat halaman", () => {
  const pilihan = { naik: 1, turun: 2, kursi: ["3A", "3B"], tn: 5, tt: 7 };

  it("P-03 alamat pilih kursi memuat ruas, kursi, serta titik naik dan turun", () => {
    expect(alamatKursi(12, { ...pilihan, penumpang: 2 })).toBe("/pesan/12?naik=1&turun=2&penumpang=2&kursi=3A%2C3B&tn=5&tt=7");
    // Kota pertama berurutan 0, dan angka 0 itu tidak boleh hilang dari alamat.
    expect(alamatKursi(12, { naik: 0, turun: 3 })).toBe("/pesan/12?naik=0&turun=3");
  });

  it("P-04 pilihan kursi utuh setelah berputar lewat halaman masuk", () => {
    const data = alamatData(12, pilihan);
    expect(data).toBe("/pesan/12/data?naik=1&turun=2&kursi=3A%2C3B&tn=5&tt=7");

    // Halaman data mengirim penumpang ke halaman masuk, yang mengembalikannya ke alamat yang sama.
    const masuk = alamatMasuk(data);
    const kembali = tujuanPenumpang(parameter(masuk).kembali);

    expect(masuk.startsWith("/masuk?kembali=")).toBe(true);
    expect(kembali).toBe(data);
    const p = parameter(kembali);
    expect(bacaRuas(p)).toEqual({ naik: 1, turun: 2 });
    expect(bacaKursi(p.kursi)).toEqual(["3A", "3B"]);
    expect(bacaTitik(p)).toEqual({ tn: 5, tt: 7 });
  });

  it("P-04 halaman daftar memakai tujuan kembali yang sama, dan beranda tidak perlu ditulis", () => {
    expect(alamatMasuk("/cari?asal=2", "daftar")).toBe("/daftar?kembali=%2Fcari%3Fasal%3D2");
    expect(alamatMasuk("/")).toBe("/masuk");
  });

  it("P-03 daftar kursi dari alamat dirapikan: huruf besar, tanpa kembar, paling banyak empat", () => {
    expect(bacaKursi("1a, 1B,1B,zz!,22222,7d,6C,5a")).toEqual(["1A", "1B", "7D", "6C"]);
    expect(bacaKursi(undefined)).toEqual([]);
    expect(bacaKursi("")).toEqual([]);
  });

  it("P-03 ruas dari alamat hanya diterima bila kota turun setelah kota naik", () => {
    expect(bacaRuas({ naik: "0", turun: "3" })).toEqual({ naik: 0, turun: 3 });
    expect(bacaRuas({ naik: "1", turun: "1" })).toBeNull();
    expect(bacaRuas({ naik: "2", turun: "1" })).toBeNull();
    expect(bacaRuas({ naik: "-1", turun: "2" })).toBeNull();
    expect(bacaRuas({ naik: "1" })).toBeNull();
    expect(bacaTitik({ tn: "5", tt: "x" })).toEqual({ tn: 5, tt: null });
  });
});

describe("P-05 nomor telepon pemesan", () => {
  it("P-05 berbagai cara menulis nomor ponsel Indonesia menjadi satu bentuk", () => {
    for (const tulisan of ["0812 3456 7890", "0812-3456-7890", "6281234567890", "+62 812 3456 7890", "(0812) 3456.7890", "  081234567890 "]) {
      expect(normalTelepon(tulisan), tulisan).toBe("+6281234567890");
    }
  });

  it("P-05 yang bukan nomor ponsel Indonesia ditolak", () => {
    for (const tulisan of ["", "08123", "0215551234", "0812abc4567", "+60123456789", "08123456789012345"]) {
      expect(normalTelepon(tulisan), tulisan).toBeNull();
    }
  });

  it("P-05 nomor ditampilkan ulang dalam bentuk yang biasa dibaca pemiliknya", () => {
    expect(tulisTelepon("+6281234567890")).toBe("0812 3456 7890");
    expect(normalTelepon(tulisTelepon("+6281234567890"))).toBe("+6281234567890");
  });
});
