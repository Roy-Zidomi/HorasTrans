/**
 * PRD "Panel admin", baris Pesanan, Kota dan titik naik, dan Jadwal:
 * - Pesanan: daftar dengan pencarian, saringan, dan halaman; ubah kontak, nama penumpang, dan
 *   jadwal; tidak ada hapus, pesanan dibatalkan dengan alasan;
 * - Titik naik: penumpang diberi tahu bila titik naiknya pindah;
 * - Jadwal: bila sudah ada tiket, penumpang diberi tahu dan boleh refund penuh.
 * Semua perubahan tercatat di log audit (Aturan 12) dan menjaga Aturan 1, 3, dan 6.
 */
import { and, asc, desc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { logAudit, perjalanan, perjalananKota, peristiwaPesanan, pesanan, refund, tarif, tiket, titikNaik } from "@/db/skema";
import { GalatAksesPesanan, GalatAturan, GalatKursiDiambil, GalatValidasi } from "@/lib/galat";
import { wibKeUtc } from "@/lib/waktu";
import type { Aktor } from "@/server/izin";
import { simpanTitikNaik } from "@/server/layanan/kota";
import { pindaiTiket } from "@/server/layanan/manifes";
import { prosesAntrean } from "@/server/layanan/pengiriman";
import { ubahJamPerjalanan } from "@/server/layanan/operasi";
import { ambilPesanan, batalkanPesanan, bukaDenganTautan, pratinjauBatal } from "@/server/layanan/pesanan";
import {
  ambilPesananStaf,
  batalkanPesananStaf,
  daftarPesanan,
  kursiUntukPindah,
  pilihanPindah,
  pindahkanPesanan,
  ubahKontakPesanan,
  ubahNamaPenumpang,
} from "@/server/layanan/pesanan-staf";
import { batasTautan, tautanTiket } from "@/server/tiket/tautan";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, potret, type DataDasar } from "./bantuan";
import { jualLoket, pesanUntuk, tugaskan } from "./bantuan-operasional";
import { bayarLunas, kontakUji, kosongkanPenjualan, kursiGanda, pesan, pesananDari, tamu, tiketDari, type Kontak } from "./bantuan-penjualan";

const [KNO, MDN, SDK, DSG] = [0, 1, 2, 3] as const;
const TANGGAL = hari(5);
const JAM = 3_600_000;
const BERANGKAT_MEDAN = wibKeUtc(TANGGAL, "08:30");
const ALASAN = "Pembeli salah menyebut data";

let dasar: DataDasar;
let admin: Aktor;
let petugas: Aktor;
let kru: Aktor;
let perjalananId: number;
/** Keberangkatan siang pada tanggal yang sama, dengan bus lain. */
let siangId: number;
let busLainId: number;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  admin = await buatAktor("admin", { nama: "Admin Uji" });
  petugas = await buatAktor("loket");
  kru = await buatAktor("kru");
  const { buatBusLain } = await import("./bantuan-operasional");
  busLainId = (await buatBusLain(dasar, { baris: 7 })).busId;
});

beforeEach(async () => {
  await kosongkanPenjualan();
  ({ perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL }));
  ({ perjalananId: siangId } = await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "12:00", busId: busLainId }));
});

async function terbit(kursi: string[], opsi: { naik?: number; turun?: number; nama?: string[]; di?: number } = {}) {
  const kontak: Kontak = kontakUji();
  const p = await pesan(opsi.di ?? perjalananId, opsi.naik ?? MDN, opsi.turun ?? SDK, kursi, { kontak, nama: opsi.nama });
  await bayarLunas(p);
  return { ...p, kontak };
}

const auditPesanan = (kode: string) =>
  db
    .select({ aksi: logAudit.aksi, ringkasan: logAudit.ringkasan, sebelum: logAudit.sebelum, sesudah: logAudit.sesudah, pelakuId: logAudit.pelakuId })
    .from(logAudit)
    .where(and(eq(logAudit.entitas, "pesanan"), eq(logAudit.entitasId, kode), eq(logAudit.pelakuId, admin.id)))
    .orderBy(desc(logAudit.id));

const riwayat = async (kode: string) => {
  const p = await pesananDari(kode);
  return db.select().from(peristiwaPesanan).where(eq(peristiwaPesanan.pesananId, p.id)).orderBy(asc(peristiwaPesanan.id));
};

