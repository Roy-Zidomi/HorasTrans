/**
 * O-05: ganti bus dan batalkan perjalanan, dengan pemberitahuan ke penumpang dan kursi
 * pengganti atau refund. Tes wajib Tahap 3: ganti ke bus dengan kursi lebih sedikit
 * menampilkan penumpang yang belum mendapat kursi, tanpa menghapus tiketnya.
 */
import { and, asc, desc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { bus, kelas, logAudit, pembayaran, pengguna, penugasanKru, perjalanan, peristiwaPesanan, pesanan, refund, tiket } from "@/db/skema";
import { GalatAturan, GalatTidakDitemukan, GalatValidasi } from "@/lib/galat";
import { wibKeUtc } from "@/lib/waktu";
import { bayarDiGatewayTiruan, transaksiTiruan } from "@/server/adapter/tiruan-pembayaran";
import type { Aktor } from "@/server/izin";
import { ambilManifes, pindaiTiket } from "@/server/layanan/manifes";
import { ambilOperasi, aturKru, batalkanPerjalanan, gantiBus, pindahKursi, refundTiketPo } from "@/server/layanan/operasi";
import { cariPerjalanan } from "@/server/layanan/pencarian";
import { sinkronkanJadwal } from "@/server/layanan/perjalanan";
import { ambilPesanan, batalkanPesanan, pratinjauBatal } from "@/server/layanan/pesanan";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, type DataDasar } from "./bantuan";
import { batasanDari, buatBusLain, jualLoket, pesanUntuk, tugaskan } from "./bantuan-operasional";
import { bayarLunas, kirimWebhook, kontakUji, kosongkanPenjualan, kursiGanda, mulaiBayar, pembayaranDari, pesan, pesananDari, tiketDari, type Kontak } from "./bantuan-penjualan";

const [KNO, MDN, SDK, DSG] = [0, 1, 2, 3] as const;
const TANGGAL = hari(5);
const SAAT_NAIK = wibKeUtc(TANGGAL, "06:30");

let dasar: DataDasar;
let admin: Aktor;
let petugas: Aktor;
let kru: Aktor;
let perjalananId: number;
let jadwalId: number;
/** Bus sekelas dengan 20 kursi: baris 1 sampai 5. Kursi baris 6 dan 7 tidak ada. */
let busKecil: { busId: number; nomorPolisi: string; jumlahKursi: number };

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  admin = await buatAktor("admin", { nama: "Admin Uji" });
  petugas = await buatAktor("loket");
  kru = await buatAktor("kru", { nama: "Jonggi Kru" });
  busKecil = await buatBusLain(dasar, { baris: 5 });
});

beforeEach(async () => {
  await kosongkanPenjualan();
  ({ perjalananId, jadwalId } = await buatPerjalanan(dasar, { tanggal: TANGGAL }));
});

/** Pesanan web yang sudah lunas, dengan kontaknya (untuk memeriksa pemberitahuan). */
async function terbit(naik: number, turun: number, kursi: string[], nama?: string[]) {
  const kontak: Kontak = kontakUji();
  const p = await pesan(perjalananId, naik, turun, kursi, { kontak, nama });
  await bayarLunas(p);
  return { ...p, kontak };
}

const potretTiket = async () =>
  (await db.select().from(tiket).where(eq(tiket.perjalananId, perjalananId)).orderBy(asc(tiket.id))).map((t) => ({ id: t.id, kursi: t.nomorKursi, status: t.status, token: t.tokenQr, nama: t.namaPenumpang, harga: t.harga }));

const ganti = (alasan = "Bus semula masuk bengkel") => gantiBus(admin, { perjalananId, busId: busKecil.busId, alasan });

