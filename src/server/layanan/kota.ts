/**
 * Kota dan titik naik (PRD "Panel admin", O-02).
 *
 * Batas dari PRD:
 * - Tambah: nama kota, alamat titik naik, titik peta.
 * - Ubah: bebas.
 * - Hapus: dinonaktifkan bila sudah dipakai rute.
 */
import { and, asc, eq, ilike, ne, sql } from "drizzle-orm";
import { db, KODE_PG, sebagaiGalatPg, type Tx } from "@/db/klien";
import { kota, rute, ruteKota, titikNaik, type Kota, type TitikNaik } from "@/db/skema";
import { bungkusDaftar, PER_HALAMAN, polaCari, type HasilDaftar } from "@/lib/daftar";
import { GalatAturan, GalatTidakDitemukan, GalatValidasi } from "@/lib/galat";
import type { RencanaHapus } from "@/lib/rencana";
import { catatAudit } from "../audit";
import { wajibIzin, type Aktor } from "../izin";
import { idData, teks, urai, z } from "../validasi";
import { log } from "../log";
import { tiketAktifDiKota, tulisTiket } from "./dampak";
import { antrekanKabar, prosesAntrean } from "./pengiriman";

type AktorMungkin = Aktor | null | undefined;

// ---------------------------------------------------------------------------
// Validasi
// ---------------------------------------------------------------------------

const PESAN_PETA = "Tulis titik peta sebagai lintang, bujur. Contoh: 3.6422, 98.8853.";

/** "3.6422, 98.8853" (bentuk yang disalin dari aplikasi peta) menjadi lintang dan bujur. */
const titikPeta = z
  .string({ error: PESAN_PETA })
  .trim()
  .nullish()
  .transform((nilai, ctx) => {
    if (!nilai) return null;
    const m = /^(-?\d{1,2}(?:\.\d{1,8})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,8})?)$/.exec(nilai);
    const lintang = m ? Number(m[1]) : NaN;
    const bujur = m ? Number(m[2]) : NaN;
    if (!m || Math.abs(lintang) > 90 || Math.abs(bujur) > 180) {
      ctx.addIssue({ code: "custom", message: PESAN_PETA });
      return z.NEVER;
    }
    return { lintang: lintang.toFixed(6), bujur: bujur.toFixed(6) };
  });

const isiTitik = {
  nama: teks("Nama titik naik", 80),
  alamat: teks("Alamat", 300),
  titikPeta,
};

const skemaKotaBaru = z.object({
  nama: teks("Nama kota", 60),
  titik: z.object(isiTitik, { error: "Titik naik pertama wajib diisi." }),
});

const skemaKotaUbah = z.object({ id: idData, nama: teks("Nama kota", 60) });

const skemaTitik = z.object({
  id: idData.optional(),
  kotaId: idData,
  ...isiTitik,
  aktif: z.boolean({ error: "Status tidak dikenali." }).default(true),
});

// ---------------------------------------------------------------------------
// Baca
// ---------------------------------------------------------------------------

export type BarisKota = Kota & { jumlahTitik: number; jumlahRute: number };
export type SaringKota = { q?: string; status?: string; halaman?: number };

export async function daftarKota(aktor: AktorMungkin, saring: SaringKota = {}): Promise<HasilDaftar<BarisKota>> {
  wajibIzin(aktor, "master:lihat");
  const halaman = saring.halaman ?? 1;
  const syarat = and(
    saring.q ? ilike(kota.nama, polaCari(saring.q)) : undefined,
    saring.status === "aktif" ? eq(kota.aktif, true) : saring.status === "nonaktif" ? eq(kota.aktif, false) : undefined,
  );
  const [baris, total] = await Promise.all([
    db
      .select({
        id: kota.id,
        nama: kota.nama,
        aktif: kota.aktif,
        dibuatPada: kota.dibuatPada,
        diubahPada: kota.diubahPada,
        jumlahTitik: sql<number>`(SELECT count(*)::int FROM titik_naik tn WHERE tn.kota_id = "kota"."id" AND tn.aktif)`,
        jumlahRute: sql<number>`(SELECT count(DISTINCT rk.rute_id)::int FROM rute_kota rk WHERE rk.kota_id = "kota"."id")`,
      })
      .from(kota)
      .where(syarat)
      .orderBy(asc(kota.nama))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db.$count(kota, syarat),
  ]);
  return bungkusDaftar(baris, total, halaman);
}