describe("Panel admin › Pesanan: daftar dengan pencarian, saringan, dan halaman", () => {
  it("mencari menurut kode booking, nama pemesan, nama penumpang, email, dan nomor telepon", async () => {
    const a = await terbit(["1A"], { nama: ["Tiurma Sihombing"] });
    const b = await pesan(perjalananId, KNO, MDN, ["2A"], { kontak: { ...kontakUji(), nama: "Rosmawati Nainggolan" } });
    await jualLoket(petugas, perjalananId, SDK, DSG, ["3A"], { pembeli: { nama: "Pembeli Loket Satu", telepon: "+6281377700011", email: null } });

    const cari = async (q: string) => (await daftarPesanan(admin, { q })).baris.map((x) => x.kode);
    expect(await cari(a.kode)).toEqual([a.kode]);
    expect(await cari(a.kode.toLowerCase())).toEqual([a.kode]);
    expect(await cari("tiurma")).toEqual([a.kode]);
    expect(await cari("Nainggolan")).toEqual([b.kode]);
    expect(await cari(a.kontak.email)).toEqual([a.kode]);
    // Nomor diketik seperti di ponsel, tanpa +62.
    expect(await cari("081377700011")).toHaveLength(1);
    expect(await cari("tidak-ada-yang-cocok")).toEqual([]);
    // Tanda % dan _ dicari sebagai huruf biasa, bukan pola.
    expect(await cari("%")).toEqual([]);
  });

  it("menyaring menurut status, kanal, dan tanggal berangkat; hasilnya berhalaman 20 baris", async () => {
    const a = await terbit(["1A"]);
    await pesan(perjalananId, KNO, MDN, ["2A"]);
    await jualLoket(petugas, perjalananId, SDK, DSG, ["3A"]);
    const { perjalananId: lusa } = await buatPerjalanan(dasar, { tanggal: hari(7), busId: busLainId });
    await pesan(lusa, MDN, SDK, ["1A"]);

    expect((await daftarPesanan(admin)).total).toBe(4);
    expect((await daftarPesanan(admin, { status: "menunggu_bayar" })).total).toBe(2);
    expect((await daftarPesanan(admin, { status: "terbit", kanal: "web" })).baris.map((x) => x.kode)).toEqual([a.kode]);
    expect((await daftarPesanan(admin, { kanal: "loket" })).total).toBe(1);
    expect((await daftarPesanan(admin, { tanggal: hari(7) })).total).toBe(1);
    expect((await daftarPesanan(admin, { tanggal: TANGGAL })).total).toBe(3);
    // Saringan yang tidak dikenal diabaikan, bukan menjadi galat.
    expect((await daftarPesanan(admin, { status: "ngawur", kanal: "x", tanggal: "2026-99-99" })).total).toBe(4);

    for (let i = 0; i < 6; i++) for (const k of ["A", "B", "C", "D"]) await pesan(siangId, MDN, SDK, [`${i + 1}${k}`]);
    const h1 = await daftarPesanan(admin, { halaman: 1 });
    const h2 = await daftarPesanan(admin, { halaman: 2 });
    expect(h1.total).toBe(28);
    expect(h1.jumlahHalaman).toBe(2);
    expect(h1.baris).toHaveLength(20);
    expect(h2.baris).toHaveLength(8);
    expect(new Set([...h1.baris, ...h2.baris].map((x) => x.kode)).size).toBe(28);
  });

  it("rincian memuat riwayat dan nilai refund bila dibatalkan sekarang, tanpa mengubah apa pun", async () => {
    const a = await terbit(["1A", "1B"]);
    const sebelum = await potret();
    const r = await ambilPesananStaf(admin, a.kode, { sekarang: new Date(BERANGKAT_MEDAN.getTime() - 72 * JAM) });
    expect(r.rincian.kode).toBe(a.kode);
    expect(r.bisaDiubah).toBe(true);
    expect(r.batal.refund).toMatchObject({ persen: 90, nilai: 270_000 });
    expect(r.riwayat.map((x) => x.jenis)).toContain("terbit");
    expect(await potret()).toEqual(sebelum);
    expect(await galatDari(() => ambilPesananStaf(admin, "ZZZZZZZ"))).toMatchObject({ kode: "TIDAK_DITEMUKAN" });
  });
});

