/**
 * Tarif (PRD "Panel admin", O-02).
 *
 * - Tambah: per pasangan kota, kelas, dan tanggal.
 * - Ubah: hanya berlaku untuk pesanan baru (pesanan menyalin harga saat dibuat).
 * - Hapus: ditolak bila jadwal aktif jadi tidak bertarif.
 *
 * Bila beberapa baris mencakup tanggal yang sama, baris dengan berlaku_dari paling baru
 * yang dipakai: tarif khusus (misalnya masa Lebaran) menimpa tarif dasar.
 */
import { and, asc, desc, eq, gte, isNull, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, type DbAtauTx, type Tx } from "@/db/klien";
import { kelas, kota, tarif, type Tarif } from "@/db/skema";
import { bungkusDaftar, PER_HALAMAN, polaCari, type HasilDaftar } from "@/lib/daftar";
import { GalatAturan, GalatTidakDitemukan, GalatValidasi } from "@/lib/galat";
import { irisan, kurangi, rentang, sisaTakTertutup, TANPA_AKHIR, type Rentang } from "@/lib/rentang";
import type { RencanaHapus } from "@/lib/rencana";
import { formatRupiah } from "@/lib/uang";
import { formatTanggal, hariIniWib } from "@/lib/waktu";
import { catatAudit } from "../audit";
import { wajibIzin } from "../izin";
import { bilangan, idData, idPilihan, tanggal, tanggalOpsional, urai, z } from "../validasi";
import { tangkapKembar, type AktorMungkin } from "./bersama";

export const TARIF_MIN = 1_000;
export const TARIF_MAKS = 5_000_000;

const masaBerlaku = {
  harga: bilangan("Tarif", TARIF_MIN, TARIF_MAKS),
  berlakuDari: tanggal("Mulai berlaku"),
  berlakuSampai: tanggalOpsional("Berlaku sampai"),
};

function periksaMasa(v: { berlakuDari: string; berlakuSampai: string | null }, ctx: z.RefinementCtx) {
  if (v.berlakuSampai && v.berlakuSampai < v.berlakuDari) {
    ctx.addIssue({ code: "custom", path: ["berlakuSampai"], message: "Tanggal akhir tidak boleh lebih awal dari tanggal mulai." });
  }
}

const skemaTarifBaru = z
  .object({
    kotaAsalId: idPilihan("kota asal"),
    kotaTujuanId: idPilihan("kota tujuan"),
    kelasId: idPilihan("kelas"),
    ...masaBerlaku,
    /** Sekaligus membuat tarif arah sebaliknya dengan harga yang sama. */
    duaArah: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.kotaAsalId === v.kotaTujuanId) {
      ctx.addIssue({ code: "custom", path: ["kotaTujuanId"], message: "Kota tujuan harus berbeda dari kota asal." });
    }
    periksaMasa(v, ctx);
  });

const skemaTarifUbah = z.object({ id: idData, ...masaBerlaku }).superRefine(periksaMasa);

// ---------------------------------------------------------------------------
// Baca
// ---------------------------------------------------------------------------

const asal = alias(kota, "asal");
const tujuan = alias(kota, "tujuan");

export type BarisTarif = Tarif & { namaAsal: string; namaTujuan: string; namaKelas: string; masa: "berlaku" | "mendatang" | "lewat" };
export type SaringTarif = { q?: string; asalId?: number | null; tujuanId?: number | null; kelasId?: number | null; masa?: string; halaman?: number };

function masaTarif(t: Pick<Tarif, "berlakuDari" | "berlakuSampai">, hariIni: string): BarisTarif["masa"] {
  if (t.berlakuDari > hariIni) return "mendatang";
  if (t.berlakuSampai && t.berlakuSampai < hariIni) return "lewat";
  return "berlaku";
}

