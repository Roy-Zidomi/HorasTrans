import { describe, expect, it } from "vitest";
import { irisan, kurangi, rentang, sisaTakTertutup, TANPA_AKHIR } from "@/lib/rentang";

describe("O-02 rentang tanggal untuk pemeriksaan tarif", () => {
  it("irisan dua rentang, termasuk yang tanpa batas akhir", () => {
    expect(irisan(rentang("2027-01-01", "2027-01-31"), rentang("2027-01-15", null))).toEqual({ dari: "2027-01-15", sampai: "2027-01-31" });
    expect(irisan(rentang("2027-01-01", "2027-01-10"), rentang("2027-01-11", "2027-01-20"))).toBeNull();
    expect(irisan(rentang("2027-01-10", "2027-01-10"), rentang("2027-01-10", "2027-01-10"))).toEqual({ dari: "2027-01-10", sampai: "2027-01-10" });
  });

  it("rentang yang tertutup penuh tidak menyisakan apa pun", () => {
    expect(sisaTakTertutup(rentang("2027-01-01", "2027-01-31"), [rentang("2026-12-01", null)])).toEqual([]);
    expect(sisaTakTertutup(rentang("2027-01-01", null), [rentang("2027-01-01", "2027-03-31"), rentang("2027-04-01", null)])).toEqual([]);
  });

  it("menemukan celah di tengah dan di ujung", () => {
    expect(sisaTakTertutup(rentang("2027-01-01", "2027-01-31"), [rentang("2027-01-01", "2027-01-10"), rentang("2027-01-21", "2027-01-31")])).toEqual([
      { dari: "2027-01-11", sampai: "2027-01-20" },
    ]);
    expect(sisaTakTertutup(rentang("2027-01-01", null), [rentang("2027-01-01", "2027-06-30")])).toEqual([{ dari: "2027-07-01", sampai: TANPA_AKHIR }]);
    expect(sisaTakTertutup(rentang("2027-01-01", "2027-01-31"), [rentang("2027-01-05", "2027-01-25")])).toEqual([
      { dari: "2027-01-01", sampai: "2027-01-04" },
      { dari: "2027-01-26", sampai: "2027-01-31" },
    ]);
  });

  it("mengurangi rentang: memendekkan masa berlaku menyisakan bagian yang dilepas", () => {
    expect(kurangi(rentang("2027-01-01", null), rentang("2027-01-01", "2027-03-31"))).toEqual([{ dari: "2027-04-01", sampai: TANPA_AKHIR }]);
    expect(kurangi(rentang("2027-01-01", "2027-01-31"), null)).toEqual([{ dari: "2027-01-01", sampai: "2027-01-31" }]);
    expect(kurangi(rentang("2027-01-01", "2027-01-31"), rentang("2027-01-01", "2027-12-31"))).toEqual([]);
  });
});
