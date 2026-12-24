/**
 * Jadwal berulang (PRD "Panel admin", O-02).
 *
 * - Tambah: jam, hari operasi, masa berlaku, bus.
 * - Ubah: bila sudah ada tiket, penumpang diberi tahu dan boleh refund penuh.
 * - Hapus: bila sudah ada tiket, perjalanan harus dibatalkan lebih dulu.
 *
 * Pemberitahuan penumpang dan refund baru ada di tahap berikutnya. Sampai itu ada,
 * perjalanan yang sudah punya tiket aktif tidak pernah diubah oleh perubahan jadwal:
 * admin diberi tahu jumlahnya, dan perjalanan itu tetap berjalan dengan jam dan bus lama.
 */
import { and, asc, eq, ilike, inArray, sql } from "drizzle-orm";
import { db, type Tx } from "@/db/klien";
import { bus, jadwal, jadwalBus, perjalanan, rute, ruteKota, type Jadwal } from "@/db/skema";
import { bungkusDaftar, PER_HALAMAN, polaCari, type HasilDaftar } from "@/lib/daftar";
import { GalatAturan, GalatTidakDitemukan, GalatValidasi, type GalatKolom } from "@/lib/galat";
import { rentang, TANPA_AKHIR } from "@/lib/rentang";
import type { RencanaHapus } from "@/lib/rencana";
import { formatJamTeks, formatTanggal, hariIniWib, NAMA_HARI_PENDEK, potongJam, selisihHari } from "@/lib/waktu";
import { catatAudit } from "../audit";
import { wajibIzin } from "../izin";
import { idData, idPilihan, jam, tanggal, tanggalOpsional, teks, urai, z } from "../validasi";
import { saringAktif, type AktorMungkin } from "./bersama";
import { tiketAktifDiJadwal, tulisTiket } from "./dampak";
import {
  HARI_CAKRAWALA,
  HARI_MAKS_MASA_BERLAKU,
  hitungWaktuKota,
  rencanakanSinkron,
  sinkronkanJadwal,
  tanggalOperasi,
  tulisBentrok,
  type DataJadwal,
  type HasilSinkron,
} from "./perjalanan";
import { pasanganTanpaTarif, type PasanganTanpaTarif } from "./tarif";

export const BUS_MAKS_PER_JADWAL = 7;

const skemaJadwal = z
  .object({
    id: idData.optional(),
    nama: teks("Nama jadwal", 60),
    ruteId: idPilihan("rute"),
    jamBerangkat: jam("Jam berangkat"),
    hariOperasi: z
      .array(z.number().int().min(1).max(7), { error: "Pilih minimal satu hari operasi." })
      .min(1, "Pilih minimal satu hari operasi.")
      .transform((v) => [...new Set(v)].sort((a, b) => a - b)),
    berlakuDari: tanggal("Mulai berlaku"),
    berlakuSampai: tanggalOpsional("Berlaku sampai"),
    busIds: z
      .array(idPilihan("bus"), { error: "Pilih bus." })
      .min(1, "Pilih bus.")
      .max(BUS_MAKS_PER_JADWAL, `Maksimal ${BUS_MAKS_PER_JADWAL} bus bergilir.`),
  })
  .superRefine((v, ctx) => {
    if (v.berlakuSampai) {
      if (v.berlakuSampai < v.berlakuDari) {
        ctx.addIssue({ code: "custom", path: ["berlakuSampai"], message: "Tanggal akhir tidak boleh lebih awal dari tanggal mulai." });
      } else if (selisihHari(v.berlakuDari, v.berlakuSampai) > HARI_MAKS_MASA_BERLAKU) {
        ctx.addIssue({ code: "custom", path: ["berlakuSampai"], message: "Masa berlaku paling lama satu tahun. Kosongkan tanggal akhir untuk jadwal tanpa batas." });
      }
    }
    if (new Set(v.busIds).size !== v.busIds.length) {
      ctx.addIssue({ code: "custom", path: ["busIds"], message: "Bus yang sama dipilih dua kali." });
    }
  });

