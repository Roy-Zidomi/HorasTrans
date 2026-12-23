import { sql } from "drizzle-orm";
import { db } from "@/db/klien";
import {
  aturanLayanan,
  bus,
  denahKursi,
  jadwal,
  jadwalBus,
  kelas,
  kota,
  kursi,
  pengguna,
  perjalanan,
  perjalananKota,
  rute,
  ruteKota,
  titikNaik,
  type Peran,
} from "@/db/skema";
import type { Aktor } from "@/server/izin";
import { tambahMenit, wibKeUtc } from "@/lib/waktu";

/** Mengosongkan semua tabel dan mengembalikan baris aturan layanan bawaan. */
export async function kosongkan(): Promise<void> {
  await db.execute(sql`
    TRUNCATE TABLE
      tiket, perjalanan_kota, perjalanan, jadwal_bus, jadwal, tarif, masa_jual_khusus,
      bus, kursi, denah_kursi, kelas, rute_kota, rute, titik_naik,
      kode_pemulihan, tantangan_masuk, batas_laju, log_audit, aturan_layanan, pengguna, kota
    RESTART IDENTITY CASCADE
  `);
  await db.insert(aturanLayanan).values({ id: 1 });
}

let urut = 0;

/** Membuat akun dan mengembalikannya sebagai aktor. */
export async function buatAktor(peran: Peran, opsi: { nama?: string; aktif?: boolean } = {}): Promise<Aktor> {
  urut += 1;
  const [baris] = await db
    .insert(pengguna)
    .values({
      nama: opsi.nama ?? `Tes ${peran} ${urut}`,
      email: `${peran}.${urut}@tes.lokal`,
      peran,
      aktif: opsi.aktif ?? true,
    })
    .returning();
  if (!baris) throw new Error("Gagal membuat akun tes.");
  return { id: baris.id, nama: baris.nama, email: baris.email, peran: baris.peran, kotaTugasId: baris.kotaTugasId, ip: "127.0.0.1" };
}

export const NAMA_KOTA = ["Kualanamu", "Medan", "Sidikalang", "Dolok Sanggul"] as const;

export type DataDasar = {
  kotaId: Record<(typeof NAMA_KOTA)[number], number>;
  ruteId: number;
  kelasId: number;
  denahId: number;
  busId: number;
  nomorPolisi: string;
};

/**
 * Data master kecil yang meniru seed: empat kota berurutan, satu rute
 * Kualanamu ke Dolok Sanggul, satu kelas, satu denah 28 kursi 2-2, satu bus.
 */
export async function buatDataDasar(): Promise<DataDasar> {
  const barisKota = await db
    .insert(kota)
    .values(NAMA_KOTA.map((nama) => ({ nama })))
    .returning();
  const kotaId = Object.fromEntries(barisKota.map((k) => [k.nama, k.id])) as DataDasar["kotaId"];
  await db.insert(titikNaik).values(barisKota.map((k) => ({ kotaId: k.id, nama: `Loket ${k.nama}`, alamat: `Jl. Contoh ${k.nama}` })));

  const [r] = await db.insert(rute).values({ nama: "Kualanamu - Dolok Sanggul" }).returning();
  const tempuh = [0, 60, 300, 120];
  const singgah = [0, 30, 15, 0];
  await db.insert(ruteKota).values(
    NAMA_KOTA.map((nama, i) => ({ ruteId: r!.id, urutan: i, kotaId: kotaId[nama], menitTempuh: tempuh[i]!, menitSinggah: singgah[i]! })),
  );

  const [k] = await db.insert(kelas).values({ nama: "Reguler" }).returning();
  const [d] = await db.insert(denahKursi).values({ nama: "28 kursi 2-2", jumlahBaris: 7, jumlahKolom: 5 }).returning();
  const daftarKursi = [];
  for (let baris = 0; baris < 7; baris++) {
    for (const [huruf, kolom] of [["A", 0], ["B", 1], ["C", 3], ["D", 4]] as const) {
      daftarKursi.push({ denahId: d!.id, nomor: `${baris + 1}${huruf}`, baris, kolom });
    }
  }
  await db.insert(kursi).values(daftarKursi);
  const [b] = await db.insert(bus).values({ nomorPolisi: "BK 7001 HT", kelasId: k!.id, denahId: d!.id }).returning();

  return { kotaId, ruteId: r!.id, kelasId: k!.id, denahId: d!.id, busId: b!.id, nomorPolisi: b!.nomorPolisi };
}

