import { describe, expect, it } from "vitest";
import { formatRupiah, uraiRupiah } from "@/lib/uang";

describe("Aturan 7: uang adalah bilangan bulat rupiah", () => {
  it("menulis rupiah dengan titik ribuan tanpa desimal", () => {
    expect(formatRupiah(50_000)).toBe("Rp50.000");
    expect(formatRupiah(240_000)).toBe("Rp240.000");
    expect(formatRupiah(0)).toBe("Rp0");
    expect(formatRupiah(-13_500)).toBe("-Rp13.500");
  });

  it("menolak pecahan supaya tidak ada sen yang ikut tersimpan", () => {
    expect(() => formatRupiah(150_000.5)).toThrow();
  });

  it("membaca ketikan admin dengan atau tanpa titik dan awalan Rp", () => {
    expect(uraiRupiah("150.000")).toBe(150_000);
    expect(uraiRupiah("Rp 150.000")).toBe(150_000);
    expect(uraiRupiah("150000")).toBe(150_000);
    expect(uraiRupiah("150,5")).toBeNull();
    expect(uraiRupiah("seratus")).toBeNull();
    expect(uraiRupiah("")).toBeNull();
  });
});
