/**
 * Pengiriman e-tiket (P-07, P-08; Aturan 8 dan 10). Pengirim tiruan mencatat tiap pesan ke
 * tabel pesan_tiruan; kegagalan ditiru lewat alamat tujuan (lihat tiruan-pesan.ts).
 */
import { asc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { pengiriman, pesanTiruan } from "@/db/skema";
import { GalatAksesPesanan, GalatAplikasi, GalatAturan } from "@/lib/galat";
import { pasangAdapter } from "@/server/adapter";
import type { PengirimEmail } from "@/server/adapter/pesan";
import { emailTiruan } from "@/server/adapter/tiruan-pesan";
import { kirimUlangTiket, prosesAntrean } from "@/server/layanan/pengiriman";
import type { Pemesan } from "@/server/layanan/akses";
import { ambilPesanan, batalkanPesanan, bukaDenganTautan, bukaPesananTamu, matikanTautan } from "@/server/layanan/pesanan";
import { muatRincian } from "@/server/layanan/rincian";
import { pdfTiket, teksPdf } from "@/server/tiket/pdf";
import { qrSvg } from "@/server/tiket/qr";
import { batasTautan, tautanCocok, tautanTiket, uraiTautan } from "@/server/tiket/tautan";
import { buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, type DataDasar } from "./bantuan";
import { bayarLunas, kosongkanPenjualan, pesan, pesananDari, tamu, tiketDari } from "./bantuan-penjualan";

/** Bagian sesudah /t/ dari tautan tiket di dalam isi pesan. */
function tautanDi(isi: string): string {
  const cocok = /http:\/\/localhost:3000\/t\/([A-Za-z0-9_-]+)/.exec(isi);
  if (!cocok) throw new Error("Pesan tidak memuat tautan tiket.");
  return cocok[1]!;
}

const [MDN, SDK] = [1, 2] as const;
const TANGGAL = hari(5);

let dasar: DataDasar;
let perjalananId: number;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
});

beforeEach(async () => {
  await kosongkanPenjualan();
  ({ perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL }));
});

const KONTAK = { nama: "Budi Sitorus", email: "budi@tes.lokal", telepon: "081234567891" };

async function pesananLunas(kontak: { nama: string; email: string; telepon: string } = KONTAK, kursi: [string, string] = ["1A", "1B"]) {
  const p = await pesan(perjalananId, MDN, SDK, kursi, { kontak, nama: ["Budi Sitorus", "Lamria Hutagalung"] });
  await bayarLunas(p);
  return { ...p, id: (await pesananDari(p.kode)).id };
}

const antrean = (pesananId: string) => db.select().from(pengiriman).where(eq(pengiriman.pesananId, pesananId)).orderBy(asc(pengiriman.id));
const kotakKeluar = () => db.select().from(pesanTiruan).orderBy(asc(pesanTiruan.id));