/** Kota aktif untuk daftar pilihan di form lain. */
export async function pilihanKota(aktor: AktorMungkin, opsi: { termasukNonaktif?: boolean } = {}): Promise<Pick<Kota, "id" | "nama" | "aktif">[]> {
  wajibIzin(aktor, "master:lihat");
  return db
    .select({ id: kota.id, nama: kota.nama, aktif: kota.aktif })
    .from(kota)
    .where(opsi.termasukNonaktif ? undefined : eq(kota.aktif, true))
    .orderBy(asc(kota.nama));
}

/** `pesananMendatang`: pesanan berlaku yang penumpangnya belum naik (atau belum turun) di titik ini. Mereka diberi tahu bila titiknya pindah. */
export type RincianKota = { kota: Kota; titik: (TitikNaik & { pesananMendatang: number })[]; rute: { id: number; nama: string; aktif: boolean }[] };

export async function ambilKota(aktor: AktorMungkin, id: number): Promise<RincianKota> {
  wajibIzin(aktor, "master:lihat");
  const [baris] = await db.select().from(kota).where(eq(kota.id, id)).limit(1);
  if (!baris) throw new GalatTidakDitemukan("Kota");
  const [titik, dipakai] = await Promise.all([
    db.select().from(titikNaik).where(eq(titikNaik.kotaId, id)).orderBy(asc(titikNaik.nama)),
    db
      .selectDistinct({ id: rute.id, nama: rute.nama, aktif: rute.aktif })
      .from(ruteKota)
      .innerJoin(rute, eq(rute.id, ruteKota.ruteId))
      .where(eq(ruteKota.kotaId, id))
      .orderBy(asc(rute.nama)),
  ]);
  const terkena = await Promise.all(titik.map((t) => pesananTerkenaTitik(db, t.id)));
  return { kota: baris, titik: titik.map((t, i) => ({ ...t, pesananMendatang: terkena[i]!.length })), rute: dipakai };
}

// ---------------------------------------------------------------------------
// Tulis: kota
// ---------------------------------------------------------------------------

function tangkapNamaKembar(e: unknown, batasan: string, kolom: string, pesan: string): never {
  const pg = sebagaiGalatPg(e);
  if (pg?.code === KODE_PG.unikDilanggar && pg.constraint_name === batasan) throw new GalatValidasi({ [kolom]: [pesan] });
  throw e;
}

export async function buatKota(aktor: AktorMungkin, masukan: unknown): Promise<{ id: number }> {
  wajibIzin(aktor, "master:ubah");
  const data = urai(skemaKotaBaru, masukan);
  try {
    return await db.transaction(async (tx) => {
      const [baru] = await tx.insert(kota).values({ nama: data.nama }).returning();
      const [titik] = await tx
        .insert(titikNaik)
        .values({
          kotaId: baru!.id,
          nama: data.titik.nama,
          alamat: data.titik.alamat,
          lintang: data.titik.titikPeta?.lintang ?? null,
          bujur: data.titik.titikPeta?.bujur ?? null,
        })
        .returning();
      await catatAudit(tx, aktor, {
        aksi: "tambah",
        entitas: "kota",
        entitasId: baru!.id,
        ringkasan: `Menambah kota ${baru!.nama} dengan titik naik ${titik!.nama}.`,
        sesudah: { nama: baru!.nama, titikNaik: { nama: titik!.nama, alamat: titik!.alamat, lintang: titik!.lintang, bujur: titik!.bujur } },
      });
      return { id: baru!.id };
    });
  } catch (e) {
    tangkapNamaKembar(e, "kota_nama_unik", "nama", `Sudah ada kota bernama ${data.nama}.`);
  }
}