type MasukanJadwal = z.output<typeof skemaJadwal>;

function sebagaiData(m: MasukanJadwal, aktif: boolean): DataJadwal {
  return { ruteId: m.ruteId, jamBerangkat: m.jamBerangkat, hariOperasi: m.hariOperasi, berlakuDari: m.berlakuDari, berlakuSampai: m.berlakuSampai, aktif, busIds: m.busIds };
}

export function tulisHari(hari: number[]): string {
  if (hari.length === 7) return "Setiap hari";
  return hari.map((h) => NAMA_HARI_PENDEK[h - 1]).join(", ");
}

function tulisMasa(j: Pick<Jadwal, "berlakuDari" | "berlakuSampai">): string {
  return j.berlakuSampai ? `${formatTanggal(j.berlakuDari)} sampai ${formatTanggal(j.berlakuSampai)}` : `mulai ${formatTanggal(j.berlakuDari)}, tanpa batas akhir`;
}

/** Memeriksa rute, bus, dan tanggal terhadap data yang ada. `lama` diisi saat mengubah jadwal. */
async function periksaRujukan(tx: Tx, data: MasukanJadwal, lama: { j: Jadwal; busIds: number[] } | null): Promise<{ namaRute: string; nomorBus: string[]; kelasIds: number[] }> {
  const hariIni = hariIniWib();
  const galat: GalatKolom = {};

  const [r] = await tx.select().from(rute).where(eq(rute.id, data.ruteId));
  const jumlahKota = r ? await tx.$count(ruteKota, eq(ruteKota.ruteId, r.id)) : 0;
  if (!r) galat.ruteId = ["Rute tidak ditemukan."];
  else if (!r.aktif && lama?.j.ruteId !== r.id) galat.ruteId = [`Rute ${r.nama} sudah nonaktif.`];
  else if (jumlahKota < 2) galat.ruteId = [`Rute ${r.nama} belum punya minimal dua kota.`];

  if (lama && lama.j.ruteId !== data.ruteId) {
    const sudahAda = await tx.$count(perjalanan, eq(perjalanan.jadwalId, lama.j.id));
    if (sudahAda > 0) galat.ruteId = ["Rute tidak bisa diganti setelah perjalanan dibuat. Buat jadwal baru untuk rute lain."];
  }

  const barisBus = await tx.select().from(bus).where(inArray(bus.id, data.busIds));
  const petaBus = new Map(barisBus.map((b) => [b.id, b]));
  const busLama = new Set(lama?.busIds ?? []);
  for (const id of data.busIds) {
    const b = petaBus.get(id);
    if (!b) galat.busIds = ["Bus tidak ditemukan."];
    else if (!b.aktif && !busLama.has(id)) galat.busIds = [`Bus ${b.nomorPolisi} sudah nonaktif.`];
  }

  // Tanggal mulai hanya boleh mundur dari hari ini bila memang tidak diubah.
  if (data.berlakuDari < hariIni && lama?.j.berlakuDari !== data.berlakuDari) {
    galat.berlakuDari = ["Mulai berlaku tidak boleh sebelum hari ini."];
  }
  if (data.berlakuSampai && data.berlakuSampai < hariIni && lama?.j.berlakuSampai !== data.berlakuSampai) {
    galat.berlakuSampai = ["Tanggal akhir sudah lewat."];
  }
  if (Object.keys(galat).length > 0) throw new GalatValidasi(galat);

  return {
    namaRute: r!.nama,
    nomorBus: data.busIds.map((id) => petaBus.get(id)!.nomorPolisi),
    kelasIds: [...new Set(data.busIds.map((id) => petaBus.get(id)!.kelasId))],
  };
}

// ---------------------------------------------------------------------------
// Baca
// ---------------------------------------------------------------------------

export type BarisJadwal = Jadwal & { namaRute: string; bus: string[]; perjalananMendatang: number; tanpaTarif: number };

