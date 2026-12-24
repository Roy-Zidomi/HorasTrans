/**
 * Pembayaran lewat gateway tiruan (P-06; Aturan 3, 4, 5). Gateway tiruan punya buku besar
 * sendiri dan menandatangani notifikasinya, jadi jalur yang diuji sama dengan gateway sungguhan.
 */
import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, sebagaiGalatPg } from "@/db/klien";
import { notifikasiPembayaran, pembayaran, pengiriman, peringatan, peristiwaPesanan, perjalanan, pesanan, refund, tiket } from "@/db/skema";
import { GalatAturan, GalatTidakDitemukan } from "@/lib/galat";
import { tambahMenit, wibKeUtc } from "@/lib/waktu";
import { pasangAdapter } from "@/server/adapter";
import { pasangPenulisLog } from "@/server/log";
import type { GerbangPembayaran } from "@/server/adapter/pembayaran";
import { bayarDiGatewayTiruan, gagalkanDiGatewayTiruan, gerbangTiruan, HEADER_TANDA_TIRUAN, notifikasiTiruan, transaksiTiruan } from "@/server/adapter/tiruan-pembayaran";
import { cekPembayaranTertunda, lepasKunciKedaluwarsa, mulaiPembayaran, periksaPembayaran, prosesKabar, terimaNotifikasi } from "@/server/layanan/pembayaran";
import { ambilPesanan, batalkanPesanan } from "@/server/layanan/pesanan";
import { simulasikan, transaksiSimulasi } from "@/server/layanan/tiruan";
import { buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, potret, type DataDasar } from "./bantuan";
import { bayarLunas, kirimWebhook, kosongkanPenjualan, kursiGanda, mulaiBayar, pembayaranDari, pesan, pesananDari, tamu, tiketDari } from "./bantuan-penjualan";

const [KNO, MDN, SDK, DLS] = [0, 1, 2, 3] as const;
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

/** Nama batasan basis data yang menolak sebuah perintah. */
const batasanDari = async (aksi: () => Promise<unknown>) => sebagaiGalatPg(await galatDari(aksi))?.constraint_name;

const hitungTerbit = (pesananId: string) => db.$count(peristiwaPesanan, sql`${peristiwaPesanan.pesananId} = ${pesananId} AND ${peristiwaPesanan.jenis} = 'terbit'`);

/** Pesanan yang kuncinya sudah habis dan kursinya sudah dilepas worker; pembayarannya sempat dimulai. */
async function pesananKedaluwarsa(naik: number, turun: number, kursi: string[]) {
  const t0 = new Date();
  const p = await pesan(perjalananId, naik, turun, kursi, { sekarang: t0 });
  const referensi = await mulaiBayar(p, { sekarang: t0 });
  expect(await lepasKunciKedaluwarsa({ sekarang: tambahMenit(t0, 16) })).toMatchObject({ dilepas: 1, terbit: 0 });
  expect((await pesananDari(p.kode)).status).toBe("kedaluwarsa");
  return { ...p, referensi };
}