describe("O-05 ganti bus", () => {
  it("O-05 ganti ke bus dengan kursi lebih sedikit menampilkan penumpang yang belum mendapat kursi, tanpa menghapus tiketnya", async () => {
    const x = await terbit(MDN, SDK, ["1A", "6A"], ["Butet Sinaga", "Ucok Sinaga"]);
    const y = await jualLoket(petugas, perjalananId, KNO, DSG, ["7D"], { nama: ["Dame Loket"] });
    const z = await terbit(KNO, SDK, ["2B"], ["Rina Aman"]);
    const sebelum = await potretTiket();
    expect(sebelum).toHaveLength(4);

    const hasil = await ganti();
    expect(hasil).toMatchObject({ busLama: dasar.nomorPolisi, busBaru: busKecil.nomorPolisi, diberitahu: 3, tanpaKursi: 2, dibatalkan: 0 });
    expect(hasil.pesan).toContain("2 penumpang belum mendapat kursi");

    // Tidak ada tiket yang dihapus, dibatalkan, atau diubah: baris, status, nomor kursi, dan token QR sama persis.
    expect(await potretTiket()).toEqual(sebelum);
    expect(sebelum.every((t) => t.status === "terjual")).toBe(true);
    for (const kode of [x.kode, y.kode, z.kode]) expect((await pesananDari(kode)).status).toBe("terbit");
    expect(await db.$count(refund)).toBe(0);

    // Admin melihat siapa yang belum mendapat kursi, beserta kursi kosong yang bisa dipilih untuk ruasnya.
    const operasi = await ambilOperasi(admin, perjalananId);
    expect(operasi.perjalanan).toMatchObject({ nomorPolisi: busKecil.nomorPolisi, jumlahKursi: 20, busManual: true, status: "terjadwal" });
    expect(operasi.hitung).toMatchObject({ terjual: 4, pesananTerbit: 3 });
    expect(operasi.tanpaKursi.map((t) => ({ kursi: t.nomorKursi, nama: t.nama, kode: t.kodeBooking, dari: t.kotaNaik, ke: t.kotaTurun, refund: t.nilaiRefund }))).toEqual([
      { kursi: "6A", nama: "Ucok Sinaga", kode: x.kode, dari: "Medan", ke: "Sidikalang", refund: 150_000 },
      { kursi: "7D", nama: "Dame Loket", kode: y.kode, dari: "Kualanamu", ke: "Dolok Sanggul", refund: 240_000 },
    ]);
    const kosongUntuk6A = operasi.tanpaKursi[0]!.kursiKosong;
    expect(kosongUntuk6A).toHaveLength(18); // 20 kursi dikurangi 1A dan 2B yang terisi pada ruas Medan-Sidikalang
    expect(kosongUntuk6A).not.toContain("1A");
    expect(kosongUntuk6A).not.toContain("2B");
    expect(kosongUntuk6A).not.toContain("6A");
    expect(kosongUntuk6A.slice(0, 3)).toEqual(["1B", "1C", "1D"]);

    // Manifes kru dan halaman pesanan penumpang menandai hal yang sama.
    await tugaskan(kru, perjalananId);
    const manifes = await ambilManifes(kru, perjalananId);
    expect(manifes.hitung).toMatchObject({ total: 4, tanpaKursi: 2 });
    expect(manifes.penumpang.filter((p) => !p.kursiAda).map((p) => p.nomorKursi)).toEqual(["6A", "7D"]);
    const rincian = await ambilPesanan(x.pemesan, x.kode);
    expect(rincian.nomorPolisi).toBe(busKecil.nomorPolisi);
    expect(rincian.tiket.map((t) => [t.nomorKursi, t.kursiAda])).toEqual([
      ["1A", true],
      ["6A", false],
    ]);

    // Tiketnya tetap sah: QR diterima, dengan peringatan supaya kru menempatkan penumpang di kursi kosong.
    const pindai = await pindaiTiket(kru, { perjalananId, token: sebelum.find((t) => t.kursi === "6A")!.token }, { sekarang: SAAT_NAIK });
    expect(pindai).toMatchObject({ diterima: true, penumpang: { nama: "Ucok Sinaga", nomorKursi: "6A" } });
    expect((pindai as { peringatan: string | null }).peringatan).toContain("tidak ada di bus pengganti");
  });

  it("O-05 penumpang terdampak diberi tahu lewat email dan WhatsApp, dengan bus lama, bus baru, alasan, dan kursi yang tidak tersedia", async () => {
    const x = await terbit(MDN, SDK, ["1A", "6A"]);
    const z = await terbit(KNO, SDK, ["2B"]);
    const teleponLoket = kontakUji().telepon;
    const y = await jualLoket(petugas, perjalananId, KNO, DSG, ["7D"], { pembeli: { nama: "Pak Loket", telepon: teleponLoket, email: null } });
    await ganti("Bus semula masuk bengkel");

    const kabar = async (tujuan: string) => (await pesanUntuk(tujuan)).filter((m) => m.isi.includes("diganti"));
    for (const tujuan of [x.kontak.email, x.kontak.telepon]) {
      const [m] = await kabar(tujuan);
      expect(m?.berhasil).toBe(true);
      expect(m!.isi).toContain(dasar.nomorPolisi);
      expect(m!.isi).toContain(busKecil.nomorPolisi);
      expect(m!.isi).toContain("Bus semula masuk bengkel");
      expect(m!.isi).toContain("Kursi 6A tidak ada di bus pengganti");
      expect(m!.isi).toContain(x.kode);
      expect(m!.isi).not.toContain("Kursi 1A");
    }
    // Pesanan yang kursinya tetap ada diberi tahu bahwa nomor kursinya tidak berubah.
    const [aman] = await kabar(z.kontak.telepon);
    expect(aman!.isi).toContain("Nomor kursi, jam berangkat, dan titik naik Anda tidak berubah");
    // Pembeli loket tanpa email: WhatsApp saja.
    expect((await kabar(teleponLoket)).map((m) => m.kanal)).toEqual(["whatsapp"]);

    const riwayat = await db.select().from(peristiwaPesanan).where(eq(peristiwaPesanan.jenis, "bus_diganti"));
    expect(riwayat).toHaveLength(3);
    expect(riwayat.map((r) => r.pesananId).sort()).toEqual([(await pesananDari(x.kode)).id, (await pesananDari(y.kode)).id, (await pesananDari(z.kode)).id].sort());
  });

  it("O-05 pesanan belum dibayar yang kursinya tidak ada di bus pengganti dibatalkan; yang kursinya ada tetap bisa dibayar", async () => {
    const kontak = kontakUji();
    const hilang = await pesan(perjalananId, MDN, SDK, ["6C"], { kontak });
    const referensiHilang = await mulaiBayar(hilang);
    const tetap = await pesan(perjalananId, MDN, SDK, ["3C"]);

    const hasil = await ganti();
    expect(hasil).toMatchObject({ diberitahu: 0, tanpaKursi: 0, dibatalkan: 1 });

    // Baris tiketnya tetap ada (status dibatalkan), kursinya dilepas, dan percobaan bayarnya ditutup juga di gateway.
    expect((await pesananDari(hilang.kode)).status).toBe("dibatalkan");
    expect((await tiketDari(hilang.kode)).map((t) => [t.nomorKursi, t.status])).toEqual([["6C", "dibatalkan"]]);
    expect((await pembayaranDari(hilang.kode))[0]!.status).toBe("dibatalkan");
    expect((await transaksiTiruan(referensiHilang))!.status).toBe("dibatalkan");
    const [m] = (await pesanUntuk(kontak.telepon)).filter((x) => x.isi.includes("diganti"));
    expect(m!.isi).toContain("Pesanan ini belum dibayar, jadi kami batalkan");

    // ATURAN 5: bila dananya tetap masuk, kursi itu tidak bisa dikunci lagi (tidak ada di bus), jadi refund 100%.
    await bayarDiGatewayTiruan(referensiHilang, { paksa: true });
    expect((await kirimWebhook(referensiHilang)).kode).toBe(200);
    expect((await pesananDari(hilang.kode)).status).toBe("refund");
    expect(await db.select().from(refund)).toMatchObject([{ alasan: "dana_terlambat", persen: 100, nilai: 150_000 }]);
    expect((await tiketDari(hilang.kode))[0]!.status).toBe("dibatalkan");

    // Pesanan yang kursinya ada tidak tersentuh dan terbit seperti biasa setelah dibayar.
    expect((await pesananDari(tetap.kode)).status).toBe("menunggu_bayar");
    await bayarLunas(tetap);
    expect((await pesananDari(tetap.kode)).status).toBe("terbit");
    expect((await ambilOperasi(admin, perjalananId)).tanpaKursi).toEqual([]);
  });

  it("O-05 setelah bus diganti, web dan loket menjual menurut denah bus pengganti", async () => {
    await ganti();
    expect(await galatDari(() => pesan(perjalananId, MDN, SDK, ["6B"]))).toBeInstanceOf(GalatValidasi);
    expect(await galatDari(() => jualLoket(petugas, perjalananId, MDN, SDK, ["7A"]))).toBeInstanceOf(GalatValidasi);
    await pesan(perjalananId, MDN, SDK, ["5D"]);
    await jualLoket(petugas, perjalananId, MDN, SDK, ["5C"]);
    const cari = await cariPerjalanan({ asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang, tanggal: TANGGAL });
    expect(cari.perjalanan[0]).toMatchObject({ jumlahKursi: 20, sisaKursi: 18 });
  });

  it("O-05 bus pengganti harus aktif, sekelas, berbeda dari bus sekarang, dan tidak sedang dipakai perjalanan lain", async () => {
    const tolak = async (busId: number) => {
      const galat = await galatDari(() => gantiBus(admin, { perjalananId, busId, alasan: "Bus semula rusak" }));
      expect(galat).toBeInstanceOf(GalatValidasi);
      return (galat as GalatValidasi).kolom.busId?.[0] ?? "";
    };
    expect(await tolak(dasar.busId)).toContain("berbeda");
    expect(await tolak(999_999)).toContain("tidak ditemukan");

    const [eksekutif] = await db.insert(kelas).values({ nama: `Eksekutif ${Date.now()}` }).returning();
    const lainKelas = await buatBusLain(dasar, { kelasId: eksekutif!.id });
    expect(await tolak(lainKelas.busId)).toContain("sekelas");
    const nonaktif = await buatBusLain(dasar, { aktif: false });
    expect(await tolak(nonaktif.busId)).toContain("nonaktif");

    // Bus yang sedang dipakai perjalanan lain pada jam yang bertabrakan.
    const sibuk = await buatBusLain(dasar);
    await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "12:00", busId: sibuk.busId, namaJadwal: "Siang uji" });
    expect(await tolak(sibuk.busId)).toContain("Dipakai jadwal Siang uji");
    const pilihan = (await ambilOperasi(admin, perjalananId)).pilihanBus;
    expect(pilihan.find((b) => b.id === sibuk.busId)?.bentrok).toContain("Siang uji");
    expect(pilihan.find((b) => b.id === busKecil.busId)).toMatchObject({ jumlahKursi: 20, bentrok: null });
    expect(pilihan.map((b) => b.id)).not.toContain(dasar.busId);
    expect(pilihan.map((b) => b.id)).not.toContain(lainKelas.busId);
    expect(pilihan.map((b) => b.id)).not.toContain(nonaktif.busId);
    // Penjaga terakhir di basis data: bus yang sama tidak bisa berada di dua perjalanan yang bertabrakan.
    expect(await batasanDari(() => db.update(perjalanan).set({ busId: sibuk.busId }).where(eq(perjalanan.id, perjalananId)))).toBe("perjalanan_bus_tidak_bentrok");

    // Alasan wajib, perjalanan harus masih berjalan.
    expect(await galatDari(() => gantiBus(admin, { perjalananId, busId: busKecil.busId, alasan: "x" }))).toBeInstanceOf(GalatValidasi);
    expect(await galatDari(() => gantiBus(admin, { perjalananId: 999_999, busId: busKecil.busId, alasan: "Bus rusak" }))).toBeInstanceOf(GalatTidakDitemukan);
    const selesai = wibKeUtc(hari(6), "12:00");
    expect(await galatDari(() => gantiBus(admin, { perjalananId, busId: busKecil.busId, alasan: "Bus rusak" }, { sekarang: selesai }))).toBeInstanceOf(GalatAturan);
    expect((await db.select().from(perjalanan).where(eq(perjalanan.id, perjalananId)))[0]).toMatchObject({ busId: dasar.busId, busManual: false });
  });

  it("O-05 bus pengganti tidak dikembalikan pembangkit perjalanan ke bus menurut jadwal", async () => {
    await ganti();
    const hasil = await db.transaction((tx) => sinkronkanJadwal(tx, jadwalId));
    expect(hasil).toMatchObject({ diubah: 0, dihapus: 0, dibatalkan: 0 });
    expect((await db.select().from(perjalanan).where(eq(perjalanan.id, perjalananId)))[0]).toMatchObject({ busId: busKecil.busId, busManual: true, status: "terjadwal" });
  });

  it("O-05 ganti bus tercatat di log audit dengan bus lama dan baru", async () => {
    await terbit(MDN, SDK, ["6A"]);
    await ganti("Ban pecah");
    const [log] = await db
      .select()
      .from(logAudit)
      .where(and(eq(logAudit.entitas, "perjalanan"), eq(logAudit.entitasId, String(perjalananId))))
      .orderBy(desc(logAudit.id))
      .limit(1);
    expect(log).toMatchObject({ aksi: "ubah", pelakuId: admin.id, sebelum: { nomorPolisi: dasar.nomorPolisi }, sesudah: { nomorPolisi: busKecil.nomorPolisi, alasan: "Ban pecah", tanpaKursi: 1 } });
  });
});

