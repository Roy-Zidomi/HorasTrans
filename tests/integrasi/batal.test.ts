/**
 * Pembatalan dan refund (P-09). Batas waktu dihitung dari jam berangkat di kota naik
 * penumpang, dan persentasenya dari harga ruas yang dibeli.
 */
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { aturanLayanan, pembayaran, perjalanan, pesanan, refund } from "@/db/skema";
import { GalatAplikasi, GalatAturan } from "@/lib/galat";
import { wibKeUtc } from "@/lib/waktu";
import { bayarDiGatewayTiruan, transaksiTiruan } from "@/server/adapter/tiruan-pembayaran";
import { ambilPesanan, batalkanPesanan, pratinjauBatal } from "@/server/layanan/pesanan";
import { buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, potret, type DataDasar } from "./bantuan";
import { bayarLunas, kosongkanPenjualan, mulaiBayar, pembayaranDari, pesan, pesananDari, tiketDari } from "./bantuan-penjualan";

const [KNO, MDN, SDK] = [0, 1, 2] as const;
const TANGGAL = hari(5);
const JAM = 3_600_000;
/** Bus meninggalkan Kualanamu 07.00 dan Medan 08.30. */
const BERANGKAT_KUALANAMU = wibKeUtc(TANGGAL, "07:00");
const BERANGKAT_MEDAN = wibKeUtc(TANGGAL, "08:30");
const sebelumMedan = (ms: number) => new Date(BERANGKAT_MEDAN.getTime() - ms);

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

/** Pesanan lunas dua kursi Medan-Sidikalang: harga ruas 150.000 per kursi. */
async function pesananTerbit(kursi = ["1A", "1B"], naik: number = MDN) {
  const p = await pesan(perjalananId, naik, SDK, kursi);
  await bayarLunas(p);
  return p;
}