describe("P-06 dan Aturan 3: tiket hanya terbit setelah pembayaran terkonfirmasi gateway", () => {
  it("P-06 sebelum ada konfirmasi gateway: pesanan menunggu bayar, kursi terkunci, tidak ada QR", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A", "1B"]);
    const referensi = await mulaiBayar(p, { metode: "va" });
    expect(referensi).toBe(`${p.kode}-1`);

    const r = await ambilPesanan(p.pemesan, p.kode);
    expect(r.status).toBe("menunggu_bayar");
    expect(r.tiket.map((t) => [t.status, t.tokenQr])).toEqual([["terkunci", null], ["terkunci", null]]);
    // Total akhir dan petunjuk bayarnya terlihat.
    expect(r.total).toBe(300_000);
    expect(r.bayarBerjalan).toMatchObject({ referensi, metode: "va", nilai: 300_000, penyedia: "tiruan", instruksi: { jenis: "va", bank: "Bank Tiruan" } });
    expect(r.bayarBerjalan!.kedaluwarsaPada).toEqual(r.batasBayarPada);
    // Gateway menagih nilai yang tersimpan di pesanan, bukan angka dari peramban.
    expect(await transaksiTiruan(referensi)).toMatchObject({ nilai: 300_000, status: "menunggu" });
  });

  it("P-06 status berubah otomatis dari konfirmasi gateway: notifikasi lunas menerbitkan tiket", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A", "1B"]);
    const { jawab, referensi } = await bayarLunas(p);
    expect(jawab).toMatchObject({ kode: 200, hasil: "terbit" });

    const baris = await pesananDari(p.kode);
    expect(baris.status).toBe("terbit");
    expect(baris.dibayarPada).toBeInstanceOf(Date);
    expect(baris.terbitPada).toBeInstanceOf(Date);
    expect((await tiketDari(p.kode)).map((t) => t.status)).toEqual(["terjual", "terjual"]);
    expect(await pembayaranDari(p.kode)).toMatchObject([{ referensi, status: "lunas", sumberKonfirmasi: "webhook", nilai: 300_000 }]);
    expect((await ambilPesanan(p.pemesan, p.kode)).tiket.every((t) => t.tokenQr !== null)).toBe(true);
  });

  it("Aturan 3 (audit temuan 14): banjir webhook bertanda tangan salah tetap ditolak semuanya, tetapi hanya 10 per menit yang dicatat, dan webhook yang sah tetap diproses", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    await bayarDiGatewayTiruan(referensi);
    const asli = (await notifikasiTiruan(referensi))!;
    const palsu = new Headers({ ...asli.header, [HEADER_TANDA_TIRUAN]: "0".repeat(64) });
    // Jam yang jauh dari tes lain, supaya hitungan per menitnya mulai dari nol.
    const mulai = new Date("2031-03-04T05:06:00.000Z");
    const pada = (detik: number) => ({ sekarang: new Date(mulai.getTime() + detik * 1000) });
    const baris: { peristiwa: string }[] = [];
    const pulihkanLog = pasangPenulisLog((_, mentah) => baris.push(JSON.parse(mentah) as { peristiwa: string }));
    try {
      for (let i = 0; i < 40; i++) expect(await terimaNotifikasi("tiruan", asli.badan, palsu, pada(i))).toEqual({ kode: 401, hasil: "ditolak" });
      expect(await db.select().from(notifikasiPembayaran)).toMatchObject([{ sidik: "ditolak:2031-03-04", tandaTanganSah: false, jumlahTerima: 10 }]);
      expect(await db.select().from(peringatan)).toMatchObject([{ jenis: "webhook_ditolak", jumlah: 10 }]);
      // Empat puluh kiriman menghasilkan sepuluh baris peringatan dan satu baris "dibatasi" di log, bukan empat puluh.
      expect(baris.map((b) => b.peristiwa)).toEqual([...Array.from({ length: 10 }, () => "peringatan.webhook_ditolak"), "webhook.ditolak_dibatasi"]);

      // Menit berikutnya dicatat lagi: penolakan yang berlanjut tetap terlihat.
      await terimaNotifikasi("tiruan", asli.badan, palsu, pada(61));
      expect(await db.select().from(notifikasiPembayaran)).toMatchObject([{ jumlahTerima: 11 }]);
    } finally {
      pulihkanLog();
    }

    // Banjir tidak menghalangi notifikasi yang sah.
    expect(await terimaNotifikasi("tiruan", asli.badan, new Headers(asli.header), pada(62))).toMatchObject({ kode: 200, hasil: "terbit" });
    expect((await pesananDari(p.kode)).status).toBe("terbit");
  });

  it("Aturan 3: webhook dengan tanda tangan salah ditolak dan tidak mengubah apa pun", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    await bayarDiGatewayTiruan(referensi);
    const asli = (await notifikasiTiruan(referensi))!;
    const sebelum = await potret();

    for (const tanda of ["", "0".repeat(64), asli.header[HEADER_TANDA_TIRUAN]!.replace(/.$/, (h) => (h === "0" ? "1" : "0"))]) {
      const jawab = await terimaNotifikasi("tiruan", asli.badan, new Headers({ ...asli.header, [HEADER_TANDA_TIRUAN]: tanda }));
      expect(jawab).toEqual({ kode: 401, hasil: "ditolak" });
    }
    const sesudah = await potret();
    // Yang bertambah hanya catatan penolakannya dan, sejak Tahap 4, satu peringatan untuk orang yang berjaga.
    expect({ ...sesudah, notifikasi_pembayaran: "", peringatan: "" }).toEqual({ ...sebelum, notifikasi_pembayaran: "", peringatan: "" });
    expect(await db.select().from(peringatan)).toMatchObject([{ jenis: "webhook_ditolak", jumlah: 3, status: "baru" }]);
    expect((await pesananDari(p.kode)).status).toBe("menunggu_bayar");
    expect(await db.select().from(notifikasiPembayaran)).toMatchObject([{ tandaTanganSah: false, hasil: "ditolak", jumlahTerima: 3, referensi: null }]);
  });

  it("Aturan 3: isi notifikasi yang diubah setelah ditandatangani ditolak", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    // Gateway belum menerima dana; penyerang menyalin notifikasi "menunggu" dan mengubah statusnya.
    const asli = (await notifikasiTiruan(referensi))!;
    expect(JSON.parse(asli.badan).status).toBe("menunggu");
    const palsu = asli.badan.replace('"menunggu"', '"lunas"');
    expect(await terimaNotifikasi("tiruan", palsu, new Headers(asli.header))).toMatchObject({ kode: 401 });
    expect(await terimaNotifikasi("tiruan", "bukan json", new Headers(asli.header))).toMatchObject({ kode: 401 });
    expect((await pesananDari(p.kode)).status).toBe("menunggu_bayar");
    expect((await tiketDari(p.kode))[0]!.status).toBe("terkunci");
  });

  it("Aturan 3: notifikasi lunas dengan nilai yang tidak sama dengan tagihan tidak menerbitkan tiket", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    await bayarDiGatewayTiruan(referensi);
    expect(await kirimWebhook(referensi, { nilai: 1_000 })).toMatchObject({ kode: 200, hasil: "ditolak" });
    expect((await pesananDari(p.kode)).status).toBe("menunggu_bayar");
    expect((await pembayaranDari(p.kode))[0]!.status).toBe("menunggu");
    // Notifikasi dengan nilai yang benar tetap diproses sesudahnya.
    expect(await kirimWebhook(referensi)).toMatchObject({ kode: 200, hasil: "terbit" });
  });

  it("Aturan 3: basis data sendiri menolak tiket terjual tanpa pembayaran lunas", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    await mulaiBayar(p);
    const id = (await pesananDari(p.kode)).id;
    expect(await batasanDari(() => db.update(tiket).set({ status: "terjual" }).where(eq(tiket.pesananId, id)))).toBe("tiket_terbit_setelah_lunas");
    expect((await tiketDari(p.kode))[0]!.status).toBe("terkunci");
  });

  it("P-06 peramban tidak bisa mengonfirmasi pembayaran: cek status sebelum dana masuk tidak mengubah apa pun", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    await mulaiBayar(p);
    expect(await periksaPembayaran(p.pemesan, p.kode)).toEqual({ status: "menunggu_bayar", pesananTerbit: null });
    expect((await tiketDari(p.kode))[0]!.status).toBe("terkunci");
    expect((await pembayaranDari(p.kode))[0]).toMatchObject({ status: "menunggu", jumlahPeriksa: 1 });
  });

  it("P-06 notifikasi tidak sampai: cek status ke gateway menerbitkan tiket", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    await bayarDiGatewayTiruan(referensi);
    const segar = await periksaPembayaran(p.pemesan, p.kode);
    expect(segar.status).toBe("terbit");
    expect(segar.pesananTerbit).toBe((await pesananDari(p.kode)).id);
    expect((await pembayaranDari(p.kode))[0]).toMatchObject({ status: "lunas", sumberKonfirmasi: "cek_status" });
    // Notifikasi yang datang belakangan tidak mengubah apa pun.
    expect(await kirimWebhook(referensi)).toMatchObject({ kode: 200, hasil: "sudah_lunas" });
    expect(await hitungTerbit((await pesananDari(p.kode)).id)).toBe(1);
  });

  it("P-06 pembayaran gagal di gateway dicatat; pesanan tetap menunggu dan metode lain bisa dipilih", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const pertama = await mulaiBayar(p, { metode: "ewallet" });
    await gagalkanDiGatewayTiruan(pertama);
    expect(await kirimWebhook(pertama)).toMatchObject({ kode: 200, hasil: "dicatat" });
    expect((await pesananDari(p.kode)).status).toBe("menunggu_bayar");

    const kedua = await mulaiBayar(p, { metode: "qris" });
    expect(kedua).toBe(`${p.kode}-2`);
    expect((await pembayaranDari(p.kode)).map((b) => [b.metode, b.status])).toEqual([["ewallet", "gagal"], ["qris", "menunggu"]]);
  });

  it("P-06 mengganti metode menutup percobaan lama: satu pesanan hanya punya satu pembayaran yang menunggu", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const qris = await mulaiBayar(p, { metode: "qris" });
    // Memilih metode yang sama lagi tidak membuat transaksi baru.
    expect(await mulaiBayar(p, { metode: "qris" })).toBe(qris);
    const va = await mulaiBayar(p, { metode: "va" });
    expect(va).not.toBe(qris);

    expect((await pembayaranDari(p.kode)).map((b) => [b.referensi, b.status])).toEqual([[qris, "dibatalkan"], [va, "menunggu"]]);
    // Transaksi lama ditutup di gateway, jadi tidak bisa dibayar lagi.
    expect((await transaksiTiruan(qris))!.status).toBe("dibatalkan");
    expect(await bayarDiGatewayTiruan(qris)).toBe("dibatalkan");
    // Batasan basis data: dua pembayaran menunggu untuk satu pesanan tidak bisa ada.
    expect(await batasanDari(() => db.update(pembayaran).set({ status: "menunggu" }).where(eq(pembayaran.referensi, qris)))).toBe("pembayaran_satu_menunggu");
  });

  it("P-06 batas bayar lewat: pembayaran tidak bisa dimulai lagi", async () => {
    const t0 = new Date();
    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { sekarang: t0 });
    const galat = (await galatDari(() => mulaiPembayaran(p.pemesan, p.kode, { metode: "qris" }, { sekarang: tambahMenit(t0, 15) }))) as GalatAturan;
    expect(galat).toBeInstanceOf(GalatAturan);
    expect(galat.message).toContain("Batas bayar sudah lewat");
    expect(await db.$count(pembayaran)).toBe(0);
  });

  it("P-06 gateway tidak bisa dihubungi: pesanan tetap ada, penumpang diminta mencoba lagi", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const rusak: GerbangPembayaran = { ...gerbangTiruan, buatTransaksi: () => Promise.reject(new Error("ECONNRESET")) };
    const pulihkan = pasangAdapter({ pembayaran: rusak });
    try {
      const galat = (await galatDari(() => mulaiPembayaran(p.pemesan, p.kode, { metode: "qris" }))) as GalatAturan;
      expect(galat.message).toContain("Gateway pembayaran sedang tidak bisa dihubungi");
    } finally {
      pulihkan();
    }
    expect((await pembayaranDari(p.kode)).map((b) => b.status)).toEqual(["gagal"]);
    expect((await pesananDari(p.kode)).status).toBe("menunggu_bayar");
    // Setelah gateway pulih, percobaan berikutnya berhasil.
    expect(await mulaiBayar(p)).toBe(`${p.kode}-2`);
  });
});