describe("O-05 kursi pengganti dan refund per tiket", () => {
  it("O-05 admin menetapkan kursi pengganti: tiket dan QR yang sama, penumpang diberi tahu, kursi terisi ditolak", async () => {
    const x = await terbit(MDN, SDK, ["6A"], ["Ucok Sinaga"]);
    await terbit(MDN, DSG, ["1A"]);
    await terbit(KNO, MDN, ["1B"]);
    await ganti();
    const [t] = await tiketDari(x.kode);

    // 1A terisi pada ruas yang bersinggungan; 9Z tidak ada di bus.
    const penuh = await galatDari(() => pindahKursi(admin, { tiketId: t!.id, kursi: "1A" }));
    expect(penuh).toBeInstanceOf(GalatValidasi);
    expect((penuh as GalatValidasi).kolom.kursi?.[0]).toContain("sudah terisi");
    expect(await galatDari(() => pindahKursi(admin, { tiketId: t!.id, kursi: "6B" }))).toBeInstanceOf(GalatValidasi);
    expect((await tiketDari(x.kode))[0]!.nomorKursi).toBe("6A");

    // 1B hanya terisi Kualanamu-Medan, tidak bersinggungan dengan Medan-Sidikalang: boleh.
    const hasil = await pindahKursi(admin, { tiketId: t!.id, kursi: "1b" });
    expect(hasil).toMatchObject({ dari: "6A", ke: "1B" });
    const [sesudah] = await tiketDari(x.kode);
    expect(sesudah).toMatchObject({ id: t!.id, nomorKursi: "1B", status: "terjual", tokenQr: t!.tokenQr, namaPenumpang: "Ucok Sinaga" });
    expect((await ambilOperasi(admin, perjalananId)).tanpaKursi).toEqual([]);
    expect(await kursiGanda(perjalananId)).toBe(0);

    const kabar = (await pesanUntuk(x.kontak.telepon)).filter((m) => m.isi.includes("Kursi pengganti"));
    expect(kabar).toHaveLength(1);
    expect(kabar[0]!.isi).toContain("Kursi 6A");
    expect(kabar[0]!.isi).toContain("kursi 1B");
    expect((await ambilPesanan(x.pemesan, x.kode)).tiket[0]).toMatchObject({ nomorKursi: "1B", kursiAda: true });
    expect(await db.$count(logAudit, and(eq(logAudit.entitas, "tiket"), eq(logAudit.entitasId, x.kode), eq(logAudit.pelakuId, admin.id)))).toBe(1);
  });

  it("O-05 dua penumpang dipindah ke kursi yang sama pada saat bersamaan: hanya satu yang berhasil", async () => {
    const x = await terbit(MDN, SDK, ["6A", "6B"]);
    await ganti();
    const [a, b] = await tiketDari(x.kode);
    const hasil = await Promise.allSettled([pindahKursi(admin, { tiketId: a!.id, kursi: "4A" }), pindahKursi(admin, { tiketId: b!.id, kursi: "4A" })]);
    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    expect(hasil.find((h) => h.status === "rejected")).toMatchObject({ reason: expect.any(GalatValidasi) });
    expect(await kursiGanda(perjalananId)).toBe(0);
    expect((await ambilOperasi(admin, perjalananId)).tanpaKursi).toHaveLength(1);
  });

  it("O-05 refund per tiket 100% untuk kursi yang tidak tersedia; tiket lain pada pesanan itu tetap berlaku", async () => {
    const x = await terbit(MDN, SDK, ["1A", "6A"]);
    await ganti();
    const [t1a, t6a] = await tiketDari(x.kode);

    // Kursi yang ada di bus pengganti bukan alasan refund oleh PO.
    expect(await galatDari(() => refundTiketPo(admin, { tiketId: t1a!.id }))).toBeInstanceOf(GalatAturan);

    const hasil = await refundTiketPo(admin, { tiketId: t6a!.id });
    expect(hasil.nilai).toBe(150_000);
    // Baris tiket tetap ada, statusnya dibatalkan; tiket 1A dan pesanannya tetap berlaku.
    expect((await tiketDari(x.kode)).map((t) => [t.nomorKursi, t.status])).toEqual([
      ["1A", "terjual"],
      ["6A", "dibatalkan"],
    ]);
    expect((await pesananDari(x.kode)).status).toBe("terbit");
    const [bayar] = await pembayaranDari(x.kode);
    expect(await db.select().from(refund)).toMatchObject([{ pembayaranId: bayar!.id, tiketId: t6a!.id, alasan: "dibatalkan_po", dasar: 150_000, persen: 100, nilai: 150_000, status: "menunggu" }]);
    expect((await ambilOperasi(admin, perjalananId)).tanpaKursi).toEqual([]);
    expect(await galatDari(() => refundTiketPo(admin, { tiketId: t6a!.id }))).toBeInstanceOf(GalatAturan);

    const kabar = (await pesanUntuk(x.kontak.email)).filter((m) => m.isi.includes("Dana tiket dikembalikan"));
    expect(kabar).toHaveLength(1);
    expect(kabar[0]!.isi).toContain("Kursi 6A");
    expect(kabar[0]!.isi).toContain("150.000");
    expect(kabar[0]!.isi).toContain("Tiket lain pada pesanan ini tetap berlaku");

    // Penumpang lalu membatalkan sisa pesanannya: refund dihitung dari tiket yang tersisa saja,
    // dan jumlah semua refund tidak melebihi uang yang dibayar.
    const pratinjau = await pratinjauBatal(x.pemesan, x.kode);
    expect(pratinjau.refund).toMatchObject({ dasar: 150_000, persen: 90, nilai: 135_000 });
    await batalkanPesanan(x.pemesan, x.kode, { nilaiDisetujui: 135_000 });
    expect((await db.select().from(refund)).map((r) => r.nilai).sort()).toEqual([135_000, 150_000]);
    expect(await batasanDari(() => db.insert(refund).values({ pesananId: bayar!.pesananId, pembayaranId: bayar!.id, alasan: "dibatalkan_po", dasar: 20_000, persen: 100, nilai: 20_000 }))).toBe("refund_tidak_melebihi_pembayaran");
  });

  it("O-05 refund tiket terakhir sebuah pesanan menyertakan biaya layanan dan mengubah pesanan menjadi refund", async () => {
    const x = await terbit(MDN, SDK, ["7A"]);
    // Biaya layanan belum dipakai (nol); diisi langsung supaya aturan "termasuk biaya layanan" teruji.
    await db.update(pesanan).set({ biayaLayanan: 5_000, total: 155_000 }).where(eq(pesanan.kodeBooking, x.kode));
    await db.update(pembayaran).set({ nilai: 155_000 });
    await ganti();
    expect((await ambilOperasi(admin, perjalananId)).tanpaKursi[0]).toMatchObject({ nomorKursi: "7A", nilaiRefund: 155_000 });

    const [t] = await tiketDari(x.kode);
    expect((await refundTiketPo(admin, { tiketId: t!.id })).nilai).toBe(155_000);
    expect(await pesananDari(x.kode)).toMatchObject({ status: "refund" });
    expect(await db.select().from(refund)).toMatchObject([{ dasar: 155_000, nilai: 155_000, tiketId: t!.id }]);
    const kabar = (await pesanUntuk(x.kontak.telepon)).filter((m) => m.isi.includes("Dana tiket dikembalikan"));
    expect(kabar[0]!.isi).not.toContain("Tiket lain pada pesanan ini tetap berlaku");
  });

  it("O-05 penumpang yang sudah naik tidak direfund; kursinya ditetapkan", async () => {
    const x = await terbit(MDN, SDK, ["6A"]);
    await ganti();
    await tugaskan(kru, perjalananId);
    const [t] = await tiketDari(x.kode);
    await pindaiTiket(kru, { perjalananId, token: t!.tokenQr }, { sekarang: SAAT_NAIK });
    expect(await galatDari(() => refundTiketPo(admin, { tiketId: t!.id }))).toBeInstanceOf(GalatAturan);
    await pindahKursi(admin, { tiketId: t!.id, kursi: "2A" }, { sekarang: SAAT_NAIK });
    expect((await tiketDari(x.kode))[0]).toMatchObject({ nomorKursi: "2A", statusNaik: "naik", status: "terjual" });
  });
});