describe("P-09 nilai refund terlihat sebelum disetujui", () => {
  it("P-09 pratinjau menampilkan persentase, nilai, dan potongan, tanpa mengubah apa pun", async () => {
    const p = await pesananTerbit();
    const sebelum = await potret();
    const pratinjau = await pratinjauBatal(p.pemesan, p.kode, { sekarang: sebelumMedan(72 * JAM) });
    expect(pratinjau).toMatchObject({
      kode: p.kode,
      status: "terbit",
      bisa: true,
      halangan: null,
      dibayar: 300_000,
      berangkatPada: BERANGKAT_MEDAN,
      refund: { alasan: "dibatalkan_penumpang", tingkat: "atas", persen: 90, dasar: 300_000, nilai: 270_000, dipotong: 30_000 },
    });
    // Ketiga tingkat ditampilkan, dengan penanda mana yang berlaku sekarang.
    expect(pratinjau.tingkatan).toEqual([
      { keterangan: "Lebih dari 48 jam sebelum berangkat", persen: 90, berlaku: true },
      { keterangan: "24 sampai 48 jam sebelum berangkat", persen: 75, berlaku: false },
      { keterangan: "Kurang dari 24 jam sebelum berangkat", persen: 0, berlaku: false },
    ]);
    expect(await potret()).toEqual(sebelum);
  });

  it("P-09 batas 48 jam dihitung dari jam berangkat di kota naik: tepat 48 jam 75%, satu milidetik lebih awal 90%", async () => {
    const p = await pesananTerbit();
    const nilai = async (sekarang: Date) => (await pratinjauBatal(p.pemesan, p.kode, { sekarang })).refund;
    expect(await nilai(sebelumMedan(48 * JAM + 1))).toMatchObject({ tingkat: "atas", persen: 90, nilai: 270_000 });
    expect(await nilai(sebelumMedan(48 * JAM))).toMatchObject({ tingkat: "tengah", persen: 75, nilai: 225_000 });
    // Saat itu jam berangkat dari Kualanamu (kota pertama) tinggal 46,5 jam lagi. Bila batas dihitung
    // dari sana, hasilnya sudah 75% sejak 1,5 jam sebelumnya; penumpang naik di Medan, jadi belum.
    expect(sebelumMedan(48 * JAM + 1).getTime()).toBeGreaterThan(BERANGKAT_KUALANAMU.getTime() - 48 * JAM);
  });

  it("P-09 batas 24 jam dihitung dari jam berangkat di kota naik: tepat 24 jam masih 75%, satu milidetik kemudian 0%", async () => {
    const p = await pesananTerbit();
    const nilai = async (sekarang: Date) => (await pratinjauBatal(p.pemesan, p.kode, { sekarang })).refund;
    expect(await nilai(sebelumMedan(24 * JAM + 1))).toMatchObject({ tingkat: "tengah", persen: 75, nilai: 225_000 });
    expect(await nilai(sebelumMedan(24 * JAM))).toMatchObject({ tingkat: "tengah", persen: 75, nilai: 225_000 });
    expect(await nilai(sebelumMedan(24 * JAM - 1))).toMatchObject({ tingkat: "bawah", persen: 0, nilai: 0, dipotong: 300_000 });
  });

  it("P-09 penumpang yang naik di Kualanamu memakai jam berangkat Kualanamu", async () => {
    const p = await pesananTerbit(["2A"], KNO);
    const pada = new Date(BERANGKAT_KUALANAMU.getTime() - 48 * JAM);
    expect(await pratinjauBatal(p.pemesan, p.kode, { sekarang: pada })).toMatchObject({ berangkatPada: BERANGKAT_KUALANAMU, refund: { tingkat: "tengah", persen: 75, dasar: 190_000, nilai: 142_500 } });
    expect((await pratinjauBatal(p.pemesan, p.kode, { sekarang: new Date(pada.getTime() - 1) })).refund).toMatchObject({ tingkat: "atas", nilai: 171_000 });
  });

  it("P-09 persentase dan batas jam mengikuti aturan layanan yang diubah admin", async () => {
    const p = await pesananTerbit();
    await db.update(aturanLayanan).set({ jamRefundAtas: 72, jamRefundBawah: 12, persenRefundAtas: 80, persenRefundTengah: 50, persenRefundBawah: 10 });
    const nilai = async (sekarang: Date) => (await pratinjauBatal(p.pemesan, p.kode, { sekarang })).refund;
    expect(await nilai(sebelumMedan(72 * JAM + 1))).toMatchObject({ persen: 80, nilai: 240_000 });
    expect(await nilai(sebelumMedan(72 * JAM))).toMatchObject({ persen: 50, nilai: 150_000 });
    expect(await nilai(sebelumMedan(12 * JAM - 1))).toMatchObject({ persen: 10, nilai: 30_000 });
  });
});