export async function daftarTarif(aktor: AktorMungkin, saring: SaringTarif = {}): Promise<HasilDaftar<BarisTarif>> {
  wajibIzin(aktor, "master:lihat");
  const halaman = saring.halaman ?? 1;
  const hariIni = hariIniWib();
  const syarat = and(
    // Pencarian teks mencocokkan nama kota asal atau tujuan.
    saring.q
      ? sql`EXISTS (SELECT 1 FROM kota k WHERE k.id IN ("tarif"."kota_asal_id", "tarif"."kota_tujuan_id") AND k.nama ILIKE ${polaCari(saring.q)})`
      : undefined,
    saring.asalId ? eq(tarif.kotaAsalId, saring.asalId) : undefined,
    saring.tujuanId ? eq(tarif.kotaTujuanId, saring.tujuanId) : undefined,
    saring.kelasId ? eq(tarif.kelasId, saring.kelasId) : undefined,
    saring.masa === "berlaku"
      ? and(lte(tarif.berlakuDari, hariIni), or(isNull(tarif.berlakuSampai), gte(tarif.berlakuSampai, hariIni)))
      : saring.masa === "mendatang"
        ? sql`${tarif.berlakuDari} > ${hariIni}`
        : saring.masa === "lewat"
          ? sql`${tarif.berlakuSampai} < ${hariIni}`
          : undefined,
  );
  const [baris, total] = await Promise.all([
    db
      .select({ t: tarif, namaAsal: asal.nama, namaTujuan: tujuan.nama, namaKelas: kelas.nama })
      .from(tarif)
      .innerJoin(asal, eq(asal.id, tarif.kotaAsalId))
      .innerJoin(tujuan, eq(tujuan.id, tarif.kotaTujuanId))
      .innerJoin(kelas, eq(kelas.id, tarif.kelasId))
      .where(syarat)
      .orderBy(asc(asal.nama), asc(tujuan.nama), asc(kelas.nama), desc(tarif.berlakuDari))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db.$count(tarif, syarat),
  ]);
  return bungkusDaftar(
    baris.map((b) => ({ ...b.t, namaAsal: b.namaAsal, namaTujuan: b.namaTujuan, namaKelas: b.namaKelas, masa: masaTarif(b.t, hariIni) })),
    total,
    halaman,
  );
}

export async function ambilTarif(aktor: AktorMungkin, id: number): Promise<BarisTarif> {
  wajibIzin(aktor, "master:lihat");
  const [b] = await db
    .select({ t: tarif, namaAsal: asal.nama, namaTujuan: tujuan.nama, namaKelas: kelas.nama })
    .from(tarif)
    .innerJoin(asal, eq(asal.id, tarif.kotaAsalId))
    .innerJoin(tujuan, eq(tujuan.id, tarif.kotaTujuanId))
    .innerJoin(kelas, eq(kelas.id, tarif.kelasId))
    .where(eq(tarif.id, id));
  if (!b) throw new GalatTidakDitemukan("Tarif");
  return { ...b.t, namaAsal: b.namaAsal, namaTujuan: b.namaTujuan, namaKelas: b.namaKelas, masa: masaTarif(b.t, hariIniWib()) };
}

/** Tarif yang berlaku pada sebuah tanggal: baris dengan berlaku_dari paling baru yang mencakupnya. */
export async function tarifBerlaku(
  dbx: DbAtauTx,
  p: { kotaAsalId: number; kotaTujuanId: number; kelasId: number; tanggal: string },
): Promise<Tarif | null> {
  const [baris] = await dbx
    .select()
    .from(tarif)
    .where(
      and(
        eq(tarif.kotaAsalId, p.kotaAsalId),
        eq(tarif.kotaTujuanId, p.kotaTujuanId),
        eq(tarif.kelasId, p.kelasId),
        lte(tarif.berlakuDari, p.tanggal),
        or(isNull(tarif.berlakuSampai), gte(tarif.berlakuSampai, p.tanggal)),
      ),
    )
    .orderBy(desc(tarif.berlakuDari))
    .limit(1);
  return baris ?? null;
}

// ---------------------------------------------------------------------------
// Jadwal yang kehilangan tarif
// ---------------------------------------------------------------------------

export type PasanganTanpaTarif = { kotaAsalId: number; kotaTujuanId: number; kelasId: number; namaAsal: string; namaTujuan: string; namaKelas: string; mulai: string };

/**
 * Pasangan kota (searah rute) dan kelas yang tidak tertutup tarif pada sebagian masa `masa`.
 * `kecuali` mengabaikan satu baris tarif dan `pengganti` menambahkan rentang bayangan,
 * untuk menguji akibat sebuah penghapusan atau pemendekan sebelum disimpan.
 */
