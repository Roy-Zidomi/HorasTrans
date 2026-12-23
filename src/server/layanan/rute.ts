/**
 * Rute (PRD "Panel admin", O-02).
 *
 * - Tambah: urutan kota, waktu tempuh, lama singgah.
 * - Ubah: berlaku untuk perjalanan baru yang belum punya tiket.
 * - Hapus: dinonaktifkan bila sudah punya perjalanan.
 */
import { and, asc, eq, ilike, inArray, sql } from "drizzle-orm";
import { db, type Tx } from "@/db/klien";
import { jadwal, kota, perjalanan, rute, ruteKota, titikNaik, type Rute } from "@/db/skema";
import { bungkusDaftar, PER_HALAMAN, polaCari, type HasilDaftar } from "@/lib/daftar";
import { GalatAturan, GalatTidakDitemukan, GalatValidasi, type GalatKolom } from "@/lib/galat";
import type { RencanaHapus } from "@/lib/rencana";
import { catatAudit } from "../audit";
import { wajibIzin } from "../izin";
import { bilangan, idData, idPilihan, teks, urai, z } from "../validasi";
import { saringAktif, tangkapKembar, type AktorMungkin } from "./bersama";
import { tiketAktifDiRute, tulisTiket } from "./dampak";
import { menitTotal, sinkronkanJadwal, type HasilSinkron } from "./perjalanan";

export const KOTA_MAKS_PER_RUTE = 20;
const MENIT_TEMPUH_MAKS = 48 * 60;
const MENIT_SINGGAH_MAKS = 6 * 60;

const skemaRute = z
  .object({
    id: idData.optional(),
    nama: teks("Nama rute", 80),
    kota: z
      .array(
        z.object({
          kotaId: idPilihan("kota"),
          menitTempuh: bilangan("Waktu tempuh", 0, MENIT_TEMPUH_MAKS),
          menitSinggah: bilangan("Lama singgah", 0, MENIT_SINGGAH_MAKS),
        }),
        { error: "Rute minimal punya dua kota." },
      )
      .min(2, "Rute minimal punya dua kota.")
      .max(KOTA_MAKS_PER_RUTE, `Rute maksimal ${KOTA_MAKS_PER_RUTE} kota.`),
  })
  .superRefine((v, ctx) => {
    const terlihat = new Set<number>();
    v.kota.forEach((k, i) => {
      if (terlihat.has(k.kotaId)) ctx.addIssue({ code: "custom", path: ["kota", i, "kotaId"], message: "Kota ini sudah ada di rute. Satu kota hanya boleh sekali." });
      terlihat.add(k.kotaId);
      if (i > 0 && k.menitTempuh <= 0) {
        ctx.addIssue({ code: "custom", path: ["kota", i, "menitTempuh"], message: "Waktu tempuh dari kota sebelumnya harus lebih dari 0 menit." });
      }
    });
  })
  // Kota pertama tidak punya waktu tempuh; kota pertama dan terakhir tidak punya singgah.
  .transform((v) => ({
    ...v,
    kota: v.kota.map((k, i) => ({
      kotaId: k.kotaId,
      menitTempuh: i === 0 ? 0 : k.menitTempuh,
      menitSinggah: i === 0 || i === v.kota.length - 1 ? 0 : k.menitSinggah,
    })),
  }));

export type PerhentianRute = { urutan: number; kotaId: number; namaKota: string; kotaAktif: boolean; menitTempuh: number; menitSinggah: number };
export type BarisRute = Rute & { kota: PerhentianRute[]; menitTotal: number; jadwalAktif: number };

async function muatPerhentian(dbx: Tx | typeof db, ruteIds: number[]): Promise<Map<number, PerhentianRute[]>> {
  const hasil = new Map<number, PerhentianRute[]>();
  if (ruteIds.length === 0) return hasil;
  const baris = await dbx
    .select({
      ruteId: ruteKota.ruteId,
      urutan: ruteKota.urutan,
      kotaId: ruteKota.kotaId,
      namaKota: kota.nama,
      kotaAktif: kota.aktif,
      menitTempuh: ruteKota.menitTempuh,
      menitSinggah: ruteKota.menitSinggah,
    })
    .from(ruteKota)
    .innerJoin(kota, eq(kota.id, ruteKota.kotaId))
    .where(inArray(ruteKota.ruteId, ruteIds))
    .orderBy(asc(ruteKota.ruteId), asc(ruteKota.urutan));
  for (const { ruteId, ...p } of baris) hasil.set(ruteId, [...(hasil.get(ruteId) ?? []), p]);
  return hasil;
}