describe("Aturan 4: webhook idempoten", () => {
  it("Aturan 4: webhook yang sama terkirim dua kali hanya menerbitkan satu tiket", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A", "1B"]);
    const referensi = await mulaiBayar(p);
    await bayarDiGatewayTiruan(referensi);

    expect(await kirimWebhook(referensi)).toMatchObject({ kode: 200, hasil: "terbit" });
    const setelahPertama = await potret();
    expect(await kirimWebhook(referensi)).toMatchObject({ kode: 200, hasil: "sudah_lunas" });
    const setelahKedua = await potret();

    // Kiriman kedua hanya menaikkan hitungan di catatan notifikasi.
    expect({ ...setelahKedua, notifikasi_pembayaran: "" }).toEqual({ ...setelahPertama, notifikasi_pembayaran: "" });
    const id = (await pesananDari(p.kode)).id;
    expect(await db.$count(tiket, eq(tiket.pesananId, id))).toBe(2);
    expect(await db.$count(pembayaran, sql`${pembayaran.pesananId} = ${id} AND ${pembayaran.status} = 'lunas'`)).toBe(1);
    expect(await hitungTerbit(id)).toBe(1);
    // Satu antrean email dan satu WhatsApp, bukan dua kali lipat.
    expect((await db.select().from(pengiriman).where(eq(pengiriman.pesananId, id))).map((k) => k.kanal).sort()).toEqual(["email", "whatsapp"]);
    expect(await db.select().from(notifikasiPembayaran)).toMatchObject([{ referensi, tandaTanganSah: true, jumlahTerima: 2, hasil: "duplikat" }]);
  });

  it("Aturan 4: dua puluh notifikasi lunas bersamaan tetap menghasilkan satu tiket per kursi", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    await bayarDiGatewayTiruan(referensi);
    const jawab = await Promise.all(Array.from({ length: 20 }, () => kirimWebhook(referensi)));
    expect(jawab.every((j) => j.kode === 200)).toBe(true);
    expect(jawab.filter((j) => j.hasil === "terbit")).toHaveLength(1);
    expect(jawab.filter((j) => j.hasil === "sudah_lunas")).toHaveLength(19);

    const id = (await pesananDari(p.kode)).id;
    expect(await db.$count(tiket, eq(tiket.pesananId, id))).toBe(1);
    expect(await hitungTerbit(id)).toBe(1);
    expect(await db.$count(pengiriman, eq(pengiriman.pesananId, id))).toBe(2);
    expect(await db.$count(refund)).toBe(0);
  });

  it("Aturan 4: notifikasi untuk referensi yang tidak dikenal dijawab 200 dan diabaikan; gateway tak dikenal 404", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    await bayarDiGatewayTiruan(referensi);
    const n = (await notifikasiTiruan(referensi))!;
    expect(await terimaNotifikasi("gateway-lain", n.badan, new Headers(n.header))).toEqual({ kode: 404, hasil: "gateway_tidak_dikenal" });

    await db.execute(sql`UPDATE gateway_tiruan SET referensi = 'TAKDIKENAL-1' WHERE referensi = ${referensi}`);
    expect(await kirimWebhook("TAKDIKENAL-1")).toMatchObject({ kode: 200, hasil: "diabaikan" });
    expect((await pesananDari(p.kode)).status).toBe("menunggu_bayar");
  });

  it("Aturan 4: notifikasi yang datang tidak berurutan: 'kedaluwarsa' setelah 'lunas' tidak mencabut tiket", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const { referensi } = await bayarLunas(p);
    expect(await kirimWebhook(referensi, { status: "kedaluwarsa" })).toMatchObject({ kode: 200, hasil: "dicatat" });
    expect((await pesananDari(p.kode)).status).toBe("terbit");
    expect((await pembayaranDari(p.kode))[0]!.status).toBe("lunas");
    expect((await tiketDari(p.kode))[0]!.status).toBe("terjual");
  });
});