async function muatBus(dbx: Tx | typeof db, jadwalIds: number[]): Promise<Map<number, { id: number; nomorPolisi: string; kelasId: number }[]>> {
  const hasil = new Map<number, { id: number; nomorPolisi: string; kelasId: number }[]>();
  if (jadwalIds.length === 0) return hasil;
  const baris = await dbx
    .select({ jadwalId: jadwalBus.jadwalId, id: bus.id, nomorPolisi: bus.nomorPolisi, kelasId: bus.kelasId })
    .from(jadwalBus)
    .innerJoin(bus, eq(bus.id, jadwalBus.busId))
    .where(inArray(jadwalBus.jadwalId, jadwalIds))
    .orderBy(asc(jadwalBus.jadwalId), asc(jadwalBus.urutan));
  for (const { jadwalId, ...b } of baris) hasil.set(jadwalId, [...(hasil.get(jadwalId) ?? []), b]);
  return hasil;
}

/** Masa yang perlu tertutup tarif: dari hari ini (atau mulai berlaku) sampai akhir masa berlaku. */
function masaPerluTarif(j: Pick<Jadwal, "berlakuDari" | "berlakuSampai">) {
  const hariIni = hariIniWib();
  return rentang(j.berlakuDari > hariIni ? j.berlakuDari : hariIni, j.berlakuSampai);
}

export async function daftarJadwal(
  aktor: AktorMungkin,
  saring: { q?: string; status?: string; ruteId?: number | null; web?: string; halaman?: number } = {},
): Promise<HasilDaftar<BarisJadwal>> {
  wajibIzin(aktor, "master:lihat");
  const halaman = saring.halaman ?? 1;
  const aktif = saringAktif(saring.status);
  const syarat = and(
    saring.q ? ilike(jadwal.nama, polaCari(saring.q)) : undefined,
    aktif === undefined ? undefined : eq(jadwal.aktif, aktif),
    saring.ruteId ? eq(jadwal.ruteId, saring.ruteId) : undefined,
    saring.web === "ya" ? eq(jadwal.dijualDiWeb, true) : saring.web === "tidak" ? eq(jadwal.dijualDiWeb, false) : undefined,
  );
  const [baris, total] = await Promise.all([
    db
      .select({
        j: jadwal,
        namaRute: rute.nama,
        perjalananMendatang: sql<number>`(SELECT count(*)::int FROM perjalanan p WHERE p.jadwal_id = "jadwal"."id" AND p.status = 'terjadwal' AND p.berangkat_pada > now())`,
      })
      .from(jadwal)
      .innerJoin(rute, eq(rute.id, jadwal.ruteId))
      .where(syarat)
      .orderBy(asc(rute.nama), asc(jadwal.jamBerangkat), asc(jadwal.nama))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db.$count(jadwal, syarat),
  ]);
  const busPer = await muatBus(db, baris.map((b) => b.j.id));
  const hasil: BarisJadwal[] = [];
  for (const b of baris) {
    const daftarBus = busPer.get(b.j.id) ?? [];
    const masa = masaPerluTarif(b.j);
    const kurang =
      b.j.aktif && masa.dari <= masa.sampai
        ? await pasanganTanpaTarif(db, { ruteId: b.j.ruteId, kelasIds: [...new Set(daftarBus.map((x) => x.kelasId))], masa })
        : [];
    hasil.push({ ...b.j, namaRute: b.namaRute, bus: daftarBus.map((x) => x.nomorPolisi), perjalananMendatang: b.perjalananMendatang, tanpaTarif: kurang.length });
  }
  return bungkusDaftar(hasil, total, halaman);
}

export type RincianJadwal = {
  jadwal: Jadwal;
  busIds: number[];
  jumlahPerjalanan: number;
  perjalananMendatang: number;
  tiketAktif: number;
};

