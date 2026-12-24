/**
 * Data contoh (PRD "Rute awal", "Jadwal contoh", "Tarif contoh").
 * Jam, waktu tempuh, tarif, alamat, dan nomor polisi adalah contoh, bukan hasil survei.
 * Admin menggantinya sebelum tiket dijual.
 */
import { sql } from "drizzle-orm";
import { catatAudit, SISTEM } from "@/server/audit";
import { buatSandiSementara, hashSandi } from "@/server/auth/sandi";
import { sinkronkanJadwal } from "@/server/layanan/perjalanan";
import { hariIniWib } from "@/lib/waktu";
import type { Db } from "./klien";
import { bus, denahKursi, jadwal, jadwalBus, kelas, kota, kursi, masaJualKhusus, pengguna, rute, ruteKota, tarif, titikNaik, type Peran } from "./skema";

const KOTA = [
  { nama: "Kualanamu", titik: "Loket Bandara Kualanamu", alamat: "Area kedatangan Bandara Internasional Kualanamu, Deli Serdang (contoh)", lintang: "3.642200", bujur: "98.885300" },
  { nama: "Medan", titik: "Loket Medan", alamat: "Jl. Sisingamangaraja, Medan (contoh)", lintang: "3.547700", bujur: "98.693500" },
  { nama: "Sidikalang", titik: "Loket Sidikalang", alamat: "Jl. Sisingamangaraja, Sidikalang, Dairi (contoh)", lintang: "2.743600", bujur: "98.312200" },
  { nama: "Dolok Sanggul", titik: "Loket Dolok Sanggul", alamat: "Jl. Merdeka, Dolok Sanggul, Humbang Hasundutan (contoh)", lintang: "2.252000", bujur: "98.748000" },
] as const;

type NamaKota = (typeof KOTA)[number]["nama"];

/** Menit tempuh antar kota bertetangga dan lama singgah (PRD). */
const TEMPUH: Record<string, number> = { "Kualanamu|Medan": 60, "Medan|Sidikalang": 300, "Sidikalang|Dolok Sanggul": 120 };
const SINGGAH: Partial<Record<NamaKota, number>> = { Medan: 30, Sidikalang: 15 };

/** Tarif per kursi, sama untuk dua arah (PRD "Tarif contoh"). */
const TARIF: [NamaKota, NamaKota, number][] = [
  ["Kualanamu", "Medan", 50_000],
  ["Sidikalang", "Dolok Sanggul", 60_000],
  ["Medan", "Sidikalang", 150_000],
  ["Kualanamu", "Sidikalang", 190_000],
  ["Medan", "Dolok Sanggul", 200_000],
  ["Kualanamu", "Dolok Sanggul", 240_000],
];

const NOMOR_POLISI = ["BK 7001 HT", "BK 7002 HT", "BK 7003 HT", "BK 7004 HT", "BK 7005 HT", "BK 7006 HT"];

/**
 * Enam bus dibagi tiga pasang. Tiap pasang melayani satu jam berangkat di kedua arah dan
 * bergantian tiap hari: bus yang hari ini berangkat dari Kualanamu, besok berangkat dari
 * Dolok Sanggul. Dengan begitu bus selalu berada di kota awal perjalanannya dan tidak ada
 * jadwal yang bertabrakan.
 */
const JADWAL: { nama: string; dari: "Kualanamu" | "Dolok Sanggul"; jam: string; bus: [number, number] }[] = [
  { nama: "Pagi dari Kualanamu", dari: "Kualanamu", jam: "07:00", bus: [0, 1] },
  { nama: "Pagi dari Dolok Sanggul", dari: "Dolok Sanggul", jam: "07:00", bus: [1, 0] },
  { nama: "Siang dari Kualanamu", dari: "Kualanamu", jam: "12:00", bus: [2, 3] },
  { nama: "Siang dari Dolok Sanggul", dari: "Dolok Sanggul", jam: "12:00", bus: [3, 2] },
  { nama: "Malam dari Kualanamu", dari: "Kualanamu", jam: "20:30", bus: [4, 5] },
  { nama: "Malam dari Dolok Sanggul", dari: "Dolok Sanggul", jam: "20:00", bus: [5, 4] },
];

