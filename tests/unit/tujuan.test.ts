import { describe, expect, it } from "vitest";
import { alamatDengan, idDari, nomorHalaman, polaCari } from "@/lib/daftar";
import { tujuanAman } from "@/lib/tujuan";

describe("O-08 tujuan setelah login tidak bisa dipakai untuk mengalihkan ke situs luar", () => {
  it("menerima jalur lokal di area staf dan panel admin", () => {
    expect(tujuanAman("/admin")).toBe("/admin");
    expect(tujuanAman("/admin/jadwal/12")).toBe("/admin/jadwal/12");
    expect(tujuanAman("/admin/kota?q=medan&status=aktif&hal=2")).toBe("/admin/kota?q=medan&status=aktif&hal=2");
    expect(tujuanAman("/staf")).toBe("/staf");
  });

  it("O-06 menerima area loket, kru, keuangan, dan halaman pindai tanpa sinyal", () => {
    expect(tujuanAman("/kru/perjalanan/12/pindai")).toBe("/kru/perjalanan/12/pindai");
    expect(tujuanAman("/loket")).toBe("/loket");
    expect(tujuanAman("/keuangan/laporan?dari=2027-01-01")).toBe("/keuangan/laporan?dari=2027-01-01");
    expect(tujuanAman("/luring?perjalanan=12")).toBe("/luring?perjalanan=12");
    expect(tujuanAman("/luringjahat")).toBe("/staf");
    expect(tujuanAman("/kru//jahat.example")).toBe("/staf");
  });

  it("menolak alamat luar, skema lain, dan jalur di luar area staf", () => {
    for (const jahat of [
      "https://jahat.example",
      "//jahat.example",
      "/admin//jahat.example",
      "/\\jahat.example",
      "javascript:alert(1)",
      "/admin/../../etc/passwd",
      "/api/auth/signout",
      "/",
      "/adminjahat",
      "/admin\nSet-Cookie: x=1",
      "/admin?next=https://jahat.example",
      `/admin/${"a".repeat(400)}`,
    ]) {
      expect(tujuanAman(jahat), jahat).toBe("/staf");
    }
  });

  it("tidak mengembalikan ke halaman masuk (mencegah putaran) dan menangani nilai kosong", () => {
    expect(tujuanAman("/staf/masuk")).toBe("/staf");
    expect(tujuanAman("/staf/masuk/verifikasi")).toBe("/staf");
    expect(tujuanAman(null)).toBe("/staf");
    expect(tujuanAman("")).toBe("/staf");
  });
});

describe("parameter daftar dari alamat halaman", () => {
  it("nomor halaman dan id yang tidak sah diganti nilai aman", () => {
    expect(nomorHalaman("3")).toBe(3);
    expect(nomorHalaman("0")).toBe(1);
    expect(nomorHalaman("-2")).toBe(1);
    expect(nomorHalaman("abc")).toBe(1);
    expect(nomorHalaman(["4", "9"])).toBe(4);
    expect(nomorHalaman(undefined)).toBe(1);
    expect(idDari("12")).toBe(12);
    expect(idDari("12; DROP TABLE kota")).toBeNull();
    expect(idDari("0")).toBeNull();
    expect(idDari("1e3")).toBeNull();
    expect(idDari(undefined)).toBeNull();
  });

  it("tanda % dan _ dari ketikan pencarian tidak menjadi wildcard", () => {
    expect(polaCari("medan")).toBe("%medan%");
    expect(polaCari("100%")).toBe("%100\\%%");
    expect(polaCari("a_b")).toBe("%a\\_b%");
  });

  it("alamat daftar membawa saringan dan membuang nilai kosong serta halaman pertama", () => {
    expect(alamatDengan("/admin/kota", { q: "medan", status: "" }, { hal: 2 })).toBe("/admin/kota?q=medan&hal=2");
    expect(alamatDengan("/admin/kota", { q: "", status: "aktif" }, { hal: 1 })).toBe("/admin/kota?status=aktif");
    expect(alamatDengan("/admin/kota", {}, { hal: 1 })).toBe("/admin/kota");
  });
});