describe("P-09 membatalkan pesanan yang sudah dibayar", () => {
  it("P-09 pembatalan menandai refund sesuai nilai yang disetujui, melepas kursi, dan mematikan QR", async () => {
    const p = await pesananTerbit();
    const sekarang = sebelumMedan(72 * JAM);
    const hasil = await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 270_000 }, { sekarang });
    expect(hasil).toEqual({ status: "refund", nilaiRefund: 270_000 });

    const baris = await pesananDari(p.kode);
    expect(baris).toMatchObject({ status: "refund", dibatalkanPada: sekarang });
    expect((await tiketDari(p.kode)).map((t) => t.status)).toEqual(["dibatalkan", "dibatalkan"]);
    const [lunas] = await pembayaranDari(p.kode);
    expect(await db.select().from(refund)).toMatchObject([
      { pesananId: baris.id, pembayaranId: lunas!.id, alasan: "dibatalkan_penumpang", dasar: 300_000, persen: 90, nilai: 270_000, status: "menunggu" },
    ]);
    // QR tidak berlaku lagi, dan kursinya dijual lagi.
    const rincian = await ambilPesanan(p.pemesan, p.kode);
    expect(rincian.tiket.map((t) => t.tokenQr)).toEqual([null, null]);
    expect(rincian.refund).toMatchObject([{ alasan: "dibatalkan_penumpang", persen: 90, nilai: 270_000 }]);
    expect(rincian.bisaDibatalkan).toBe(false);
    await pesan(perjalananId, MDN, SDK, ["1A", "1B"]);
  });

  it("P-09 refund 0%: pesanan dibatalkan dan kursi dilepas, tanpa dana kembali", async () => {
    const p = await pesananTerbit();
    const hasil = await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 0 }, { sekarang: sebelumMedan(2 * JAM) });
    expect(hasil).toEqual({ status: "dibatalkan", nilaiRefund: 0 });
    expect((await pesananDari(p.kode)).status).toBe("dibatalkan");
    expect((await tiketDari(p.kode)).map((t) => t.status)).toEqual(["dibatalkan", "dibatalkan"]);
    expect(await db.$count(refund)).toBe(0);
  });

  it("P-09 nilai yang disetujui tidak sama dengan hitungan server saat itu: pembatalan ditolak dan nilai baru ditunjukkan", async () => {
    const p = await pesananTerbit();
    const sebelum = await potret();
    // Penumpang melihat 90% (Rp270.000), tetapi baru menekan setuju setelah melewati batas 48 jam.
    const galat = (await galatDari(() => batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 270_000 }, { sekarang: sebelumMedan(48 * JAM) }))) as GalatAplikasi;
    expect(galat.kode).toBe("REFUND_BERUBAH");
    expect(galat.message).toContain("Rp225.000");
    expect(galat.message).toContain("75%");
    // Angka karangan dari peramban juga ditolak.
    expect(((await galatDari(() => batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 300_000 }, { sekarang: sebelumMedan(72 * JAM) }))) as GalatAplikasi).kode).toBe("REFUND_BERUBAH");
    expect(await potret()).toEqual(sebelum);
    expect((await pesananDari(p.kode)).status).toBe("terbit");
  });

  it("P-09 setelah bus berangkat dari kota naik, pesanan tidak bisa dibatalkan", async () => {
    const p = await pesananTerbit();
    const pratinjau = await pratinjauBatal(p.pemesan, p.kode, { sekarang: BERANGKAT_MEDAN });
    expect(pratinjau).toMatchObject({ bisa: false, refund: null });
    expect(pratinjau.halangan).toContain("sudah berangkat");
    const galat = (await galatDari(() => batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 0 }, { sekarang: BERANGKAT_MEDAN }))) as GalatAturan;
    expect(galat).toBeInstanceOf(GalatAturan);
    expect((await pesananDari(p.kode)).status).toBe("terbit");
    // Satu milidetik sebelum berangkat masih bisa (0%).
    expect(await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 0 }, { sekarang: sebelumMedan(1) })).toEqual({ status: "dibatalkan", nilaiRefund: 0 });
  });

  it("P-09 dua pembatalan bersamaan hanya membuat satu refund", async () => {
    const p = await pesananTerbit();
    const sekarang = sebelumMedan(72 * JAM);
    const hasil = await Promise.allSettled(Array.from({ length: 6 }, () => batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 270_000 }, { sekarang })));
    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    expect(await db.$count(refund)).toBe(1);
    expect(await db.$count(pesanan, eq(pesanan.status, "refund"))).toBe(1);
  });

  it("P-09 pesanan yang sudah dibatalkan atau kedaluwarsa tidak bisa dibatalkan lagi", async () => {
    const p = await pesananTerbit();
    await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 270_000 }, { sekarang: sebelumMedan(72 * JAM) });
    expect(await pratinjauBatal(p.pemesan, p.kode)).toMatchObject({ bisa: false, refund: null, status: "refund" });
    expect(await galatDari(() => batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 0 }))).toBeInstanceOf(GalatAturan);
    expect(await db.$count(refund)).toBe(1);
  });

  it("P-09 perjalanan dibatalkan PO: refund 100% termasuk biaya layanan, juga setelah jam berangkat", async () => {
    const p = await pesananTerbit();
    // Biaya layanan belum dipakai di Tahap 2; diisi langsung supaya aturan "termasuk biaya layanan" teruji.
    // Pembayarannya ikut disesuaikan: basis data menolak refund yang melebihi uang yang dibayar.
    await db.update(pesanan).set({ biayaLayanan: 5_000, total: 305_000 }).where(eq(pesanan.kodeBooking, p.kode));
    await db.update(pembayaran).set({ nilai: 305_000 });
    await db.update(perjalanan).set({ status: "dibatalkan" }).where(eq(perjalanan.id, perjalananId));

    const pratinjau = await pratinjauBatal(p.pemesan, p.kode, { sekarang: new Date(BERANGKAT_MEDAN.getTime() + JAM) });
    expect(pratinjau).toMatchObject({ bisa: true, dibayar: 305_000, refund: { alasan: "dibatalkan_po", persen: 100, dasar: 305_000, nilai: 305_000, dipotong: 0 } });
    expect(await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 305_000 })).toEqual({ status: "refund", nilaiRefund: 305_000 });
    expect(await db.select().from(refund)).toMatchObject([{ alasan: "dibatalkan_po", persen: 100, nilai: 305_000 }]);
  });

  it("P-09 biaya layanan tidak ikut dikembalikan pada pembatalan oleh penumpang", async () => {
    const p = await pesananTerbit();
    await db.update(pesanan).set({ biayaLayanan: 5_000, total: 305_000 }).where(eq(pesanan.kodeBooking, p.kode));
    const pratinjau = await pratinjauBatal(p.pemesan, p.kode, { sekarang: sebelumMedan(72 * JAM) });
    // 90% dari harga ruas (300.000), bukan dari 305.000.
    expect(pratinjau).toMatchObject({ dibayar: 305_000, refund: { dasar: 300_000, nilai: 270_000, dipotong: 35_000 } });
  });
});