export const AKUN_CONTOH: { peran: Peran; nama: string; email: string }[] = [
  { peran: "admin", nama: "Admin Contoh", email: "admin@horastrans.test" },
  { peran: "loket", nama: "Petugas Loket Contoh", email: "loket@horastrans.test" },
  { peran: "kru", nama: "Kru Bus Contoh", email: "kru@horastrans.test" },
  { peran: "keuangan", nama: "Keuangan Contoh", email: "keuangan@horastrans.test" },
  { peran: "penumpang", nama: "Penumpang Contoh", email: "penumpang@horastrans.test" },
];

export type HasilSeed = { akun: { peran: Peran; nama: string; email: string; sandi: string }[]; perjalanan: number };

export async function sudahBerisi(db: Db): Promise<boolean> {
  const hasil = await db.execute<{ n: number }>(sql`SELECT (SELECT count(*) FROM kota)::int + (SELECT count(*) FROM pengguna)::int AS n`);
  return (hasil[0]?.n ?? 0) > 0;
}

/** Mengosongkan semua tabel aplikasi. Dipakai `npm run db:seed -- --ulang` dan penyiapan tes. */
export async function kosongkanSemua(db: Db): Promise<void> {
  await db.execute(sql`
    TRUNCATE TABLE
      pindai, penugasan_kru, setoran_kas, rekonsiliasi_harian,
      pengiriman, refund, notifikasi_pembayaran, pembayaran, peristiwa_pesanan, tiket, pesanan,
      gateway_tiruan, pesan_tiruan,
      perjalanan_kota, perjalanan, jadwal_bus, jadwal, tarif, masa_jual_khusus,
      bus, kursi, denah_kursi, kelas, rute_kota, rute, titik_naik,
      akun_oauth, kode_pemulihan, tantangan_masuk, batas_laju, log_audit, aturan_layanan, pengguna, kota
    RESTART IDENTITY CASCADE
  `);
  await db.execute(sql`INSERT INTO aturan_layanan (id) VALUES (1)`);
}

/**
 * Mengisi data contoh. `sandi` hanya diisi oleh tes; tanpa itu kata sandi dibuat acak
 * dan dikembalikan supaya bisa ditampilkan di terminal.
 */