export async function daftarRute(aktor: AktorMungkin, saring: { q?: string; status?: string; halaman?: number } = {}): Promise<HasilDaftar<BarisRute>> {
  wajibIzin(aktor, "master:lihat");
  const halaman = saring.halaman ?? 1;
  const aktif = saringAktif(saring.status);
  const syarat = and(
    saring.q
      ? sql`(${ilike(rute.nama, polaCari(saring.q))} OR EXISTS (
          SELECT 1 FROM rute_kota rk JOIN kota k ON k.id = rk.kota_id WHERE rk.rute_id = "rute"."id" AND k.nama ILIKE ${polaCari(saring.q)}
        ))`
      : undefined,
    aktif === undefined ? undefined : eq(rute.aktif, aktif),
  );
  const [baris, total] = await Promise.all([
    db
      .select({
        r: rute,
        jadwalAktif: sql<number>`(SELECT count(*)::int FROM jadwal j WHERE j.rute_id = "rute"."id" AND j.aktif)`,
      })
      .from(rute)
      .where(syarat)
      .orderBy(asc(rute.nama))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db.$count(rute, syarat),
  ]);
  const perhentian = await muatPerhentian(db, baris.map((b) => b.r.id));
  return bungkusDaftar(
    baris.map((b) => {
      const k = perhentian.get(b.r.id) ?? [];
      return { ...b.r, kota: k, menitTotal: menitTotal(k), jadwalAktif: b.jadwalAktif };
    }),
    total,
    halaman,
  );
}

/** Rute untuk daftar pilihan di form jadwal. */
export async function pilihanRute(aktor: AktorMungkin): Promise<{ id: number; nama: string; aktif: boolean; kota: PerhentianRute[] }[]> {
  wajibIzin(aktor, "master:lihat");
  const baris = await db.select().from(rute).orderBy(asc(rute.nama));
  const perhentian = await muatPerhentian(db, baris.map((r) => r.id));
  return baris.map((r) => ({ id: r.id, nama: r.nama, aktif: r.aktif, kota: perhentian.get(r.id) ?? [] }));
}

export type RincianRute = {
  rute: Rute;
  kota: PerhentianRute[];
  jadwalAktif: number;
  /** Akibat mengubah rute ini: perjalanan mendatang tanpa tiket ikut berubah, yang bertiket tidak. */
  dampak: { perjalananMendatang: number; perjalananBertiket: number; tiketAktif: number };
};

export async function ambilRute(aktor: AktorMungkin, id: number): Promise<RincianRute> {
  wajibIzin(aktor, "master:lihat");
  const [r] = await db.select().from(rute).where(eq(rute.id, id));
  if (!r) throw new GalatTidakDitemukan("Rute");
  const [perhentian, jadwalAktif, hitungan, tiketAktif] = await Promise.all([
    muatPerhentian(db, [id]),
    db.$count(jadwal, and(eq(jadwal.ruteId, id), eq(jadwal.aktif, true))),
    db.execute<{ mendatang: number; bertiket: number }>(sql`
      SELECT
        count(*)::int AS mendatang,
        count(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM tiket t WHERE t.perjalanan_id = p.id AND t.status IN ('terkunci', 'terjual')
        ))::int AS bertiket
      FROM perjalanan p
      WHERE p.rute_id = ${id} AND p.status = 'terjadwal' AND p.berangkat_pada > now()
    `),
    tiketAktifDiRute(db, id),
  ]);
  return {
    rute: r,
    kota: perhentian.get(id) ?? [],
    jadwalAktif,
    dampak: { perjalananMendatang: hitungan[0]?.mendatang ?? 0, perjalananBertiket: hitungan[0]?.bertiket ?? 0, tiketAktif },
  };
}

function ringkasPerhentian(daftar: { namaKota: string; menitTempuh: number; menitSinggah: number }[]) {
  return daftar.map((p) => ({ kota: p.namaKota, menitTempuh: p.menitTempuh, menitSinggah: p.menitSinggah }));
}

export type HasilSimpanRute = { id: number; pesan: string; sinkron: HasilSinkron | null };