describe("Panel admin › Pesanan › Ubah kontak", () => {
  it("kontak baru tersimpan, tautan tiket lama mati, e-tiket dikirim ke kontak baru, dan tercatat di log audit", async () => {
    const a = await terbit(["1A"]);
    const lama = await pesananDari(a.kode);
    // E-tiket semula sudah sampai ke kontak lama, seperti pada pesanan sungguhan.
    await prosesAntrean({ pesananId: lama.id });
    const tautanLama = tautanTiket(a.kode, lama.versiAkses, batasTautan(new Date(BERANGKAT_MEDAN.getTime() + 5 * JAM))).split("/t/")[1]!;
    expect(await bukaDenganTautan(tautanLama)).not.toBeNull();
    const keKontakLama = async () => (await pesanUntuk(a.kontak.email)).length + (await pesanUntuk(a.kontak.telepon)).length;
    const sebelumDiubah = await keKontakLama();

    const hasil = await ubahKontakPesanan(admin, { kode: a.kode, namaPemesan: "Tiurma Sihombing", email: "tiurma.baru@tes.lokal", telepon: "0813 7770 0022", alasan: ALASAN });
    expect(hasil.pesan).toContain("E-tiket dikirim");

    const baru = await pesananDari(a.kode);
    expect(baru).toMatchObject({ namaPemesan: "Tiurma Sihombing", email: "tiurma.baru@tes.lokal", telepon: "+6281377700022", versiAkses: lama.versiAkses + 1 });
    // Kontak lama bisa milik orang lain: tautan yang sudah dikirim ke sana tidak lagi membuka pesanan.
    expect(await bukaDenganTautan(tautanLama)).toBeNull();
    // Bukti akses lama (cookie pemesan semula) ikut gugur bersama versi aksesnya.
    expect(await galatDari(() => ambilPesanan(a.pemesan, a.kode))).toBeInstanceOf(GalatAksesPesanan);

    const keEmail = (await pesanUntuk("tiurma.baru@tes.lokal")).filter((m) => m.isi.includes(a.kode));
    const keWa = (await pesanUntuk("+6281377700022")).filter((m) => m.isi.includes(a.kode));
    expect(keEmail).toHaveLength(1);
    expect(keWa).toHaveLength(1);
    // Tidak ada tiket baru yang dikirim ke kontak lama.
    expect(await keKontakLama()).toBe(sebelumDiubah);

    const [audit] = await auditPesanan(a.kode);
    expect(audit).toMatchObject({ aksi: "ubah", sebelum: { email: a.kontak.email, telepon: a.kontak.telepon }, sesudah: { email: "tiurma.baru@tes.lokal", telepon: "+6281377700022" } });
    expect(audit!.ringkasan).toContain(ALASAN);
    // Riwayat pesanan terbaca pemesan: tidak memuat isi kontaknya.
    const [terakhir] = (await riwayat(a.kode)).slice(-1);
    expect(terakhir).toMatchObject({ jenis: "kontak_diubah" });
    expect(terakhir!.keterangan).not.toContain("tiurma.baru");
    expect(terakhir!.keterangan).not.toContain("77700022");
  });

  it("Aturan 8: e-tiket yang masih antre dialihkan ke kontak baru, tidak ada yang terkirim ke kontak lama, dan tidak dikirim dua kali", async () => {
    const a = await terbit(["1A"]);
    // Belum ada yang terkirim: kedua e-tiket masih antre dengan tujuan kontak lama.
    expect((await pesanUntuk(a.kontak.email)).length + (await pesanUntuk(a.kontak.telepon)).length).toBe(0);
    await ubahKontakPesanan(admin, { kode: a.kode, namaPemesan: a.kontak.nama, email: "pengganti@tes.lokal", telepon: "081377700066", alasan: ALASAN });
    expect((await pesanUntuk(a.kontak.email)).length + (await pesanUntuk(a.kontak.telepon)).length).toBe(0);
    expect(await pesanUntuk("pengganti@tes.lokal")).toHaveLength(1);
    expect(await pesanUntuk("+6281377700066")).toHaveLength(1);
  });

  it("isian salah ditolak di kolomnya; pesanan web wajib tetap beremail (Aturan 8); tanpa perubahan ditolak", async () => {
    const a = await terbit(["1A"]);
    const sebelum = await potret();
    const kirim = (ubah: object) => galatDari(() => ubahKontakPesanan(admin, { kode: a.kode, namaPemesan: a.kontak.nama, email: a.kontak.email, telepon: a.kontak.telepon, alasan: ALASAN, ...ubah }));
    expect(((await kirim({ telepon: "12345" })) as GalatValidasi).kolom).toHaveProperty("telepon");
    expect(((await kirim({ email: "bukan-email" })) as GalatValidasi).kolom).toHaveProperty("email");
    expect(((await kirim({ email: "" })) as GalatValidasi).kolom).toHaveProperty("email");
    expect(((await kirim({ alasan: "x" })) as GalatValidasi).kolom).toHaveProperty("alasan");
    expect(((await kirim({ namaPemesan: "A" })) as GalatValidasi).kolom).toHaveProperty("namaPemesan");
    expect(await kirim({})).toBeInstanceOf(GalatValidasi);
    expect(await potret()).toEqual(sebelum);
  });

  it("pesanan loket boleh tanpa email; setelah bus berangkat atau pesanan batal, kontak tidak bisa diubah", async () => {
    const jual = await jualLoket(petugas, perjalananId, MDN, SDK, ["4A"], { pembeli: { nama: "Pembeli Loket", telepon: "+6281377700033", email: null } });
    await ubahKontakPesanan(admin, { kode: jual.kode, namaPemesan: "Pembeli Loket", email: null, telepon: "081377700044", alasan: ALASAN });
    expect(await pesananDari(jual.kode)).toMatchObject({ email: null, telepon: "+6281377700044" });

    const lewat = await galatDari(() =>
      ubahKontakPesanan(admin, { kode: jual.kode, namaPemesan: "Pembeli Loket", email: null, telepon: "081377700055", alasan: ALASAN }, { sekarang: new Date(BERANGKAT_MEDAN.getTime() + 1) }),
    );
    expect(lewat).toBeInstanceOf(GalatAturan);
    expect((lewat as Error).message).toContain("sudah berangkat");

    const a = await terbit(["1A"]);
    await batalkanPesanan(a.pemesan, a.kode, { nilaiDisetujui: 135_000 });
    expect(await galatDari(() => ubahKontakPesanan(admin, { kode: a.kode, namaPemesan: "Nama Lain", email: a.kontak.email, telepon: a.kontak.telepon, alasan: ALASAN }))).toBeInstanceOf(GalatAturan);
  });
});

describe("Panel admin › Pesanan › Ubah nama penumpang", () => {
  it("nama pada tiket berubah, QR tetap sama, dan nama lama serta baru tercatat di log audit", async () => {
    const a = await terbit(["1A", "1B"], { nama: ["Tiurma Sihombng", "Jonggi Sihombing"] });
    const [t1, t2] = await tiketDari(a.kode);
    const hasil = await ubahNamaPenumpang(admin, { kode: a.kode, penumpang: [{ tiketId: t1!.id, nama: "Tiurma Sihombing" }, { tiketId: t2!.id, nama: "Jonggi Sihombing" }], alasan: "Salah ketik nama" });
    expect(hasil.pesan).toBe("1 nama penumpang disimpan.");

    const [b1, b2] = await tiketDari(a.kode);
    expect(b1).toMatchObject({ namaPenumpang: "Tiurma Sihombing", tokenQr: t1!.tokenQr, status: "terjual", harga: 150_000 });
    expect(b2).toMatchObject({ namaPenumpang: "Jonggi Sihombing", tokenQr: t2!.tokenQr });
    const [audit] = await auditPesanan(a.kode);
    expect(audit).toMatchObject({ aksi: "ubah", sebelum: { "1A": "Tiurma Sihombng" }, sesudah: { "1A": "Tiurma Sihombing" } });
  });

  it("tiket pesanan lain, tiket batal, nama tidak sah, dan penumpang yang sudah naik ditolak tanpa mengubah data", async () => {
    const a = await terbit(["1A"]);
    const b = await terbit(["2A"]);
    const [ta] = await tiketDari(a.kode);
    const [tb] = await tiketDari(b.kode);
    const sebelum = await potret();
    const milikLain = await galatDari(() => ubahNamaPenumpang(admin, { kode: a.kode, penumpang: [{ tiketId: tb!.id, nama: "Nama Lain" }], alasan: ALASAN }));
    expect((milikLain as GalatValidasi).kolom).toHaveProperty("penumpang.0.nama");
    const tidakSah = await galatDari(() => ubahNamaPenumpang(admin, { kode: a.kode, penumpang: [{ tiketId: ta!.id, nama: "<script>" }], alasan: ALASAN }));
    expect(tidakSah).toBeInstanceOf(GalatValidasi);
    expect(await galatDari(() => ubahNamaPenumpang(admin, { kode: a.kode, penumpang: [{ tiketId: ta!.id, nama: "Penumpang Uji" }], alasan: ALASAN }))).toBeInstanceOf(GalatValidasi);
    expect(await potret()).toEqual(sebelum);

    await tugaskan(kru, perjalananId);
    const saatNaik = wibKeUtc(TANGGAL, "08:00");
    expect((await pindaiTiket(kru, { perjalananId, token: ta!.tokenQr }, { sekarang: saatNaik })).diterima).toBe(true);
    const sudahNaik = await galatDari(() => ubahNamaPenumpang(admin, { kode: a.kode, penumpang: [{ tiketId: ta!.id, nama: "Nama Baru" }], alasan: ALASAN }, { sekarang: saatNaik }));
    expect(sudahNaik).toBeInstanceOf(GalatAturan);
    expect((sudahNaik as Error).message).toContain("sudah naik");
  });
});