describe("O-05 batalkan perjalanan", () => {
  it("O-05 perjalanan dibatalkan: pesanan lunas ditandai refund 100%, pesanan belum dibayar dibatalkan, semua diberi tahu", async () => {
    const web = await terbit(MDN, SDK, ["1A", "1B"]);
    const teleponLoket = kontakUji().telepon;
    const loket = await jualLoket(petugas, perjalananId, KNO, DSG, ["2A"], { pembeli: { nama: "Pak Loket", telepon: teleponLoket, email: null } });
    const kontakBelum = kontakUji();
    const belum = await pesan(perjalananId, MDN, SDK, ["3A"], { kontak: kontakBelum });
    const referensiBelum = await mulaiBayar(belum);

    const hasil = await batalkanPerjalanan(admin, { perjalananId, alasan: "Jalan Sidikalang longsor" });
    expect(hasil).toMatchObject({ pesananRefund: 2, pesananDibatalkan: 1, nilaiRefund: 540_000 });

    const [baris] = await db.select().from(perjalanan).where(eq(perjalanan.id, perjalananId));
    expect(baris).toMatchObject({ status: "dibatalkan", alasanBatal: "Jalan Sidikalang longsor" });
    expect(baris!.dibatalkanPada).not.toBeNull();

    // Pesanan lunas (web dan loket): refund 100%, tiket tidak berlaku lagi tetapi barisnya tetap ada.
    for (const [kode, nilai] of [[web.kode, 300_000], [loket.kode, 240_000]] as const) {
      const p = await pesananDari(kode);
      expect(p.status).toBe("refund");
      expect((await tiketDari(kode)).every((t) => t.status === "dibatalkan")).toBe(true);
      expect(await db.select().from(refund).where(eq(refund.pesananId, p.id))).toMatchObject([{ alasan: "dibatalkan_po", persen: 100, dasar: nilai, nilai, status: "menunggu", tiketId: null }]);
    }
    // Pesanan belum dibayar: dibatalkan tanpa refund, percobaan bayarnya ditutup di gateway.
    expect((await pesananDari(belum.kode)).status).toBe("dibatalkan");
    expect((await transaksiTiruan(referensiBelum))!.status).toBe("dibatalkan");
    expect(await db.$count(refund)).toBe(2);
    expect(await db.$count(tiket)).toBe(4);

    // Pemberitahuan memuat alasan dan nilai refund.
    const kabar = async (tujuan: string) => (await pesanUntuk(tujuan)).filter((m) => m.isi.includes("dibatalkan Horas Trans"));
    const [keWeb] = await kabar(web.kontak.email);
    expect(keWeb!.isi).toContain("Jalan Sidikalang longsor");
    expect(keWeb!.isi).toContain("300.000");
    expect(keWeb!.isi).toContain("dikembalikan penuh");
    expect((await kabar(web.kontak.telepon))[0]!.kanal).toBe("whatsapp");
    expect((await kabar(teleponLoket))[0]!.isi).toContain("240.000");
    expect((await kabar(kontakBelum.telepon))[0]!.isi).toContain("belum dibayar");

    // Perjalanan hilang dari pencarian, dan penumpang tidak bisa membatalkan lagi.
    const cari = await cariPerjalanan({ asalId: dasar.kotaId.Medan, tujuanId: dasar.kotaId.Sidikalang, tanggal: TANGGAL });
    expect(cari.perjalanan).toEqual([]);
    expect(await pratinjauBatal(web.pemesan, web.kode)).toMatchObject({ bisa: false, status: "refund" });
    expect(await galatDari(() => batalkanPerjalanan(admin, { perjalananId, alasan: "Dibatalkan lagi" }))).toBeInstanceOf(GalatAturan);
    expect(await galatDari(() => gantiBus(admin, { perjalananId, busId: busKecil.busId, alasan: "Bus rusak" }))).toBeInstanceOf(GalatAturan);
    expect(await galatDari(() => jualLoket(petugas, perjalananId, MDN, SDK, ["5A"]))).toBeInstanceOf(GalatAturan);

    const [log] = await db
      .select()
      .from(logAudit)
      .where(and(eq(logAudit.entitas, "perjalanan"), eq(logAudit.aksi, "batalkan")))
      .orderBy(desc(logAudit.id))
      .limit(1);
    expect(log).toMatchObject({ entitasId: String(perjalananId), pelakuId: admin.id, sesudah: { alasan: "Jalan Sidikalang longsor", pesananRefund: 2, pesananDibatalkan: 1, nilaiRefund: 540_000 } });
  });

  it("O-05 perjalanan yang dibatalkan membebaskan busnya untuk perjalanan lain", async () => {
    expect(await batasanDari(() => buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "08:00", namaJadwal: "Pengganti" }))).toBe("perjalanan_bus_tidak_bentrok");
    await batalkanPerjalanan(admin, { perjalananId, alasan: "Sopir berhalangan" });
    const pengganti = await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "08:00", namaJadwal: "Pengganti 2" });
    expect(pengganti.perjalananId).toBeGreaterThan(perjalananId);
  });

  it("O-05 refund pembatalan perjalanan termasuk biaya layanan, dan dikurangi tiket yang sudah direfund lebih dulu", async () => {
    const x = await terbit(MDN, SDK, ["1A", "6A"]);
    await db.update(pesanan).set({ biayaLayanan: 5_000, total: 305_000 }).where(eq(pesanan.kodeBooking, x.kode));
    await db.update(pembayaran).set({ nilai: 305_000 });
    await ganti();
    const t6a = (await tiketDari(x.kode))[1]!;
    await refundTiketPo(admin, { tiketId: t6a.id });

    const hasil = await batalkanPerjalanan(admin, { perjalananId, alasan: "Bus pengganti juga rusak" });
    // 150.000 sudah direfund untuk kursi 6A; sisanya 150.000 + biaya layanan 5.000.
    expect(hasil).toMatchObject({ pesananRefund: 1, nilaiRefund: 155_000 });
    const semua = await db.select().from(refund).orderBy(asc(refund.dibuatPada));
    expect(semua.map((r) => [r.nilai, r.tiketId !== null])).toEqual([
      [150_000, true],
      [155_000, false],
    ]);
    expect(semua.reduce((n, r) => n + r.nilai, 0)).toBe(305_000);
    expect((await pesananDari(x.kode)).status).toBe("refund");
  });

  it("O-05 dana yang masuk setelah perjalanan dibatalkan dikembalikan 100% dan tidak menerbitkan tiket", async () => {
    const belum = await pesan(perjalananId, MDN, SDK, ["3A"]);
    const referensi = await mulaiBayar(belum);
    await batalkanPerjalanan(admin, { perjalananId, alasan: "Jalan ditutup polisi" });
    // Gateway tetap menerima dananya (misalnya penumpang sudah telanjur memindai QRIS).
    await bayarDiGatewayTiruan(referensi, { paksa: true });
    await kirimWebhook(referensi);
    await kirimWebhook(referensi);
    expect((await pesananDari(belum.kode)).status).toBe("refund");
    expect((await tiketDari(belum.kode))[0]!.status).toBe("dibatalkan");
    expect(await db.select().from(refund)).toMatchObject([{ alasan: "dana_terlambat", persen: 100, nilai: 150_000 }]);
  });

  it("O-05 perjalanan yang sudah selesai tidak bisa dibatalkan, dan alasan wajib diisi", async () => {
    await terbit(MDN, SDK, ["1A"]);
    expect(await galatDari(() => batalkanPerjalanan(admin, { perjalananId, alasan: "" }))).toBeInstanceOf(GalatValidasi);
    expect(await galatDari(() => batalkanPerjalanan(admin, { perjalananId, alasan: "Sudah lewat" }, { sekarang: wibKeUtc(hari(6), "12:00") }))).toBeInstanceOf(GalatAturan);
    expect(await db.$count(refund)).toBe(0);
    // Bus sudah berangkat tetapi belum tiba (mogok di jalan): masih bisa dibatalkan.
    const hasil = await batalkanPerjalanan(admin, { perjalananId, alasan: "Mogok di Berastagi" }, { sekarang: wibKeUtc(TANGGAL, "10:00") });
    expect(hasil).toMatchObject({ pesananRefund: 1, nilaiRefund: 150_000 });
  });
});

