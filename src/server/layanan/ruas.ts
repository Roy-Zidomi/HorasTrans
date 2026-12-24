/**
 * Ruas = satu perjalanan dari kota naik sampai kota turun. Berkas ini memuat data ruas,
 * persediaan kursinya, dan penguncian yang dipakai semua jalur penjualan.
 *
 * Aturan kunci (wajib diikuti setiap transaksi yang mengubah status tiket):
 * 1. ambil `kunciPerjalanan` lebih dulu, sebelum menyentuh baris tiket atau pesanan;
 * 2. lepaskan kunci kursi yang kedaluwarsa (`lepasKunciPerjalanan`) di transaksi yang sama
 *    sebelum mengunci kursi baru, karena exclusion constraint tidak bisa membaca jam (Aturan 2).
 * Urutan yang sama di semua transaksi membuat tidak ada dua transaksi yang saling menunggu.
 * Exclusion constraint di PostgreSQL tetap menjadi penjaga terakhir (Aturan 1).
 */
import { createHash } from "node:crypto";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbAtauTx, Tx } from "@/db/klien";
import {
  aturanLayanan,
  bus,
  jadwal,
  kelas,
  kota,
  kursi,
  masaJualKhusus,
  pembayaran,
  perjalanan,
  perjalananKota,
  peristiwaPesanan,
  pesanan,
  tiket,
  titikNaik,
  type AturanLayanan,
} from "@/db/skema";

export type KotaRuas = { id: number; nama: string; aktif: boolean };

export type Ruas = {
  perjalananId: number;
  statusPerjalanan: "terjadwal" | "dibatalkan";
  urutanNaik: number;
  urutanTurun: number;
  kotaNaik: KotaRuas;
  kotaTurun: KotaRuas;
  /** Jam berangkat di kota naik: acuan masa jual, batas penjualan, tarif, dan refund. */
  berangkatPada: Date;
  tibaPada: Date;
  nomorPolisi: string;
  kelasId: number;
  kelas: string;
  denahId: number;
  /** Salah bila admin tidak menjual jadwal perjalanan ini di web; loket tetap menjualnya. */
  dijualDiWeb: boolean;
};

const naik = alias(perjalananKota, "naik");
const turun = alias(perjalananKota, "turun");
const kotaNaik = alias(kota, "kota_naik");
const kotaTurun = alias(kota, "kota_turun");

export async function muatRuas(dbx: DbAtauTx, perjalananId: number, urutanNaik: number, urutanTurun: number): Promise<Ruas | null> {
  if (urutanTurun <= urutanNaik) return null;
  const [b] = await dbx
    .select({
      perjalananId: perjalanan.id,
      statusPerjalanan: perjalanan.status,
      berangkatPada: naik.berangkatPada,
      tibaPada: turun.tibaPada,
      kotaNaik: { id: kotaNaik.id, nama: kotaNaik.nama, aktif: kotaNaik.aktif },
      kotaTurun: { id: kotaTurun.id, nama: kotaTurun.nama, aktif: kotaTurun.aktif },
      nomorPolisi: bus.nomorPolisi,
      kelasId: bus.kelasId,
      kelas: kelas.nama,
      denahId: bus.denahId,
      dijualDiWeb: jadwal.dijualDiWeb,
    })
    .from(perjalanan)
    .innerJoin(jadwal, eq(jadwal.id, perjalanan.jadwalId))
    .innerJoin(naik, and(eq(naik.perjalananId, perjalanan.id), eq(naik.urutan, urutanNaik)))
    .innerJoin(turun, and(eq(turun.perjalananId, perjalanan.id), eq(turun.urutan, urutanTurun)))
    .innerJoin(kotaNaik, eq(kotaNaik.id, naik.kotaId))
    .innerJoin(kotaTurun, eq(kotaTurun.id, turun.kotaId))
    .innerJoin(bus, eq(bus.id, perjalanan.busId))
    .innerJoin(kelas, eq(kelas.id, bus.kelasId))
    .where(eq(perjalanan.id, perjalananId));
  if (!b || !b.berangkatPada || !b.tibaPada) return null;
  return { ...b, urutanNaik, urutanTurun, berangkatPada: b.berangkatPada, tibaPada: b.tibaPada };
}

