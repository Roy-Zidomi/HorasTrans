/**
 * Tahap 4: log terstruktur tanpa data pribadi (PRD "Privasi"). Tiap baris log adalah JSON, dan
 * nama, email, nomor telepon, token, serta kunci tidak boleh lolos ke dalamnya, baik lewat
 * nama kolom maupun terselip di dalam pesan galat.
 */
import { afterEach, describe, expect, it } from "vitest";
import { catat, log, pasangPenjagaKonsol, pasangPenulisLog, ringkasGalat, saringData, saringTeks } from "@/server/log";

const baris: { tingkat: string; isi: Record<string, unknown>; mentah: string }[] = [];
let pulihkan: (() => void) | null = null;

function tangkap(): void {
  baris.length = 0;
  pulihkan = pasangPenulisLog((tingkat, mentah) => baris.push({ tingkat, isi: JSON.parse(mentah) as Record<string, unknown>, mentah }));
}

afterEach(() => {
  pulihkan?.();
  pulihkan = null;
});

describe("Tahap 4 log terstruktur tanpa data pribadi", () => {
  it("Tahap 4 log: tiap kejadian ditulis sebagai satu baris JSON dengan waktu, tingkat, sumber, peristiwa, dan pesan", () => {
    tangkap();
    log.info("worker.tugas", "kirim-tiket: 2 pesan terkirim", { tugas: "kirim-tiket", lamaMs: 41 });

    expect(baris).toHaveLength(1);
    expect(baris[0]!.mentah).not.toContain("\n");
    expect(baris[0]!.isi).toMatchObject({ tingkat: "info", sumber: "web", peristiwa: "worker.tugas", pesan: "kirim-tiket: 2 pesan terkirim", tugas: "kirim-tiket", lamaMs: 41 });
    expect(new Date(baris[0]!.isi.waktu as string).toISOString()).toBe(baris[0]!.isi.waktu);
  });

  it("Tahap 4 log: kolom yang namanya menunjukkan data pribadi atau rahasia diganti penanda, sampai ke objek bersarang", () => {
    const hasil = saringData({
      kode: "K7M3Q9X",
      nama: "Butet Sinaga",
      namaPemesan: "Butet Sinaga",
      email: "butet@contoh.id",
      telepon: "+6281234567890",
      tujuan: "+6281234567890",
      tokenQr: "abcDEF123456",
      kataSandi: "rahasia-sekali",
      authorization: "Basic abc",
      serverKey: "SB-Mid-server-xyz",
      badan: '{"email":"a@b.id"}',
      pesanan: { kode: "K7M3Q9X", pemilik: { email: "butet@contoh.id", nik: "1271010101010001" } },
      // Audit temuan 8: nama kolom yang dulu lolos.
      kontak: "butet@contoh.id",
      kontakBaru: { surel: "butet@contoh.id" },
      penerima: "Butet Sinaga",
      penumpang: ["Butet Sinaga", "Jonatan Purba"],
      namaPetugas: "Rosmawati Nainggolan",
      nomorHp: "6281234567890",
      wa: "6281234567890",
      detail: "Key (nama)=(Butet Sinaga) already exists.",
      kueri: "select 1",
      tugas: "kirim-tiket",
    });
    expect(hasil).toEqual({
      kode: "K7M3Q9X",
      nama: "[disaring]",
      namaPemesan: "[disaring]",
      email: "[disaring]",
      telepon: "[disaring]",
      tujuan: "[disaring]",
      tokenQr: "[disaring]",
      kataSandi: "[disaring]",
      authorization: "[disaring]",
      serverKey: "[disaring]",
      badan: "[disaring]",
      pesanan: { kode: "K7M3Q9X", pemilik: { email: "[disaring]", nik: "[disaring]" } },
      kontak: "[disaring]",
      kontakBaru: "[disaring]",
      penerima: "[disaring]",
      penumpang: "[disaring]",
      namaPetugas: "[disaring]",
      nomorHp: "[disaring]",
      wa: "[disaring]",
      detail: "[disaring]",
      kueri: "[disaring]",
      tugas: "kirim-tiket",
    });
  });

  it("Tahap 4 log: alamat email dan nomor telepon yang terselip di teks bebas ikut dibuang", () => {
    expect(saringTeks("Tiruan: pengiriman email ke budi+gagal@tes.lokal sengaja digagalkan.")).toBe("Tiruan: pengiriman email ke [email] sengaja digagalkan.");
    expect(saringTeks("WhatsApp ke +6281234567890 ditolak, juga 081234567891 dan 81234567892")).toBe("WhatsApp ke [telepon] ditolak, juga [telepon] dan [telepon]");
    // Audit temuan 8: nomor yang ditulis dengan kode negara tanpa tanda plus, seperti di tujuan WhatsApp.
    expect(saringTeks("Gateway menolak 6281234567890 dan wa.me/6285212345678")).toBe("Gateway menolak [telepon] dan wa.me/[telepon]");
    // Kode booking, referensi pembayaran, nilai rupiah, dan jam tidak ikut terbuang.
    const aman = "Pesanan K7M3Q9X referensi HT-20261224-000123 senilai 240000 pada 2026-12-24T02:17:00.000Z";
    expect(saringTeks(aman)).toBe(aman);
  });

  it("Tahap 4 log: galat kueri basis data dicatat tanpa nilai parameter dan tanpa rincian baris yang melanggar", () => {
    const pg = Object.assign(new Error('duplicate key value violates unique constraint "pengguna_email_unik"'), {
      name: "PostgresError",
      code: "23505",
      constraint_name: "pengguna_email_unik",
      table_name: "pengguna",
      detail: "Key (email)=(butet@contoh.id) already exists.",
    });
    const kueri = new Error('Failed query: insert into "pengguna" ("nama", "email", "telepon") values ($1, $2, $3)\nparams: Butet Sinaga,butet@contoh.id,+6281234567890', { cause: pg });

    const ringkas = ringkasGalat(kueri);
    const teks = JSON.stringify(ringkas);
    expect(teks).not.toMatch(/Butet|contoh\.id|81234567890/);
    expect(ringkas.pesan).toContain("params: [disaring]");
    expect(ringkas.sebab).toMatchObject({ nama: "PostgresError", kode: "23505", batasan: "pengguna_email_unik", tabel: "pengguna" });
    expect(teks).not.toContain("already exists");
    // Lokasi di kode tetap ada untuk mencari sebabnya.
    expect(ringkas.tumpukan?.[0]).toMatch(/^at /);
  });

  it("Tahap 4 log (audit temuan 8): nilai yang dikutip PostgreSQL di pesan galatnya dibuang, nama batasan dan tabel tetap ada", () => {
    const pg = (pesan: string) => Object.assign(new Error(pesan), { name: "PostgresError", severity: "ERROR", code: "22P02" });
    expect(ringkasGalat(pg('invalid input syntax for type integer: "Butet Sinaga"')).pesan).toBe("invalid input syntax for type integer: [disaring]");
    expect(ringkasGalat(pg('invalid input value for enum status_pesanan: "Butet \\"Sinaga\\""')).pesan).toBe("invalid input value for enum status_pesanan: [disaring]");
    expect(ringkasGalat(pg('value "Jonatan Purba" is out of range for type integer')).pesan).toBe("value [disaring] is out of range for type integer");
    const batasan = 'new row for relation "tiket" violates check constraint "tiket_harga_positif"';
    expect(ringkasGalat(pg(batasan)).pesan).toBe(batasan);
    // Galat biasa tidak diubah: aturan ini hanya untuk pesan dari basis data.
    expect(ringkasGalat(new Error('Kota: "Medan" tidak aktif')).pesan).toBe('Kota: "Medan" tidak aktif');
  });

  it("Tahap 4 log (audit temuan 8): galat yang dicetak kerangka kerja lewat console tidak membawa teks SQL, parameter, atau rincian baris", () => {
    tangkap();
    const asli = { log: console.log, error: console.error, warn: console.warn };
    const lepas = pasangPenjagaKonsol();
    try {
      expect(console.error).not.toBe(asli.error);
      // Bentuk galat Drizzle: parameter dan galat PostgreSQL ikut sebagai properti objeknya.
      const pg = Object.assign(new Error('duplicate key value violates unique constraint "pengguna_email_unik"'), { name: "PostgresError", severity: "ERROR", code: "23505", detail: "Key (email)=(butet@contoh.id) already exists." });
      const kueri = Object.assign(new Error('Failed query: insert into "pesanan" ("nama_pemesan", "email") values ($1, $2)\nparams: Butet Sinaga,butet@contoh.id', { cause: pg }), {
        query: 'insert into "pesanan" ("nama_pemesan", "email") values ($1, $2)',
        params: ["Butet Sinaga", "butet@contoh.id"],
      });
      console.error(kueri);
      console.error("\u001b[31m ⨯\u001b[39m", kueri);
      console.warn("Kirim ke %s gagal, coba %d kali lagi", "butet@contoh.id", 3, { telepon: "+6281234567890", kode: "K7M3Q9X" });
      console.log("baris pertama\nbaris kedua untuk 081234567891");
      console.log("");
      // Baris dari logger sendiri tidak dibungkus dua kali.
      log.info("uji.langsung", "satu baris");
    } finally {
      lepas();
    }
    expect(console.error).toBe(asli.error);
    expect(console.log).toBe(asli.log);

    expect(baris.map((b) => [b.tingkat, b.isi.peristiwa])).toEqual([["galat", "konsol"], ["galat", "konsol"], ["waspada", "konsol"], ["info", "konsol"], ["info", "uji.langsung"]]);
    const semua = baris.map((b) => b.mentah).join("\n");
    expect(semua).not.toMatch(/Butet|contoh\.id|81234567/);
    expect(semua).not.toContain("already exists");
    expect(baris[0]!.isi).toMatchObject({ pesan: "galat dicetak ke konsol", galat: { nama: "Error", sebab: { nama: "PostgresError", kode: "23505" } } });
    expect(baris[1]!.isi.pesan).toBe("⨯");
    expect(baris[2]!.isi.pesan).toBe('Kirim ke [email] gagal, coba 3 kali lagi {"telepon":"[disaring]","kode":"K7M3Q9X"}');
    expect(baris[3]!.isi.pesan).toBe("baris pertama | baris kedua untuk [telepon]");
    for (const b of baris) expect(b.mentah).not.toContain("\n");
  });

  it("Tahap 4 log: galat yang dicatat lewat catat() tidak membawa data pribadi dari pesan galatnya", () => {
    tangkap();
    log.galat("pengiriman.gagal_diproses", "gagal mengirim e-tiket setelah pembayaran", { pesananId: "0a1b", kepada: "butet@contoh.id" }, new Error("SMTP menolak butet@contoh.id (telepon +6281234567890)"));

    expect(baris[0]!.tingkat).toBe("galat");
    expect(baris[0]!.mentah).not.toMatch(/butet|contoh\.id|81234567890/);
    expect(baris[0]!.isi).toMatchObject({ peristiwa: "pengiriman.gagal_diproses", pesananId: "0a1b", kepada: "[disaring]", galat: { nama: "Error", pesan: "SMTP menolak [email] (telepon [telepon])" } });
  });

  it("Tahap 4 log: mencatat tidak pernah melempar, juga untuk data yang tidak bisa dijadikan JSON", () => {
    tangkap();
    const melingkar: Record<string, unknown> = { a: 1 };
    melingkar.diri = melingkar;
    expect(() => catat("waspada", "uji.melingkar", "data melingkar", melingkar)).not.toThrow();
    expect(baris).toHaveLength(1);
    expect(baris[0]!.isi.peristiwa).toBe("uji.melingkar");

    expect(saringTeks("x".repeat(5000)).length).toBeLessThan(2100);
  });
});