describe("Panel admin › Pesanan › Ubah jadwal (pindah ke keberangkatan lain)", () => {
  it("pilihan pindah menampilkan keberangkatan pada tanggal itu untuk pasangan kota yang sama, dengan sisa kursi", async () => {
    const a = await terbit(["1A", "1B"]);
    await terbit(["2A"], { di: siangId });
    const pilihan = await pilihanPindah(admin, a.kode, TANGGAL);
    expect(pilihan).toMatchObject({ kode: a.kode, hargaPerKursi: 150_000, jumlahKursi: 2, kursiKini: ["1A", "1B"] });
    expect(pilihan.calon.map((c) => ({ id: c.perjalananId, ini: c.ini, hargaSama: c.hargaSama, sisa: c.sisaKursi }))).toEqual([
      { id: perjalananId, ini: true, hargaSama: true, sisa: 26 },
      { id: siangId, ini: false, hargaSama: true, sisa: 27 },
    ]);
    const kursi = await kursiUntukPindah(admin, a.kode, siangId);
    expect(kursi?.kosong).toHaveLength(27);
    expect(kursi?.kosong).not.toContain("2A");
    expect(kursi?.harga).toBe(150_000);
  });

  it("Aturan 1 dan 6: tiket pindah dengan QR dan harga yang sama, kursi lama dijual lagi, kursi baru tertutup, penumpang diberi tahu", async () => {
    const a = await terbit(["1A", "1B"], { nama: ["Tiurma", "Jonggi"] });
    const lama = await tiketDari(a.kode);
    const sebelum = await pesananDari(a.kode);
    const tiketId = (nomor: string) => lama.find((t) => t.nomorKursi === nomor)!.id;

    const hasil = await pindahkanPesanan(admin, { kode: a.kode, perjalananId: siangId, kursi: [{ tiketId: tiketId("1A"), nomor: "5c" }, { tiketId: tiketId("1B"), nomor: "5D" }], alasan: "Penumpang minta berangkat siang" });
    expect(hasil.kursi).toEqual(["5C", "5D"]);

    const baru = await tiketDari(a.kode);
    expect(baru.map((t) => ({ id: t.id, kursi: t.nomorKursi, status: t.status, token: t.tokenQr, harga: t.harga, nama: t.namaPenumpang, perjalananId: t.perjalananId }))).toEqual([
      { id: tiketId("1A"), kursi: "5C", status: "terjual", token: lama.find((t) => t.nomorKursi === "1A")!.tokenQr, harga: 150_000, nama: "Tiurma", perjalananId: siangId },
      { id: tiketId("1B"), kursi: "5D", status: "terjual", token: lama.find((t) => t.nomorKursi === "1B")!.tokenQr, harga: 150_000, nama: "Jonggi", perjalananId: siangId },
    ]);
    const sesudah = await pesananDari(a.kode);
    expect(sesudah).toMatchObject({ perjalananId: siangId, urutanNaik: MDN, urutanTurun: SDK, status: "terbit", total: sebelum.total, subtotal: sebelum.subtotal });
    expect(await db.$count(refund)).toBe(0);

    // Kursi lama bisa dijual lagi; kursi baru tertutup untuk ruas yang tumpang tindih.
    await pesan(perjalananId, MDN, SDK, ["1A"]);
    expect(await galatDari(() => pesan(siangId, KNO, DSG, ["5C"]))).toBeInstanceOf(GalatKursiDiambil);
    expect(await kursiGanda()).toBe(0);

    // E-tiket yang sama sekarang menampilkan keberangkatan baru.
    const lihat = await ambilPesanan(a.pemesan, a.kode);
    expect(lihat.berangkatPada).toEqual(wibKeUtc(TANGGAL, "13:30"));
    expect(lihat.tiket.map((t) => t.nomorKursi)).toEqual(["5C", "5D"]);

    for (const tujuan of [a.kontak.email, a.kontak.telepon]) {
      const kabar = (await pesanUntuk(tujuan)).filter((m) => m.isi.includes("dipindahkan"));
      expect(kabar, tujuan).toHaveLength(1);
      expect(kabar[0]!.isi).toContain("13.30");
      expect(kabar[0]!.isi).toContain("08.30");
      expect(kabar[0]!.isi).toContain("5C, 5D");
      expect(kabar[0]!.isi).toContain("Penumpang minta berangkat siang");
    }
    const [audit] = await auditPesanan(a.kode);
    expect(audit).toMatchObject({ aksi: "ubah", sebelum: { perjalananId, kursi: ["1A", "1B"] }, sesudah: { perjalananId: siangId, kursi: ["5C", "5D"] } });
    expect((await riwayat(a.kode)).at(-1)).toMatchObject({ jenis: "jadwal_dipindah" });
  });

  it("Aturan 1: kursi tujuan yang sudah dipegang orang lain ditolak, dan pesanan tetap di tempat semula", async () => {
    const a = await terbit(["1A"]);
    await terbit(["3A"], { di: siangId, naik: KNO, turun: DSG });
    const [t] = await tiketDari(a.kode);
    const sebelum = await potret();
    expect(await galatDari(() => pindahkanPesanan(admin, { kode: a.kode, perjalananId: siangId, kursi: [{ tiketId: t!.id, nomor: "3A" }], alasan: ALASAN }))).toBeInstanceOf(GalatKursiDiambil);
    expect(await potret()).toEqual(sebelum);
    // Nomor kursi yang sama dengan kursi lama boleh, selama kosong di keberangkatan tujuan.
    await pindahkanPesanan(admin, { kode: a.kode, perjalananId: siangId, kursi: [{ tiketId: t!.id, nomor: "1A" }], alasan: ALASAN });
    expect((await tiketDari(a.kode))[0]).toMatchObject({ nomorKursi: "1A", perjalananId: siangId, status: "terjual" });
    expect(await kursiGanda()).toBe(0);
  });

  it("Aturan 1: dua pesanan dipindahkan ke kursi yang sama pada saat bersamaan, hanya satu yang berhasil", async () => {
    const a = await terbit(["1A"]);
    const b = await terbit(["2A"]);
    const [ta] = await tiketDari(a.kode);
    const [tb] = await tiketDari(b.kode);
    const hasil = await Promise.allSettled([
      pindahkanPesanan(admin, { kode: a.kode, perjalananId: siangId, kursi: [{ tiketId: ta!.id, nomor: "6A" }], alasan: ALASAN }),
      pindahkanPesanan(admin, { kode: b.kode, perjalananId: siangId, kursi: [{ tiketId: tb!.id, nomor: "6A" }], alasan: ALASAN }),
    ]);
    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    expect((hasil.find((h) => h.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(GalatKursiDiambil);
    expect(await db.$count(tiket, and(eq(tiket.perjalananId, siangId), eq(tiket.nomorKursi, "6A"), eq(tiket.status, "terjual")))).toBe(1);
    expect(await kursiGanda()).toBe(0);
  });

  it("Aturan 6: keberangkatan bertarif berbeda ditolak, karena harga yang sudah dibayar tidak diubah", async () => {
    const a = await terbit(["1A"]);
    const [t] = await tiketDari(a.kode);
    const { perjalananId: mahal } = await buatPerjalanan(dasar, { tanggal: hari(8), busId: busLainId });
    await db.insert(tarif).values({ kotaAsalId: dasar.kotaId.Medan, kotaTujuanId: dasar.kotaId.Sidikalang, kelasId: dasar.kelasId, harga: 175_000, berlakuDari: hari(8), berlakuSampai: hari(8) });
    const sebelum = await potret();
    const galat = await galatDari(() => pindahkanPesanan(admin, { kode: a.kode, perjalananId: mahal, kursi: [{ tiketId: t!.id, nomor: "1A" }], alasan: ALASAN }));
    expect(galat).toBeInstanceOf(GalatAturan);
    expect((galat as Error).message).toContain("Rp175.000");
    expect(await potret()).toEqual(sebelum);
    await db.delete(tarif).where(eq(tarif.harga, 175_000));
  });

  it("ditolak: belum dibayar, sudah naik, bus lama atau bus tujuan sudah berangkat, perjalanan tujuan batal, kursi tidak lengkap", async () => {
    const belumBayar = await pesan(perjalananId, MDN, SDK, ["4A"]);
    const [tb] = await tiketDari(belumBayar.kode);
    expect(await galatDari(() => pindahkanPesanan(admin, { kode: belumBayar.kode, perjalananId: siangId, kursi: [{ tiketId: tb!.id, nomor: "4A" }], alasan: ALASAN }))).toBeInstanceOf(GalatAturan);

    const a = await terbit(["1A", "1B"]);
    const [t1, t2] = await tiketDari(a.kode);
    const pindah = (ubah: object = {}, sekarang?: Date) =>
      galatDari(() => pindahkanPesanan(admin, { kode: a.kode, perjalananId: siangId, kursi: [{ tiketId: t1!.id, nomor: "5A" }, { tiketId: t2!.id, nomor: "5B" }], alasan: ALASAN, ...ubah }, { sekarang }));
    const sebelum = await potret();
    // Satu kursi untuk dua penumpang, kursi kurang, kursi yang tidak ada di bus, dan keberangkatan yang sama.
    expect(await pindah({ kursi: [{ tiketId: t1!.id, nomor: "5A" }, { tiketId: t2!.id, nomor: "5A" }] })).toBeInstanceOf(GalatValidasi);
    expect(await pindah({ kursi: [{ tiketId: t1!.id, nomor: "5A" }] })).toBeInstanceOf(GalatValidasi);
    expect(await pindah({ kursi: [{ tiketId: t1!.id, nomor: "9Z" }, { tiketId: t2!.id, nomor: "5B" }] })).toBeInstanceOf(GalatValidasi);
    expect(await pindah({ perjalananId })).toBeInstanceOf(GalatValidasi);
    // Bus lama sudah meninggalkan kota naik: penumpang yang tidak hadir tidak bisa "diselamatkan" ke jadwal lain.
    expect(((await pindah({}, new Date(BERANGKAT_MEDAN.getTime() + 60_000))) as Error).message).toContain("sudah berangkat");
    expect(await potret()).toEqual(sebelum);

    await db.update(perjalanan).set({ status: "dibatalkan" }).where(eq(perjalanan.id, siangId));
    expect(((await pindah()) as Error).message).toContain("dibatalkan");
    await db.update(perjalanan).set({ status: "terjadwal" }).where(eq(perjalanan.id, siangId));

    await tugaskan(kru, perjalananId);
    await pindaiTiket(kru, { perjalananId, token: t1!.tokenQr }, { sekarang: wibKeUtc(TANGGAL, "08:00") });
    expect(((await pindah({}, wibKeUtc(TANGGAL, "08:00"))) as Error).message).toContain("sudah naik");
  });
});

describe("Panel admin › Pesanan › Hapus: tidak ada, pesanan dibatalkan dengan alasan", () => {
  it("P-09 aturan refund sama dengan penumpang; alasan tercatat di riwayat dan log audit; baris pesanan tetap ada", async () => {
    const a = await terbit(["1A", "1B"]);
    const saat = new Date(BERANGKAT_MEDAN.getTime() - 30 * JAM);
    expect((await ambilPesananStaf(admin, a.kode, { sekarang: saat })).batal.refund).toMatchObject({ persen: 75, nilai: 225_000 });
    // Nilai yang dilihat admin harus sama dengan hitungan server saat disimpan.
    expect(await galatDari(() => batalkanPesananStaf(admin, { kode: a.kode, nilaiDisetujui: 270_000, alasan: "Penumpang sakit" }, { sekarang: saat }))).toMatchObject({ kode: "REFUND_BERUBAH" });

    const hasil = await batalkanPesananStaf(admin, { kode: a.kode, nilaiDisetujui: 225_000, alasan: "Penumpang sakit" }, { sekarang: saat });
    expect(hasil).toMatchObject({ status: "refund", nilaiRefund: 225_000 });
    expect(await pesananDari(a.kode)).toMatchObject({ status: "refund" });
    expect((await tiketDari(a.kode)).map((t) => t.status)).toEqual(["dibatalkan", "dibatalkan"]);
    expect(await db.select({ alasan: refund.alasan, nilai: refund.nilai, persen: refund.persen }).from(refund)).toEqual([{ alasan: "dibatalkan_penumpang", nilai: 225_000, persen: 75 }]);
    expect((await riwayat(a.kode)).at(-1)!.keterangan).toContain("Dibatalkan admin Admin Uji");
    expect((await riwayat(a.kode)).at(-1)!.keterangan).toContain("Penumpang sakit");
    const [audit] = await auditPesanan(a.kode);
    expect(audit).toMatchObject({ aksi: "batalkan", sebelum: { status: "terbit" }, sesudah: { status: "refund", nilaiRefund: 225_000 } });
    // Kursi dijual lagi.
    await pesan(perjalananId, MDN, SDK, ["1A"], { sekarang: saat });
  });

  it("pesanan belum dibayar dibatalkan tanpa refund; tanpa alasan ditolak; yang sudah batal tidak bisa dibatalkan lagi", async () => {
    const a = await pesan(perjalananId, MDN, SDK, ["1A"]);
    expect(((await galatDari(() => batalkanPesananStaf(admin, { kode: a.kode, nilaiDisetujui: 0, alasan: "" }))) as GalatValidasi).kolom).toHaveProperty("alasan");
    expect(await batalkanPesananStaf(admin, { kode: a.kode, nilaiDisetujui: 0, alasan: "Pemesan minta dibatalkan lewat telepon" })).toMatchObject({ status: "dibatalkan", nilaiRefund: 0 });
    expect(await db.$count(pesanan, eq(pesanan.kodeBooking, a.kode))).toBe(1);
    expect(await galatDari(() => batalkanPesananStaf(admin, { kode: a.kode, nilaiDisetujui: 0, alasan: "Coba lagi saja" }))).toBeInstanceOf(GalatAturan);
  });

  it("penjualan loket dibatalkan admin: refund tunai masuk daftar Keuangan dengan aturan yang sama", async () => {
    const jual = await jualLoket(petugas, perjalananId, MDN, SDK, ["4A"]);
    const hasil = await batalkanPesananStaf(admin, { kode: jual.kode, nilaiDisetujui: 135_000, alasan: "Pembeli batal berangkat" });
    expect(hasil).toMatchObject({ status: "refund", nilaiRefund: 135_000 });
  });
});

describe("Temuan audit 11: penumpang yang sudah naik tidak bisa membatalkan untuk mengambil refund", () => {
  it("P-09 setelah kru memindai tiketnya sebelum jam berangkat, pembatalan oleh penumpang dan admin ditolak", async () => {
    const a = await terbit(["1A"]);
    const [t] = await tiketDari(a.kode);
    await tugaskan(kru, perjalananId);
    const saat = wibKeUtc(TANGGAL, "08:00");
    expect((await pratinjauBatal(a.pemesan, a.kode, { sekarang: saat })).bisa).toBe(true);
    await pindaiTiket(kru, { perjalananId, token: t!.tokenQr }, { sekarang: saat });

    const pratinjau = await pratinjauBatal(a.pemesan, a.kode, { sekarang: saat });
    expect(pratinjau).toMatchObject({ bisa: false, refund: null });
    expect(pratinjau.halangan).toContain("sudah naik");
    const sebelum = await potret();
    expect(await galatDari(() => batalkanPesanan(a.pemesan, a.kode, { nilaiDisetujui: 0 }, { sekarang: saat }))).toBeInstanceOf(GalatAturan);
    expect(await galatDari(() => batalkanPesananStaf(admin, { kode: a.kode, nilaiDisetujui: 0, alasan: "Minta refund" }, { sekarang: saat }))).toBeInstanceOf(GalatAturan);
    expect(await potret()).toEqual(sebelum);
  });
});

describe("Panel admin › Kota dan titik naik: penumpang diberi tahu bila titik naiknya pindah", () => {
  it("alamat titik naik berubah: pemegang tiket yang belum berangkat diberi tahu alamat lama dan baru; yang tidak terkena tidak", async () => {
    const titikMedan = (await db.select().from(titikNaik).where(eq(titikNaik.kotaId, dasar.kotaId.Medan)))[0]!;
    const naikMedan = await terbit(["1A"]);
    const turunMedan = await terbit(["2A"], { naik: KNO, turun: MDN });
    const lewat = await terbit(["3A"], { naik: SDK, turun: DSG });
    const belumBayar = await pesan(perjalananId, MDN, SDK, ["4A"], { kontak: kontakUji() });
    const batal = await terbit(["5A"]);
    await batalkanPesanan(batal.pemesan, batal.kode, { nilaiDisetujui: 135_000 });

    const { ambilKota } = await import("@/server/layanan/kota");
    expect((await ambilKota(admin, dasar.kotaId.Medan)).titik.find((t) => t.id === titikMedan.id)?.pesananMendatang).toBe(2);

    const hasil = await simpanTitikNaik(admin, { id: titikMedan.id, kotaId: dasar.kotaId.Medan, nama: titikMedan.nama, alamat: "Jl. Sisingamangaraja No. 12, Medan", titikPeta: "", aktif: true });
    expect(hasil.pesan).toContain("2 pesanan diberi tahu");

    const kabar = async (tujuan: string) => (await pesanUntuk(tujuan)).filter((m) => m.isi.includes("pindah"));
    const kNaik = await kabar(naikMedan.kontak.telepon);
    expect(kNaik).toHaveLength(1);
    expect(kNaik[0]!.isi).toContain("Titik naik");
    expect(kNaik[0]!.isi).toContain("Jl. Sisingamangaraja No. 12, Medan");
    expect(kNaik[0]!.isi).toContain(titikMedan.alamat);
    expect(await kabar(naikMedan.kontak.email)).toHaveLength(1);
    const kTurun = await kabar(turunMedan.kontak.telepon);
    expect(kTurun).toHaveLength(1);
    expect(kTurun[0]!.isi).toContain("Titik turun");
    expect(await kabar(lewat.kontak.telepon)).toHaveLength(0);
    expect(await kabar(batal.kontak.telepon)).toHaveLength(0);
    expect(belumBayar.kode).toBeTruthy();

    // Mengubah namanya saja bukan pindah: tidak ada pemberitahuan baru.
    const lagi = await simpanTitikNaik(admin, { id: titikMedan.id, kotaId: dasar.kotaId.Medan, nama: "Loket Medan Amplas", alamat: "Jl. Sisingamangaraja No. 12, Medan", titikPeta: "", aktif: true });
    expect(lagi.pesan).not.toContain("diberi tahu");
    expect(await kabar(naikMedan.kontak.telepon)).toHaveLength(1);
    await db.update(titikNaik).set({ nama: titikMedan.nama, alamat: titikMedan.alamat }).where(eq(titikNaik.id, titikMedan.id));
  });
});

describe("Panel admin › Jadwal: bila sudah ada tiket, penumpang diberi tahu dan boleh refund penuh", () => {
  it("jam berangkat perjalanan bertiket digeser: jam semua kota ikut bergeser, pemegang tiket diberi tahu, tidak ada yang dibatalkan", async () => {
    const a = await terbit(["1A", "1B"]);
    const belumBayar = await pesan(perjalananId, KNO, MDN, ["2A"], { kontak: kontakUji() });
    const kotaLama = await db.select().from(perjalananKota).where(eq(perjalananKota.perjalananId, perjalananId)).orderBy(asc(perjalananKota.urutan));

    const hasil = await ubahJamPerjalanan(admin, { perjalananId, jam: "09:00", alasan: "Perbaikan jalan di Sibolangit" });
    expect(hasil).toMatchObject({ pesanan: 2, tiket: 3 });

    const [p] = await db.select().from(perjalanan).where(eq(perjalanan.id, perjalananId));
    expect(p!.berangkatPada).toEqual(wibKeUtc(TANGGAL, "09:00"));
    const kotaBaru = await db.select().from(perjalananKota).where(eq(perjalananKota.perjalananId, perjalananId)).orderBy(asc(perjalananKota.urutan));
    kotaBaru.forEach((k, i) => {
      expect(k.tibaPada?.getTime() ?? null).toBe(kotaLama[i]!.tibaPada ? kotaLama[i]!.tibaPada!.getTime() + 2 * JAM : null);
      expect(k.berangkatPada?.getTime() ?? null).toBe(kotaLama[i]!.berangkatPada ? kotaLama[i]!.berangkatPada!.getTime() + 2 * JAM : null);
    });
    expect((await tiketDari(a.kode)).map((t) => t.status)).toEqual(["terjual", "terjual"]);
    expect(await pesananDari(a.kode)).toMatchObject({ status: "terbit" });
    expect((await pesananDari(a.kode)).jadwalDiubahPada).not.toBeNull();
    expect(await pesananDari(belumBayar.kode)).toMatchObject({ status: "menunggu_bayar" });

    for (const tujuan of [a.kontak.email, a.kontak.telepon]) {
      const kabar = (await pesanUntuk(tujuan)).filter((m) => m.isi.includes("Jam berangkat"));
      expect(kabar, tujuan).toHaveLength(1);
      // Jam di kota naik penumpang (Medan), bukan jam berangkat bus dari kota pertama.
      expect(kabar[0]!.isi).toContain("08.30");
      expect(kabar[0]!.isi).toContain("10.30");
      expect(kabar[0]!.isi).toContain("refund penuh");
      expect(kabar[0]!.isi).toContain("Perbaikan jalan di Sibolangit");
    }
    const [audit] = await db
      .select({ aksi: logAudit.aksi, ringkasan: logAudit.ringkasan })
      .from(logAudit)
      .where(and(eq(logAudit.entitas, "perjalanan"), eq(logAudit.entitasId, String(perjalananId))))
      .orderBy(desc(logAudit.id));
    expect(audit).toMatchObject({ aksi: "ubah" });
    expect(audit!.ringkasan).toContain("3 tiket");
  });

  it("P-09 setelah jam diubah, pemesan boleh membatalkan dengan refund 100% termasuk biaya layanan, kapan pun sebelum bus berangkat", async () => {
    const a = await terbit(["1A", "1B"]);
    const lain = await terbit(["3A"], { di: siangId });
    // Kurang dari 24 jam sebelum berangkat: menurut aturan biasa refundnya 0%.
    const saat = new Date(wibKeUtc(TANGGAL, "10:30").getTime() - 2 * JAM);
    await ubahJamPerjalanan(admin, { perjalananId, jam: "09:00", alasan: "Perbaikan jalan di Sibolangit" });

    const pratinjau = await pratinjauBatal(a.pemesan, a.kode, { sekarang: saat });
    expect(pratinjau).toMatchObject({ bisa: true, refund: { alasan: "dibatalkan_po", tingkat: "jadwal_diubah", persen: 100, dasar: 300_000, nilai: 300_000, dipotong: 0 } });
    // Pesanan pada perjalanan lain tidak ikut mendapat hak itu.
    expect((await pratinjauBatal(lain.pemesan, lain.kode, { sekarang: new Date(wibKeUtc(TANGGAL, "13:30").getTime() - 2 * JAM) })).refund).toMatchObject({ persen: 0 });

    expect(await batalkanPesanan(a.pemesan, a.kode, { nilaiDisetujui: 300_000 }, { sekarang: saat })).toMatchObject({ status: "refund", nilaiRefund: 300_000 });
    expect(await db.select({ alasan: refund.alasan, nilai: refund.nilai, persen: refund.persen }).from(refund)).toEqual([{ alasan: "dibatalkan_po", nilai: 300_000, persen: 100 }]);
  });

  it("ditolak: perjalanan tanpa tiket, jam yang sama, jam yang sudah lewat, bus bentrok, sudah berangkat, sudah ada yang naik", async () => {
    const tanpaTiket = await galatDari(() => ubahJamPerjalanan(admin, { perjalananId, jam: "09:00", alasan: "Perbaikan jalan" }));
    expect(tanpaTiket).toBeInstanceOf(GalatAturan);
    expect((tanpaTiket as Error).message).toContain("halaman jadwal");

    const a = await terbit(["1A"]);
    const [t] = await tiketDari(a.kode);
    // Bus yang sama dipakai perjalanan lain mulai pukul 16.00.
    await buatPerjalanan(dasar, { tanggal: TANGGAL, jam: "16:00", namaJadwal: "Sore uji" });
    const sebelum = await potret();
    const ubah = (jam: string, sekarang?: Date) => galatDari(() => ubahJamPerjalanan(admin, { perjalananId, jam, alasan: "Perbaikan jalan" }, { sekarang }));
    expect(((await ubah("07:00")) as GalatValidasi).kolom).toHaveProperty("jam");
    expect(((await ubah("7 pagi")) as GalatValidasi).kolom).toHaveProperty("jam");
    expect(((await ubah("06:00", wibKeUtc(TANGGAL, "06:30"))) as GalatValidasi).kolom).toHaveProperty("jam");
    expect(await ubah("09:00", wibKeUtc(TANGGAL, "07:01"))).toBeInstanceOf(GalatAturan);
    // Berangkat 10.00 baru tiba 18.45: bertabrakan dengan perjalanan sore bus yang sama.
    expect(((await ubah("10:00")) as GalatValidasi).kolom).toHaveProperty("jam");
    expect(await galatDari(() => ubahJamPerjalanan(admin, { perjalananId, jam: "09:00", alasan: "x" }))).toBeInstanceOf(GalatValidasi);
    expect(await potret()).toEqual(sebelum);

    await tugaskan(kru, perjalananId);
    await pindaiTiket(kru, { perjalananId, token: t!.tokenQr }, { sekarang: wibKeUtc(TANGGAL, "06:45") });
    expect(((await ubah("06:55", wibKeUtc(TANGGAL, "06:46"))) as Error).message).toContain("penumpang yang naik");
  });
});

describe("Aturan 11: pesanan di panel admin hanya untuk admin", () => {
  it("loket, kru, keuangan, penumpang, dan pengunjung tanpa sesi ditolak tanpa mengubah data", async () => {
    const a = await terbit(["1A"]);
    const [t] = await tiketDari(a.kode);
    const lain = [petugas, kru, await buatAktor("keuangan"), await buatAktor("penumpang"), null];
    const sebelum = await potret();
    for (const aktor of lain) {
      const panggil = [
        () => daftarPesanan(aktor),
        () => ambilPesananStaf(aktor, a.kode),
        () => ubahKontakPesanan(aktor, { kode: a.kode, namaPemesan: "Nama Baru", email: "x@tes.lokal", telepon: "081377700099", alasan: ALASAN }),
        () => ubahNamaPenumpang(aktor, { kode: a.kode, penumpang: [{ tiketId: t!.id, nama: "Nama Baru" }], alasan: ALASAN }),
        () => pilihanPindah(aktor, a.kode, TANGGAL),
        () => kursiUntukPindah(aktor, a.kode, siangId),
        () => pindahkanPesanan(aktor, { kode: a.kode, perjalananId: siangId, kursi: [{ tiketId: t!.id, nomor: "1A" }], alasan: ALASAN }),
        () => batalkanPesananStaf(aktor, { kode: a.kode, nilaiDisetujui: 135_000, alasan: ALASAN }),
        () => ubahJamPerjalanan(aktor, { perjalananId, jam: "09:00", alasan: ALASAN }),
      ];
      for (const [i, p] of panggil.entries()) {
        expect(await galatDari(p), `fungsi ${i} oleh ${aktor?.peran ?? "tanpa sesi"}`).toMatchObject({ kode: aktor ? "DILARANG" : "BELUM_MASUK" });
      }
    }
    expect(await potret()).toEqual(sebelum);
    // Tamu lain tetap tidak bisa membuka pesanan ini lewat jalur penumpang.
    expect(await galatDari(() => ambilPesanan(tamu(), a.kode))).toBeInstanceOf(GalatAksesPesanan);
  });
});