export async function pasanganTanpaTarif(
  dbx: DbAtauTx,
  p: { ruteId: number; kelasIds: number[]; masa: Rentang; kecuali?: number; pengganti?: { kotaAsalId: number; kotaTujuanId: number; kelasId: number; masa: Rentang } },
): Promise<PasanganTanpaTarif[]> {
  if (p.kelasIds.length === 0) return [];
  const perhentian = await dbx.execute<{ kota_id: number; urutan: number; nama: string }>(sql`
    SELECT rk.kota_id, rk.urutan, k.nama FROM rute_kota rk JOIN kota k ON k.id = rk.kota_id
    WHERE rk.rute_id = ${p.ruteId} ORDER BY rk.urutan
  `);
  const idKota = perhentian.map((x) => x.kota_id);
  if (idKota.length < 2) return [];
  const [barisTarif, barisKelas] = await Promise.all([
    dbx
      .select()
      .from(tarif)
      .where(and(sql`${tarif.kotaAsalId} IN ${idKota}`, sql`${tarif.kotaTujuanId} IN ${idKota}`, sql`${tarif.kelasId} IN ${p.kelasIds}`)),
    dbx.select({ id: kelas.id, nama: kelas.nama }).from(kelas).where(sql`${kelas.id} IN ${p.kelasIds}`),
  ]);
  const namaKelas = new Map(barisKelas.map((k) => [k.id, k.nama]));
  const penutup = new Map<string, Rentang[]>();
  const kunci = (a: number, b: number, k: number) => `${a}:${b}:${k}`;
  for (const t of barisTarif) {
    if (t.id === p.kecuali) continue;
    const k = kunci(t.kotaAsalId, t.kotaTujuanId, t.kelasId);
    penutup.set(k, [...(penutup.get(k) ?? []), rentang(t.berlakuDari, t.berlakuSampai)]);
  }
  if (p.pengganti) {
    const k = kunci(p.pengganti.kotaAsalId, p.pengganti.kotaTujuanId, p.pengganti.kelasId);
    penutup.set(k, [...(penutup.get(k) ?? []), p.pengganti.masa]);
  }

  const kurang: PasanganTanpaTarif[] = [];
  for (const kelasId of p.kelasIds) {
    for (let i = 0; i < perhentian.length; i++) {
      for (let j = i + 1; j < perhentian.length; j++) {
        const a = perhentian[i]!;
        const b = perhentian[j]!;
        const sisa = sisaTakTertutup(p.masa, penutup.get(kunci(a.kota_id, b.kota_id, kelasId)) ?? []);
        if (sisa.length > 0) {
          kurang.push({
            kotaAsalId: a.kota_id,
            kotaTujuanId: b.kota_id,
            kelasId,
            namaAsal: a.nama,
            namaTujuan: b.nama,
            namaKelas: namaKelas.get(kelasId) ?? "",
            mulai: sisa[0]!.dari,
          });
        }
      }
    }
  }
  return kurang;
}

type JadwalTerdampak = { id: number; nama: string; mulai: string };

/**
 * Jadwal aktif yang akan punya hari tanpa tarif bila baris `t` dihapus (`baru` = null)
 * atau masa berlakunya diganti menjadi `baru`.
 */
async function jadwalJadiTanpaTarif(tx: Tx, t: Tarif, baru: Rentang | null): Promise<JadwalTerdampak[]> {
  const hariIni = hariIniWib();
  const dilepas = kurangi(rentang(t.berlakuDari, t.berlakuSampai), baru);
  if (dilepas.length === 0) return [];

  // Jadwal aktif yang rutenya melewati asal lalu tujuan, dan salah satu busnya berkelas ini.
  const calon = await tx.execute<{ id: number; nama: string; rute_id: number; berlaku_dari: string; berlaku_sampai: string | null }>(sql`
    SELECT j.id, j.nama, j.rute_id, j.berlaku_dari::text, j.berlaku_sampai::text
    FROM jadwal j
    JOIN rute_kota a ON a.rute_id = j.rute_id AND a.kota_id = ${t.kotaAsalId}
    JOIN rute_kota b ON b.rute_id = j.rute_id AND b.kota_id = ${t.kotaTujuanId} AND b.urutan > a.urutan
    WHERE j.aktif
      AND (j.berlaku_sampai IS NULL OR j.berlaku_sampai >= ${hariIni})
      AND EXISTS (
        SELECT 1 FROM jadwal_bus jb JOIN bus bs ON bs.id = jb.bus_id
        WHERE jb.jadwal_id = j.id AND bs.kelas_id = ${t.kelasId}
      )
    ORDER BY j.nama
  `);
  if (calon.length === 0) return [];

  const lain = await tx
    .select()
    .from(tarif)
    .where(and(eq(tarif.kotaAsalId, t.kotaAsalId), eq(tarif.kotaTujuanId, t.kotaTujuanId), eq(tarif.kelasId, t.kelasId), ne(tarif.id, t.id)));
  const penutup = lain.map((x) => rentang(x.berlakuDari, x.berlakuSampai));
  if (baru) penutup.push(baru);

  const terdampak: JadwalTerdampak[] = [];
  for (const j of calon) {
    const masaJadwal = rentang(j.berlaku_dari > hariIni ? j.berlaku_dari : hariIni, j.berlaku_sampai);
    for (const bagian of dilepas) {
      const kena = irisan(bagian, masaJadwal);
      if (!kena) continue;
      const sisa = sisaTakTertutup(kena, penutup);
      if (sisa.length > 0) {
        terdampak.push({ id: j.id, nama: j.nama, mulai: sisa[0]!.dari });
        break;
      }
    }
  }
  return terdampak;
}