export async function simpanRute(aktor: AktorMungkin, masukan: unknown): Promise<HasilSimpanRute> {
  wajibIzin(aktor, "master:ubah");
  const data = urai(skemaRute, masukan);
  try {
    return await db.transaction(async (tx) => {
      const lama = data.id === undefined ? null : (await tx.select().from(rute).where(eq(rute.id, data.id)).for("update"))[0];
      if (data.id !== undefined && !lama) throw new GalatTidakDitemukan("Rute");
      const perhentianLama = lama ? ((await muatPerhentian(tx, [lama.id])).get(lama.id) ?? []) : [];
      const kotaLama = new Set(perhentianLama.map((p) => p.kotaId));

      // Kota harus ada. Kota baru di rute harus aktif dan punya titik naik aktif.
      const idKota = data.kota.map((k) => k.kotaId);
      const [barisKota, barisTitik] = await Promise.all([
        tx.select().from(kota).where(inArray(kota.id, idKota)),
        tx
          .selectDistinct({ kotaId: titikNaik.kotaId })
          .from(titikNaik)
          .where(and(inArray(titikNaik.kotaId, idKota), eq(titikNaik.aktif, true))),
      ]);
      const petaKota = new Map(barisKota.map((k) => [k.id, k]));
      const punyaTitik = new Set(barisTitik.map((t) => t.kotaId));
      const galat: GalatKolom = {};
      data.kota.forEach((k, i) => {
        const baris = petaKota.get(k.kotaId);
        if (!baris) galat[`kota.${i}.kotaId`] = ["Kota tidak ditemukan."];
        else if (!kotaLama.has(k.kotaId) && !baris.aktif) galat[`kota.${i}.kotaId`] = [`${baris.nama} sudah nonaktif dan tidak bisa ditambahkan ke rute.`];
        else if (!punyaTitik.has(k.kotaId)) galat[`kota.${i}.kotaId`] = [`${baris.nama} belum punya titik naik aktif. Tambahkan dulu di menu Kota.`];
      });
      if (Object.keys(galat).length > 0) throw new GalatValidasi(galat);

      const perhentianBaru = data.kota.map((k, i) => ({ ...k, urutan: i, namaKota: petaKota.get(k.kotaId)!.nama }));
      const nilaiKota = (ruteId: number) =>
        perhentianBaru.map((p) => ({ ruteId, urutan: p.urutan, kotaId: p.kotaId, menitTempuh: p.menitTempuh, menitSinggah: p.menitSinggah }));

      if (!lama) {
        const [baru] = await tx.insert(rute).values({ nama: data.nama }).returning();
        await tx.insert(ruteKota).values(nilaiKota(baru!.id));
        await catatAudit(tx, aktor, {
          aksi: "tambah",
          entitas: "rute",
          entitasId: baru!.id,
          ringkasan: `Menambah rute ${baru!.nama}: ${perhentianBaru.map((p) => p.namaKota).join(", ")}.`,
          sesudah: { nama: baru!.nama, kota: ringkasPerhentian(perhentianBaru) },
        });
        return { id: baru!.id, pesan: `Rute ${baru!.nama} ditambahkan`, sinkron: null };
      }

      const tanda = (d: { kotaId: number; menitTempuh: number; menitSinggah: number }[]) => d.map((p) => `${p.kotaId}:${p.menitTempuh}:${p.menitSinggah}`).join("|");
      const kotaBerubah = tanda(perhentianLama) !== tanda(perhentianBaru);
      if (!kotaBerubah && lama.nama === data.nama) return { id: lama.id, pesan: `Rute ${lama.nama} tidak berubah`, sinkron: null };

      await tx.update(rute).set({ nama: data.nama }).where(eq(rute.id, lama.id));
      let sinkron: HasilSinkron | null = null;
      if (kotaBerubah) {
        await tx.delete(ruteKota).where(eq(ruteKota.ruteId, lama.id));
        await tx.insert(ruteKota).values(nilaiKota(lama.id));
        // PRD: perubahan berlaku untuk perjalanan baru yang belum punya tiket.
        sinkron = { dibuat: 0, diubah: 0, dihapus: 0, dibatalkan: 0, dibiarkan: 0, tiketDibiarkan: 0 };
        const jadwalRute = await tx.select({ id: jadwal.id }).from(jadwal).where(and(eq(jadwal.ruteId, lama.id), eq(jadwal.aktif, true))).orderBy(asc(jadwal.id));
        for (const j of jadwalRute) {
          const h = await sinkronkanJadwal(tx, j.id);
          (Object.keys(sinkron) as (keyof HasilSinkron)[]).forEach((k) => (sinkron![k] += h[k]));
        }
      }
      await catatAudit(tx, aktor, {
        aksi: "ubah",
        entitas: "rute",
        entitasId: lama.id,
        ringkasan: kotaBerubah
          ? `Mengubah rute ${data.nama}. ${sinkron!.diubah} perjalanan mendatang ikut berubah, ${sinkron!.dibiarkan} perjalanan bertiket tidak diubah.`
          : `Mengubah nama rute ${lama.nama} menjadi ${data.nama}.`,
        sebelum: { nama: lama.nama, kota: ringkasPerhentian(perhentianLama) },
        sesudah: { nama: data.nama, kota: ringkasPerhentian(perhentianBaru), ...(sinkron ? { perjalanan: sinkron } : {}) },
      });
      const tambahan = sinkron?.dibiarkan ? `. ${sinkron.dibiarkan} perjalanan yang sudah punya tiket tidak diubah` : "";
      return { id: lama.id, pesan: `Rute ${data.nama} disimpan${tambahan}`, sinkron };
    });
  } catch (e) {
    tangkapKembar(e, "rute_nama_unik", "nama", `Sudah ada rute bernama ${data.nama}.`);
  }
}