export async function ubahKota(aktor: AktorMungkin, masukan: unknown): Promise<{ id: number }> {
  wajibIzin(aktor, "master:ubah");
  const data = urai(skemaKotaUbah, masukan);
  try {
    return await db.transaction(async (tx) => {
      const [lama] = await tx.select().from(kota).where(eq(kota.id, data.id)).for("update");
      if (!lama) throw new GalatTidakDitemukan("Kota");
      if (lama.nama === data.nama) return { id: lama.id };
      await tx.update(kota).set({ nama: data.nama }).where(eq(kota.id, data.id));
      await catatAudit(tx, aktor, {
        aksi: "ubah",
        entitas: "kota",
        entitasId: lama.id,
        ringkasan: `Mengubah nama kota ${lama.nama} menjadi ${data.nama}.`,
        sebelum: { nama: lama.nama },
        sesudah: { nama: data.nama },
      });
      return { id: lama.id };
    });
  } catch (e) {
    tangkapNamaKembar(e, "kota_nama_unik", "nama", `Sudah ada kota bernama ${data.nama}.`);
  }
}

type PemakaianKota = { rute: number; ruteAktif: number; lain: number; tiket: number };

async function pemakaianKota(tx: Tx, id: number): Promise<PemakaianKota> {
  const hasil = await tx.execute<{ rute: number; rute_aktif: number; lain: number }>(sql`
    SELECT
      (SELECT count(DISTINCT rk.rute_id)::int FROM rute_kota rk WHERE rk.kota_id = ${id}) AS rute,
      (SELECT count(DISTINCT rk.rute_id)::int FROM rute_kota rk JOIN rute r ON r.id = rk.rute_id AND r.aktif WHERE rk.kota_id = ${id}) AS rute_aktif,
      (
        (SELECT count(*) FROM tarif WHERE kota_asal_id = ${id} OR kota_tujuan_id = ${id}) +
        (SELECT count(*) FROM masa_jual_khusus WHERE kota_asal_id = ${id} OR kota_tujuan_id = ${id}) +
        (SELECT count(*) FROM pengguna WHERE kota_tugas_id = ${id}) +
        (SELECT count(*) FROM perjalanan_kota WHERE kota_id = ${id})
      )::int AS lain
  `);
  const b = hasil[0];
  return { rute: b?.rute ?? 0, ruteAktif: b?.rute_aktif ?? 0, lain: b?.lain ?? 0, tiket: await tiketAktifDiKota(tx, id) };
}

function rencanaKota(k: Kota, pakai: PemakaianKota): RencanaHapus {
  const dipakai = pakai.rute > 0 || pakai.lain > 0;
  if (!dipakai) {
    return {
      cara: "hapus",
      judul: `Hapus kota ${k.nama}?`,
      penjelasan: "Kota ini belum dipakai rute, tarif, atau akun staf, jadi bisa dihapus permanen bersama titik naiknya.",
    };
  }
  const sebab = pakai.rute > 0 ? `dipakai ${pakai.rute} rute` : "tercatat di tarif, akun staf, atau riwayat perjalanan";
  if (!k.aktif) {
    return {
      cara: "tolak",
      judul: `${k.nama} sudah nonaktif`,
      penjelasan: `Kota ini ${sebab}, jadi tidak bisa dihapus permanen. Riwayat dan laporan tetap utuh.`,
    };
  }
  if (pakai.tiket > 0) {
    return {
      cara: "tolak",
      judul: `${k.nama} belum bisa dinonaktifkan`,
      penjelasan: `Masih ada ${tulisTiket(pakai.tiket)} yang naik atau turun di kota ini pada perjalanan mendatang. Selesaikan atau batalkan perjalanan itu lebih dulu.`,
    };
  }
  return {
    cara: "nonaktifkan",
    judul: `Nonaktifkan kota ${k.nama}?`,
    penjelasan: `Kota ini ${sebab}, jadi tidak dihapus permanen. Kota nonaktif tidak bisa dipilih untuk rute, tarif, atau pesanan baru, dan bisa diaktifkan lagi kapan saja.`,
    dampak:
      pakai.ruteAktif > 0
        ? `Kota ini ada di ${pakai.ruteAktif} rute aktif. Bus tetap melewatinya, tetapi penumpang tidak bisa memilihnya sebagai asal atau tujuan.`
        : undefined,
  };
}