describe("P-06 pembayaran ganda", () => {
  it("P-06 dana untuk percobaan yang sudah diganti metodenya tetap diakui: tiket terbit", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const lama = await mulaiBayar(p, { metode: "va" });
    await mulaiBayar(p, { metode: "qris" });
    // Transfer ke virtual account lama ternyata sudah berjalan saat metode diganti.
    await bayarDiGatewayTiruan(lama, { paksa: true });
    expect(await kirimWebhook(lama)).toMatchObject({ kode: 200, hasil: "terbit" });
    expect((await pesananDari(p.kode)).status).toBe("terbit");
    expect(await db.$count(refund)).toBe(0);
  });

  it("P-06 pesanan terbayar dua kali: tiket tetap satu, pembayaran kedua ditandai refund 100%", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const lama = await mulaiBayar(p, { metode: "va" });
    const baru = await mulaiBayar(p, { metode: "qris" });
    await bayarDiGatewayTiruan(baru);
    expect(await kirimWebhook(baru)).toMatchObject({ hasil: "terbit" });
    await bayarDiGatewayTiruan(lama, { paksa: true });
    expect(await kirimWebhook(lama)).toMatchObject({ kode: 200, hasil: "refund" });
    // Dikirim lagi: tetap satu refund.
    expect(await kirimWebhook(lama)).toMatchObject({ kode: 200, hasil: "sudah_lunas" });

    const baris = await pesananDari(p.kode);
    expect(baris.status).toBe("terbit");
    expect((await tiketDari(p.kode)).map((t) => t.status)).toEqual(["terjual"]);
    const semua = await db.select().from(refund);
    expect(semua).toMatchObject([{ pesananId: baris.id, alasan: "bayar_ganda", persen: 100, dasar: 150_000, nilai: 150_000, status: "menunggu" }]);
    expect(await hitungTerbit(baris.id)).toBe(1);
  });
});

