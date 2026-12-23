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
