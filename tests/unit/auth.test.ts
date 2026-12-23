import { describe, expect, it } from "vitest";
import { dekripsi, enkripsi } from "@/server/auth/enkripsi";
import { buatSandiSementara, cocokSandi, hashSandi } from "@/server/auth/sandi";
import { hashToken, tokenAcak } from "@/server/auth/token";
import {
  base32Dekode,
  base32Enkode,
  buatRahasiaTotp,
  cocokTotp,
  kodeTotp,
  kodeTotpPadaLangkah,
  langkahTotp,
  uriTotp,
} from "@/server/auth/totp";

// Rahasia uji RFC 6238 untuk SHA-1: ASCII "12345678901234567890".
const RAHASIA_RFC = base32Enkode(Buffer.from("12345678901234567890"));

describe("Verifikasi dua langkah staf: TOTP (RFC 6238)", () => {
  it("menghasilkan kode yang sama dengan vektor uji RFC 6238 (6 digit terakhir)", () => {
    const vektor: [number, string][] = [
      [59, "287082"],
      [1111111109, "081804"],
      [1111111111, "050471"],
      [1234567890, "005924"],
      [2000000000, "279037"],
      [20000000000, "353130"],
    ];
    for (const [detik, kode] of vektor) {
      expect(kodeTotp(RAHASIA_RFC, new Date(detik * 1000))).toBe(kode);
    }
  });

  it("menerima kode saat ini serta satu langkah sebelum dan sesudahnya, menolak yang lebih jauh", () => {
    const saat = new Date("2026-12-23T03:00:10Z");
    const langkah = langkahTotp(saat);
    expect(cocokTotp(RAHASIA_RFC, kodeTotpPadaLangkah(RAHASIA_RFC, langkah), { saat })).toBe(langkah);
    expect(cocokTotp(RAHASIA_RFC, kodeTotpPadaLangkah(RAHASIA_RFC, langkah - 1), { saat })).toBe(langkah - 1);
    expect(cocokTotp(RAHASIA_RFC, kodeTotpPadaLangkah(RAHASIA_RFC, langkah + 1), { saat })).toBe(langkah + 1);
    expect(cocokTotp(RAHASIA_RFC, kodeTotpPadaLangkah(RAHASIA_RFC, langkah - 2), { saat })).toBeNull();
    expect(cocokTotp(RAHASIA_RFC, kodeTotpPadaLangkah(RAHASIA_RFC, langkah + 2), { saat })).toBeNull();
  });

  it("menolak kode yang sudah pernah dipakai (tidak bisa diputar ulang)", () => {
    const saat = new Date("2026-12-23T03:00:10Z");
    const langkah = langkahTotp(saat);
    const kode = kodeTotpPadaLangkah(RAHASIA_RFC, langkah);
    expect(cocokTotp(RAHASIA_RFC, kode, { saat, langkahTerakhir: langkah })).toBeNull();
    expect(cocokTotp(RAHASIA_RFC, kode, { saat, langkahTerakhir: langkah - 1 })).toBe(langkah);
  });

  it("menolak kode yang bukan enam angka", () => {
    expect(cocokTotp(RAHASIA_RFC, "12345")).toBeNull();
    expect(cocokTotp(RAHASIA_RFC, "abcdef")).toBeNull();
    expect(cocokTotp(RAHASIA_RFC, "")).toBeNull();
  });

  it("menerima kode yang diketik dengan spasi", () => {
    const saat = new Date("2026-12-23T03:00:10Z");
    const kode = kodeTotp(RAHASIA_RFC, saat);
    expect(cocokTotp(RAHASIA_RFC, `${kode.slice(0, 3)} ${kode.slice(3)}`, { saat })).not.toBeNull();
  });

  it("membuat rahasia 160 bit dan URI otpauth yang bisa dipindai", () => {
    const rahasia = buatRahasiaTotp();
    expect(rahasia).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Dekode(rahasia)).toHaveLength(20);
    const uri = new URL(uriTotp({ rahasia, akun: "admin@contoh.com", penerbit: "Horas Trans" }));
    expect(uri.protocol).toBe("otpauth:");
    expect(uri.searchParams.get("secret")).toBe(rahasia);
    expect(uri.searchParams.get("issuer")).toBe("Horas Trans");
    expect(decodeURIComponent(uri.pathname)).toContain("Horas Trans:admin@contoh.com");
  });
});

describe("Kata sandi staf", () => {
  it("hash berbeda tiap kali tetapi tetap cocok dengan sandinya", async () => {
    const a = await hashSandi("kuda-benar-baterai-staples");
    const b = await hashSandi("kuda-benar-baterai-staples");
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$")).toBe(true);
    await expect(cocokSandi("kuda-benar-baterai-staples", a)).resolves.toBe(true);
    await expect(cocokSandi("kuda-salah-baterai-staples", a)).resolves.toBe(false);
  });

  it("akun tanpa hash selalu gagal, tanpa melempar galat", async () => {
    await expect(cocokSandi("apa-saja", null)).resolves.toBe(false);
    await expect(cocokSandi("apa-saja", "format-rusak")).resolves.toBe(false);
  });

  it("sandi sementara acak, cukup panjang, dan tanpa karakter yang mudah tertukar", () => {
    const sandi = new Set(Array.from({ length: 50 }, () => buatSandiSementara()));
    expect(sandi.size).toBe(50);
    for (const s of sandi) {
      expect(s).toHaveLength(14);
      expect(s).not.toMatch(/[0O1lI]/);
    }
  });
});

describe("Rahasia tersimpan", () => {
  it("rahasia TOTP terenkripsi bisa dibuka lagi dan tidak terbaca di basis data", () => {
    const rahasia = buatRahasiaTotp();
    const tersimpan = enkripsi(rahasia);
    expect(tersimpan).not.toContain(rahasia);
    expect(tersimpan).not.toBe(enkripsi(rahasia)); // IV acak
    expect(dekripsi(tersimpan)).toBe(rahasia);
  });

  it("data terenkripsi yang diubah ditolak", () => {
    const bagian = enkripsi("rahasia").split(".");
    bagian[3] = Buffer.from("palsu").toString("base64url");
    expect(() => dekripsi(bagian.join("."))).toThrow();
  });

  it("token acak unik dan hanya hash-nya yang disimpan", () => {
    const token = tokenAcak();
    expect(token).not.toBe(tokenAcak());
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toContain(token);
  });
});
