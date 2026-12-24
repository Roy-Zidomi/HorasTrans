/** Pembantu tes Tahap 3: penjualan loket, bus pengganti, penugasan kru, dan kotak keluar pesan. */
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db/klien";
import { bus, denahKursi, kursi, penugasanKru, pesanTiruan } from "@/db/skema";
import type { Aktor } from "@/server/izin";
import { jualDiLoket, type PenjualanLoket } from "@/server/layanan/loket";
import type { DataDasar } from "./bantuan";
import { HARGA, kontakUji, titikDi } from "./bantuan-penjualan";

export type OpsiLoket = {
  nama?: string[];
  pembeli?: { nama: string; telepon: string; email?: string | null };
  total?: number;
  uang?: number;
  kunciIdempoten?: string;
  sekarang?: Date;
};

export async function masukanLoket(perjalananId: number, naik: number, turun: number, daftarKursi: string[], opsi: OpsiLoket = {}) {
  const total = opsi.total ?? (HARGA[`${naik}-${turun}`] ?? 0) * daftarKursi.length;
  return {
    perjalananId,
    urutanNaik: naik,
    urutanTurun: turun,
    titikNaikId: await titikDi(perjalananId, naik),
    titikTurunId: await titikDi(perjalananId, turun),
    penumpang: daftarKursi.map((k, i) => ({ kursi: k, nama: opsi.nama?.[i] ?? "Penumpang Loket" })),
    pembeli: opsi.pembeli ?? { nama: "Pembeli Loket", telepon: kontakUji().telepon, email: null },
    totalDilihat: total,
    uangDiterima: opsi.uang ?? total,
    kunciIdempoten: opsi.kunciIdempoten ?? randomUUID(),
  };
}

/** Menjual tunai lewat layanan yang sama dengan layar loket. */
export async function jualLoket(petugas: Aktor | null, perjalananId: number, naik: number, turun: number, daftarKursi: string[], opsi: OpsiLoket = {}): Promise<PenjualanLoket> {
  return jualDiLoket(petugas, await masukanLoket(perjalananId, naik, turun, daftarKursi, opsi), { sekarang: opsi.sekarang });
}

let urutBus = 0;

/**
 * Bus lain dengan denah 2-2 sebanyak `baris` baris (bawaan 5 baris = 20 kursi, 1A sampai 5D),
 * sekelas dengan bus dasar kecuali `kelasId` diisi.
 */
export async function buatBusLain(dasar: DataDasar, opsi: { baris?: number; kelasId?: number; aktif?: boolean } = {}): Promise<{ busId: number; nomorPolisi: string; jumlahKursi: number }> {
  urutBus += 1;
  const baris = opsi.baris ?? 5;
  const [d] = await db
    .insert(denahKursi)
    .values({ nama: `Denah uji ${baris} baris ${urutBus}-${Date.now()}`, jumlahBaris: baris, jumlahKolom: 5 })
    .returning();
  const daftar = [];
  for (let b = 0; b < baris; b++) {
    for (const [huruf, kolom] of [["A", 0], ["B", 1], ["C", 3], ["D", 4]] as const) daftar.push({ denahId: d!.id, nomor: `${b + 1}${huruf}`, baris: b, kolom });
  }
  await db.insert(kursi).values(daftar);
  const nomorPolisi = `BK ${8000 + urutBus} U${String.fromCharCode(65 + (Math.floor(Date.now() / 7) % 26))}`;
  const [b] = await db
    .insert(bus)
    .values({ nomorPolisi, kelasId: opsi.kelasId ?? dasar.kelasId, denahId: d!.id, aktif: opsi.aktif ?? true })
    .returning();
  return { busId: b!.id, nomorPolisi: b!.nomorPolisi, jumlahKursi: daftar.length };
}

/** Menugaskan kru langsung di tabel, melewati layanan admin. */
export async function tugaskan(kru: Aktor, perjalananId: number): Promise<void> {
  await db.insert(penugasanKru).values({ perjalananId, penggunaId: kru.id });
}

/** Pesan yang "terkirim" lewat adapter tiruan ke satu tujuan (email atau nomor telepon), terlama di atas. */
export async function pesanUntuk(tujuan: string) {
  return db.select().from(pesanTiruan).where(eq(pesanTiruan.tujuan, tujuan)).orderBy(asc(pesanTiruan.id));
}

/** Nama batasan basis data yang menolak sebuah aksi; gagal bila aksinya justru berhasil. */
export async function batasanDari(aksi: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await aksi();
  } catch (e) {
    const galat = e as { cause?: { constraint_name?: string }; constraint_name?: string };
    return galat.cause?.constraint_name ?? galat.constraint_name;
  }
  throw new Error("Aksi seharusnya ditolak basis data, tetapi berhasil.");
}