describe("Aturan 5: dana masuk setelah kunci habis", () => {
  it("Aturan 5: dana terlambat dan kursi masih kosong: kursi dikunci lagi dan tiket terbit", async () => {
    const p = await pesananKedaluwarsa(MDN, SDK, ["1A", "1B"]);
    expect((await tiketDari(p.kode)).map((t) => t.status)).toEqual(["kedaluwarsa", "kedaluwarsa"]);

    await bayarDiGatewayTiruan(p.referensi, { paksa: true });
    expect(await kirimWebhook(p.referensi)).toMatchObject({ kode: 200, hasil: "terbit" });

    const baris = await pesananDari(p.kode);
    expect(baris.status).toBe("terbit");
    expect((await tiketDari(p.kode)).map((t) => [t.nomorKursi, t.status])).toEqual([["1A", "terjual"], ["1B", "terjual"]]);
    expect(await db.$count(refund)).toBe(0);
    expect((await db.select().from(peristiwaPesanan).where(eq(peristiwaPesanan.pesananId, baris.id))).map((r) => r.jenis)).toEqual(
      expect.arrayContaining(["dibuat", "kedaluwarsa", "lunas", "terbit"]),
    );
    // Kursinya benar-benar terpegang lagi: orang lain tidak bisa mengambilnya.
    await expect(pesan(perjalananId, MDN, SDK, ["1A"])).rejects.toMatchObject({ kode: "KURSI_DIAMBIL" });
    expect(await kursiGanda()).toBe(0);
  });

  it("Aturan 5: dana terlambat dan kursi sudah terjual ke orang lain: refund 100%, tiket tidak terbit", async () => {
    const lambat = await pesananKedaluwarsa(MDN, SDK, ["1A"]);
    const pemilikBaru = await pesan(perjalananId, MDN, SDK, ["1A"]);
    await bayarLunas(pemilikBaru);

    await bayarDiGatewayTiruan(lambat.referensi, { paksa: true });
    expect(await kirimWebhook(lambat.referensi)).toMatchObject({ kode: 200, hasil: "refund" });

    const baris = await pesananDari(lambat.kode);
    expect(baris.status).toBe("refund");
    expect((await tiketDari(lambat.kode)).map((t) => t.status)).toEqual(["kedaluwarsa"]);
    expect(await db.select().from(refund)).toMatchObject([{ pesananId: baris.id, alasan: "dana_terlambat", persen: 100, dasar: 150_000, nilai: 150_000, status: "menunggu" }]);
    expect((await ambilPesanan(lambat.pemesan, lambat.kode)).tiket[0]!.tokenQr).toBeNull();
    // Pemilik baru tidak terganggu.
    expect((await pesananDari(pemilikBaru.kode)).status).toBe("terbit");
    expect((await tiketDari(pemilikBaru.kode)).map((t) => t.status)).toEqual(["terjual"]);
    expect(await kursiGanda()).toBe(0);
  });

  it("Aturan 5: kursi yang sedang dikunci pembeli lain (belum dibayar) juga tidak bisa diambil lagi: refund 100%", async () => {
    const lambat = await pesananKedaluwarsa(KNO, SDK, ["2A"]);
    // Ruas pembeli lain hanya tumpang tindih sebagian, itu sudah cukup.
    const lain = await pesan(perjalananId, MDN, DLS, ["2A"]);
    await bayarDiGatewayTiruan(lambat.referensi, { paksa: true });
    expect(await kirimWebhook(lambat.referensi)).toMatchObject({ hasil: "refund" });
    expect((await pesananDari(lambat.kode)).status).toBe("refund");
    expect((await pesananDari(lain.kode)).status).toBe("menunggu_bayar");
    expect((await tiketDari(lain.kode))[0]!.status).toBe("terkunci");
  });

  it("Aturan 5: pesanan beberapa kursi dan satu saja kursinya sudah diambil: seluruh dana dikembalikan, tidak ada tiket sebagian", async () => {
    const lambat = await pesananKedaluwarsa(MDN, SDK, ["3A", "3B", "3C"]);
    await bayarLunas(await pesan(perjalananId, MDN, SDK, ["3B"]));
    await bayarDiGatewayTiruan(lambat.referensi, { paksa: true });
    expect(await kirimWebhook(lambat.referensi)).toMatchObject({ hasil: "refund" });
    expect((await tiketDari(lambat.kode)).map((t) => t.status)).toEqual(["kedaluwarsa", "kedaluwarsa", "kedaluwarsa"]);
    expect(await db.select().from(refund)).toMatchObject([{ alasan: "dana_terlambat", nilai: 450_000, dasar: 450_000, persen: 100 }]);
    // Kursi 3A dan 3C tetap bisa dibeli orang lain.
    await pesan(perjalananId, MDN, SDK, ["3A", "3C"]);
  });

  it("Aturan 5: kunci orang lain yang sudah habis tidak menghalangi: dilepas dulu, lalu tiket terbit", async () => {
    const lambat = await pesananKedaluwarsa(MDN, SDK, ["4A"]);
    // Pembeli lain sempat mengunci kursi itu, tetapi kuncinya juga sudah habis dan belum dilepas worker.
    const lain = await pesan(perjalananId, MDN, SDK, ["4A"], { sekarang: tambahMenit(new Date(), -20) });
    expect((await pesananDari(lain.kode)).status).toBe("menunggu_bayar");

    await bayarDiGatewayTiruan(lambat.referensi, { paksa: true });
    expect(await kirimWebhook(lambat.referensi)).toMatchObject({ hasil: "terbit" });
    expect((await pesananDari(lambat.kode)).status).toBe("terbit");
    expect((await pesananDari(lain.kode)).status).toBe("kedaluwarsa");
    expect(await kursiGanda()).toBe(0);
  });

  it("Aturan 5: dana terlambat untuk bus yang sudah meninggalkan kota naik atau perjalanan yang dibatalkan: refund 100%", async () => {
    const lambat = await pesananKedaluwarsa(MDN, SDK, ["5A"]);
    await bayarDiGatewayTiruan(lambat.referensi, { paksa: true });
    const kabar = (await gerbangTiruan.cekStatus(lambat.referensi))!;
    const setelahBerangkat = tambahMenit(wibKeUtc(TANGGAL, "08:30"), 1);
    expect(await prosesKabar(kabar, "cek_status", { sekarang: setelahBerangkat })).toMatchObject({ hasil: "refund", alasan: "dana_terlambat" });
    expect((await pesananDari(lambat.kode)).status).toBe("refund");

    const lambat2 = await pesananKedaluwarsa(MDN, SDK, ["5B"]);
    await db.update(perjalanan).set({ status: "dibatalkan" }).where(eq(perjalanan.id, perjalananId));
    await bayarDiGatewayTiruan(lambat2.referensi, { paksa: true });
    expect(await kirimWebhook(lambat2.referensi)).toMatchObject({ hasil: "refund" });
  });

  it("Aturan 5: notifikasi dana terlambat yang terkirim berkali-kali hanya membuat satu refund", async () => {
    const lambat = await pesananKedaluwarsa(MDN, SDK, ["6A"]);
    await bayarLunas(await pesan(perjalananId, MDN, SDK, ["6A"]));
    await bayarDiGatewayTiruan(lambat.referensi, { paksa: true });
    const jawab = await Promise.all(Array.from({ length: 8 }, () => kirimWebhook(lambat.referensi)));
    expect(jawab.filter((j) => j.hasil === "refund")).toHaveLength(1);
    expect(jawab.filter((j) => j.hasil === "sudah_lunas")).toHaveLength(7);
    expect(await db.$count(refund)).toBe(1);
  });

  it("Aturan 5: pesanan yang dibatalkan sebelum dibayar lalu dananya masuk diperlakukan sama: kursi kosong berarti tiket terbit", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["7A"]);
    const referensi = await mulaiBayar(p);
    await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 0 });
    expect((await pesananDari(p.kode)).status).toBe("dibatalkan");
    await bayarDiGatewayTiruan(referensi, { paksa: true });
    expect(await kirimWebhook(referensi)).toMatchObject({ hasil: "terbit" });
    expect(await pesananDari(p.kode)).toMatchObject({ status: "terbit", dibatalkanPada: null });
    expect((await tiketDari(p.kode))[0]!.status).toBe("terjual");
  });
});