/** Aturan layanan yang berlaku, dengan masa jual khusus pasangan kota itu bila ada. */
export async function aturanJual(dbx: DbAtauTx, kotaAsalId: number, kotaTujuanId: number): Promise<{ aturan: AturanLayanan; hariMasaJual: number }> {
  const [[aturan], [khusus]] = await Promise.all([
    dbx.select().from(aturanLayanan).where(eq(aturanLayanan.id, 1)),
    dbx
      .select({ hari: masaJualKhusus.hari })
      .from(masaJualKhusus)
      .where(and(eq(masaJualKhusus.kotaAsalId, kotaAsalId), eq(masaJualKhusus.kotaTujuanId, kotaTujuanId))),
  ]);
  if (!aturan) throw new Error("Baris aturan_layanan tidak ada. Jalankan migrasi.");
  return { aturan, hariMasaJual: khusus?.hari ?? aturan.hariMasaJual };
}

export type TitikPilihan = { id: number; nama: string; alamat: string; lintang: string | null; bujur: string | null };

export async function titikAktif(dbx: DbAtauTx, kotaId: number): Promise<TitikPilihan[]> {
  return dbx
    .select({ id: titikNaik.id, nama: titikNaik.nama, alamat: titikNaik.alamat, lintang: titikNaik.lintang, bujur: titikNaik.bujur })
    .from(titikNaik)
    .where(and(eq(titikNaik.kotaId, kotaId), eq(titikNaik.aktif, true)))
    .orderBy(titikNaik.nama);
}

export type KursiRuas = { nomor: string; baris: number; kolom: number; terisi: boolean };

/**
 * Kursi pada denah bus beserta keadaannya untuk ruas ini. "Terisi" berarti ada tiket terjual,
 * atau terkunci dan kuncinya belum habis, pada ruas mana pun yang tumpang tindih (P-03).
 * Kunci yang sudah habis dianggap kosong walaupun worker belum melepasnya.
 */
export async function kursiRuas(dbx: DbAtauTx, ruas: Pick<Ruas, "perjalananId" | "denahId" | "urutanNaik" | "urutanTurun">, sekarang: Date): Promise<KursiRuas[]> {
  return dbx
    .select({
      nomor: kursi.nomor,
      baris: kursi.baris,
      kolom: kursi.kolom,
      terisi: sql<boolean>`EXISTS (
        SELECT 1 FROM tiket t
        WHERE t.perjalanan_id = ${ruas.perjalananId}
          AND t.nomor_kursi = "kursi"."nomor"
          AND (t.status = 'terjual' OR (t.status = 'terkunci' AND t.kunci_kedaluwarsa_pada > ${sekarang.toISOString()}::timestamptz))
          AND t.ruas && int4range(${ruas.urutanNaik}, ${ruas.urutanTurun})
      )`,
    })
    .from(kursi)
    .where(eq(kursi.denahId, ruas.denahId))
    .orderBy(kursi.baris, kursi.kolom);
}

// ---------------------------------------------------------------------------
// Penguncian
// ---------------------------------------------------------------------------

/** Ruang nama kunci advisory aplikasi ini (dua bilangan: ruang, nilai). */
const RUANG_PERJALANAN = 7001;
const RUANG_PEMESAN = 7002;

/**
 * Semua perubahan status tiket pada satu perjalanan berjalan bergantian. Kunci dilepas
 * otomatis saat transaksi selesai.
 */
export async function kunciPerjalanan(tx: Tx, perjalananId: number): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${RUANG_PERJALANAN}, ${perjalananId})`);
}

/**
 * Dua pesanan dari kontak atau perangkat yang sama diperiksa bergantian, supaya batas
 * pesanan belum dibayar tidak bisa ditembus dua permintaan bersamaan. Kunci diambil
 * berurutan menurut nilainya, sehingga dua transaksi tidak saling menunggu.
 */
export async function kunciPemesan(tx: Tx, penanda: string[]): Promise<void> {
  const kunci = [...new Set(penanda.map((p) => createHash("sha256").update(p).digest().readInt32BE(0)))].sort((a, b) => a - b);
  for (const nilai of kunci) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${RUANG_PEMESAN}, ${nilai})`);
  }
}

/**
 * Jam basis data saat ini: satu sumber waktu untuk web dan worker. Dipanggil SETELAH kunci
 * perjalanan didapat, karena menunggu kunci bisa memakan waktu dan keputusan "kunci sudah
 * habis atau belum" harus memakai jam terbaru, bukan jam awal transaksi.
 */
export async function jamBasisData(dbx: DbAtauTx): Promise<Date> {
  const hasil = await dbx.execute<{ ms: number }>(sql`SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS ms`);
  return new Date(Math.floor(hasil[0]!.ms));
}

/**
 * ATURAN 2: melepas kunci kursi yang sudah lewat batasnya pada satu perjalanan. Dipanggil di
 * dalam transaksi yang sama, tepat sebelum kursi baru dikunci, dan juga oleh worker.
 * Pesanan yang semua kursinya lepas menjadi "kedaluwarsa". Pemanggil harus sudah memegang
 * `kunciPerjalanan`.
 */
