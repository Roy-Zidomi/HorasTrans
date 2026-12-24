/**
 * Tahap 4: pemantauan. Peringatan dibuat saat webhook ditolak atau gagal dan saat pengiriman
 * tiket menyerah; kejadian yang sama hanya menambah hitungan; peringatan diteruskan ke saluran
 * jaga; worker yang mati atau macet ketahuan dari detaknya. Tidak ada data pribadi di peringatan.
 */
import { and, asc, desc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { detakWorker, logAudit, pengiriman, peringatan } from "@/db/skema";
import { GalatAkses, GalatTidakDitemukan } from "@/lib/galat";
import { onRequestError, PESAN_AKSI_ASAL_LAIN } from "@/instrumentation";
import { pasangAdapter } from "@/server/adapter";
import { buatPenerusWebhook, type IsiPeringatan } from "@/server/adapter/peringatan";
import type { Aktor } from "@/server/izin";
import { terimaNotifikasi } from "@/server/layanan/pembayaran";
import { ambilPemantauan, tanganiPeringatan } from "@/server/layanan/pemantauan";
import { prosesAntrean } from "@/server/layanan/pengiriman";
import { ambilRingkasan } from "@/server/layanan/ringkasan";
import { pasangPenulisLog } from "@/server/log";
import { catatDetak, isiPenerusan, kesehatanWorker, laporkan, periksaArsipWal, rapikanDetak, tenggangDetik, teruskanPeringatan } from "@/server/pemantauan";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, type DataDasar } from "./bantuan";
import { bayarLunas, kosongkanPenjualan, mulaiBayar, pesan, pesananDari } from "./bantuan-penjualan";

const [MDN, SDK] = [1, 2] as const;
const MENIT = 60_000;

let dasar: DataDasar;
let admin: Aktor;
let perjalananId: number;
const log: string[] = [];

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  admin = await buatAktor("admin");
  pasangPenulisLog((_tingkat, baris) => log.push(baris));
});

beforeEach(async () => {
  await kosongkanPenjualan();
  ({ perjalananId } = await buatPerjalanan(dasar, { tanggal: hari(5) }));
  log.length = 0;
});

const terbuka = () => db.select().from(peringatan).where(eq(peringatan.status, "baru")).orderBy(asc(peringatan.id));