type PemakaianRute = { jadwal: number; jadwalAktif: number; perjalanan: number; tiket: number };

async function pemakaianRute(tx: Tx, id: number): Promise<PemakaianRute> {
  const [jadwalSemua, jadwalAktif, jumlahPerjalanan, tiket] = await Promise.all([
    tx.$count(jadwal, eq(jadwal.ruteId, id)),
    tx.$count(jadwal, and(eq(jadwal.ruteId, id), eq(jadwal.aktif, true))),
    tx.$count(perjalanan, eq(perjalanan.ruteId, id)),
    tiketAktifDiRute(tx, id),
  ]);
  return { jadwal: jadwalSemua, jadwalAktif, perjalanan: jumlahPerjalanan, tiket };
}

function rencanaRute(r: Rute, pakai: PemakaianRute): RencanaHapus {
  if (pakai.jadwal === 0 && pakai.perjalanan === 0) {
    return { cara: "hapus", judul: `Hapus rute ${r.nama}?`, penjelasan: "Rute ini belum punya jadwal atau perjalanan, jadi bisa dihapus permanen." };
  }
  const sebab = pakai.perjalanan > 0 ? `sudah punya ${pakai.perjalanan} perjalanan` : "sudah punya jadwal";
  if (!r.aktif) {
    return { cara: "tolak", judul: `${r.nama} sudah nonaktif`, penjelasan: `Rute ini ${sebab}, jadi tidak bisa dihapus permanen. Riwayatnya tetap tersimpan.` };
  }
  if (pakai.jadwalAktif > 0) {
    return {
      cara: "tolak",
      judul: `${r.nama} masih punya jadwal aktif`,
      penjelasan: `Ada ${pakai.jadwalAktif} jadwal aktif di rute ini${pakai.tiket > 0 ? ` dengan ${tulisTiket(pakai.tiket)}` : ""}. Nonaktifkan atau hapus jadwalnya lebih dulu, baru rutenya.`,
    };
  }
  return {
    cara: "nonaktifkan",
    judul: `Nonaktifkan rute ${r.nama}?`,
    penjelasan: `Rute ini ${sebab}, jadi tidak dihapus permanen. Rute nonaktif tidak bisa dipilih untuk jadwal baru dan bisa diaktifkan lagi.`,
  };
}

export async function rencanaHapusRute(aktor: AktorMungkin, id: number): Promise<RencanaHapus> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(rute).where(eq(rute.id, id));
    if (!r) throw new GalatTidakDitemukan("Rute");
    return rencanaRute(r, await pemakaianRute(tx, id));
  });
}

/** Menghapus rute; rute yang sudah punya jadwal atau perjalanan hanya dinonaktifkan. */
export async function hapusRute(aktor: AktorMungkin, id: number): Promise<{ cara: "hapus" | "nonaktifkan"; pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(rute).where(eq(rute.id, id)).for("update");
    if (!r) throw new GalatTidakDitemukan("Rute");
    const rencana = rencanaRute(r, await pemakaianRute(tx, id));
    if (rencana.cara === "tolak") throw new GalatAturan(rencana.penjelasan);
    if (rencana.cara === "hapus") {
      await tx.delete(rute).where(eq(rute.id, id));
      await catatAudit(tx, aktor, { aksi: "hapus", entitas: "rute", entitasId: id, ringkasan: `Menghapus rute ${r.nama} (belum pernah dipakai).`, sebelum: { nama: r.nama } });
      return { cara: "hapus" as const, pesan: `Rute ${r.nama} dihapus` };
    }
    await tx.update(rute).set({ aktif: false }).where(eq(rute.id, id));
    await catatAudit(tx, aktor, {
      aksi: "nonaktifkan",
      entitas: "rute",
      entitasId: id,
      ringkasan: `Menonaktifkan rute ${r.nama} (sudah punya perjalanan, jadi tidak dihapus).`,
      sebelum: { aktif: true },
      sesudah: { aktif: false },
    });
    return { cara: "nonaktifkan" as const, pesan: `Rute ${r.nama} dinonaktifkan, tidak dihapus, karena sudah punya perjalanan` };
  });
}

export async function aktifkanRute(aktor: AktorMungkin, id: number): Promise<{ pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(rute).where(eq(rute.id, id)).for("update");
    if (!r) throw new GalatTidakDitemukan("Rute");
    if (!r.aktif) {
      await tx.update(rute).set({ aktif: true }).where(eq(rute.id, id));
      await catatAudit(tx, aktor, {
        aksi: "aktifkan",
        entitas: "rute",
        entitasId: id,
        ringkasan: `Mengaktifkan lagi rute ${r.nama}.`,
        sebelum: { aktif: false },
        sesudah: { aktif: true },
      });
    }
    return { pesan: `Rute ${r.nama} aktif lagi` };
  });
}