describe("P-07 e-tiket dikirim ke email dan WhatsApp setelah lunas", () => {
  it("P-07 setelah lunas, e-tiket terkirim ke email dan WhatsApp, paling lama 2 menit", async () => {
    const p = await pesananLunas();
    // Antrean dibuat di transaksi penerbitan; belum ada pesan yang keluar sebelum diproses.
    expect((await antrean(p.id)).map((k) => [k.kanal, k.status, k.pemicu])).toEqual([["email", "antre", "otomatis"], ["whatsapp", "antre", "otomatis"]]);
    expect(await kotakKeluar()).toEqual([]);

    expect(await prosesAntrean({ pesananId: p.id })).toEqual({ terkirim: 2, gagal: 0, ditunda: 0 });

    const baris = await pesananDari(p.kode);
    const kirim = await antrean(p.id);
    expect(kirim.map((k) => [k.kanal, k.status, k.tujuan, k.percobaan])).toEqual([["email", "terkirim", "budi@tes.lokal", 1], ["whatsapp", "terkirim", "+6281234567891", 1]]);
    for (const k of kirim) {
      expect(k.terkirimPada!.getTime() - baris.dibayarPada!.getTime()).toBeLessThan(120_000);
      expect(k.idPesanPenyedia).toMatch(/^tiruan-\d+$/);
    }
    // Diproses lagi: tidak ada yang terkirim dua kali.
    expect(await prosesAntrean({ pesananId: p.id })).toEqual({ terkirim: 0, gagal: 0, ditunda: 0 });
    expect(await kotakKeluar()).toHaveLength(2);
  });

  it("P-07 isi e-tiket: kode booking, kursi, jam, titik naik, tautan tiket, dan PDF terlampir", async () => {
    const p = await pesananLunas();
    await prosesAntrean({ pesananId: p.id });
    const [email, wa] = await kotakKeluar();

    expect(email).toMatchObject({ kanal: "email", tujuan: "budi@tes.lokal", berhasil: true });
    expect(email!.subjek).toContain(p.kode);
    for (const isi of [email!.isi, wa!.isi]) {
      expect(isi).toContain(p.kode);
      expect(isi).toContain("Kursi 1A: Budi Sitorus");
      expect(isi).toContain("Kursi 1B: Lamria Hutagalung");
      expect(isi).toContain("08.30 WIB");
      expect(isi).toContain("Loket Medan");
      expect(await bukaDenganTautan(tautanDi(isi))).toEqual({ kode: p.kode, versi: p.versiAkses, lewatTautan: true });
    }
    expect(email!.lampiran).toMatchObject([{ nama: `e-tiket-${p.kode}.pdf`, tipe: "application/pdf" }]);
    expect(email!.lampiran![0]!.ukuran).toBeGreaterThan(2_000);
    expect(wa).toMatchObject({ kanal: "whatsapp", tujuan: "+6281234567891", berhasil: true });
    expect(wa!.lampiran).toMatchObject([{ tipe: "application/pdf" }]);
  });

  it("Aturan 8: WhatsApp gagal, SMS berisi tautan tiket menyusul; email tetap terkirim", async () => {
    // Nomor berakhiran 0000 selalu gagal di WhatsApp tiruan.
    const p = await pesananLunas({ ...KONTAK, telepon: "081234560000" });
    expect(await prosesAntrean({ pesananId: p.id })).toEqual({ terkirim: 2, gagal: 1, ditunda: 0 });

    expect((await antrean(p.id)).map((k) => [k.kanal, k.status, k.pemicu])).toEqual([
      ["email", "terkirim", "otomatis"],
      ["whatsapp", "gagal", "otomatis"],
      ["sms", "terkirim", "cadangan"],
    ]);
    const sms = (await kotakKeluar()).find((m) => m.kanal === "sms")!;
    expect(sms).toMatchObject({ tujuan: "+6281234560000", berhasil: true });
    expect(await bukaDenganTautan(tautanDi(sms.isi))).toEqual({ kode: p.kode, versi: p.versiAkses, lewatTautan: true });
    expect(sms.isi).toContain(p.kode);
    // SMS tidak memuat nama penumpang.
    expect(sms.isi).not.toContain("Budi");
  });

  it("P-07 email gagal tidak menghentikan WhatsApp", async () => {
    const p = await pesananLunas({ ...KONTAK, email: "budi+gagal@tes.lokal" });
    expect(await prosesAntrean({ pesananId: p.id })).toEqual({ terkirim: 1, gagal: 1, ditunda: 0 });
    expect((await antrean(p.id)).map((k) => [k.kanal, k.status])).toEqual([["email", "gagal"], ["whatsapp", "terkirim"]]);
    expect((await antrean(p.id))[0]!.galatTerakhir).toContain("digagalkan");
  });

  it("P-07 semua kanal gagal: tiket tetap terbit dan halaman pesanan tetap menampilkannya", async () => {
    // Email +gagal, dan nomor berakhiran 00000 gagal di WhatsApp maupun SMS.
    const p = await pesananLunas({ ...KONTAK, email: "budi+gagal@tes.lokal", telepon: "081234500000" });
    expect(await prosesAntrean({ pesananId: p.id })).toEqual({ terkirim: 0, gagal: 3, ditunda: 0 });

    const r = await ambilPesanan(p.pemesan, p.kode);
    expect(r.status).toBe("terbit");
    expect(r.tiket.map((t) => [t.nomorKursi, t.status, t.tokenQr !== null])).toEqual([["1A", "terjual", true], ["1B", "terjual", true]]);
    expect(r.pengiriman.map((k) => [k.kanal, k.status])).toEqual([["email", "gagal"], ["whatsapp", "gagal"], ["sms", "gagal"]]);
    // Tujuan ditampilkan tersamar.
    expect(r.pengiriman[0]!.tujuan).toBe("bu•••@tes.lokal");
    expect(r.pengiriman[1]!.tujuan).toBe("+62 812 •••• 0000");
  });

  it("P-07 gangguan sementara di penyedia dicoba lagi sampai terkirim", async () => {
    let panggilan = 0;
    const rewel: PengirimEmail = {
      nama: "tiruan",
      kirim: (isi) => (++panggilan === 1 ? Promise.resolve({ ok: false, galat: "Penyedia sibuk", sementara: true }) : emailTiruan.kirim(isi)),
    };
    const pulihkan = pasangAdapter({ email: rewel });
    try {
      const p = await pesananLunas();
      const t0 = new Date();
      expect(await prosesAntrean({ pesananId: p.id, sekarang: t0 })).toEqual({ terkirim: 1, gagal: 0, ditunda: 1 });
      expect((await antrean(p.id))[0]).toMatchObject({ kanal: "email", status: "antre", percobaan: 1, galatTerakhir: "Penyedia sibuk" });
      // Belum waktunya dicoba lagi.
      expect(await prosesAntrean({ pesananId: p.id, sekarang: new Date(t0.getTime() + 5_000) })).toEqual({ terkirim: 0, gagal: 0, ditunda: 0 });
      expect(await prosesAntrean({ pesananId: p.id, sekarang: new Date(t0.getTime() + 20_000) })).toEqual({ terkirim: 1, gagal: 0, ditunda: 0 });
      expect((await antrean(p.id))[0]).toMatchObject({ status: "terkirim", percobaan: 2 });
    } finally {
      pulihkan();
    }
  });

  it("P-07 pengirim yang melempar galat tidak menjatuhkan antrean; kanal lain tetap jalan", async () => {
    const rusak: PengirimEmail = { nama: "tiruan", kirim: () => Promise.reject(new Error("sambungan putus")) };
    const pulihkan = pasangAdapter({ email: rusak });
    try {
      const p = await pesananLunas();
      expect(await prosesAntrean({ pesananId: p.id })).toEqual({ terkirim: 1, gagal: 0, ditunda: 1 });
      expect((await antrean(p.id)).map((k) => [k.kanal, k.status])).toEqual([["email", "antre"], ["whatsapp", "terkirim"]]);
    } finally {
      pulihkan();
    }
  });

  it("P-07 tiket yang dibatalkan sebelum pesannya terkirim tidak dikirim", async () => {
    const p = await pesananLunas();
    await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 270_000 });
    expect(await prosesAntrean({ pesananId: p.id })).toEqual({ terkirim: 0, gagal: 2, ditunda: 0 });
    expect(await kotakKeluar()).toEqual([]);
    // WhatsApp yang gagal karena pesanan batal tidak memicu SMS.
    expect((await antrean(p.id)).map((k) => k.kanal)).toEqual(["email", "whatsapp"]);
  });

  it("P-07 worker memproses semua antrean yang sudah waktunya, tanpa mengirim satu pesan dua kali", async () => {
    const a = await pesananLunas();
    const b = await pesananLunas({ nama: "Rina", email: "rina@tes.lokal", telepon: "081355512341" }, ["2A", "2B"]);
    const hasil = await Promise.all([prosesAntrean(), prosesAntrean(), prosesAntrean()]);
    expect(hasil.reduce((n, h) => n + h.terkirim, 0)).toBe(4);
    expect(await kotakKeluar()).toHaveLength(4);
    expect([...(await antrean(a.id)), ...(await antrean(b.id))].every((k) => k.status === "terkirim" && k.percobaan === 1)).toBe(true);
  });
});