describe("Tahap 4 pemantauan: peringatan", () => {
  it("Tahap 4 peringatan: kejadian yang sama selama belum ditangani hanya menambah hitungan; setelah ditangani, kejadian baru membuat peringatan baru", async () => {
    for (let i = 0; i < 3; i++) await laporkan({ jenis: "worker_gagal", kunci: "kirim-tiket", ringkasan: `Tugas worker kirim-tiket gagal: percobaan ${i + 1}` });
    await laporkan({ jenis: "worker_gagal", kunci: "cek-pembayaran", ringkasan: "Tugas worker cek-pembayaran gagal" });

    let baris = await terbuka();
    expect(baris.map((b) => [b.kunci, b.jumlah, b.tingkat])).toEqual([["kirim-tiket", 3, "tinggi"], ["cek-pembayaran", 1, "tinggi"]]);
    expect(baris[0]!.ringkasan).toBe("Tugas worker kirim-tiket gagal: percobaan 3");
    expect(baris[0]!.terakhirPada.getTime()).toBeGreaterThanOrEqual(baris[0]!.pertamaPada.getTime());

    expect((await tanganiPeringatan(admin, { id: baris[0]!.id, catatan: "Penyedia pesan sempat mati" })).pesan).toMatch(/ditangani/);
    await laporkan({ jenis: "worker_gagal", kunci: "kirim-tiket", ringkasan: "Tugas worker kirim-tiket gagal lagi" });
    baris = await terbuka();
    expect(baris.map((b) => [b.kunci, b.jumlah])).toEqual([["cek-pembayaran", 1], ["kirim-tiket", 1]]);
    expect(await db.$count(peringatan)).toBe(3);
  });

  it("Tahap 4 peringatan: ringkasan dan data disaring dari email dan nomor telepon, dan tiap peringatan ditulis ke log terstruktur", async () => {
    await laporkan({
      jenis: "tiket_tidak_terkirim",
      kunci: "K7M3Q9X:tiket:email",
      ringkasan: "E-tiket pesanan K7M3Q9X tidak terkirim ke butet@contoh.id (+6281234567890)",
      data: { kode: "K7M3Q9X", email: "butet@contoh.id", keterangan: "ditolak untuk 081234567891" },
    });
    const [p] = await terbuka();
    expect(p!.ringkasan).toBe("E-tiket pesanan K7M3Q9X tidak terkirim ke [email] ([telepon])");
    expect(p!.data).toEqual({ kode: "K7M3Q9X", email: "[disaring]", keterangan: "ditolak untuk [telepon]" });

    const baris = log.map((b) => JSON.parse(b) as Record<string, unknown>).find((b) => b.peristiwa === "peringatan.tiket_tidak_terkirim");
    expect(baris).toMatchObject({ tingkat: "galat", kode: "K7M3Q9X", email: "[disaring]" });
    expect(log.join("\n")).not.toMatch(/butet|contoh\.id|81234567/);
  });

  it("Tahap 4 peringatan: webhook dengan tanda tangan salah ditolak dan menghasilkan satu peringatan per penyedia per hari", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    const palsu = JSON.stringify({ referensi, status: "lunas", nilai: 150_000 });

    for (let i = 0; i < 4; i++) {
      const jawab = await terimaNotifikasi("tiruan", palsu, new Headers({ "x-tanda-tangan": "0".repeat(64) }));
      expect(jawab).toMatchObject({ kode: 401, hasil: "ditolak" });
    }
    expect((await pesananDari(p.kode)).status).toBe("menunggu_bayar");

    const baris = await terbuka();
    expect(baris).toHaveLength(1);
    expect(baris[0]).toMatchObject({ jenis: "webhook_ditolak", tingkat: "sedang", jumlah: 4, data: { penyedia: "tiruan" } });
    expect(baris[0]!.kunci).toMatch(/^tiruan:\d{4}-\d{2}-\d{2}$/);
    // Badan notifikasi palsu tidak ikut tercatat.
    expect(JSON.stringify(baris[0])).not.toContain(referensi);
  });

  it("Tahap 4 peringatan: webhook sah yang gagal diproses dijawab 503 dan menghasilkan peringatan tingkat tinggi", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1B"]);
    const referensi = await mulaiBayar(p);
    // Gateway tiruan yang notifikasinya sah tetapi isinya membuat pemrosesan gagal.
    const pulih = pasangAdapter({
      pembayaran: {
        nama: "tiruan",
        buatTransaksi: async () => {
          throw new Error("tidak dipakai");
        },
        cekStatus: async () => null,
        tutup: async () => {},
        uraiNotifikasi: () => ({ referensi, status: "lunas", nilai: Number.NaN, idTransaksiGateway: "x", statusMentah: "settlement", dibayarPada: new Date("tidak sah") }),
      } as never,
    });
    try {
      const jawab = await terimaNotifikasi("tiruan", "{}", new Headers());
      expect(jawab).toMatchObject({ kode: 503, hasil: "galat" });
    } finally {
      pulih();
    }
    const baris = await terbuka();
    expect(baris.map((b) => [b.jenis, b.kunci, b.tingkat])).toEqual([["webhook_gagal", "tiruan", "tinggi"]]);
    expect(baris[0]!.data).toMatchObject({ penyedia: "tiruan", referensi });
    expect(log.some((b) => b.includes('"peristiwa":"webhook.gagal_diproses"') && b.includes("gagal memproses notifikasi"))).toBe(true);
  });

  it("Tahap 4 peringatan: e-tiket yang menyerah di email dilaporkan dengan kode booking saja; WhatsApp yang gagal tetapi SMS-nya sampai tidak dilaporkan", async () => {
    const emailGagal = await pesan(perjalananId, MDN, SDK, ["2A"], { kontak: { nama: "Butet Sinaga", email: "butet+gagal@tes.lokal", telepon: "+6281255512341" } });
    await bayarLunas(emailGagal);
    const waGagal = await pesan(perjalananId, MDN, SDK, ["2B"], { kontak: { nama: "Ucok Sinaga", email: "ucok@tes.lokal", telepon: "+628125550000" } });
    await bayarLunas(waGagal);
    await prosesAntrean();
    await prosesAntrean();

    const baris = await terbuka();
    expect(baris.map((b) => [b.jenis, b.kunci])).toEqual([["tiket_tidak_terkirim", `${emailGagal.kode}:tiket:email`]]);
    expect(baris[0]!.ringkasan).toBe(`E-tiket pesanan ${emailGagal.kode} tidak terkirim lewat email setelah 1 percobaan. Kanal lain masih dicoba.`);
    expect(baris[0]!.data).toEqual({ kode: emailGagal.kode, kanal: "email", isi: "tiket", percobaan: 1, kanalLain: "antre" });
    expect(JSON.stringify(baris)).not.toMatch(/Butet|tes\.lokal|81255512341/);
    expect(log.join("\n")).not.toMatch(/Butet|butet|tes\.lokal|81255512341|8125550000/);
  });

  it("Tahap 4 peringatan: bila email menyerah setelah WhatsApp sampai, peringatannya menyebut kanal lain sudah sampai", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["2D"], { kontak: { nama: "Lamria Hutagalung", email: "lamria+gagal@tes.lokal", telepon: "+6281255512351" } });
    await bayarLunas(p);
    const id = (await pesananDari(p.kode)).id;
    // WhatsApp diproses lebih dulu: email ditahan sebentar.
    await db.update(pengiriman).set({ cobaBerikutPada: new Date(Date.now() + 60_000) }).where(and(eq(pengiriman.pesananId, id), eq(pengiriman.kanal, "email")));
    expect(await prosesAntrean({ pesananId: id })).toEqual({ terkirim: 1, gagal: 0, ditunda: 0 });
    expect(await prosesAntrean({ pesananId: id, sekarang: new Date(Date.now() + 120_000) })).toEqual({ terkirim: 0, gagal: 1, ditunda: 0 });

    const [w] = await terbuka();
    expect(w!.ringkasan).toMatch(/Kanal lain sudah sampai\.$/);
    expect(w!.data).toMatchObject({ kanal: "email", kanalLain: "sampai" });
  });

  it("Tahap 4 peringatan: bila email dan SMS cadangan sama-sama menyerah, peringatannya menyebut belum ada kanal yang sampai", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["2C"], { kontak: { nama: "Tiur Manalu", email: "tiur+gagal@tes.lokal", telepon: "+6281255500000" } });
    await bayarLunas(p);
    for (let i = 0; i < 3; i++) await prosesAntrean();

    const id = (await pesananDari(p.kode)).id;
    expect((await db.select().from(pengiriman).where(eq(pengiriman.pesananId, id)).orderBy(asc(pengiriman.id))).map((k) => [k.kanal, k.status])).toEqual([
      ["email", "gagal"],
      ["whatsapp", "gagal"],
      ["sms", "gagal"],
    ]);
    const baris = await terbuka();
    expect(baris.map((b) => b.kunci).sort()).toEqual([`${p.kode}:tiket:email`, `${p.kode}:tiket:sms`]);
    // Saat email menyerah WhatsApp masih dicoba; saat SMS cadangan ikut menyerah, tidak ada lagi yang tersisa.
    expect(baris.find((b) => b.kunci.endsWith(":email"))!.ringkasan).toMatch(/Kanal lain masih dicoba\.$/);
    expect(baris.find((b) => b.kunci.endsWith(":sms"))!.ringkasan).toMatch(/Belum ada kanal yang sampai; hubungi penumpang\.$/);
    expect(baris.find((b) => b.kunci.endsWith(":sms"))!.data).toMatchObject({ kanal: "sms", kanalLain: "gagal" });
  });
});