export async function ambilJadwal(aktor: AktorMungkin, id: number): Promise<RincianJadwal> {
  wajibIzin(aktor, "master:lihat");
  const [j] = await db.select().from(jadwal).where(eq(jadwal.id, id));
  if (!j) throw new GalatTidakDitemukan("Jadwal");
  const [busPer, jumlah, mendatang, tiket] = await Promise.all([
    muatBus(db, [id]),
    db.$count(perjalanan, eq(perjalanan.jadwalId, id)),
    db.$count(perjalanan, and(eq(perjalanan.jadwalId, id), eq(perjalanan.status, "terjadwal"), sql`${perjalanan.berangkatPada} > now()`)),
    tiketAktifDiJadwal(db, id),
  ]);
  return { jadwal: j, busIds: (busPer.get(id) ?? []).map((b) => b.id), jumlahPerjalanan: jumlah, perjalananMendatang: mendatang, tiketAktif: tiket };
}

export async function pilihanJadwal(aktor: AktorMungkin): Promise<{ id: number; nama: string; namaRute: string; aktif: boolean }[]> {
  wajibIzin(aktor, "master:lihat");
  return db
    .select({ id: jadwal.id, nama: jadwal.nama, namaRute: rute.nama, aktif: jadwal.aktif })
    .from(jadwal)
    .innerJoin(rute, eq(rute.id, jadwal.ruteId))
    .orderBy(asc(rute.nama), asc(jadwal.jamBerangkat));
}

// ---------------------------------------------------------------------------
// Pratinjau: apa yang terjadi bila form ini disimpan
// ---------------------------------------------------------------------------

export type PratinjauJadwal = {
  /** Perjalanan yang akan ada setelah disimpan (dibuat + diubah + tidak berubah). */
  jumlahPerjalanan: number;
  dibuat: number;
  diubah: number;
  dihapus: number;
  dibiarkan: number;
  tiketDibiarkan: number;
  tanggalPertama: string | null;
  tanggalTerakhir: string | null;
  /** Jadwal tanpa batas akhir hanya disiapkan sampai cakrawala; sisanya dibuat worker tiap hari. */
  bergulir: boolean;
  hariCakrawala: number;
  /** Jam di tiap kota untuk keberangkatan pertama. */
  contoh: { nama: string; tiba: string | null; berangkat: string | null }[];
  bentrok: string | null;
  tanpaTarif: PasanganTanpaTarif[];
};