describe("P-09 membatalkan pesanan yang belum dibayar", () => {
  it("P-09 batal sebelum bayar: kursi langsung dilepas, tanpa refund, dan transaksi di gateway ditutup", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    expect(await pratinjauBatal(p.pemesan, p.kode)).toMatchObject({ bisa: true, refund: null, status: "menunggu_bayar", dibayar: 0 });

    expect(await batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 0 })).toEqual({ status: "dibatalkan", nilaiRefund: 0 });
    expect((await pesananDari(p.kode)).status).toBe("dibatalkan");
    expect((await tiketDari(p.kode)).map((t) => t.status)).toEqual(["dibatalkan"]);
    expect((await pembayaranDari(p.kode)).map((b) => b.status)).toEqual(["dibatalkan"]);
    expect((await transaksiTiruan(referensi))!.status).toBe("dibatalkan");
    expect(await db.$count(refund)).toBe(0);
    await pesan(perjalananId, MDN, SDK, ["1A"]);
  });

  it("P-09 batal saat dananya ternyata sudah masuk: tiket terbit, dan pembatalan mengikuti aturan refund", async () => {
    const p = await pesan(perjalananId, MDN, SDK, ["1A"]);
    const referensi = await mulaiBayar(p);
    // Penumpang sudah membayar di gateway, notifikasinya belum sampai, lalu ia menekan batal.
    await bayarDiGatewayTiruan(referensi);
    const galat = (await galatDari(() => batalkanPesanan(p.pemesan, p.kode, { nilaiDisetujui: 0 }))) as GalatAplikasi;
    expect(galat.kode).toBe("SUDAH_DIBAYAR");
    expect((await pesananDari(p.kode)).status).toBe("terbit");
    expect((await tiketDari(p.kode)).map((t) => t.status)).toEqual(["terjual"]);
    // Sekarang pembatalan menghitung refund: lebih dari 48 jam sebelum berangkat, 90%.
    expect((await pratinjauBatal(p.pemesan, p.kode)).refund).toMatchObject({ persen: 90, nilai: 135_000 });
  });
});