describe("Tahap 4 pemantauan: meneruskan peringatan ke saluran jaga", () => {
  it("Tahap 4 peringatan: diteruskan sekali; kejadian tambahan baru diteruskan lagi setelah satu jam; yang sudah ditangani tidak diteruskan", async () => {
    const terkirim: IsiPeringatan[] = [];
    const pulih = pasangAdapter({ peringatan: { nama: "uji", kirim: async (isi) => (terkirim.push(isi), { ok: true }) } });
    try {
      const mulai = new Date();
      await laporkan({ jenis: "webhook_gagal", kunci: "midtrans", ringkasan: "Notifikasi pembayaran dari midtrans gagal diproses" });
      await laporkan({ jenis: "worker_gagal", kunci: "pengingat", ringkasan: "Tugas worker pengingat gagal" });
      const [satu, dua] = await terbuka();
      await tanganiPeringatan(admin, { id: dua!.id });

      expect(await teruskanPeringatan({ sekarang: mulai })).toEqual({ diteruskan: 1, gagal: 0 });
      expect(terkirim).toHaveLength(1);
      expect(terkirim[0]!.judul).toBe("[Horas Trans] Perlu segera: Webhook pembayaran gagal diproses");
      expect(terkirim[0]!.teks).toMatch(/Notifikasi pembayaran dari midtrans gagal diproses\nRincian: .*\/admin\/pemantauan$/);
      expect(await teruskanPeringatan({ sekarang: new Date(mulai.getTime() + 5 * MENIT) })).toEqual({ diteruskan: 0, gagal: 0 });

      // Kejadian yang sama bertambah: tidak dibanjiri, baru diteruskan lagi setelah satu jam.
      await laporkan({ jenis: "webhook_gagal", kunci: "midtrans", ringkasan: "Notifikasi pembayaran dari midtrans gagal diproses" });
      expect(await teruskanPeringatan({ sekarang: new Date(mulai.getTime() + 30 * MENIT) })).toEqual({ diteruskan: 0, gagal: 0 });
      expect(await teruskanPeringatan({ sekarang: new Date(mulai.getTime() + 61 * MENIT) })).toEqual({ diteruskan: 1, gagal: 0 });
      expect(terkirim[1]!.teks).toContain("Terjadi 2 kali sejak");
      expect(satu!.jenis).toBe("webhook_gagal");
    } finally {
      pulih();
    }
  });

  it("Tahap 4 peringatan (audit temuan 14): server action dari asal lain dicatat sebagai penolakan, bukan galat server yang membunyikan peringatan", async () => {
    type Argumen = Parameters<typeof onRequestError>;
    const permintaan = { path: "/cari", method: "POST", headers: { origin: "https://situs-lain.contoh" } } as Argumen[1];
    const konteks = { routerKind: "App Router", routePath: "/cari", routeType: "action", revalidateReason: undefined } as unknown as Argumen[2];
    const baris: { tingkat: string; peristiwa: string; mentah: string }[] = [];
    const pulih = pasangPenulisLog((tingkat, mentah) => baris.push({ tingkat, peristiwa: (JSON.parse(mentah) as { peristiwa: string }).peristiwa, mentah }));
    try {
      // Siapa pun bisa mengirim POST dengan Origin yang tidak cocok, berapa kali pun.
      for (let i = 0; i < 5; i++) await onRequestError(new Error(PESAN_AKSI_ASAL_LAIN), permintaan, konteks);
      expect(await terbuka()).toEqual([]);
      expect(baris.map((b) => [b.tingkat, b.peristiwa])).toEqual(Array.from({ length: 5 }, () => ["waspada", "permintaan.asal_ditolak"]));
      // Kepala permintaan (termasuk Origin pengirim) tidak ikut dicatat.
      expect(baris.map((b) => b.mentah).join("\n")).not.toContain("situs-lain");

      // Galat server yang sebenarnya tetap membunyikan peringatan tingkat tinggi.
      await onRequestError(new Error("koneksi basis data putus"), permintaan, konteks);
      expect((await terbuka()).map((b) => [b.jenis, b.tingkat, b.kunci])).toEqual([["galat_server", "tinggi", "action:/cari:Error"]]);
    } finally {
      pulih();
    }
  });

  it("Tahap 4 peringatan: saluran jaga yang gagal tidak menghilangkan peringatan dan tidak membuat peringatan baru; dicoba lagi pada putaran berikutnya", async () => {
    let hidup = false;
    const pulih = pasangAdapter({ peringatan: { nama: "uji", kirim: async () => (hidup ? { ok: true } : { ok: false, galat: "Saluran peringatan menjawab 500." }) } });
    try {
      await laporkan({ jenis: "galat_server", kunci: "render:/pesanan/[kode]:Error", ringkasan: "Galat server di /pesanan/[kode]" });
      expect(await teruskanPeringatan()).toEqual({ diteruskan: 0, gagal: 1 });
      expect((await terbuka()).map((b) => [b.jenis, b.diberitahukanPada])).toEqual([["galat_server", null]]);
      hidup = true;
      expect(await teruskanPeringatan()).toEqual({ diteruskan: 1, gagal: 0 });
      expect((await terbuka())[0]!.diberitahukanPada).toBeInstanceOf(Date);
    } finally {
      pulih();
    }
  });

  it("Tahap 4 peringatan: adapter webhook mengirim JSON { text } tanpa data pribadi, menolak alamat bukan https, dan melaporkan jawaban gagal", async () => {
    const panggilan: { url: string; badan: unknown; tipe: string | null }[] = [];
    const ambil = (async (url: URL | RequestInfo, init?: RequestInit) => {
      panggilan.push({ url: String(url), badan: JSON.parse(String(init?.body)), tipe: new Headers(init?.headers).get("content-type") });
      return new Response("ok", { status: panggilan.length === 1 ? 200 : 500 });
    }) as typeof fetch;
    const penerus = buatPenerusWebhook("https://jaga.contoh.id/masuk/abc", ambil);

    const isi = isiPenerusan({ jenis: "tiket_tidak_terkirim", tingkat: "tinggi", ringkasan: "E-tiket pesanan K7M3Q9X tidak terkirim lewat email setelah 5 percobaan.", jumlah: 1, pertamaPada: new Date() });
    expect(await penerus.kirim(isi)).toEqual({ ok: true });
    expect(panggilan[0]).toMatchObject({ url: "https://jaga.contoh.id/masuk/abc", tipe: "application/json" });
    expect(panggilan[0]!.badan).toEqual({ text: `${isi.judul}\n${isi.teks}` });
    expect(await penerus.kirim(isi)).toEqual({ ok: false, galat: "Saluran peringatan menjawab 500." });

    expect(() => buatPenerusWebhook("http://jaga.contoh.id/masuk")).toThrow(/https/);
  });
});