/** Menghitung akibat menyimpan jadwal tanpa menulis apa pun. Dipakai form jadwal saat diisi. */
export async function pratinjauJadwal(aktor: AktorMungkin, masukan: unknown): Promise<PratinjauJadwal> {
  wajibIzin(aktor, "master:ubah");
  const data = urai(skemaJadwal, masukan);
  return db.transaction(async (tx) => {
    const lamaJ = data.id === undefined ? null : (await tx.select().from(jadwal).where(eq(jadwal.id, data.id)))[0];
    if (data.id !== undefined && !lamaJ) throw new GalatTidakDitemukan("Jadwal");
    const lama = lamaJ ? { j: lamaJ, busIds: ((await muatBus(tx, [lamaJ.id])).get(lamaJ.id) ?? []).map((b) => b.id) } : null;
    const { kelasIds } = await periksaRujukan(tx, data, lama);

    const dj = sebagaiData(data, lamaJ?.aktif ?? true);
    const rencana = await rencanakanSinkron(tx, lamaJ?.id ?? null, dj);
    const tanggalSemua = tanggalOperasi(dj, hariIniWib());
    const semuaTarget = [...rencana.buat, ...rencana.ubah.map((u) => u.target)].sort((a, b) => a.tanggal.localeCompare(b.tanggal));
    const jumlahTetap = lamaJ
      ? await tx.$count(perjalanan, and(eq(perjalanan.jadwalId, lamaJ.id), eq(perjalanan.status, "terjadwal"), sql`${perjalanan.berangkatPada} > now()`))
      : 0;

    const perhentian = await tx.execute<{ kota_id: number; nama: string; menit_tempuh: number; menit_singgah: number }>(sql`
      SELECT rk.kota_id, k.nama, rk.menit_tempuh, rk.menit_singgah FROM rute_kota rk JOIN kota k ON k.id = rk.kota_id
      WHERE rk.rute_id = ${data.ruteId} ORDER BY rk.urutan
    `);
    const tanggalContoh = semuaTarget[0]?.tanggal ?? tanggalSemua[0] ?? data.berlakuDari;
    const waktu = hitungWaktuKota(perhentian.map((p) => ({ kotaId: p.kota_id, menitTempuh: p.menit_tempuh, menitSinggah: p.menit_singgah })), tanggalContoh, data.jamBerangkat);

    const masa = masaPerluTarif(data);
    return {
      jumlahPerjalanan: jumlahTetap - rencana.hapus.length - rencana.batalkan.length + rencana.buat.length,
      dibuat: rencana.buat.length,
      diubah: rencana.ubah.length,
      dihapus: rencana.hapus.length + rencana.batalkan.length,
      dibiarkan: rencana.dibiarkan.length,
      tiketDibiarkan: rencana.dibiarkan.reduce((n, d) => n + d.tiketAktif, 0),
      tanggalPertama: tanggalSemua[0] ?? null,
      tanggalTerakhir: tanggalSemua.at(-1) ?? null,
      bergulir: data.berlakuSampai === null,
      hariCakrawala: HARI_CAKRAWALA,
      contoh: waktu.kota.map((k, i) => ({
        nama: perhentian[i]!.nama,
        tiba: k.tiba ? k.tiba.toISOString() : null,
        berangkat: k.berangkat ? k.berangkat.toISOString() : null,
      })),
      bentrok: rencana.bentrok.length > 0 ? tulisBentrok(rencana.bentrok) : null,
      tanpaTarif: masa.dari <= masa.sampai ? await pasanganTanpaTarif(tx, { ruteId: data.ruteId, kelasIds, masa }) : [],
    };
  });
}

// ---------------------------------------------------------------------------
// Tulis
// ---------------------------------------------------------------------------

function ringkasJadwal(j: Pick<Jadwal, "nama" | "jamBerangkat" | "hariOperasi" | "berlakuDari" | "berlakuSampai">, namaRute: string, nomorBus: string[]) {
  return {
    nama: j.nama,
    rute: namaRute,
    jamBerangkat: potongJam(j.jamBerangkat),
    hariOperasi: tulisHari(j.hariOperasi),
    berlakuDari: j.berlakuDari,
    berlakuSampai: j.berlakuSampai,
    bus: nomorBus,
  };
}

export type HasilSimpanJadwal = { id: number; pesan: string; sinkron: HasilSinkron };