describe("P-08 unduh dan kirim ulang tiket", () => {
  it("P-08 kirim ulang ke email atau WhatsApp memakai kontak yang tercatat di pesanan", async () => {
    const p = await pesananLunas();
    await prosesAntrean({ pesananId: p.id });

    expect(await kirimUlangTiket(p.pemesan, p.kode, { kanal: "email" })).toEqual({ kanal: "email", terkirim: true, tujuan: "bu•••@tes.lokal", lewatSms: false });
    expect(await kirimUlangTiket(p.pemesan, p.kode, { kanal: "whatsapp" })).toEqual({ kanal: "whatsapp", terkirim: true, tujuan: "+62 812 •••• 7891", lewatSms: false });
    expect((await kotakKeluar()).map((m) => m.kanal)).toEqual(["email", "whatsapp", "email", "whatsapp"]);
    expect((await antrean(p.id)).filter((k) => k.pemicu === "kirim_ulang")).toHaveLength(2);
  });

  it("P-08 kirim ulang lewat WhatsApp yang gagal beralih ke SMS", async () => {
    const p = await pesananLunas({ ...KONTAK, telepon: "081234560000" });
    await prosesAntrean({ pesananId: p.id });
    expect(await kirimUlangTiket(p.pemesan, p.kode, { kanal: "whatsapp" })).toMatchObject({ kanal: "whatsapp", terkirim: true, lewatSms: true });
  });

  it("P-08 kirim ulang dibatasi: paling banyak 3 kali dalam 15 menit per pesanan", async () => {
    const p = await pesananLunas();
    for (let i = 0; i < 3; i++) await kirimUlangTiket(p.pemesan, p.kode, { kanal: "email" });
    const galat = (await galatDari(() => kirimUlangTiket(p.pemesan, p.kode, { kanal: "email" }))) as GalatAturan;
    expect(galat).toBeInstanceOf(GalatAturan);
    expect(galat.message).toContain("Coba lagi dalam");
  });

  it("P-08 tiket yang belum terbit atau sudah dibatalkan tidak bisa dikirim ulang", async () => {
    const belum = await pesan(perjalananId, MDN, SDK, ["3A"]);
    expect(await galatDari(() => kirimUlangTiket(belum.pemesan, belum.kode, { kanal: "email" }))).toBeInstanceOf(GalatAturan);
    const batal = await pesananLunas();
    await batalkanPesanan(batal.pemesan, batal.kode, { nilaiDisetujui: 270_000 });
    expect(await galatDari(() => kirimUlangTiket(batal.pemesan, batal.kode, { kanal: "email" }))).toBeInstanceOf(GalatAturan);
  });

  it("P-08 PDF e-tiket adalah berkas PDF yang sah, juga untuk nama beraksara lain", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A", "1B"], { nama: ["Nguyễn Thị Ánh", "山田 太郎"] });
    await bayarLunas(p);
    const r = await muatRincian(db, await pesananDari(p.kode), new Date());
    const pdf = Buffer.from(await pdfTiket(r));
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.subarray(-6).toString("latin1")).toContain("%%EOF");
    expect(pdf.length).toBeGreaterThan(3_000);
    expect(teksPdf("Nguyễn Thị Ánh")).toBe("Nguyen Thi Ánh");
    expect(teksPdf("山田 太郎")).toBe("?? ??");
    expect(teksPdf("Medan – Sidikalang · Rp150.000")).toBe("Medan – Sidikalang · Rp150.000");
  });
});

