/** Pembantu tes alur penjualan web: pemesan, masukan pesanan, dan pembayaran lewat gateway tiruan. */
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/klien";
import { aturanLayanan, pembayaran, pengguna, perjalananKota, pesanan, tiket, titikNaik, type Pesanan } from "@/db/skema";
import { bayarDiGatewayTiruan, notifikasiTiruan } from "@/server/adapter/tiruan-pembayaran";
import type { Aktor } from "@/server/izin";
import type { Pemesan } from "@/server/layanan/akses";
import { mulaiPembayaran, terimaNotifikasi, type JawabanWebhook } from "@/server/layanan/pembayaran";
import { buatPesanan, type PesananDibuat } from "@/server/layanan/pesanan";

/** Harga dasar per pasangan urutan kota pada rute uji (lihat buatTarifDasar). */
export const HARGA: Record<string, number> = { "0-1": 50_000, "2-3": 60_000, "1-2": 150_000, "0-2": 190_000, "1-3": 200_000, "0-3": 240_000 };

let urut = 0;

/**
 * Membersihkan hasil penjualan, perjalanan, dan penghitung percobaan di antara tes, lalu
 * mengembalikan aturan layanan ke nilai bawaan. Data master (kota, rute, bus, tarif) dibiarkan.
 */
export async function kosongkanPenjualan(): Promise<void> {
  await db.execute(sql`
    TRUNCATE TABLE
      peringatan, detak_worker, pindai, penugasan_kru, setoran_kas, rekonsiliasi_harian,
      pengiriman, refund, notifikasi_pembayaran, pembayaran, peristiwa_pesanan, tiket, pesanan,
      gateway_tiruan, pesan_tiruan, batas_laju, perjalanan_kota, perjalanan, jadwal_bus, jadwal, masa_jual_khusus
    RESTART IDENTITY CASCADE
  `);
  await db.update(aturanLayanan).set({
    menitKunciKursi: 15,
    hariMasaJual: 30,
    menitTutupPenjualanWeb: 60,
    jamRefundAtas: 48,
    jamRefundBawah: 24,
    persenRefundAtas: 90,
    persenRefundTengah: 75,
    persenRefundBawah: 0,
    persenRefundDibatalkanPo: 100,
    maksPesananBelumBayar: 2,
  });
}

export type Kontak = { nama: string; email: string; telepon: string };

/** Kontak unik. Nomornya tidak berakhiran 0000, supaya pengirim tiruan tidak sengaja digagalkan. */
export function kontakUji(): Kontak {
  urut += 1;
  return { nama: "Pemesan Uji", email: `tamu${urut}@tes.lokal`, telepon: `+62812555${String(10_000 + urut).slice(-5)}1` };
}

/** Tamu dengan cookie perangkat sendiri. */
export function tamu(): Pemesan {
  urut += 1;
  // Tiap perangkat uji punya alamat sendiri, seperti pengunjung sungguhan di balik proxy.
  return { aktor: null, perangkatHash: `perangkat-uji-${urut}`, akses: [], ip: `10.200.${(urut >> 8) & 255}.${urut & 255}` };
}

/** Akun penumpang lengkap dengan nomor telepon di profil. */
export async function akunPenumpangUji(opsi: { telepon?: string | null } = {}): Promise<Pemesan & { aktor: Aktor }> {
  urut += 1;
  const [baris] = await db
    .insert(pengguna)
    .values({
      nama: "Rina Penumpang",
      email: `penumpang${urut}@tes.lokal`,
      telepon: opsi.telepon === undefined ? `+62813777${String(10_000 + urut).slice(-5)}1` : opsi.telepon,
      peran: "penumpang",
    })
    .returning();
  const aktor: Aktor = { id: baris!.id, nama: baris!.nama, email: baris!.email, peran: "penumpang", kotaTugasId: null, ip: "127.0.0.1" };
  return { aktor, perangkatHash: `perangkat-uji-${urut}`, akses: [], ip: "127.0.0.1" };
}

/** Pemesan yang perambannya sudah memegang bukti akses ke pesanan itu, seperti setelah membuat pesanan. */
export function denganAkses(pemesan: Pemesan, p: { kode: string; versiAkses: number }): Pemesan {
  return { ...pemesan, akses: [...pemesan.akses, { kode: p.kode, versi: p.versiAkses }] };
}

export async function titikDi(perjalananId: number, urutan: number): Promise<number> {
  const [baris] = await db
    .select({ id: titikNaik.id })
    .from(titikNaik)
    .innerJoin(perjalananKota, eq(perjalananKota.kotaId, titikNaik.kotaId))
    .where(and(eq(perjalananKota.perjalananId, perjalananId), eq(perjalananKota.urutan, urutan)))
    .orderBy(titikNaik.id)
    .limit(1);
  if (!baris) throw new Error(`Tidak ada titik naik untuk urutan ${urutan}.`);
  return baris.id;
}