export async function simpanJadwal(aktor: AktorMungkin, masukan: unknown): Promise<HasilSimpanJadwal> {
  wajibIzin(aktor, "master:ubah");
  const data = urai(skemaJadwal, masukan);
  return db.transaction(async (tx) => {
    const lamaJ = data.id === undefined ? null : (await tx.select().from(jadwal).where(eq(jadwal.id, data.id)).for("update"))[0];
    if (data.id !== undefined && !lamaJ) throw new GalatTidakDitemukan("Jadwal");
    const busLama = lamaJ ? ((await muatBus(tx, [lamaJ.id])).get(lamaJ.id) ?? []) : [];
    const rujukan = await periksaRujukan(tx, data, lamaJ ? { j: lamaJ, busIds: busLama.map((b) => b.id) } : null);

    const nilai = {
      ruteId: data.ruteId,
      nama: data.nama,
      jamBerangkat: data.jamBerangkat,
      hariOperasi: data.hariOperasi,
      berlakuDari: data.berlakuDari,
      berlakuSampai: data.berlakuSampai,
    };
    const idJadwal = lamaJ ? lamaJ.id : (await tx.insert(jadwal).values(nilai).returning({ id: jadwal.id }))[0]!.id;
    if (lamaJ) {
      await tx.update(jadwal).set(nilai).where(eq(jadwal.id, lamaJ.id));
      await tx.delete(jadwalBus).where(eq(jadwalBus.jadwalId, lamaJ.id));
    }
    await tx.insert(jadwalBus).values(data.busIds.map((busId, urutan) => ({ jadwalId: idJadwal, urutan, busId })));

    const sinkron = await sinkronkanJadwal(tx, idJadwal);
    const sesudah = ringkasJadwal(data, rujukan.namaRute, rujukan.nomorBus);

    if (!lamaJ) {
      await catatAudit(tx, aktor, {
        aksi: "tambah",
        entitas: "jadwal",
        entitasId: idJadwal,
        ringkasan: `Menambah jadwal ${data.nama} (${rujukan.namaRute}, ${formatJamTeks(data.jamBerangkat)}, ${tulisHari(data.hariOperasi)}, ${tulisMasa(data)}). ${sinkron.dibuat} perjalanan dibuat.`,
        sesudah: { ...sesudah, perjalanan: sinkron },
      });
      return { id: idJadwal, pesan: `Jadwal ${data.nama} disimpan, ${sinkron.dibuat} perjalanan dibuat`, sinkron };
    }

    const [ruteLama] = await tx.select({ nama: rute.nama }).from(rute).where(eq(rute.id, lamaJ.ruteId));
    await catatAudit(tx, aktor, {
      aksi: "ubah",
      entitas: "jadwal",
      entitasId: idJadwal,
      ringkasan:
        `Mengubah jadwal ${data.nama}: ${sinkron.dibuat} perjalanan dibuat, ${sinkron.diubah} diubah, ${sinkron.dihapus + sinkron.dibatalkan} dihapus.` +
        (sinkron.dibiarkan > 0 ? ` ${sinkron.dibiarkan} perjalanan dengan ${tulisTiket(sinkron.tiketDibiarkan)} tidak diubah.` : ""),
      sebelum: ringkasJadwal(lamaJ, ruteLama?.nama ?? "", busLama.map((b) => b.nomorPolisi)),
      sesudah: { ...sesudah, perjalanan: sinkron },
    });
    const bagian = [`${sinkron.dibuat} perjalanan dibuat`, `${sinkron.diubah} diubah`, `${sinkron.dihapus + sinkron.dibatalkan} dihapus`];
    if (sinkron.dibiarkan > 0) bagian.push(`${sinkron.dibiarkan} perjalanan bertiket tidak diubah`);
    return { id: idJadwal, pesan: `Jadwal ${data.nama} disimpan: ${bagian.join(", ")}`, sinkron };
  });
}

type PemakaianJadwal = { tiketAktif: number; perjalananBertiket: number; riwayat: number; mendatang: number };

async function pemakaianJadwal(tx: Tx, id: number): Promise<PemakaianJadwal> {
  const hasil = await tx.execute<{ bertiket: number; riwayat: number; mendatang: number }>(sql`
    SELECT
      count(*) FILTER (WHERE p.berangkat_pada > now() AND p.status = 'terjadwal' AND EXISTS (
        SELECT 1 FROM tiket t WHERE t.perjalanan_id = p.id AND t.status IN ('terkunci', 'terjual')
      ))::int AS bertiket,
      count(*) FILTER (WHERE p.berangkat_pada <= now() OR p.status = 'dibatalkan' OR EXISTS (
        SELECT 1 FROM tiket t WHERE t.perjalanan_id = p.id
      ))::int AS riwayat,
      count(*) FILTER (WHERE p.berangkat_pada > now() AND p.status = 'terjadwal')::int AS mendatang
    FROM perjalanan p WHERE p.jadwal_id = ${id}
  `);
  const b = hasil[0];
  return { tiketAktif: await tiketAktifDiJadwal(tx, id), perjalananBertiket: b?.bertiket ?? 0, riwayat: b?.riwayat ?? 0, mendatang: b?.mendatang ?? 0 };
}