export async function rencanaHapusKota(aktor: AktorMungkin, id: number): Promise<RencanaHapus> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [k] = await tx.select().from(kota).where(eq(kota.id, id));
    if (!k) throw new GalatTidakDitemukan("Kota");
    return rencanaKota(k, await pemakaianKota(tx, id));
  });
}

/** Menghapus kota; bila sudah dipakai, kota hanya dinonaktifkan. */
export async function hapusKota(aktor: AktorMungkin, id: number): Promise<{ cara: "hapus" | "nonaktifkan"; pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [k] = await tx.select().from(kota).where(eq(kota.id, id)).for("update");
    if (!k) throw new GalatTidakDitemukan("Kota");
    const rencana = rencanaKota(k, await pemakaianKota(tx, id));
    if (rencana.cara === "tolak") throw new GalatAturan(rencana.penjelasan);

    if (rencana.cara === "hapus") {
      await tx.delete(titikNaik).where(eq(titikNaik.kotaId, id));
      await tx.delete(kota).where(eq(kota.id, id));
      await catatAudit(tx, aktor, {
        aksi: "hapus",
        entitas: "kota",
        entitasId: id,
        ringkasan: `Menghapus kota ${k.nama} (belum pernah dipakai).`,
        sebelum: { nama: k.nama, aktif: k.aktif },
      });
      return { cara: "hapus" as const, pesan: `Kota ${k.nama} dihapus` };
    }
    await tx.update(kota).set({ aktif: false }).where(eq(kota.id, id));
    await catatAudit(tx, aktor, {
      aksi: "nonaktifkan",
      entitas: "kota",
      entitasId: id,
      ringkasan: `Menonaktifkan kota ${k.nama} (sudah dipakai, jadi tidak dihapus).`,
      sebelum: { aktif: true },
      sesudah: { aktif: false },
    });
    return { cara: "nonaktifkan" as const, pesan: `Kota ${k.nama} dinonaktifkan, tidak dihapus, karena sudah dipakai` };
  });
}

export async function aktifkanKota(aktor: AktorMungkin, id: number): Promise<{ pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [k] = await tx.select().from(kota).where(eq(kota.id, id)).for("update");
    if (!k) throw new GalatTidakDitemukan("Kota");
    if (!k.aktif) {
      await tx.update(kota).set({ aktif: true }).where(eq(kota.id, id));
      await catatAudit(tx, aktor, {
        aksi: "aktifkan",
        entitas: "kota",
        entitasId: id,
        ringkasan: `Mengaktifkan lagi kota ${k.nama}.`,
        sebelum: { aktif: false },
        sesudah: { aktif: true },
      });
    }
    return { pesan: `Kota ${k.nama} aktif lagi` };
  });
}

// ---------------------------------------------------------------------------
// Tulis: titik naik
// ---------------------------------------------------------------------------

/**
 * Pesanan yang masih berlaku dan penumpangnya belum sampai di titik ini: belum berangkat dari
 * kota naiknya (titik naik) atau belum tiba di kota turunnya (titik turun).
 */