describe("Tahap 4 pemantauan: detak worker", () => {
  it("Tahap 4 worker: sehat bila semua tugas selesai dalam tenggangnya; tugas yang berhenti berdetak atau terus gagal membuatnya terganggu", async () => {
    await db.delete(detakWorker);
    // Worker belum pernah jalan.
    expect(await kesehatanWorker()).toMatchObject({ sehat: false, tugas: [] });

    await catatDetak({ tugas: "kirim-tiket", tiapDetik: 20, berhasil: true, lamaMs: 12 });
    await catatDetak({ tugas: "pengingat", tiapDetik: 300, berhasil: true, lamaMs: 30 });
    const kini = new Date();
    expect((await kesehatanWorker({ sekarang: kini })).sehat).toBe(true);

    // Tiga menit kemudian tanpa detak: kirim-tiket (tenggang 2 menit) terlambat, pengingat (tenggang 15 menit) belum.
    expect([tenggangDetik(20), tenggangDetik(300)]).toEqual([120, 900]);
    const nanti = await kesehatanWorker({ sekarang: new Date(kini.getTime() + 3 * MENIT) });
    expect(nanti.sehat).toBe(false);
    expect(nanti.tugas.map((t) => [t.tugas, t.terlambat])).toEqual([["kirim-tiket", true], ["pengingat", false]]);

    // Tugas yang gagal tidak memperbarui jam selesainya, dan pesan galatnya disaring.
    await catatDetak({ tugas: "kirim-tiket", tiapDetik: 20, berhasil: false, lamaMs: 5, galat: "Error: koneksi ke butet@contoh.id putus" });
    const gagal = (await kesehatanWorker({ sekarang: new Date(kini.getTime() + 3 * MENIT) })).tugas[0]!;
    expect(gagal).toMatchObject({ terlambat: true, galatTerakhir: "Error: koneksi ke [email] putus" });
    expect(gagal.terakhirGagalPada).toBeInstanceOf(Date);

    // Tugas yang sudah dihapus dari worker tidak selamanya dihitung terlambat.
    await rapikanDetak(["pengingat"]);
    expect((await kesehatanWorker()).tugas.map((t) => t.tugas)).toEqual(["pengingat"]);
  });

  it("Tahap 4 cadangan: basis data tes tidak mengarsipkan WAL, jadi pemeriksaan arsip menjawab tidak aktif, bukan gagal", async () => {
    expect(await periksaArsipWal()).toBeNull();
  });
});