function rencanaJadwal(j: Jadwal, pakai: PemakaianJadwal): RencanaHapus {
  if (pakai.tiketAktif > 0) {
    // PRD: bila sudah ada tiket, perjalanan harus dibatalkan lebih dulu.
    return {
      cara: "tolak",
      judul: `Jadwal ${j.nama} masih punya tiket`,
      penjelasan: `Ada ${tulisTiket(pakai.tiketAktif)} di ${pakai.perjalananBertiket} perjalanan mendatang. Batalkan perjalanan itu lebih dulu supaya penumpang diberi tahu dan mendapat refund, baru hapus jadwalnya.`,
    };
  }
  if (pakai.riwayat === 0) {
    return {
      cara: "hapus",
      judul: `Hapus jadwal ${j.nama}?`,
      penjelasan: "Jadwal ini belum punya perjalanan yang berangkat atau bertiket, jadi bisa dihapus permanen.",
      dampak: pakai.mendatang > 0 ? `${pakai.mendatang} perjalanan mendatang tanpa tiket ikut dihapus.` : undefined,
    };
  }
  if (!j.aktif) {
    return { cara: "tolak", judul: `${j.nama} sudah nonaktif`, penjelasan: "Jadwal ini punya riwayat perjalanan, jadi tidak bisa dihapus permanen." };
  }
  return {
    cara: "nonaktifkan",
    judul: `Nonaktifkan jadwal ${j.nama}?`,
    penjelasan: "Jadwal ini sudah punya riwayat perjalanan, jadi tidak dihapus permanen. Setelah nonaktif, tidak ada perjalanan baru yang dibuat.",
    dampak: pakai.mendatang > 0 ? `${pakai.mendatang} perjalanan mendatang tanpa tiket ikut dihapus.` : undefined,
  };
}

export async function rencanaHapusJadwal(aktor: AktorMungkin, id: number): Promise<RencanaHapus> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [j] = await tx.select().from(jadwal).where(eq(jadwal.id, id));
    if (!j) throw new GalatTidakDitemukan("Jadwal");
    return rencanaJadwal(j, await pemakaianJadwal(tx, id));
  });
}

/** Menghapus jadwal; jadwal yang punya riwayat hanya dinonaktifkan; jadwal bertiket ditolak. */
export async function hapusJadwal(aktor: AktorMungkin, id: number): Promise<{ cara: "hapus" | "nonaktifkan"; pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [j] = await tx.select().from(jadwal).where(eq(jadwal.id, id)).for("update");
    if (!j) throw new GalatTidakDitemukan("Jadwal");
    const rencana = rencanaJadwal(j, await pemakaianJadwal(tx, id));
    if (rencana.cara === "tolak") throw new GalatAturan(rencana.penjelasan);

    // Menonaktifkan lebih dulu membuat pembangkit membersihkan perjalanan mendatang.
    await tx.update(jadwal).set({ aktif: false }).where(eq(jadwal.id, id));
    const sinkron = await sinkronkanJadwal(tx, id);

    if (rencana.cara === "hapus") {
      await tx.delete(jadwal).where(eq(jadwal.id, id));
      await catatAudit(tx, aktor, {
        aksi: "hapus",
        entitas: "jadwal",
        entitasId: id,
        ringkasan: `Menghapus jadwal ${j.nama} beserta ${sinkron.dihapus} perjalanan mendatang tanpa tiket.`,
        sebelum: { nama: j.nama, jamBerangkat: potongJam(j.jamBerangkat), berlakuDari: j.berlakuDari, berlakuSampai: j.berlakuSampai },
      });
      return { cara: "hapus" as const, pesan: `Jadwal ${j.nama} dihapus` };
    }
    await catatAudit(tx, aktor, {
      aksi: "nonaktifkan",
      entitas: "jadwal",
      entitasId: id,
      ringkasan: `Menonaktifkan jadwal ${j.nama}. ${sinkron.dihapus + sinkron.dibatalkan} perjalanan mendatang tanpa tiket dihapus.`,
      sebelum: { aktif: true },
      sesudah: { aktif: false, perjalanan: sinkron },
    });
    return { cara: "nonaktifkan" as const, pesan: `Jadwal ${j.nama} dinonaktifkan, tidak dihapus, karena punya riwayat perjalanan` };
  });
}