async function pesananTerkenaTitik(dbx: Tx | typeof db, titikId: number): Promise<{ id: string; email: string | null; telepon: string; peran: "naik" | "turun" }[]> {
  const baris = await dbx.execute<{ id: string; email: string | null; telepon: string; peran: "naik" | "turun" }>(sql`
    SELECT p.id, p.email, p.telepon, CASE WHEN p.titik_naik_id = ${titikId} THEN 'naik' ELSE 'turun' END AS peran
    FROM pesanan p
    JOIN perjalanan j ON j.id = p.perjalanan_id AND j.status = 'terjadwal'
    JOIN perjalanan_kota n ON n.perjalanan_id = p.perjalanan_id AND n.urutan = p.urutan_naik
    JOIN perjalanan_kota t ON t.perjalanan_id = p.perjalanan_id AND t.urutan = p.urutan_turun
    WHERE p.status = 'terbit'
      AND ((p.titik_naik_id = ${titikId} AND n.berangkat_pada > now()) OR (p.titik_turun_id = ${titikId} AND p.titik_naik_id <> ${titikId} AND t.tiba_pada > now()))
    ORDER BY p.id
  `);
  return [...baris];
}

function ringkasTitik(t: Pick<TitikNaik, "nama" | "alamat" | "lintang" | "bujur" | "aktif">) {
  return { nama: t.nama, alamat: t.alamat, lintang: t.lintang, bujur: t.bujur, aktif: t.aktif };
}

/** Kota di rute aktif harus punya minimal satu titik naik aktif. */
async function pastikanBukanTitikTerakhir(tx: Tx, titik: TitikNaik, namaKota: string): Promise<void> {
  if (!titik.aktif) return;
  const [lain, ruteAktif] = await Promise.all([
    tx.$count(titikNaik, and(eq(titikNaik.kotaId, titik.kotaId), eq(titikNaik.aktif, true), ne(titikNaik.id, titik.id))),
    tx
      .select({ id: rute.id })
      .from(ruteKota)
      .innerJoin(rute, and(eq(rute.id, ruteKota.ruteId), eq(rute.aktif, true)))
      .where(eq(ruteKota.kotaId, titik.kotaId))
      .limit(1),
  ]);
  if (lain === 0 && ruteAktif.length > 0) {
    throw new GalatAturan(
      `${titik.nama} adalah satu-satunya titik naik aktif di ${namaKota}, dan kota itu ada di rute aktif. Tambah titik naik lain lebih dulu.`,
    );
  }
}