export async function lepasKunciPerjalanan(
  tx: Tx,
  perjalananId: number,
  sekarang: Date,
  opsi: { hanyaPesananId?: string; keterangan?: string } = {},
): Promise<string[]> {
  const keterangan = opsi.keterangan ?? "Batas bayar lewat. Kursi dilepas otomatis.";
  const lepas = await tx
    .update(tiket)
    .set({ status: "kedaluwarsa" })
    .where(
      and(
        eq(tiket.perjalananId, perjalananId),
        eq(tiket.status, "terkunci"),
        lte(tiket.kunciKedaluwarsaPada, sekarang),
        opsi.hanyaPesananId ? eq(tiket.pesananId, opsi.hanyaPesananId) : undefined,
      ),
    )
    .returning({ pesananId: tiket.pesananId });
  const idPesanan = [...new Set(lepas.map((l) => l.pesananId))];
  if (idPesanan.length === 0) return [];
  const berubah = await tx
    .update(pesanan)
    .set({ status: "kedaluwarsa" })
    .where(and(inArray(pesanan.id, idPesanan), eq(pesanan.status, "menunggu_bayar")))
    .returning({ id: pesanan.id });
  if (berubah.length > 0) {
    const id = berubah.map((p) => p.id);
    // Percobaan bayar yang masih menunggu ikut ditutup di catatan kita. Bila dananya ternyata
    // masuk belakangan, notifikasi gateway tetap diproses sebagai dana terlambat (Aturan 5).
    await tx.update(pembayaran).set({ status: "kedaluwarsa" }).where(and(inArray(pembayaran.pesananId, id), eq(pembayaran.status, "menunggu")));
    await tx.insert(peristiwaPesanan).values(id.map((pesananId) => ({ pesananId, jenis: "kedaluwarsa", keterangan, waktu: sekarang })));
  }
  return berubah.map((p) => p.id);
}

/**
 * Kursi yang saat ini benar-benar dipegang orang lain pada ruas yang tumpang tindih: terjual, atau
 * terkunci dan kuncinya belum habis. Tidak butuh kunci perjalanan dan hanya membaca data yang sudah
 * tersimpan, jadi dipakai sebagai pemeriksaan awal sebelum antre kunci: saat ratusan orang berebut,
 * yang jelas kalah dijawab saat itu juga dan yang antre hanya yang masih punya peluang.
 * Keputusan akhir tetap di `kursiBentrok` di bawah kunci perjalanan. Tanpa `sekarang`, jam basis data yang dipakai.
 */
export async function kursiDipegang(dbx: DbAtauTx, p: { perjalananId: number; urutanNaik: number; urutanTurun: number; kursi: string[] }, sekarang: Date | null): Promise<string[]> {
  if (p.kursi.length === 0) return [];
  const saat = sekarang ? sql`${sekarang.toISOString()}::timestamptz` : sql`clock_timestamp()`;
  const dipegang = await dbx
    .selectDistinct({ nomor: tiket.nomorKursi })
    .from(tiket)
    .where(
      and(
        eq(tiket.perjalananId, p.perjalananId),
        inArray(tiket.nomorKursi, p.kursi),
        sql`(${tiket.status} = 'terjual' OR (${tiket.status} = 'terkunci' AND ${tiket.kunciKedaluwarsaPada} > ${saat}))`,
        sql`${tiket.ruas} && int4range(${p.urutanNaik}, ${p.urutanTurun})`,
      ),
    );
  return dipegang.map((b) => b.nomor).sort();
}

/** Kursi yang masih dipegang tiket aktif lain pada ruas yang tumpang tindih. */
export async function kursiBentrok(tx: Tx, p: { perjalananId: number; urutanNaik: number; urutanTurun: number; kursi: string[]; kecualiPesananId?: string }): Promise<string[]> {
  if (p.kursi.length === 0) return [];
  const bentrok = await tx
    .selectDistinct({ nomor: tiket.nomorKursi })
    .from(tiket)
    .where(
      and(
        eq(tiket.perjalananId, p.perjalananId),
        inArray(tiket.nomorKursi, p.kursi),
        inArray(tiket.status, ["terkunci", "terjual"]),
        sql`${tiket.ruas} && int4range(${p.urutanNaik}, ${p.urutanTurun})`,
        p.kecualiPesananId ? sql`${tiket.pesananId} <> ${p.kecualiPesananId}` : undefined,
      ),
    );
  return bentrok.map((b) => b.nomor).sort();
}