export async function isiDataContoh(db: Db, opsi: { sandi?: Partial<Record<Peran, string>>; denganJadwal?: boolean } = {}): Promise<HasilSeed> {
  const hariIni = hariIniWib();
  const akun: HasilSeed["akun"] = [];
  let jumlahPerjalanan = 0;

  await db.transaction(async (tx) => {
    // Kota dan titik naik
    const barisKota = await tx.insert(kota).values(KOTA.map((k) => ({ nama: k.nama }))).returning();
    const idKota = Object.fromEntries(barisKota.map((k) => [k.nama, k.id])) as Record<NamaKota, number>;
    await tx.insert(titikNaik).values(KOTA.map((k) => ({ kotaId: idKota[k.nama], nama: k.titik, alamat: k.alamat, lintang: k.lintang, bujur: k.bujur })));

    // Dua rute, satu per arah
    const urutanMaju = KOTA.map((k) => k.nama);
    const idRute = {} as Record<"Kualanamu" | "Dolok Sanggul", number>;
    for (const urutan of [urutanMaju, [...urutanMaju].reverse()]) {
      const awal = urutan[0] as "Kualanamu" | "Dolok Sanggul";
      const [r] = await tx.insert(rute).values({ nama: `${urutan[0]} – ${urutan.at(-1)}` }).returning();
      idRute[awal] = r!.id;
      await tx.insert(ruteKota).values(
        urutan.map((nama, i) => {
          const sebelum = urutan[i - 1];
          const tempuh = i === 0 ? 0 : (TEMPUH[`${sebelum}|${nama}`] ?? TEMPUH[`${nama}|${sebelum}`] ?? 0);
          const singgah = i === 0 || i === urutan.length - 1 ? 0 : (SINGGAH[nama] ?? 0);
          return { ruteId: r!.id, urutan: i, kotaId: idKota[nama], menitTempuh: tempuh, menitSinggah: singgah };
        }),
      );
    }

    // Satu kelas, satu denah 28 kursi susunan 2-2 (7 baris, lorong di kolom tengah), enam bus
    const [kls] = await tx.insert(kelas).values({ nama: "Reguler" }).returning();
    const [denah] = await tx.insert(denahKursi).values({ nama: "28 kursi 2-2", jumlahBaris: 7, jumlahKolom: 5 }).returning();
    const daftarKursi = [];
    for (let baris = 0; baris < 7; baris++) {
      for (const [huruf, kolom] of [["A", 0], ["B", 1], ["C", 3], ["D", 4]] as const) {
        daftarKursi.push({ denahId: denah!.id, nomor: `${baris + 1}${huruf}`, baris, kolom });
      }
    }
    await tx.insert(kursi).values(daftarKursi);
    const barisBus = await tx.insert(bus).values(NOMOR_POLISI.map((nomorPolisi) => ({ nomorPolisi, kelasId: kls!.id, denahId: denah!.id }))).returning();

    // Tarif dua arah, berlaku mulai hari ini tanpa batas akhir
    await tx.insert(tarif).values(
      TARIF.flatMap(([a, b, harga]) => [
        { kotaAsalId: idKota[a], kotaTujuanId: idKota[b], kelasId: kls!.id, harga, berlakuDari: hariIni },
        { kotaAsalId: idKota[b], kotaTujuanId: idKota[a], kelasId: kls!.id, harga, berlakuDari: hariIni },
      ]),
    );

    // Masa jual: 30 hari (bawaan), khusus Kualanamu-Medan 1 hari di kedua arah
    await tx.insert(masaJualKhusus).values([
      { kotaAsalId: idKota.Kualanamu, kotaTujuanId: idKota.Medan, hari: 1 },
      { kotaAsalId: idKota.Medan, kotaTujuanId: idKota.Kualanamu, hari: 1 },
    ]);

    // Satu akun per peran
    for (const a of AKUN_CONTOH) {
      const sandi = opsi.sandi?.[a.peran] ?? buatSandiSementara(16);
      await tx.insert(pengguna).values({
        nama: a.nama,
        email: a.email,
        peran: a.peran,
        kataSandiHash: await hashSandi(sandi),
        kotaTugasId: a.peran === "loket" ? idKota.Medan : null,
      });
      akun.push({ ...a, sandi });
    }

    // Enam jadwal harian; perjalanan dibuat oleh pembangkit yang sama dengan panel admin
    if (opsi.denganJadwal !== false) {
      for (const j of JADWAL) {
        const [baru] = await tx
          .insert(jadwal)
          .values({ ruteId: idRute[j.dari], nama: j.nama, jamBerangkat: j.jam, hariOperasi: [1, 2, 3, 4, 5, 6, 7], berlakuDari: hariIni })
          .returning();
        await tx.insert(jadwalBus).values(j.bus.map((indeks, urutan) => ({ jadwalId: baru!.id, urutan, busId: barisBus[indeks]!.id })));
        jumlahPerjalanan += (await sinkronkanJadwal(tx, baru!.id)).dibuat;
      }
    }

    await catatAudit(tx, SISTEM, {
      aksi: "tambah",
      entitas: "aturan_layanan",
      ringkasan: `Seed mengisi data contoh: ${KOTA.length} kota, 2 rute, ${NOMOR_POLISI.length} bus, ${TARIF.length * 2} tarif, ${opsi.denganJadwal === false ? 0 : JADWAL.length} jadwal, ${jumlahPerjalanan} perjalanan.`,
    });
  });

  return { akun, perjalanan: jumlahPerjalanan };
}
