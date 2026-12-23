import { describe, expect, it } from "vitest";
import { hitungRefund, tingkatRefund, tulisTingkat, type AturanRefund } from "@/lib/refund";

/** Angka usulan PRD. Admin bisa mengubahnya di aturan layanan. */
const ATURAN: AturanRefund = { jamRefundAtas: 48, jamRefundBawah: 24, persenRefundAtas: 90, persenRefundTengah: 75, persenRefundBawah: 0 };

const BERANGKAT = new Date("2026-12-25T00:00:00.000Z"); // 07.00 WIB
const JAM = 3_600_000;
const sebelum = (ms: number) => new Date(BERANGKAT.getTime() - ms);
const hitung = (sekarang: Date, hargaTiket = [150_000]) => hitungRefund(ATURAN, { berangkatPada: BERANGKAT, sekarang, hargaTiket });

describe("P-09 refund: tingkat menurut waktu sebelum berangkat dari kota naik", () => {
  it("P-09 lebih dari 48 jam sebelum berangkat: 90%", () => {
    expect(hitung(sebelum(72 * JAM))).toMatchObject({ tingkat: "atas", persen: 90, dasar: 150_000, nilai: 135_000 });
  });

  it("P-09 satu milidetik lebih awal dari batas 48 jam masih 90%", () => {
    expect(hitung(sebelum(48 * JAM + 1))).toMatchObject({ tingkat: "atas", persen: 90, nilai: 135_000 });
  });

  it("P-09 tepat 48 jam sebelum berangkat bukan lagi 'lebih dari 48 jam': 75%", () => {
    expect(hitung(sebelum(48 * JAM))).toMatchObject({ tingkat: "tengah", persen: 75, nilai: 112_500 });
  });

  it("P-09 di antara 24 dan 48 jam: 75%", () => {
    expect(hitung(sebelum(36 * JAM))).toMatchObject({ tingkat: "tengah", persen: 75 });
  });

  it("P-09 tepat 24 jam sebelum berangkat masih termasuk '24 sampai 48 jam': 75%", () => {
    expect(hitung(sebelum(24 * JAM))).toMatchObject({ tingkat: "tengah", persen: 75, nilai: 112_500 });
  });

  it("P-09 satu milidetik setelah batas 24 jam: 0%", () => {
    expect(hitung(sebelum(24 * JAM - 1))).toMatchObject({ tingkat: "bawah", persen: 0, nilai: 0 });
  });

  it("P-09 setelah bus berangkat: 0%, dan selisih waktunya negatif", () => {
    const h = hitung(new Date(BERANGKAT.getTime() + JAM));
    expect(h).toMatchObject({ tingkat: "bawah", persen: 0, nilai: 0 });
    expect(h.msSebelumBerangkat).toBeLessThan(0);
  });
});

describe("P-09 refund: nilai rupiah", () => {
  it("P-09 persentase dihitung dari harga tiap tiket, lalu dijumlahkan", () => {
    const h = hitung(sebelum(72 * JAM), [150_000, 150_000, 150_000]);
    expect(h.dasar).toBe(450_000);
    expect(h.nilai).toBe(405_000);
    expect(h.perTiket).toEqual([
      { harga: 150_000, nilai: 135_000 },
      { harga: 150_000, nilai: 135_000 },
      { harga: 150_000, nilai: 135_000 },
    ]);
  });

  it("P-09 hasil selalu rupiah bulat, dibulatkan ke bawah per tiket", () => {
    const h = hitungRefund(ATURAN, { berangkatPada: BERANGKAT, sekarang: sebelum(30 * JAM), hargaTiket: [33_333, 33_333] });
    // 75% dari 33.333 = 24.999,75 -> 24.999 per tiket.
    expect(h.perTiket.map((t) => t.nilai)).toEqual([24_999, 24_999]);
    expect(h.nilai).toBe(49_998);
    expect(Number.isInteger(h.nilai)).toBe(true);
  });

  it("P-09 refund tidak pernah melebihi harga yang dibayar", () => {
    const penuh: AturanRefund = { ...ATURAN, persenRefundAtas: 100 };
    const h = hitungRefund(penuh, { berangkatPada: BERANGKAT, sekarang: sebelum(100 * JAM), hargaTiket: [50_000, 60_000] });
    expect(h.nilai).toBe(h.dasar);
  });

  it("P-09 harga bukan rupiah bulat ditolak, bukan dibulatkan diam-diam", () => {
    expect(() => hitung(sebelum(72 * JAM), [1000.5])).toThrow(/rupiah bulat/);
  });
});

describe("P-09 refund: angka aturan bisa diubah admin", () => {
  it("P-09 batas jam dan persentase mengikuti aturan yang diberikan", () => {
    const lain: AturanRefund = { jamRefundAtas: 72, jamRefundBawah: 12, persenRefundAtas: 80, persenRefundTengah: 50, persenRefundBawah: 10 };
    expect(tingkatRefund(lain, BERANGKAT, sebelum(72 * JAM + 1))).toBe("atas");
    expect(tingkatRefund(lain, BERANGKAT, sebelum(72 * JAM))).toBe("tengah");
    expect(tingkatRefund(lain, BERANGKAT, sebelum(12 * JAM))).toBe("tengah");
    expect(tingkatRefund(lain, BERANGKAT, sebelum(12 * JAM - 1))).toBe("bawah");
    expect(hitungRefund(lain, { berangkatPada: BERANGKAT, sekarang: sebelum(JAM), hargaTiket: [100_000] }).nilai).toBe(10_000);
  });

  it("P-09 kalimat tingkat memakai angka aturan", () => {
    expect(tulisTingkat(ATURAN, "atas")).toBe("Lebih dari 48 jam sebelum berangkat");
    expect(tulisTingkat(ATURAN, "tengah")).toBe("24 sampai 48 jam sebelum berangkat");
    expect(tulisTingkat(ATURAN, "bawah")).toBe("Kurang dari 24 jam sebelum berangkat");
  });
});