describe("Worker: melepas kunci dan mengecek ulang pembayaran", () => {
  it("worker melepas kursi pesanan yang batas bayarnya lewat, dan kursi itu bisa dipesan orang lain", async () => {
    const t0 = new Date();
    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { sekarang: t0 });
    // Belum waktunya: tidak ada yang dilepas.
    expect(await lepasKunciKedaluwarsa({ sekarang: new Date(t0.getTime() + 15 * 60_000 - 1) })).toEqual({ dilepas: 0, terbit: 0, ditunda: 0 });
    expect(await lepasKunciKedaluwarsa({ sekarang: tambahMenit(t0, 15) })).toEqual({ dilepas: 1, terbit: 0, ditunda: 0 });
    expect((await pesananDari(p.kode)).status).toBe("kedaluwarsa");
    await pesan(perjalananId, MDN, SDK, ["1A"]);
  });

  it("status dicek ulang ke gateway sebelum kunci dilepas: yang ternyata sudah dibayar mendapat tiket, bukan kehilangan kursi", async () => {
    const t0 = new Date();
    const dibayar = await pesan(perjalananId, MDN, SDK, ["1A"], { sekarang: t0 });
    const referensi = await mulaiBayar(dibayar, { sekarang: t0 });
    const tidakDibayar = await pesan(perjalananId, MDN, SDK, ["1B"], { sekarang: t0 });
    await mulaiBayar(tidakDibayar, { sekarang: t0 });
    // Dana masuk di gateway, tetapi notifikasinya tidak pernah sampai.
    await bayarDiGatewayTiruan(referensi);

    expect(await lepasKunciKedaluwarsa({ sekarang: tambahMenit(t0, 16) })).toEqual({ dilepas: 1, terbit: 1, ditunda: 0 });
    expect((await pesananDari(dibayar.kode)).status).toBe("terbit");
    expect((await tiketDari(dibayar.kode))[0]!.status).toBe("terjual");
    expect((await pesananDari(tidakDibayar.kode)).status).toBe("kedaluwarsa");
    // Transaksi yang tidak dibayar ditutup di gateway.
    expect((await transaksiTiruan(`${tidakDibayar.kode}-1`))!.status).toBe("dibatalkan");
  });

  it("gateway tidak menjawab saat kunci habis: pelepasan ditunda sebentar, lalu tetap dilepas", async () => {
    const t0 = new Date();
    const p = await pesan(perjalananId, MDN, SDK, ["1A"], { sekarang: t0 });
    await mulaiBayar(p, { sekarang: t0 });
    const mati: GerbangPembayaran = { ...gerbangTiruan, cekStatus: () => Promise.reject(new Error("ETIMEDOUT")) };
    const pulihkan = pasangAdapter({ pembayaran: mati });
    try {
      expect(await lepasKunciKedaluwarsa({ sekarang: tambahMenit(t0, 16) })).toEqual({ dilepas: 0, terbit: 0, ditunda: 1 });
      expect((await pesananDari(p.kode)).status).toBe("menunggu_bayar");
      expect(await lepasKunciKedaluwarsa({ sekarang: tambahMenit(t0, 21) })).toEqual({ dilepas: 1, terbit: 0, ditunda: 0 });
      expect((await pesananDari(p.kode)).status).toBe("kedaluwarsa");
    } finally {
      pulihkan();
    }
  });

  it("cek ulang berkala menerbitkan tiket yang notifikasinya hilang, dan menangkap dana terlambat", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    await bayarDiGatewayTiruan(referensi);
    expect(await cekPembayaranTertunda()).toMatchObject({ diperiksa: 1, terbit: 1, refund: 0, gagal: 0 });
    expect((await pesananDari(p.kode)).status).toBe("terbit");
    // Sudah lunas: tidak diperiksa lagi.
    expect(await cekPembayaranTertunda()).toMatchObject({ diperiksa: 0 });

    const lambat = await pesananKedaluwarsa(MDN, SDK, ["2A"]);
    await bayarLunas(await pesan(perjalananId, MDN, SDK, ["2A"]));
    await bayarDiGatewayTiruan(lambat.referensi, { paksa: true });
    // Pemeriksaan terakhirnya baru saja terjadi; majukan jam supaya gilirannya tiba.
    expect(await cekPembayaranTertunda({ sekarang: tambahMenit(new Date(), 6) })).toMatchObject({ refund: 1 });
    expect((await pesananDari(lambat.kode)).status).toBe("refund");
  });
});