export async function simpanTitikNaik(aktor: AktorMungkin, masukan: unknown): Promise<{ id: number; pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  const data = urai(skemaTitik, masukan);
  const nilai = {
    nama: data.nama,
    alamat: data.alamat,
    lintang: data.titikPeta?.lintang ?? null,
    bujur: data.titikPeta?.bujur ?? null,
    aktif: data.aktif,
  };
  try {
    const hasil = await db.transaction(async (tx) => {
      const [k] = await tx.select().from(kota).where(eq(kota.id, data.kotaId));
      if (!k) throw new GalatTidakDitemukan("Kota");

      if (data.id === undefined) {
        const [baru] = await tx.insert(titikNaik).values({ kotaId: k.id, ...nilai }).returning();
        await catatAudit(tx, aktor, {
          aksi: "tambah",
          entitas: "titik_naik",
          entitasId: baru!.id,
          ringkasan: `Menambah titik naik ${baru!.nama} di ${k.nama}.`,
          sesudah: ringkasTitik(baru!),
        });
        return { id: baru!.id, pesan: `Titik naik ${baru!.nama} ditambahkan`, diberiTahu: 0 };
      }

      const [lama] = await tx
        .select()
        .from(titikNaik)
        .where(and(eq(titikNaik.id, data.id), eq(titikNaik.kotaId, k.id)))
        .for("update");
      if (!lama) throw new GalatTidakDitemukan("Titik naik");
      if (lama.aktif && !nilai.aktif) await pastikanBukanTitikTerakhir(tx, lama, k.nama);
      const [baru] = await tx.update(titikNaik).set(nilai).where(eq(titikNaik.id, lama.id)).returning();
      const pindah = lama.alamat !== baru!.alamat || lama.lintang !== baru!.lintang || lama.bujur !== baru!.bujur;
      await catatAudit(tx, aktor, {
        aksi: "ubah",
        entitas: "titik_naik",
        entitasId: lama.id,
        ringkasan: pindah
          ? `Memindahkan titik naik ${baru!.nama} di ${k.nama} ke ${baru!.alamat}.`
          : `Mengubah titik naik ${baru!.nama} di ${k.nama}.`,
        sebelum: ringkasTitik(lama),
        sesudah: ringkasTitik(baru!),
      });
      // PRD "Panel admin": penumpang diberi tahu bila titik naiknya pindah. Pemberitahuan diantrekan
      // di transaksi yang sama, jadi titik yang pindah tanpa pemberitahuan tidak mungkin tersimpan.
      let diberiTahu = 0;
      if (pindah) {
        const terkena = await pesananTerkenaTitik(tx, lama.id);
        const sekarang = new Date();
        for (const p of terkena) await antrekanKabar(tx, p, sekarang, "titik_pindah", { peran: p.peran, alamatLama: lama.alamat });
        diberiTahu = terkena.length;
      }
      return {
        id: lama.id,
        pesan: diberiTahu > 0 ? `Titik naik ${baru!.nama} disimpan. ${diberiTahu} pesanan diberi tahu alamat barunya` : `Titik naik ${baru!.nama} disimpan`,
        diberiTahu,
      };
    });
    if (hasil.diberiTahu > 0) {
      try {
        await prosesAntrean({ maks: 200 });
      } catch (e) {
        log.waspada("pengiriman.ditunda", "pemberitahuan titik naik pindah belum terkirim; worker akan mencobanya lagi", {}, e);
      }
    }
    return { id: hasil.id, pesan: hasil.pesan };
  } catch (e) {
    tangkapNamaKembar(e, "titik_naik_nama_unik", "nama", `Kota ini sudah punya titik naik bernama ${data.nama}.`);
  }
}

type PemakaianTitik = { pesanan: number; mendatang: number };

/**
 * Pesanan yang mencatat titik ini sebagai tempat naik atau turun. `mendatang` hanya yang masih
 * berlaku (menunggu pembayaran atau sudah terbit) pada perjalanan yang belum tiba.
 */
async function pemakaianTitik(tx: Tx, id: number): Promise<PemakaianTitik> {
  const hasil = await tx.execute<{ pesanan: number; mendatang: number }>(sql`
    SELECT
      count(*)::int AS pesanan,
      (count(*) FILTER (WHERE p.status IN ('menunggu_bayar', 'terbit') AND j.status = 'terjadwal' AND j.tiba_pada > now()))::int AS mendatang
    FROM pesanan p
    JOIN perjalanan j ON j.id = p.perjalanan_id
    WHERE p.titik_naik_id = ${id} OR p.titik_turun_id = ${id}
  `);
  return { pesanan: hasil[0]?.pesanan ?? 0, mendatang: hasil[0]?.mendatang ?? 0 };
}