export async function aktifkanJadwal(aktor: AktorMungkin, id: number): Promise<{ pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [j] = await tx.select().from(jadwal).where(eq(jadwal.id, id)).for("update");
    if (!j) throw new GalatTidakDitemukan("Jadwal");
    if (j.aktif) return { pesan: `Jadwal ${j.nama} sudah aktif` };
    const [r] = await tx.select().from(rute).where(eq(rute.id, j.ruteId));
    if (!r?.aktif) throw new GalatAturan(`Rute ${r?.nama ?? ""} nonaktif. Aktifkan rutenya lebih dulu.`);
    const busNonaktif = await tx
      .select({ nomorPolisi: bus.nomorPolisi })
      .from(jadwalBus)
      .innerJoin(bus, eq(bus.id, jadwalBus.busId))
      .where(and(eq(jadwalBus.jadwalId, id), eq(bus.aktif, false)));
    if (busNonaktif.length > 0) {
      throw new GalatAturan(`Bus ${busNonaktif.map((b) => b.nomorPolisi).join(", ")} nonaktif. Aktifkan busnya atau ganti bus di jadwal ini lebih dulu.`);
    }
    await tx.update(jadwal).set({ aktif: true }).where(eq(jadwal.id, id));
    const sinkron = await sinkronkanJadwal(tx, id);
    await catatAudit(tx, aktor, {
      aksi: "aktifkan",
      entitas: "jadwal",
      entitasId: id,
      ringkasan: `Mengaktifkan lagi jadwal ${j.nama}. ${sinkron.dibuat} perjalanan dibuat.`,
      sebelum: { aktif: false },
      sesudah: { aktif: true, perjalanan: sinkron },
    });
    return { pesan: `Jadwal ${j.nama} aktif lagi, ${sinkron.dibuat} perjalanan dibuat` };
  });
}

export { TANPA_AKHIR };

/**
 * Admin memilih jadwal yang dijual di web (Tahap 4, percontohan). Jadwal yang tidak dijual di
 * web tidak muncul di pencarian web dan ditolak saat dipesan dari web; loket tetap menjualnya.
 * Pesanan yang sudah ada tidak disentuh: yang sudah terbit tetap berlaku, yang menunggu
 * pembayaran masih bisa dibayar sampai batas bayarnya.
 */
export async function aturJualWeb(aktor: AktorMungkin, id: number, dijual: boolean): Promise<{ pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [j] = await tx.select().from(jadwal).where(eq(jadwal.id, id)).for("update");
    if (!j) throw new GalatTidakDitemukan("Jadwal");
    if (j.dijualDiWeb === dijual) return { pesan: dijual ? `Jadwal ${j.nama} sudah dijual di web` : `Jadwal ${j.nama} sudah tidak dijual di web` };
    await tx.update(jadwal).set({ dijualDiWeb: dijual }).where(eq(jadwal.id, id));
    await catatAudit(tx, aktor, {
      aksi: "ubah",
      entitas: "jadwal",
      entitasId: id,
      ringkasan: dijual ? `Membuka penjualan web jadwal ${j.nama}.` : `Menghentikan penjualan web jadwal ${j.nama}. Loket tetap menjualnya.`,
      sebelum: { dijualDiWeb: j.dijualDiWeb },
      sesudah: { dijualDiWeb: dijual },
    });
    return { pesan: dijual ? `Jadwal ${j.nama} sekarang dijual di web` : `Jadwal ${j.nama} tidak lagi dijual di web; loket tetap menjualnya` };
  });
}