describe("P-06 percobaan bayar yang sudah tertutup tetap dipantau", () => {
  // Gateway tidak selalu bisa menutup transaksi (docs/rujukan/midtrans.md bagian 14 dan 15), jadi dana
  // masih bisa masuk ke percobaan yang di sisi kita sudah gagal atau diganti metode lain.
  it("P-06 percobaan yang diganti metodenya ternyata dibayar dan notifikasinya hilang: cek ulang berkala menerbitkan tiket", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const lama = await mulaiBayar(p, { metode: "va" });
    const baru = await mulaiBayar(p, { metode: "qris" });
    await bayarDiGatewayTiruan(lama, { paksa: true });

    // Tidak ada webhook. Giliran percobaan tertutup tiba beberapa menit setelah pemeriksaan terakhirnya.
    expect(await cekPembayaranTertunda({ sekarang: tambahMenit(new Date(), 6) })).toMatchObject({ terbit: 1, refund: 0, gagal: 0 });
    expect((await pesananDari(p.kode)).status).toBe("terbit");
    expect((await tiketDari(p.kode)).map((t) => t.status)).toEqual(["terjual"]);
    expect((await pembayaranDari(p.kode)).map((b) => [b.referensi, b.status, b.sumberKonfirmasi])).toEqual([[lama, "lunas", "cek_status"], [baru, "dibatalkan", null]]);
    expect(await db.$count(refund)).toBe(0);
  });

  it("P-06 pembayaran yang sempat gagal lalu berhasil di gateway (satu order boleh dicoba ulang): tiket tetap terbit", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p, { metode: "ewallet" });
    await gagalkanDiGatewayTiruan(referensi);
    expect(await kirimWebhook(referensi)).toMatchObject({ kode: 200, hasil: "dicatat" });
    expect((await pembayaranDari(p.kode))[0]!.status).toBe("gagal");

    await bayarDiGatewayTiruan(referensi, { paksa: true });
    expect(await cekPembayaranTertunda({ sekarang: tambahMenit(new Date(), 6) })).toMatchObject({ terbit: 1, gagal: 0 });
    expect((await pesananDari(p.kode)).status).toBe("terbit");
    expect(await hitungTerbit((await pesananDari(p.kode)).id)).toBe(1);
  });

  it("P-06 halaman pesanan ikut menanyakan percobaan yang sudah tertutup, tetapi jarang", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const lama = await mulaiBayar(p, { metode: "va" });
    await mulaiBayar(p, { metode: "qris" });
    await bayarDiGatewayTiruan(lama, { paksa: true });
    // Percobaan lama belum pernah ditanyakan, jadi pemeriksaan pertama dari halaman pesanan menemukannya.
    expect(await periksaPembayaran(p.pemesan, p.kode)).toMatchObject({ status: "terbit" });
    expect((await pembayaranDari(p.kode)).find((b) => b.referensi === lama)).toMatchObject({ status: "lunas", sumberKonfirmasi: "cek_status" });
  });

  it("P-06 percobaan tertutup yang sudah lama lewat batas waktunya tidak ditanyakan lagi", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const lama = await mulaiBayar(p, { metode: "va" });
    await mulaiBayar(p, { metode: "qris" });
    await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 0 });
    // Dua jam kemudian: jendela pantau (90 menit setelah batas bayar) sudah tertutup.
    expect(await cekPembayaranTertunda({ sekarang: tambahMenit(new Date(), 120) })).toMatchObject({ diperiksa: 0 });
    expect((await pembayaranDari(p.kode)).map((b) => b.status)).toEqual(["dibatalkan", "dibatalkan"]);
    expect(lama).toBe(`${p.kode}-1`);
  });
});

