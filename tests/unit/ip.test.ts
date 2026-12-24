import { describe, expect, it } from "vitest";
import { ipDariTerusan, jumlahProxyTepercaya } from "@/lib/ip";

describe("Aturan 9: alamat pengunjung untuk batas percobaan tidak bisa dikarang lewat X-Forwarded-For", () => {
  it("dengan satu proxy, yang dipakai butir paling kanan, bukan yang dikirim pengunjung", () => {
    expect(ipDariTerusan("203.0.113.7", 1)).toBe("203.0.113.7");
    expect(ipDariTerusan("1.2.3.4, 203.0.113.7", 1)).toBe("203.0.113.7");
    expect(ipDariTerusan("9.9.9.9, 8.8.8.8, 203.0.113.7", 1)).toBe("203.0.113.7");
  });

  it("mengganti-ganti butir kiri tidak mengubah alamat yang dipakai", () => {
    const hasil = new Set(Array.from({ length: 20 }, (_, i) => ipDariTerusan(`198.51.100.${i + 1}, 203.0.113.7`, 1)));
    expect([...hasil]).toEqual(["203.0.113.7"]);
  });

  it("dengan CDN di depan Caddy (dua proxy), yang dipakai butir kedua dari kanan", () => {
    expect(ipDariTerusan("203.0.113.7, 10.0.0.2", 2)).toBe("203.0.113.7");
    expect(ipDariTerusan("1.2.3.4, 203.0.113.7, 10.0.0.2", 2)).toBe("203.0.113.7");
    expect(ipDariTerusan("203.0.113.7", 2)).toBeNull();
  });

  it("tanpa proxy tepercaya kepala diabaikan", () => {
    expect(ipDariTerusan("203.0.113.7", 0)).toBeNull();
  });

  it("isi yang bukan alamat IP ditolak; port dan kurung IPv6 dibuang", () => {
    expect(ipDariTerusan("bukan-alamat", 1)).toBeNull();
    expect(ipDariTerusan("", 1)).toBeNull();
    expect(ipDariTerusan(null, 1)).toBeNull();
    expect(ipDariTerusan("203.0.113.7:51234", 1)).toBe("203.0.113.7");
    expect(ipDariTerusan("[2001:DB8::1]:443", 1)).toBe("2001:db8::1");
    expect(ipDariTerusan("2001:db8::1", 1)).toBe("2001:db8::1");
    expect(ipDariTerusan("1.2.3.4" + ",1.2.3.4".repeat(400), 1)).toBeNull();
  });

  it("JUMLAH_PROXY_TEPERCAYA: bawaan 1, nilai janggal kembali ke 1", () => {
    expect(jumlahProxyTepercaya(undefined)).toBe(1);
    expect(jumlahProxyTepercaya("")).toBe(1);
    expect(jumlahProxyTepercaya("2")).toBe(2);
    expect(jumlahProxyTepercaya("0")).toBe(0);
    expect(jumlahProxyTepercaya("-1")).toBe(1);
    expect(jumlahProxyTepercaya("abc")).toBe(1);
  });
});
