/**
 * P-06: pemilihan gateway pembayaran dari environment. Yang dijaga: gateway tiruan tidak pernah
 * terpakai di produksi tanpa sengaja, dan Midtrans hanya hidup bila kuncinya diisi.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { gerbangBernama, gerbangPembayaran, pembayaranTiruanAktif } from "@/server/adapter";

// Bentuk kunci sandbox dari contoh dokumentasi Midtrans; bukan kunci sungguhan.
const KUNCI_CONTOH = "SB-Mid-server-abc123cde456";

afterEach(() => {
  vi.unstubAllEnvs();
});

function env(nilai: Record<string, string>): void {
  for (const nama of ["ADAPTER_PEMBAYARAN", "MIDTRANS_SERVER_KEY", "MIDTRANS_SIGNATURE_KEY", "MIDTRANS_URL_NOTIFIKASI"]) vi.stubEnv(nama, nilai[nama] ?? "");
  if (nilai.NODE_ENV) vi.stubEnv("NODE_ENV", nilai.NODE_ENV);
}

describe("P-06 pemilihan gateway pembayaran", () => {
  it("P-06 tanpa pengaturan, di luar produksi: gateway tiruan", () => {
    env({});
    expect(gerbangPembayaran().nama).toBe("tiruan");
    expect(pembayaranTiruanAktif()).toBe(true);
  });

  it("P-06 di produksi gateway harus dipilih dengan sengaja; tanpa itu simulator tidak dibuka", () => {
    env({ NODE_ENV: "production" });
    expect(() => gerbangPembayaran()).toThrow(/ADAPTER_PEMBAYARAN belum diisi/);
    expect(pembayaranTiruanAktif()).toBe(false);
  });

  it("P-06 ADAPTER_PEMBAYARAN=midtrans tanpa server key ditolak dengan pesan yang jelas", () => {
    env({ ADAPTER_PEMBAYARAN: "midtrans" });
    expect(() => gerbangPembayaran()).toThrow(/MIDTRANS_SERVER_KEY belum diisi/);
    // Tanpa kunci, webhook Midtrans tidak dilayani.
    expect(gerbangBernama("midtrans")).toBeNull();
  });

  it("P-06 dengan server key sandbox: Midtrans dipakai dan simulator tiruan tertutup", () => {
    env({ ADAPTER_PEMBAYARAN: "midtrans", MIDTRANS_SERVER_KEY: KUNCI_CONTOH, MIDTRANS_SIGNATURE_KEY: "kunci-lama, kunci-baru" });
    const gerbang = gerbangPembayaran();
    expect(gerbang.nama).toBe("midtrans");
    expect(pembayaranTiruanAktif()).toBe(false);
    // Dibangun sekali selama konfigurasinya sama.
    expect(gerbangPembayaran()).toBe(gerbang);
    // Pembayaran lama lewat gateway tiruan tetap bisa dicek statusnya.
    expect(gerbangBernama("tiruan")?.nama).toBe("tiruan");
  });

  it("P-06 kunci tanda tangan dari environment dipakai untuk memeriksa notifikasi", async () => {
    const { createHash } = await import("node:crypto");
    const badan = (kunci: string) => {
      const isi = { order_id: "K7M3Q9X-1", status_code: "200", gross_amount: "150000.00", transaction_status: "settlement", transaction_id: "contoh" };
      const signature_key = createHash("sha512").update(`${isi.order_id}${isi.status_code}${isi.gross_amount}${kunci}`).digest("hex");
      return JSON.stringify({ ...isi, signature_key });
    };
    env({ ADAPTER_PEMBAYARAN: "midtrans", MIDTRANS_SERVER_KEY: KUNCI_CONTOH, MIDTRANS_SIGNATURE_KEY: "kunci-lama, kunci-baru" });
    const gerbang = gerbangPembayaran();
    expect(gerbang.uraiNotifikasi(badan("kunci-baru"), new Headers())).toMatchObject({ referensi: "K7M3Q9X-1", status: "lunas", nilai: 150_000 });
    expect(gerbang.uraiNotifikasi(badan("kunci-lama"), new Headers())).toMatchObject({ status: "lunas" });
    // Server key bukan lagi kunci tanda tangan begitu kunci khusus diisi.
    expect(() => gerbang.uraiNotifikasi(badan(KUNCI_CONTOH), new Headers())).toThrow(/tanda tangan/i);

    // Tanpa kunci khusus (akun lama): server key yang dipakai.
    env({ ADAPTER_PEMBAYARAN: "midtrans", MIDTRANS_SERVER_KEY: KUNCI_CONTOH });
    expect(gerbangPembayaran().uraiNotifikasi(badan(KUNCI_CONTOH), new Headers())).toMatchObject({ status: "lunas" });
  });

  it("P-06 kunci yang bukan kunci sandbox ditolak, dan pesannya tidak memuat kunci itu", () => {
    const kunciSalah = "Mid-server-bukanSandbox123";
    env({ ADAPTER_PEMBAYARAN: "midtrans", MIDTRANS_SERVER_KEY: kunciSalah });
    let pesan = "";
    try {
      gerbangPembayaran();
    } catch (e) {
      pesan = e instanceof Error ? e.message : String(e);
    }
    expect(pesan).toMatch(/sandbox/);
    expect(pesan).not.toContain(kunciSalah);
    expect(pembayaranTiruanAktif()).toBe(false);
  });

  it("P-06 nama gateway yang tidak dikenal ditolak", () => {
    env({ ADAPTER_PEMBAYARAN: "stripe" });
    expect(() => gerbangPembayaran()).toThrow(/tidak dikenal/);
    expect(gerbangBernama("stripe")).toBeNull();
  });
});