describe("Batasan basis data untuk pesanan dan pembayaran", () => {
  it("tiket tidak bisa dipindah ke ruas atau perjalanan yang berbeda dari pesanannya", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const id = (await pesananDari(p.kode)).id;
    expect(await batasanDari(() => db.update(tiket).set({ urutanTurun: 3 }).where(eq(tiket.pesananId, id)))).toBe("tiket_pesanan_fk");
  });

  it("kursi terkunci harus punya batas waktu; refund otomatis satu per pembayaran dan jumlah refund tidak melebihi pembayaran", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const id = (await pesananDari(p.kode)).id;
    expect(await batasanDari(() => db.update(tiket).set({ kunciKedaluwarsaPada: null }).where(eq(tiket.pesananId, id)))).toBe("tiket_kunci_berbatas");

    await bayarLunas(p);
    const [bayar] = await pembayaranDari(p.kode);
    // Sejak Tahap 3 satu pembayaran boleh punya beberapa refund (refund per tiket oleh PO, O-05),
    // jadi penjaganya dua: refund otomatis tetap satu per pembayaran, dan jumlah semua refund
    // tidak boleh melebihi uang yang dibayar.
    const sebagian = { pesananId: bayar!.pesananId, pembayaranId: bayar!.id, alasan: "bayar_ganda" as const, dasar: 150_000, persen: 100, nilai: 50_000 };
    await db.insert(refund).values(sebagian);
    expect(await batasanDari(() => db.insert(refund).values(sebagian))).toBe("refund_otomatis_unik");
    expect(await batasanDari(() => db.insert(refund).values({ ...sebagian, alasan: "dana_terlambat" }))).toBe("refund_otomatis_unik");
    await db.insert(refund).values({ ...sebagian, alasan: "dibatalkan_po", nilai: 100_000 });
    expect(await batasanDari(() => db.insert(refund).values({ ...sebagian, alasan: "dibatalkan_po", nilai: 1 }))).toBe("refund_tidak_melebihi_pembayaran");
    expect(await batasanDari(() => db.update(refund).set({ nilai: 150_000 }).where(eq(refund.alasan, "bayar_ganda")))).toBe("refund_tidak_melebihi_pembayaran");
    // Nilai refund tidak boleh melebihi dasar hitungnya.
    expect(await batasanDari(() => db.update(refund).set({ dasar: 40_000 }))).toBe("refund_nilai_sah");
  });

  it("riwayat pesanan hanya bisa ditambah", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const id = (await pesananDari(p.kode)).id;
    expect(await batasanDari(() => db.update(peristiwaPesanan).set({ keterangan: "diubah" }).where(eq(peristiwaPesanan.pesananId, id)))).toBe("peristiwa_pesanan_hanya_tambah");
    expect(await db.$count(pesanan)).toBe(1);
  });
});

describe("Aturan 3: simulator gateway tiruan tidak bisa dipakai melunasi pesanan orang lain", () => {
  it("orang yang bukan pemegang akses pesanan tidak bisa membuka simulator maupun menekan bayar; pesanan tetap menunggu", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    const orangLain = tamu();
    const pemegangPesananLain = await pesan(perjalananId, MDN, SDK, ["1B"]);

    for (const penyusup of [orangLain, pemegangPesananLain.pemesan]) {
      expect(await transaksiSimulasi(penyusup, referensi)).toBeNull();
      expect(await galatDari(() => simulasikan(penyusup, referensi, { tindakan: "bayar" }))).toBeInstanceOf(GalatTidakDitemukan);
      expect(await galatDari(() => simulasikan(penyusup, referensi, { tindakan: "bayar_terlambat" }))).toBeInstanceOf(GalatTidakDitemukan);
    }
    // Dijawab sama dengan referensi yang tidak ada, supaya kode booking tidak bisa ditebak dari sini.
    expect(await galatDari(() => simulasikan(orangLain, "ZZZZZZZ-1", { tindakan: "bayar" }))).toBeInstanceOf(GalatTidakDitemukan);
    expect((await transaksiTiruan(referensi))?.status).toBe("menunggu");
    expect((await pesananDari(p.kode)).status).toBe("menunggu_bayar");
    expect((await tiketDari(p.kode))[0]!.status).toBe("terkunci");

    // Pemegang aksesnya sendiri tetap bisa membuka simulator.
    expect((await transaksiSimulasi(p.pemesan, referensi))?.kodePesanan).toBe(p.kode);
  });
});