function tulisTerdampak(daftar: JadwalTerdampak[]): string {
  const nama = daftar.slice(0, 3).map((j) => `${j.nama} (mulai ${formatTanggal(j.mulai)})`);
  const lebih = daftar.length > 3 ? `, dan ${daftar.length - 3} jadwal lain` : "";
  return `${nama.join(", ")}${lebih}`;
}

// ---------------------------------------------------------------------------
// Tulis
// ---------------------------------------------------------------------------

function tulisMasa(t: Pick<Tarif, "berlakuDari" | "berlakuSampai">): string {
  return t.berlakuSampai ? `${formatTanggal(t.berlakuDari)} sampai ${formatTanggal(t.berlakuSampai)}` : `mulai ${formatTanggal(t.berlakuDari)}`;
}

function ringkasTarif(t: Tarif) {
  return { harga: t.harga, berlakuDari: t.berlakuDari, berlakuSampai: t.berlakuSampai };
}

export async function buatTarif(aktor: AktorMungkin, masukan: unknown): Promise<{ id: number; jumlah: number }> {
  wajibIzin(aktor, "master:ubah");
  const data = urai(skemaTarifBaru, masukan);
  try {
    return await db.transaction(async (tx) => {
      const [kotaAsal, kotaTujuan, kls] = await Promise.all([
        tx.select().from(kota).where(eq(kota.id, data.kotaAsalId)),
        tx.select().from(kota).where(eq(kota.id, data.kotaTujuanId)),
        tx.select().from(kelas).where(eq(kelas.id, data.kelasId)),
      ]);
      const galat: Record<string, string[]> = {};
      if (!kotaAsal[0]?.aktif) galat.kotaAsalId = ["Kota asal tidak ada atau sudah nonaktif."];
      if (!kotaTujuan[0]?.aktif) galat.kotaTujuanId = ["Kota tujuan tidak ada atau sudah nonaktif."];
      if (!kls[0]?.aktif) galat.kelasId = ["Kelas tidak ada atau sudah nonaktif."];
      if (Object.keys(galat).length > 0) throw new GalatValidasi(galat);

      const arah = [{ asalId: data.kotaAsalId, tujuanId: data.kotaTujuanId, namaAsal: kotaAsal[0]!.nama, namaTujuan: kotaTujuan[0]!.nama }];
      if (data.duaArah) arah.push({ asalId: data.kotaTujuanId, tujuanId: data.kotaAsalId, namaAsal: kotaTujuan[0]!.nama, namaTujuan: kotaAsal[0]!.nama });

      let pertama = 0;
      for (const a of arah) {
        const [baru] = await tx
          .insert(tarif)
          .values({
            kotaAsalId: a.asalId,
            kotaTujuanId: a.tujuanId,
            kelasId: data.kelasId,
            harga: data.harga,
            berlakuDari: data.berlakuDari,
            berlakuSampai: data.berlakuSampai,
          })
          .returning();
        pertama ||= baru!.id;
        await catatAudit(tx, aktor, {
          aksi: "tambah",
          entitas: "tarif",
          entitasId: baru!.id,
          ringkasan: `Menambah tarif ${a.namaAsal} ke ${a.namaTujuan} (${kls[0]!.nama}) ${formatRupiah(baru!.harga)}, ${tulisMasa(baru!)}.`,
          sesudah: { asal: a.namaAsal, tujuan: a.namaTujuan, kelas: kls[0]!.nama, ...ringkasTarif(baru!) },
        });
      }
      return { id: pertama, jumlah: arah.length };
    });
  } catch (e) {
    tangkapKembar(
      e,
      "tarif_pasangan_mulai_unik",
      "berlakuDari",
      "Sudah ada tarif untuk pasangan kota dan kelas ini dengan tanggal mulai yang sama. Ubah tarif itu, atau pilih tanggal mulai lain.",
    );
  }
}