/** Membuat jadwal dan satu perjalanan bertanggal lengkap dengan jam di tiap kota. */
export async function buatPerjalanan(
  dasar: DataDasar,
  opsi: { tanggal: string; jam?: string; busId?: number; namaJadwal?: string },
): Promise<{ perjalananId: number; jadwalId: number }> {
  const jam = opsi.jam ?? "07:00";
  const busId = opsi.busId ?? dasar.busId;
  const [j] = await db
    .insert(jadwal)
    .values({
      ruteId: dasar.ruteId,
      nama: opsi.namaJadwal ?? `Tes ${opsi.tanggal} ${jam}`,
      jamBerangkat: jam,
      hariOperasi: [1, 2, 3, 4, 5, 6, 7],
      berlakuDari: opsi.tanggal,
      berlakuSampai: opsi.tanggal,
    })
    .returning();
  await db.insert(jadwalBus).values({ jadwalId: j!.id, urutan: 0, busId });

  const berangkat = wibKeUtc(opsi.tanggal, jam);
  // Kualanamu 0' -> Medan tiba 60', berangkat 90' -> Sidikalang tiba 390', berangkat 405' -> Dolok Sanggul tiba 525'.
  const tiba = [null, 60, 390, 525];
  const pergi = [0, 90, 405, null];
  const [p] = await db
    .insert(perjalanan)
    .values({ jadwalId: j!.id, ruteId: dasar.ruteId, busId, tanggal: opsi.tanggal, berangkatPada: berangkat, tibaPada: tambahMenit(berangkat, 525) })
    .returning();
  await db.insert(perjalananKota).values(
    NAMA_KOTA.map((nama, i) => ({
      perjalananId: p!.id,
      urutan: i,
      kotaId: dasar.kotaId[nama],
      tibaPada: tiba[i] == null ? null : tambahMenit(berangkat, tiba[i]!),
      berangkatPada: pergi[i] == null ? null : tambahMenit(berangkat, pergi[i]!),
    })),
  );
  return { perjalananId: p!.id, jadwalId: j!.id };
}

/** Urutan kota pada rute dasar, supaya tes terbaca seperti kalimat PRD. */
export const URUTAN = { Kualanamu: 0, Medan: 1, Sidikalang: 2, "Dolok Sanggul": 3 } as const;

// ---------------------------------------------------------------------------
// Pembantu tambahan untuk tes layanan
// ---------------------------------------------------------------------------

import { hariIniWib, tambahHari } from "@/lib/waktu";
import { tarif, tiket, type StatusTiket } from "@/db/skema";

/** Tanggal WIB relatif terhadap hari ini: hari(0) = hari ini, hari(-3) = tiga hari lalu. */
export function hari(geser: number): string {
  return tambahHari(hariIniWib(), geser);
}

/** Tarif dua arah untuk keenam pasangan kota pada rute dasar, berlaku sejak sebulan lalu tanpa batas akhir. */
export async function buatTarifDasar(dasar: DataDasar, berlakuDari = hari(-30)): Promise<void> {
  const pasangan: [(typeof NAMA_KOTA)[number], (typeof NAMA_KOTA)[number], number][] = [
    ["Kualanamu", "Medan", 50_000],
    ["Sidikalang", "Dolok Sanggul", 60_000],
    ["Medan", "Sidikalang", 150_000],
    ["Kualanamu", "Sidikalang", 190_000],
    ["Medan", "Dolok Sanggul", 200_000],
    ["Kualanamu", "Dolok Sanggul", 240_000],
  ];
  await db.insert(tarif).values(
    pasangan.flatMap(([a, b, harga]) => [
      { kotaAsalId: dasar.kotaId[a], kotaTujuanId: dasar.kotaId[b], kelasId: dasar.kelasId, harga, berlakuDari },
      { kotaAsalId: dasar.kotaId[b], kotaTujuanId: dasar.kotaId[a], kelasId: dasar.kelasId, harga, berlakuDari },
    ]),
  );
}

/** Menaruh satu tiket langsung di tabel, melewati layanan aplikasi. */
export async function isiTiket(
  perjalananId: number,
  nomorKursi: string,
  naik: keyof typeof URUTAN,
  turun: keyof typeof URUTAN,
  status: StatusTiket = "terjual",
): Promise<string> {
  const [baris] = await db
    .insert(tiket)
    .values({ perjalananId, nomorKursi, urutanNaik: URUTAN[naik], urutanTurun: URUTAN[turun], status })
    .returning({ id: tiket.id });
  return baris!.id;
}

const TABEL_POTRET = [
  "kota", "titik_naik", "rute", "rute_kota", "kelas", "denah_kursi", "kursi", "bus", "jadwal", "jadwal_bus",
  "perjalanan", "perjalanan_kota", "tiket", "tarif", "aturan_layanan", "masa_jual_khusus", "pengguna", "kode_pemulihan", "log_audit",
] as const;

/** Sidik isi semua tabel. Dua potret yang sama berarti tidak ada satu baris pun yang berubah. */
export async function potret(): Promise<Record<string, string>> {
  const hasil: Record<string, string> = {};
  for (const tabel of TABEL_POTRET) {
    const baris = await db.execute<{ sidik: string }>(
      sql.raw(`SELECT count(*)::text || ':' || coalesce(md5(string_agg(t::text, '|' ORDER BY t::text)), '') AS sidik FROM "${tabel}" t`),
    );
    hasil[tabel] = baris[0]?.sidik ?? "";
  }
  return hasil;
}

/** Menangkap galat yang dilempar sebuah aksi; gagal bila aksinya justru berhasil. */
export async function galatDari(aksi: () => Promise<unknown>): Promise<unknown> {
  try {
    await aksi();
  } catch (e) {
    return e;
  }
  throw new Error("Aksi seharusnya ditolak, tetapi berhasil.");
}