describe("O-04 penugasan kru oleh admin", () => {
  const daftarKru = async () =>
    (await db.select({ nama: pengguna.nama }).from(penugasanKru).innerJoin(pengguna, eq(pengguna.id, penugasanKru.penggunaId)).where(eq(penugasanKru.perjalananId, perjalananId)).orderBy(asc(pengguna.nama))).map((k) => k.nama);

  it("O-04 admin menugaskan, mengganti, dan mencabut kru sebuah perjalanan; hanya akun kru aktif yang bisa dipilih", async () => {
    const kruDua = await buatAktor("kru", { nama: "Tigor Kru" });
    const kruNonaktif = await buatAktor("kru", { aktif: false });

    expect((await aturKru(admin, { perjalananId, kruIds: [kru.id, kruDua.id, kru.id] })).pesan).toContain("Jonggi Kru, Tigor Kru");
    expect(await daftarKru()).toEqual(["Jonggi Kru", "Tigor Kru"]);
    expect((await ambilManifes(kru, perjalananId)).bolehPindai).toBe(true);
    const operasi = await ambilOperasi(admin, perjalananId);
    expect(operasi.kru.map((k) => k.nama)).toEqual(["Jonggi Kru", "Tigor Kru"]);
    expect(operasi.pilihanKru.map((k) => k.id)).toContain(kruDua.id);
    expect(operasi.pilihanKru.map((k) => k.id)).not.toContain(kruNonaktif.id);

    await aturKru(admin, { perjalananId, kruIds: [kruDua.id] });
    expect(await daftarKru()).toEqual(["Tigor Kru"]);
    expect(await galatDari(() => ambilManifes(kru, perjalananId))).toMatchObject({ kode: "DILARANG" });

    for (const bukanKru of [petugas.id, admin.id, kruNonaktif.id, "00000000-0000-4000-8000-000000000000"]) {
      expect(await galatDari(() => aturKru(admin, { perjalananId, kruIds: [kruDua.id, bukanKru] }))).toBeInstanceOf(GalatValidasi);
    }
    expect(await daftarKru()).toEqual(["Tigor Kru"]);

    expect((await aturKru(admin, { perjalananId, kruIds: [kruDua.id] })).pesan).toBe("Penugasan kru tidak berubah.");
    await aturKru(admin, { perjalananId, kruIds: [] });
    expect(await daftarKru()).toEqual([]);

    const log = await db
      .select()
      .from(logAudit)
      .where(and(eq(logAudit.entitas, "penugasan_kru"), eq(logAudit.entitasId, String(perjalananId))))
      .orderBy(asc(logAudit.id));
    expect(log.slice(-3).map((l) => [l.sebelum, l.sesudah])).toEqual([
      [{ kru: [] }, { kru: ["Jonggi Kru", "Tigor Kru"] }],
      [{ kru: ["Jonggi Kru", "Tigor Kru"] }, { kru: ["Tigor Kru"] }],
      [{ kru: ["Tigor Kru"] }, { kru: [] }],
    ]);
    expect(await galatDari(() => aturKru(admin, { perjalananId: 999_999, kruIds: [] }))).toBeInstanceOf(GalatTidakDitemukan);
  });

  it("O-05 akun selain admin tidak bisa mengubah perjalanan", async () => {
    const x = await terbit(MDN, SDK, ["6A"]);
    const [t] = await tiketDari(x.kode);
    for (const aktor of [petugas, kru, await buatAktor("keuangan"), await buatAktor("penumpang"), null]) {
      for (const aksi of [
        () => gantiBus(aktor, { perjalananId, busId: busKecil.busId, alasan: "Bus rusak" }),
        () => batalkanPerjalanan(aktor, { perjalananId, alasan: "Dibatalkan" }),
        () => pindahKursi(aktor, { tiketId: t!.id, kursi: "1A" }),
        () => refundTiketPo(aktor, { tiketId: t!.id }),
        () => aturKru(aktor, { perjalananId, kruIds: [] }),
        () => ambilOperasi(aktor, perjalananId),
      ]) {
        expect(await galatDari(aksi)).toMatchObject({ name: "GalatAkses" });
      }
    }
    expect((await db.select().from(perjalanan).where(eq(perjalanan.id, perjalananId)))[0]).toMatchObject({ busId: dasar.busId, status: "terjadwal" });
    expect((await db.select().from(bus).where(eq(bus.id, dasar.busId)))[0]!.aktif).toBe(true);
  });
});