describe("Aturan 10: QR dan tautan tiket tanpa data pribadi", () => {
  it("Aturan 10: QR dibuat dari token acak tiket saja", async () => {
    const p = await pesananLunas();
    const [tiket1] = await tiketDari(p.kode);
    const r = await ambilPesanan(p.pemesan, p.kode);
    expect(r.tiket[0]!.tokenQr).toBe(tiket1!.tokenQr);
    const qr = qrSvg(tiket1!.tokenQr);
    expect(qr.ukuran).toBeGreaterThanOrEqual(21);
    expect(qr.jalur).toMatch(/^(M\d+ \d+h\d+v1h-\d+z)+$/);
  });

  it("Aturan 10: tautan tiket hanya memuat kode booking dan tanda tangan, dan tidak bisa dikarang", async () => {
    const p = await pesananLunas();
    const batas = new Date(Date.now() + 3600_000);
    const tautan = tautanTiket(p.kode, p.versiAkses, batas);
    expect(tautan).toMatch(new RegExp(`^http://localhost:3000/t/${p.kode}-[0-9a-z]{5,9}-[A-Za-z0-9_-]{22}$`));
    for (const pribadi of ["budi", "sitorus", "tes.lokal", "81234567891"]) expect(tautan.toLowerCase()).not.toContain(pribadi);

    const terurai = uraiTautan(tautan.split("/t/")[1]!)!;
    expect(terurai.kode).toBe(p.kode);
    expect(terurai.batasDetik).toBe(Math.floor(batas.getTime() / 1000));
    expect(tautanCocok(terurai.kode, p.versiAkses, terurai.batasDetik, terurai.tanda)).toBe(true);
    // Tanda milik pesanan lain, versi akses yang sudah dinaikkan, dan tanda karangan ditolak.
    expect(tautanCocok("ZZZZZZZ", p.versiAkses, terurai.batasDetik, terurai.tanda)).toBe(false);
    expect(tautanCocok(p.kode, p.versiAkses + 1, terurai.batasDetik, terurai.tanda)).toBe(false);
    expect(tautanCocok(p.kode, p.versiAkses, terurai.batasDetik, "A".repeat(22))).toBe(false);
    const b36 = terurai.batasDetik.toString(36);
    for (const rusak of ["", p.kode, `${p.kode}-`, `${p.kode}-${terurai.tanda}`, `${p.kode}-${b36}-pendek`, `-${b36}-${terurai.tanda}`, `../${p.kode}-${b36}-${terurai.tanda}`, `${p.kode}-${b36.toUpperCase()}X-${terurai.tanda}`]) {
      expect(uraiTautan(rusak), rusak).toBeNull();
    }
  });
});