export type OpsiPesan = {
  pemesan?: Pemesan;
  kontak?: Partial<Kontak> | null;
  nama?: string[];
  total?: number;
  sekarang?: Date;
  kunciIdempoten?: string;
  titikNaikId?: number;
  titikTurunId?: number;
};

export async function masukanPesan(perjalananId: number, naik: number, turun: number, kursi: string[], opsi: OpsiPesan = {}) {
  return {
    perjalananId,
    urutanNaik: naik,
    urutanTurun: turun,
    titikNaikId: opsi.titikNaikId ?? (await titikDi(perjalananId, naik)),
    titikTurunId: opsi.titikTurunId ?? (await titikDi(perjalananId, turun)),
    penumpang: kursi.map((k, i) => ({ kursi: k, nama: opsi.nama?.[i] ?? "Penumpang Uji" })),
    kontak: opsi.kontak === undefined ? kontakUji() : opsi.kontak,
    totalDilihat: opsi.total ?? (HARGA[`${naik}-${turun}`] ?? 0) * kursi.length,
    kunciIdempoten: opsi.kunciIdempoten ?? randomUUID(),
  };
}

/** Memesan lewat layanan yang sama dengan halaman web. */
export async function pesan(perjalananId: number, naik: number, turun: number, kursi: string[], opsi: OpsiPesan = {}): Promise<PesananDibuat & { pemesan: Pemesan }> {
  const pemesan = opsi.pemesan ?? tamu();
  const dibuat = await buatPesanan(pemesan, await masukanPesan(perjalananId, naik, turun, kursi, opsi), { sekarang: opsi.sekarang });
  return { ...dibuat, pemesan: denganAkses(pemesan, dibuat) };
}

/** Memulai pembayaran dan mengembalikan nomor referensinya. */
export async function mulaiBayar(p: { kode: string; pemesan: Pemesan }, opsi: { metode?: "qris" | "va" | "ewallet"; sekarang?: Date } = {}): Promise<string> {
  return (await mulaiPembayaran(p.pemesan, p.kode, { metode: opsi.metode ?? "qris" }, { sekarang: opsi.sekarang })).referensi;
}

/** Gateway tiruan mengirim notifikasi bertanda tangan untuk keadaan transaksi saat ini. */
export async function kirimWebhook(referensi: string, ubah: Partial<{ status: string; nilai: number }> = {}): Promise<JawabanWebhook> {
  const n = await notifikasiTiruan(referensi, ubah);
  if (!n) throw new Error(`Gateway tiruan tidak mengenal ${referensi}.`);
  return terimaNotifikasi("tiruan", n.badan, new Headers(n.header));
}

/** Penumpang membayar di gateway tiruan, lalu gateway memberi tahu aplikasi. `paksa`: gateway menerima dana setelah batas waktu. */
export async function bayarLunas(p: { kode: string; pemesan: Pemesan }, opsi: { paksa?: boolean } = {}): Promise<{ referensi: string; jawab: JawabanWebhook }> {
  const referensi = await mulaiBayar(p);
  await bayarDiGatewayTiruan(referensi, { paksa: opsi.paksa });
  return { referensi, jawab: await kirimWebhook(referensi) };
}

export async function pesananDari(kode: string): Promise<Pesanan> {
  const [p] = await db.select().from(pesanan).where(eq(pesanan.kodeBooking, kode));
  if (!p) throw new Error(`Pesanan ${kode} tidak ada.`);
  return p;
}

export async function tiketDari(kode: string) {
  const p = await pesananDari(kode);
  return db.select().from(tiket).where(eq(tiket.pesananId, p.id)).orderBy(tiket.nomorKursi);
}

export async function pembayaranDari(kode: string) {
  const p = await pesananDari(kode);
  return db.select().from(pembayaran).where(eq(pembayaran.pesananId, p.id)).orderBy(pembayaran.dibuatPada);
}

/** Jumlah pasangan tiket aktif yang menempati kursi yang sama pada ruas yang tumpang tindih. Harus selalu nol. */
export async function kursiGanda(perjalananId?: number): Promise<number> {
  const baris = await db.execute<{ jumlah: number }>(sql`
    SELECT count(*)::int AS jumlah
    FROM tiket a
    JOIN tiket b ON b.perjalanan_id = a.perjalanan_id AND b.nomor_kursi = a.nomor_kursi AND b.id > a.id AND b.ruas && a.ruas
    WHERE a.status IN ('terkunci', 'terjual') AND b.status IN ('terkunci', 'terjual')
      AND (${perjalananId ?? null}::int IS NULL OR a.perjalanan_id = ${perjalananId ?? null}::int)
  `);
  return baris[0]?.jumlah ?? 0;
}