/** ATURAN 12: titik naik yang sudah tercatat di pesanan dinonaktifkan, tidak dihapus permanen. */
function rencanaTitik(t: TitikNaik, namaKota: string, pakai: PemakaianTitik): RencanaHapus {
  if (pakai.pesanan === 0) {
    return {
      cara: "hapus",
      judul: `Hapus titik naik ${t.nama}?`,
      penjelasan: `Titik naik di ${namaKota} ini akan dihapus permanen. Belum ada pesanan yang memakainya.`,
    };
  }
  if (!t.aktif) {
    return {
      cara: "tolak",
      judul: `${t.nama} sudah tidak dipakai`,
      penjelasan: `Titik ini tercatat di ${pakai.pesanan} pesanan, jadi tidak bisa dihapus permanen. Riwayat pesanan tetap utuh.`,
    };
  }
  return {
    cara: "nonaktifkan",
    judul: `Nonaktifkan titik naik ${t.nama}?`,
    penjelasan: `Titik ini tercatat di ${pakai.pesanan} pesanan, jadi tidak dihapus permanen. Titik nonaktif tidak bisa dipilih untuk pesanan baru, dan bisa dipakai lagi lewat tombol Ubah.`,
    dampak:
      pakai.mendatang > 0
        ? `${pakai.mendatang} pesanan untuk perjalanan mendatang tetap naik atau turun di titik ini. E-tiketnya tidak berubah, jadi kabari penumpangnya bila titik ini benar-benar tutup.`
        : undefined,
  };
}

async function muatTitik(tx: Tx, id: number, kunci: boolean): Promise<{ titik: TitikNaik; namaKota: string }> {
  const kueri = tx
    .select({ titik: titikNaik, namaKota: kota.nama })
    .from(titikNaik)
    .innerJoin(kota, eq(kota.id, titikNaik.kotaId))
    .where(eq(titikNaik.id, id));
  const [baris] = kunci ? await kueri.for("update", { of: titikNaik }) : await kueri;
  if (!baris) throw new GalatTidakDitemukan("Titik naik");
  return baris;
}

export async function rencanaHapusTitikNaik(aktor: AktorMungkin, id: number): Promise<RencanaHapus> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const baris = await muatTitik(tx, id, false);
    const rencana = rencanaTitik(baris.titik, baris.namaKota, await pemakaianTitik(tx, id));
    if (rencana.cara === "tolak") return rencana;
    try {
      await pastikanBukanTitikTerakhir(tx, baris.titik, baris.namaKota);
    } catch (e) {
      if (!(e instanceof GalatAturan)) throw e;
      return { cara: "tolak", judul: `${baris.titik.nama} belum bisa ${rencana.cara === "hapus" ? "dihapus" : "dinonaktifkan"}`, penjelasan: e.message };
    }
    return rencana;
  });
}

/** Menghapus titik naik; bila sudah tercatat di pesanan, titik hanya dinonaktifkan. */
export async function hapusTitikNaik(aktor: AktorMungkin, id: number): Promise<{ cara: "hapus" | "nonaktifkan"; pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const baris = await muatTitik(tx, id, true);
    const rencana = rencanaTitik(baris.titik, baris.namaKota, await pemakaianTitik(tx, id));
    if (rencana.cara === "tolak") throw new GalatAturan(rencana.penjelasan);
    await pastikanBukanTitikTerakhir(tx, baris.titik, baris.namaKota);

    if (rencana.cara === "hapus") {
      await tx.delete(titikNaik).where(eq(titikNaik.id, id));
      await catatAudit(tx, aktor, {
        aksi: "hapus",
        entitas: "titik_naik",
        entitasId: id,
        ringkasan: `Menghapus titik naik ${baris.titik.nama} di ${baris.namaKota}.`,
        sebelum: ringkasTitik(baris.titik),
      });
      return { cara: "hapus" as const, pesan: `Titik naik ${baris.titik.nama} dihapus` };
    }
    await tx.update(titikNaik).set({ aktif: false }).where(eq(titikNaik.id, id));
    await catatAudit(tx, aktor, {
      aksi: "nonaktifkan",
      entitas: "titik_naik",
      entitasId: id,
      ringkasan: `Menonaktifkan titik naik ${baris.titik.nama} di ${baris.namaKota} (sudah tercatat di pesanan, jadi tidak dihapus).`,
      sebelum: { aktif: true },
      sesudah: { aktif: false },
    });
    return { cara: "nonaktifkan" as const, pesan: `Titik naik ${baris.titik.nama} dinonaktifkan, tidak dihapus, karena sudah tercatat di pesanan` };
  });
}