describe("Tautan tiket: berbatas waktu, bisa dimatikan, dan tidak cukup untuk membatalkan (Aturan 9)", () => {
  const JAM = 3600_000;

  it("berlaku sampai 24 jam sesudah bus tiba, dan paling singkat 72 jam sejak dikirim", () => {
    const kini = new Date("2027-03-01T00:00:00Z");
    // Perjalanan masih seminggu lagi: batasnya mengikuti jam tiba.
    const tibaJauh = new Date(kini.getTime() + 7 * 24 * JAM);
    expect(batasTautan(tibaJauh, kini).getTime()).toBe(tibaJauh.getTime() + 24 * JAM);
    // Kabar refund dikirim sesudah perjalanan lewat: tetap bisa dibuka tiga hari.
    const tibaLampau = new Date(kini.getTime() - 10 * 24 * JAM);
    expect(batasTautan(tibaLampau, kini).getTime()).toBe(kini.getTime() + 72 * JAM);
  });

  it("tautan yang lewat batasnya tidak membuka apa pun, dan batasnya tidak bisa diundur", async () => {
    const p = await pesananLunas();
    await prosesAntrean({ pesananId: p.id });
    const token = tautanDi((await kotakKeluar())[0]!.isi);
    const terurai = uraiTautan(token)!;
    const tiba = (await ambilPesanan(p.pemesan, p.kode)).tibaPada;
    expect(terurai.batasDetik).toBeGreaterThanOrEqual(Math.floor(tiba.getTime() / 1000) + 24 * 3600 - 1);

    const batas = new Date(terurai.batasDetik * 1000);
    expect(await bukaDenganTautan(token, { sekarang: new Date(batas.getTime() - 1000) })).not.toBeNull();
    expect(await bukaDenganTautan(token, { sekarang: new Date(batas.getTime() + 1000) })).toBeNull();
    // Mengganti batas di alamat tidak menolong: tandanya ikut menandatangani batas itu.
    const diundur = `${p.kode}-${(terurai.batasDetik + 365 * 24 * 3600).toString(36)}-${terurai.tanda}`;
    expect(uraiTautan(diundur)).not.toBeNull();
    expect(await bukaDenganTautan(diundur)).toBeNull();
  });

  it("pemesan mematikan tautan yang sudah beredar: tautan lama dan akses peramban lain mati, kirim ulang memberi tautan baru", async () => {
    const p = await pesananLunas();
    await prosesAntrean({ pesananId: p.id });
    const lama = tautanDi((await kotakKeluar())[0]!.isi);
    const penerimaTerusan: Pemesan = { ...tamu(), akses: [(await bukaDenganTautan(lama))!] };
    expect((await ambilPesanan(penerimaTerusan, p.kode)).kode).toBe(p.kode);

    const bukti = await matikanTautan(p.pemesan, p.kode);

    expect(bukti).toEqual({ kode: p.kode, versi: p.versiAkses + 1 });
    expect(await bukaDenganTautan(lama)).toBeNull();
    expect(await galatDari(() => ambilPesanan(penerimaTerusan, p.kode))).toBeInstanceOf(GalatAksesPesanan);
    // Pemesan sendiri tetap masuk dengan bukti barunya, dan tiketnya tidak berubah.
    const pemilik: Pemesan = { ...p.pemesan, akses: [bukti] };
    expect((await ambilPesanan(pemilik, p.kode)).status).toBe("terbit");
    expect((await tiketDari(p.kode)).every((t) => t.status === "terjual")).toBe(true);
    // Kirim ulang membawa tautan baru yang berlaku.
    await kirimUlangTiket(pemilik, p.kode, { kanal: "email" });
    const baru = tautanDi((await kotakKeluar()).at(-1)!.isi);
    expect(baru).not.toBe(lama);
    expect(await bukaDenganTautan(baru)).toEqual({ kode: p.kode, versi: p.versiAkses + 1, lewatTautan: true });
  });

  it("pemegang tautan saja bisa melihat tiket, tetapi tidak bisa membatalkan atau mematikan tautan; dengan kode booking + kontak bisa", async () => {
    const p = await pesananLunas();
    await prosesAntrean({ pesananId: p.id });
    const token = tautanDi((await kotakKeluar())[0]!.isi);
    const lewatTautan: Pemesan = { ...tamu(), akses: [(await bukaDenganTautan(token))!] };

    const r = await ambilPesanan(lewatTautan, p.kode);
    expect(r.tiket.map((t) => t.nomorKursi)).toEqual(["1A", "1B"]);
    const batal = (await galatDari(() => batalkanPesanan(lewatTautan, p.kode, { nilaiDisetujui: 0 }))) as GalatAplikasi;
    const matikan = (await galatDari(() => matikanTautan(lewatTautan, p.kode))) as GalatAplikasi;
    expect(batal.kode).toBe("PERLU_KONTAK");
    expect(matikan.kode).toBe("PERLU_KONTAK");
    expect((await pesananDari(p.kode)).status).toBe("terbit");
    expect((await pesananDari(p.kode)).versiAkses).toBe(p.versiAkses);

    // Orang yang sama membuktikan diri dengan kode booking + email pemesan: sekarang boleh.
    const terbukti: Pemesan = { ...tamu(), akses: [await bukaPesananTamu({ kode: p.kode, kontak: "budi@tes.lokal" }, { ip: "10.9.9.9" })] };
    const pratinjau = await batalkanPesanan(terbukti, p.kode, { nilaiDisetujui: 1 }).catch((e: unknown) => e as GalatAplikasi);
    expect((pratinjau as GalatAplikasi).kode).toBe("REFUND_BERUBAH");
  });
});