export async function ubahTarif(aktor: AktorMungkin, masukan: unknown): Promise<{ id: number }> {
  wajibIzin(aktor, "master:ubah");
  const data = urai(skemaTarifUbah, masukan);
  try {
    return await db.transaction(async (tx) => {
      const [lama] = await tx.select().from(tarif).where(eq(tarif.id, data.id)).for("update");
      if (!lama) throw new GalatTidakDitemukan("Tarif");

      const terdampak = await jadwalJadiTanpaTarif(tx, lama, rentang(data.berlakuDari, data.berlakuSampai));
      if (terdampak.length > 0) {
        throw new GalatAturan("Masa berlaku baru membuat jadwal aktif tidak bertarif.", {
          berlakuSampai: [`Jadwal aktif akan tanpa tarif: ${tulisTerdampak(terdampak)}. Tambah tarif pengganti lebih dulu.`],
        });
      }
      const [baru] = await tx
        .update(tarif)
        .set({ harga: data.harga, berlakuDari: data.berlakuDari, berlakuSampai: data.berlakuSampai })
        .where(eq(tarif.id, lama.id))
        .returning();
      const b = await ambilNama(tx, lama);
      await catatAudit(tx, aktor, {
        aksi: "ubah",
        entitas: "tarif",
        entitasId: lama.id,
        ringkasan:
          lama.harga !== baru!.harga
            ? `Mengubah tarif ${b} dari ${formatRupiah(lama.harga)} menjadi ${formatRupiah(baru!.harga)}. Pesanan lama tidak berubah.`
            : `Mengubah masa berlaku tarif ${b} menjadi ${tulisMasa(baru!)}.`,
        sebelum: ringkasTarif(lama),
        sesudah: ringkasTarif(baru!),
      });
      return { id: lama.id };
    });
  } catch (e) {
    tangkapKembar(e, "tarif_pasangan_mulai_unik", "berlakuDari", "Sudah ada tarif lain untuk pasangan ini dengan tanggal mulai yang sama.");
  }
}

async function ambilNama(tx: DbAtauTx, t: Tarif): Promise<string> {
  const [b] = await tx
    .select({ a: asal.nama, b: tujuan.nama, k: kelas.nama })
    .from(tarif)
    .innerJoin(asal, eq(asal.id, tarif.kotaAsalId))
    .innerJoin(tujuan, eq(tujuan.id, tarif.kotaTujuanId))
    .innerJoin(kelas, eq(kelas.id, tarif.kelasId))
    .where(eq(tarif.id, t.id));
  return b ? `${b.a} ke ${b.b} (${b.k})` : "";
}

async function rencanaTarif(tx: Tx, t: Tarif): Promise<RencanaHapus> {
  const nama = await ambilNama(tx, t);
  const terdampak = await jadwalJadiTanpaTarif(tx, t, null);
  if (terdampak.length > 0) {
    return {
      cara: "tolak",
      judul: "Tarif ini belum bisa dihapus",
      penjelasan: `Tanpa tarif ${nama} ${formatRupiah(t.harga)}, jadwal aktif berikut tidak bertarif: ${tulisTerdampak(terdampak)}. Tambah tarif pengganti lebih dulu, lalu hapus tarif ini.`,
    };
  }
  return {
    cara: "hapus",
    judul: `Hapus tarif ${nama}?`,
    penjelasan: `Tarif ${formatRupiah(t.harga)}, ${tulisMasa(t)}, akan dihapus permanen. Pesanan yang sudah dibuat tetap memakai harga saat dipesan.`,
  };
}

export async function rencanaHapusTarif(aktor: AktorMungkin, id: number): Promise<RencanaHapus> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [t] = await tx.select().from(tarif).where(eq(tarif.id, id));
    if (!t) throw new GalatTidakDitemukan("Tarif");
    return rencanaTarif(tx, t);
  });
}

export async function hapusTarif(aktor: AktorMungkin, id: number): Promise<{ pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [t] = await tx.select().from(tarif).where(eq(tarif.id, id)).for("update");
    if (!t) throw new GalatTidakDitemukan("Tarif");
    const rencana = await rencanaTarif(tx, t);
    if (rencana.cara === "tolak") throw new GalatAturan(rencana.penjelasan);
    const nama = await ambilNama(tx, t);
    await tx.delete(tarif).where(eq(tarif.id, id));
    await catatAudit(tx, aktor, {
      aksi: "hapus",
      entitas: "tarif",
      entitasId: id,
      ringkasan: `Menghapus tarif ${nama} ${formatRupiah(t.harga)}, ${tulisMasa(t)}.`,
      sebelum: ringkasTarif(t),
    });
    return { pesan: "Tarif dihapus" };
  });
}

export { TANPA_AKHIR };