describe("Tahap 4 pemantauan: halaman admin", () => {
  it("Tahap 4 pemantauan: admin melihat peringatan terbuka, keadaan worker, antrean pesan, dan webhook; ringkasan panel menautkannya", async () => {
    await db.delete(detakWorker);
    await catatDetak({ tugas: "kirim-tiket", tiapDetik: 20, berhasil: true, lamaMs: 9 });
    const p = await pesan(perjalananId, MDN, SDK, ["3A"]);
    await bayarLunas(p);
    await prosesAntrean();
    await terimaNotifikasi("tiruan", "{}", new Headers({ "x-tanda-tangan": "f".repeat(64) }));
    await laporkan({ jenis: "worker_gagal", kunci: "pengingat", ringkasan: "Tugas worker pengingat gagal" });

    const hasil = await ambilPemantauan(admin);
    expect(hasil.worker).toMatchObject({ sehat: true, tugas: [{ tugas: "kirim-tiket", terlambat: false }] });
    // Selama pembayaran dan pengirim pesan masih tiruan, halaman pemantauan mengatakannya.
    expect(hasil.adapter).toMatchObject({ pembayaran: "tiruan", tiruan: ["pembayaran", "email", "WhatsApp", "SMS"] });
    expect(hasil.arsip).toBeNull();
    expect(hasil.pesan).toMatchObject({ antre: 0, terkirim24Jam: 2, gagal24Jam: 0 });
    expect(hasil.webhook).toMatchObject({ diterima: 1, ditolak: 1, galat: 0 });
    expect(hasil.webhook.terakhirPada).toBeInstanceOf(Date);
    // Tingkat tinggi lebih dulu.
    expect(hasil.terbuka.map((w) => [w.jenis, w.tingkat])).toEqual([["worker_gagal", "tinggi"], ["webhook_ditolak", "sedang"]]);

    const ringkasan = await ambilRingkasan(admin);
    expect(ringkasan.perhatian[0]).toEqual({ pesan: "2 peringatan sistem belum ditangani", href: "/admin/pemantauan", tautan: "Buka pemantauan" });
  });

  it("Tahap 4 pemantauan: menandai ditangani dicatat di log audit beserta pelakunya; menandai dua kali tidak mencatat dua kali", async () => {
    await laporkan({ jenis: "gateway_gagal", kunci: "midtrans", ringkasan: "Gateway midtrans gagal membuat transaksi pembayaran" });
    const [w] = await terbuka();

    await tanganiPeringatan(admin, { id: w!.id, catatan: "  Midtrans sempat gangguan 10 menit  " });
    const [log1] = await db.select().from(logAudit).where(eq(logAudit.entitas, "peringatan")).orderBy(desc(logAudit.id)).limit(1);
    expect(log1).toMatchObject({ aksi: "ubah", entitasId: String(w!.id), pelakuId: admin.id, sesudah: { status: "ditangani" } });
    expect(log1!.ringkasan).toBe('Menandai peringatan "Gateway pembayaran tidak menjawab" sudah ditangani: Midtrans sempat gangguan 10 menit.');

    const jumlah = await db.$count(logAudit);
    expect((await tanganiPeringatan(admin, { id: w!.id })).pesan).toMatch(/sudah ditandai/);
    expect(await db.$count(logAudit)).toBe(jumlah);

    const hasil = await ambilPemantauan(admin);
    expect(hasil.terbuka).toEqual([]);
    expect(hasil.ditangani[0]).toMatchObject({ id: w!.id, status: "ditangani", ditanganiOleh: admin.id, namaPenangan: admin.nama, catatan: "Midtrans sempat gangguan 10 menit" });
    expect(await galatDari(() => tanganiPeringatan(admin, { id: 999_999 }))).toBeInstanceOf(GalatTidakDitemukan);
  });

  it("Tahap 4 pemantauan: hanya admin yang boleh melihat dan menandai", async () => {
    await laporkan({ jenis: "worker_gagal", kunci: "lepas-kunci", ringkasan: "Tugas worker lepas-kunci gagal" });
    const [w] = await terbuka();
    for (const peran of ["penumpang", "loket", "kru", "keuangan"] as const) {
      const aktor = await buatAktor(peran);
      expect(await galatDari(() => ambilPemantauan(aktor)), peran).toBeInstanceOf(GalatAkses);
      expect(await galatDari(() => tanganiPeringatan(aktor, { id: w!.id })), peran).toBeInstanceOf(GalatAkses);
    }
    expect(await galatDari(() => ambilPemantauan(null))).toBeInstanceOf(GalatAkses);
    expect(await galatDari(() => tanganiPeringatan(null, { id: w!.id }))).toBeInstanceOf(GalatAkses);
    expect((await terbuka()).map((b) => b.id)).toEqual([w!.id]);
  });
});
