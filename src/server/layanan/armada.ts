/**
 * Armada: kelas bus, denah kursi, dan bus (PRD "Panel admin", O-01).
 *
 * - Bus. Tambah: nomor polisi, kelas, denah. Ubah: denah terkunci bila ada tiket aktif
 *   (memakai fitur ganti bus). Hapus: dinonaktifkan bila sudah pernah jalan.
 * - Denah kursi bisa dipakai ulang untuk bus bertipe sama.
 */
import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db/klien";
import { bus, denahKursi, kelas, kursi, type Bus, type DenahKursi, type Kelas, type Kursi } from "@/db/skema";
import { bungkusDaftar, PER_HALAMAN, polaCari, type HasilDaftar } from "@/lib/daftar";
import { GalatAturan, GalatTidakDitemukan, GalatValidasi } from "@/lib/galat";
import type { RencanaHapus } from "@/lib/rencana";
import { catatAudit } from "../audit";
import { wajibIzin } from "../izin";
import { bilangan, idData, idPilihan, teks, urai, z } from "../validasi";
import { saringAktif, tangkapKembar, type AktorMungkin } from "./bersama";
import { tiketAktifDiBus, tiketAktifDiDenah, tulisTiket } from "./dampak";

// ===========================================================================
// Kelas
// ===========================================================================

const skemaKelas = z.object({ id: idData.optional(), nama: teks("Nama kelas", 40) });

export type BarisKelas = Kelas & { jumlahBus: number; jumlahTarif: number };

export async function daftarKelas(aktor: AktorMungkin): Promise<BarisKelas[]> {
  wajibIzin(aktor, "master:lihat");
  return db
    .select({
      id: kelas.id,
      nama: kelas.nama,
      aktif: kelas.aktif,
      dibuatPada: kelas.dibuatPada,
      diubahPada: kelas.diubahPada,
      jumlahBus: sql<number>`(SELECT count(*)::int FROM bus b WHERE b.kelas_id = "kelas"."id")`,
      jumlahTarif: sql<number>`(SELECT count(*)::int FROM tarif t WHERE t.kelas_id = "kelas"."id")`,
    })
    .from(kelas)
    .orderBy(asc(kelas.nama));
}

export async function simpanKelas(aktor: AktorMungkin, masukan: unknown): Promise<{ id: number; pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  const data = urai(skemaKelas, masukan);
  try {
    return await db.transaction(async (tx) => {
      if (data.id === undefined) {
        const [baru] = await tx.insert(kelas).values({ nama: data.nama }).returning();
        await catatAudit(tx, aktor, {
          aksi: "tambah",
          entitas: "kelas",
          entitasId: baru!.id,
          ringkasan: `Menambah kelas bus ${baru!.nama}.`,
          sesudah: { nama: baru!.nama },
        });
        return { id: baru!.id, pesan: `Kelas ${baru!.nama} ditambahkan` };
      }
      const [lama] = await tx.select().from(kelas).where(eq(kelas.id, data.id)).for("update");
      if (!lama) throw new GalatTidakDitemukan("Kelas");
      if (lama.nama !== data.nama) {
        await tx.update(kelas).set({ nama: data.nama }).where(eq(kelas.id, lama.id));
        await catatAudit(tx, aktor, {
          aksi: "ubah",
          entitas: "kelas",
          entitasId: lama.id,
          ringkasan: `Mengubah nama kelas ${lama.nama} menjadi ${data.nama}.`,
          sebelum: { nama: lama.nama },
          sesudah: { nama: data.nama },
        });
      }
      return { id: lama.id, pesan: `Kelas ${data.nama} disimpan` };
    });
  } catch (e) {
    tangkapKembar(e, "kelas_nama_unik", "nama", `Sudah ada kelas bernama ${data.nama}.`);
  }
}

async function rencanaKelas(tx: Tx, k: Kelas): Promise<RencanaHapus> {
  const [busAktif, busSemua, jumlahTarif] = await Promise.all([
    tx.$count(bus, and(eq(bus.kelasId, k.id), eq(bus.aktif, true))),
    tx.$count(bus, eq(bus.kelasId, k.id)),
    tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM tarif WHERE kelas_id = ${k.id}`).then((r) => r[0]?.n ?? 0),
  ]);
  if (busSemua === 0 && jumlahTarif === 0) {
    return { cara: "hapus", judul: `Hapus kelas ${k.nama}?`, penjelasan: "Kelas ini belum dipakai bus atau tarif, jadi bisa dihapus permanen." };
  }
  if (!k.aktif) {
    return { cara: "tolak", judul: `${k.nama} sudah nonaktif`, penjelasan: "Kelas ini tercatat di bus atau tarif, jadi tidak bisa dihapus permanen." };
  }
  if (busAktif > 0) {
    return {
      cara: "tolak",
      judul: `${k.nama} masih dipakai`,
      penjelasan: `Ada ${busAktif} bus aktif berkelas ${k.nama}. Pindahkan bus itu ke kelas lain atau nonaktifkan lebih dulu.`,
    };
  }
  return {
    cara: "nonaktifkan",
    judul: `Nonaktifkan kelas ${k.nama}?`,
    penjelasan: "Kelas ini sudah tercatat di bus atau tarif, jadi tidak dihapus permanen. Kelas nonaktif tidak bisa dipilih untuk bus dan tarif baru.",
  };
}

export async function rencanaHapusKelas(aktor: AktorMungkin, id: number): Promise<RencanaHapus> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [k] = await tx.select().from(kelas).where(eq(kelas.id, id));
    if (!k) throw new GalatTidakDitemukan("Kelas");
    return rencanaKelas(tx, k);
  });
}

export async function hapusKelas(aktor: AktorMungkin, id: number): Promise<{ pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [k] = await tx.select().from(kelas).where(eq(kelas.id, id)).for("update");
    if (!k) throw new GalatTidakDitemukan("Kelas");
    const rencana = await rencanaKelas(tx, k);
    if (rencana.cara === "tolak") throw new GalatAturan(rencana.penjelasan);
    if (rencana.cara === "hapus") {
      await tx.delete(kelas).where(eq(kelas.id, id));
      await catatAudit(tx, aktor, { aksi: "hapus", entitas: "kelas", entitasId: id, ringkasan: `Menghapus kelas bus ${k.nama}.`, sebelum: { nama: k.nama } });
      return { pesan: `Kelas ${k.nama} dihapus` };
    }
    await tx.update(kelas).set({ aktif: false }).where(eq(kelas.id, id));
    await catatAudit(tx, aktor, {
      aksi: "nonaktifkan",
      entitas: "kelas",
      entitasId: id,
      ringkasan: `Menonaktifkan kelas bus ${k.nama}.`,
      sebelum: { aktif: true },
      sesudah: { aktif: false },
    });
    return { pesan: `Kelas ${k.nama} dinonaktifkan, tidak dihapus, karena sudah dipakai` };
  });
}

export async function aktifkanKelas(aktor: AktorMungkin, id: number): Promise<{ pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [k] = await tx.select().from(kelas).where(eq(kelas.id, id)).for("update");
    if (!k) throw new GalatTidakDitemukan("Kelas");
    if (!k.aktif) {
      await tx.update(kelas).set({ aktif: true }).where(eq(kelas.id, id));
      await catatAudit(tx, aktor, {
        aksi: "aktifkan",
        entitas: "kelas",
        entitasId: id,
        ringkasan: `Mengaktifkan lagi kelas bus ${k.nama}.`,
        sebelum: { aktif: false },
        sesudah: { aktif: true },
      });
    }
    return { pesan: `Kelas ${k.nama} aktif lagi` };
  });
}

// ===========================================================================
// Denah kursi
// ===========================================================================

export const BARIS_MAKS = 30;
export const KOLOM_MAKS = 8;

const skemaKursi = z.object({
  nomor: z
    .string({ error: "Nomor kursi wajib diisi." })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,4}$/, "Nomor kursi terdiri dari 1 sampai 4 huruf atau angka, misalnya 5A."),
  baris: bilangan("Baris", 0, BARIS_MAKS - 1),
  kolom: bilangan("Kolom", 0, KOLOM_MAKS - 1),
});

const skemaDenah = z
  .object({
    id: idData.optional(),
    nama: teks("Nama denah", 60),
    jumlahBaris: bilangan("Jumlah baris", 1, BARIS_MAKS),
    jumlahKolom: bilangan("Jumlah kolom", 1, KOLOM_MAKS),
    kursi: z.array(skemaKursi, { error: "Denah minimal punya satu kursi." }).min(1, "Denah minimal punya satu kursi.").max(BARIS_MAKS * KOLOM_MAKS, "Kursi terlalu banyak."),
  })
  .superRefine((v, ctx) => {
    const nomor = new Set<string>();
    const posisi = new Set<string>();
    v.kursi.forEach((k, i) => {
      if (k.baris >= v.jumlahBaris || k.kolom >= v.jumlahKolom) {
        ctx.addIssue({ code: "custom", path: ["kursi"], message: `Kursi ${k.nomor} berada di luar ukuran denah.` });
      }
      if (nomor.has(k.nomor)) ctx.addIssue({ code: "custom", path: ["kursi", i, "nomor"], message: `Nomor kursi ${k.nomor} dipakai dua kali.` });
      if (posisi.has(`${k.baris}:${k.kolom}`)) ctx.addIssue({ code: "custom", path: ["kursi"], message: "Dua kursi berada di posisi yang sama." });
      nomor.add(k.nomor);
      posisi.add(`${k.baris}:${k.kolom}`);
    });
  });

export type BarisDenah = DenahKursi & { jumlahKursi: number; jumlahBus: number };

export async function daftarDenah(aktor: AktorMungkin, saring: { q?: string; status?: string; halaman?: number } = {}): Promise<HasilDaftar<BarisDenah>> {
  wajibIzin(aktor, "master:lihat");
  const halaman = saring.halaman ?? 1;
  const aktif = saringAktif(saring.status);
  const syarat = and(saring.q ? ilike(denahKursi.nama, polaCari(saring.q)) : undefined, aktif === undefined ? undefined : eq(denahKursi.aktif, aktif));
  const [baris, total] = await Promise.all([
    db
      .select({
        id: denahKursi.id,
        nama: denahKursi.nama,
        jumlahBaris: denahKursi.jumlahBaris,
        jumlahKolom: denahKursi.jumlahKolom,
        aktif: denahKursi.aktif,
        dibuatPada: denahKursi.dibuatPada,
        diubahPada: denahKursi.diubahPada,
        jumlahKursi: sql<number>`(SELECT count(*)::int FROM kursi k WHERE k.denah_id = "denah_kursi"."id")`,
        jumlahBus: sql<number>`(SELECT count(*)::int FROM bus b WHERE b.denah_id = "denah_kursi"."id")`,
      })
      .from(denahKursi)
      .where(syarat)
      .orderBy(asc(denahKursi.nama))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db.$count(denahKursi, syarat),
  ]);
  return bungkusDaftar(baris, total, halaman);
}

export type RincianDenah = {
  denah: DenahKursi;
  kursi: Pick<Kursi, "nomor" | "baris" | "kolom">[];
  bus: Pick<Bus, "id" | "nomorPolisi" | "aktif">[];
  /** Jumlah tiket aktif di bus yang memakai denah ini. Lebih dari nol berarti susunan kursi terkunci. */
  tiketAktif: number;
};

export async function ambilDenah(aktor: AktorMungkin, id: number): Promise<RincianDenah> {
  wajibIzin(aktor, "master:lihat");
  const [d] = await db.select().from(denahKursi).where(eq(denahKursi.id, id));
  if (!d) throw new GalatTidakDitemukan("Denah kursi");
  const [daftarKursi, daftarBus, tiketAktif] = await Promise.all([
    db.select({ nomor: kursi.nomor, baris: kursi.baris, kolom: kursi.kolom }).from(kursi).where(eq(kursi.denahId, id)).orderBy(asc(kursi.baris), asc(kursi.kolom)),
    db.select({ id: bus.id, nomorPolisi: bus.nomorPolisi, aktif: bus.aktif }).from(bus).where(eq(bus.denahId, id)).orderBy(asc(bus.nomorPolisi)),
    tiketAktifDiDenah(db, id),
  ]);
  return { denah: d, kursi: daftarKursi, bus: daftarBus, tiketAktif };
}

export async function pilihanDenah(aktor: AktorMungkin): Promise<{ id: number; nama: string; aktif: boolean; jumlahKursi: number }[]> {
  wajibIzin(aktor, "master:lihat");
  return db
    .select({
      id: denahKursi.id,
      nama: denahKursi.nama,
      aktif: denahKursi.aktif,
      jumlahKursi: sql<number>`(SELECT count(*)::int FROM kursi k WHERE k.denah_id = "denah_kursi"."id")`,
    })
    .from(denahKursi)
    .orderBy(asc(denahKursi.nama));
}

function tandaSusunan(d: { jumlahBaris: number; jumlahKolom: number }, daftar: { nomor: string; baris: number; kolom: number }[]): string {
  return `${d.jumlahBaris}x${d.jumlahKolom}|${daftar
    .map((k) => `${k.baris}:${k.kolom}:${k.nomor}`)
    .sort()
    .join(",")}`;
}

export async function simpanDenah(aktor: AktorMungkin, masukan: unknown): Promise<{ id: number; pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  const data = urai(skemaDenah, masukan);
  const nilaiKursi = (denahId: number) => data.kursi.map((k) => ({ denahId, nomor: k.nomor, baris: k.baris, kolom: k.kolom }));
  try {
    return await db.transaction(async (tx) => {
      if (data.id === undefined) {
        const [baru] = await tx.insert(denahKursi).values({ nama: data.nama, jumlahBaris: data.jumlahBaris, jumlahKolom: data.jumlahKolom }).returning();
        await tx.insert(kursi).values(nilaiKursi(baru!.id));
        await catatAudit(tx, aktor, {
          aksi: "tambah",
          entitas: "denah_kursi",
          entitasId: baru!.id,
          ringkasan: `Menambah denah kursi ${baru!.nama} (${data.kursi.length} kursi).`,
          sesudah: { nama: baru!.nama, jumlahKursi: data.kursi.length, kursi: data.kursi.map((k) => k.nomor) },
        });
        return { id: baru!.id, pesan: `Denah ${baru!.nama} ditambahkan` };
      }

      const [lama] = await tx.select().from(denahKursi).where(eq(denahKursi.id, data.id)).for("update");
      if (!lama) throw new GalatTidakDitemukan("Denah kursi");
      const kursiLama = await tx.select().from(kursi).where(eq(kursi.denahId, lama.id));
      const susunanBerubah = tandaSusunan(lama, kursiLama) !== tandaSusunan(data, data.kursi);

      if (susunanBerubah) {
        // PRD: denah terkunci bila ada tiket aktif; perpindahan kursi memakai fitur ganti bus.
        const tiket = await tiketAktifDiDenah(tx, lama.id);
        if (tiket > 0) {
          throw new GalatAturan(
            `Susunan kursi terkunci karena bus berdenah ini punya ${tulisTiket(tiket)}. Nama denah tetap bisa diubah. Untuk memindahkan penumpang ke bus lain, pakai fitur ganti bus.`,
          );
        }
        await tx.delete(kursi).where(eq(kursi.denahId, lama.id));
        await tx.insert(kursi).values(nilaiKursi(lama.id));
      }
      await tx.update(denahKursi).set({ nama: data.nama, jumlahBaris: data.jumlahBaris, jumlahKolom: data.jumlahKolom }).where(eq(denahKursi.id, lama.id));
      if (susunanBerubah || lama.nama !== data.nama) {
        await catatAudit(tx, aktor, {
          aksi: "ubah",
          entitas: "denah_kursi",
          entitasId: lama.id,
          ringkasan: susunanBerubah
            ? `Mengubah susunan denah ${data.nama} dari ${kursiLama.length} menjadi ${data.kursi.length} kursi.`
            : `Mengubah nama denah ${lama.nama} menjadi ${data.nama}.`,
          sebelum: { nama: lama.nama, jumlahKursi: kursiLama.length, kursi: kursiLama.map((k) => k.nomor).sort() },
          sesudah: { nama: data.nama, jumlahKursi: data.kursi.length, kursi: data.kursi.map((k) => k.nomor).sort() },
        });
      }
      return { id: lama.id, pesan: `Denah ${data.nama} disimpan` };
    });
  } catch (e) {
    tangkapKembar(e, "denah_kursi_nama_unik", "nama", `Sudah ada denah bernama ${data.nama}.`);
  }
}

async function rencanaDenah(tx: Tx, d: DenahKursi): Promise<RencanaHapus> {
  const [busAktif, busSemua] = await Promise.all([tx.$count(bus, and(eq(bus.denahId, d.id), eq(bus.aktif, true))), tx.$count(bus, eq(bus.denahId, d.id))]);
  if (busSemua === 0) return { cara: "hapus", judul: `Hapus denah ${d.nama}?`, penjelasan: "Denah ini belum dipakai bus mana pun, jadi bisa dihapus permanen." };
  if (!d.aktif) return { cara: "tolak", judul: `${d.nama} sudah nonaktif`, penjelasan: "Denah ini tercatat di bus, jadi tidak bisa dihapus permanen." };
  if (busAktif > 0) {
    return {
      cara: "tolak",
      judul: `${d.nama} masih dipakai`,
      penjelasan: `Ada ${busAktif} bus aktif yang memakai denah ini. Ganti denah bus itu atau nonaktifkan busnya lebih dulu.`,
    };
  }
  return {
    cara: "nonaktifkan",
    judul: `Nonaktifkan denah ${d.nama}?`,
    penjelasan: "Denah ini tercatat di bus yang sudah nonaktif, jadi tidak dihapus permanen. Denah nonaktif tidak bisa dipilih untuk bus baru.",
  };
}

export async function rencanaHapusDenah(aktor: AktorMungkin, id: number): Promise<RencanaHapus> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [d] = await tx.select().from(denahKursi).where(eq(denahKursi.id, id));
    if (!d) throw new GalatTidakDitemukan("Denah kursi");
    return rencanaDenah(tx, d);
  });
}

export async function hapusDenah(aktor: AktorMungkin, id: number): Promise<{ pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [d] = await tx.select().from(denahKursi).where(eq(denahKursi.id, id)).for("update");
    if (!d) throw new GalatTidakDitemukan("Denah kursi");
    const rencana = await rencanaDenah(tx, d);
    if (rencana.cara === "tolak") throw new GalatAturan(rencana.penjelasan);
    if (rencana.cara === "hapus") {
      await tx.delete(denahKursi).where(eq(denahKursi.id, id));
      await catatAudit(tx, aktor, { aksi: "hapus", entitas: "denah_kursi", entitasId: id, ringkasan: `Menghapus denah kursi ${d.nama}.`, sebelum: { nama: d.nama } });
      return { pesan: `Denah ${d.nama} dihapus` };
    }
    await tx.update(denahKursi).set({ aktif: false }).where(eq(denahKursi.id, id));
    await catatAudit(tx, aktor, {
      aksi: "nonaktifkan",
      entitas: "denah_kursi",
      entitasId: id,
      ringkasan: `Menonaktifkan denah kursi ${d.nama}.`,
      sebelum: { aktif: true },
      sesudah: { aktif: false },
    });
    return { pesan: `Denah ${d.nama} dinonaktifkan, tidak dihapus, karena sudah dipakai` };
  });
}

export async function aktifkanDenah(aktor: AktorMungkin, id: number): Promise<{ pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [d] = await tx.select().from(denahKursi).where(eq(denahKursi.id, id)).for("update");
    if (!d) throw new GalatTidakDitemukan("Denah kursi");
    if (!d.aktif) {
      await tx.update(denahKursi).set({ aktif: true }).where(eq(denahKursi.id, id));
      await catatAudit(tx, aktor, {
        aksi: "aktifkan",
        entitas: "denah_kursi",
        entitasId: id,
        ringkasan: `Mengaktifkan lagi denah kursi ${d.nama}.`,
        sebelum: { aktif: false },
        sesudah: { aktif: true },
      });
    }
    return { pesan: `Denah ${d.nama} aktif lagi` };
  });
}

// ===========================================================================
// Bus
// ===========================================================================

/** "bk7001ht" atau "BK  7001 HT" menjadi "BK 7001 HT". */
export function normalNomorPolisi(teksMentah: string): string | null {
  const m = /^([A-Z]{1,2})\s*(\d{1,4})\s*([A-Z]{1,3})$/.exec(teksMentah.trim().toUpperCase());
  return m ? `${m[1]} ${m[2]} ${m[3]}` : null;
}

const skemaBus = z.object({
  id: idData.optional(),
  nomorPolisi: z
    .string({ error: "Nomor polisi wajib diisi." })
    .trim()
    .min(1, "Nomor polisi wajib diisi.")
    .transform((v, ctx) => {
      const hasil = normalNomorPolisi(v);
      if (!hasil) {
        ctx.addIssue({ code: "custom", message: "Tulis nomor polisi seperti BK 7001 HT: huruf wilayah, angka, lalu huruf seri." });
        return z.NEVER;
      }
      return hasil;
    }),
  kelasId: idPilihan("kelas"),
  denahId: idPilihan("denah kursi"),
});

export type BarisBus = Bus & { namaKelas: string; namaDenah: string; jumlahKursi: number; jadwalAktif: number };

export async function daftarBus(
  aktor: AktorMungkin,
  saring: { q?: string; status?: string; kelasId?: number | null; halaman?: number } = {},
): Promise<HasilDaftar<BarisBus>> {
  wajibIzin(aktor, "master:lihat");
  const halaman = saring.halaman ?? 1;
  const aktif = saringAktif(saring.status);
  const syarat = and(
    saring.q ? or(ilike(bus.nomorPolisi, polaCari(saring.q)), ilike(sql`replace(${bus.nomorPolisi}, ' ', '')`, polaCari(saring.q.replace(/\s/g, "")))) : undefined,
    aktif === undefined ? undefined : eq(bus.aktif, aktif),
    saring.kelasId ? eq(bus.kelasId, saring.kelasId) : undefined,
  );
  const [baris, total] = await Promise.all([
    db
      .select({
        b: bus,
        namaKelas: kelas.nama,
        namaDenah: denahKursi.nama,
        jumlahKursi: sql<number>`(SELECT count(*)::int FROM kursi k WHERE k.denah_id = "bus"."denah_id")`,
        jadwalAktif: sql<number>`(SELECT count(*)::int FROM jadwal_bus jb JOIN jadwal j ON j.id = jb.jadwal_id AND j.aktif WHERE jb.bus_id = "bus"."id")`,
      })
      .from(bus)
      .innerJoin(kelas, eq(kelas.id, bus.kelasId))
      .innerJoin(denahKursi, eq(denahKursi.id, bus.denahId))
      .where(syarat)
      .orderBy(asc(bus.nomorPolisi))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db.$count(bus, syarat),
  ]);
  return bungkusDaftar(
    baris.map((x) => ({ ...x.b, namaKelas: x.namaKelas, namaDenah: x.namaDenah, jumlahKursi: x.jumlahKursi, jadwalAktif: x.jadwalAktif })),
    total,
    halaman,
  );
}

export async function pilihanBus(aktor: AktorMungkin): Promise<{ id: number; nomorPolisi: string; aktif: boolean; namaKelas: string; kelasId: number }[]> {
  wajibIzin(aktor, "master:lihat");
  return db
    .select({ id: bus.id, nomorPolisi: bus.nomorPolisi, aktif: bus.aktif, namaKelas: kelas.nama, kelasId: bus.kelasId })
    .from(bus)
    .innerJoin(kelas, eq(kelas.id, bus.kelasId))
    .orderBy(asc(bus.nomorPolisi));
}

export type RincianBus = { bus: Bus; tiketAktif: number; pernahJalan: boolean; jadwal: { id: number; nama: string; aktif: boolean }[] };

export async function ambilBus(aktor: AktorMungkin, id: number): Promise<RincianBus> {
  wajibIzin(aktor, "master:lihat");
  const [b] = await db.select().from(bus).where(eq(bus.id, id));
  if (!b) throw new GalatTidakDitemukan("Bus");
  const [tiketAktif, pakai, jadwalPakai] = await Promise.all([
    tiketAktifDiBus(db, id),
    pemakaianBus(db, id),
    db.execute<{ id: number; nama: string; aktif: boolean }>(sql`
      SELECT j.id, j.nama, j.aktif FROM jadwal_bus jb JOIN jadwal j ON j.id = jb.jadwal_id WHERE jb.bus_id = ${id} ORDER BY j.aktif DESC, j.nama
    `),
  ]);
  return { bus: b, tiketAktif, pernahJalan: pakai.pernahJalan > 0, jadwal: [...jadwalPakai] };
}

type PemakaianBus = { jadwalAktif: number; mendatang: number; pernahJalan: number; tercatat: number };

async function pemakaianBus(dbx: Tx | typeof db, id: number): Promise<PemakaianBus> {
  const hasil = await dbx.execute<{ jadwal_aktif: number; mendatang: number; pernah_jalan: number; tercatat: number }>(sql`
    SELECT
      (SELECT count(*)::int FROM jadwal_bus jb JOIN jadwal j ON j.id = jb.jadwal_id AND j.aktif WHERE jb.bus_id = ${id}) AS jadwal_aktif,
      (SELECT count(*)::int FROM perjalanan p WHERE p.bus_id = ${id} AND p.status = 'terjadwal' AND p.berangkat_pada > now()) AS mendatang,
      (SELECT count(*)::int FROM perjalanan p WHERE p.bus_id = ${id} AND p.status = 'terjadwal' AND p.berangkat_pada <= now()) AS pernah_jalan,
      ((SELECT count(*) FROM perjalanan p WHERE p.bus_id = ${id}) + (SELECT count(*) FROM jadwal_bus jb WHERE jb.bus_id = ${id}))::int AS tercatat
  `);
  const b = hasil[0];
  return { jadwalAktif: b?.jadwal_aktif ?? 0, mendatang: b?.mendatang ?? 0, pernahJalan: b?.pernah_jalan ?? 0, tercatat: b?.tercatat ?? 0 };
}

export async function simpanBus(aktor: AktorMungkin, masukan: unknown): Promise<{ id: number; pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  const data = urai(skemaBus, masukan);
  try {
    return await db.transaction(async (tx) => {
      const [[kls], [denah]] = await Promise.all([
        tx.select().from(kelas).where(eq(kelas.id, data.kelasId)),
        tx.select().from(denahKursi).where(eq(denahKursi.id, data.denahId)),
      ]);
      const lama = data.id === undefined ? null : (await tx.select().from(bus).where(eq(bus.id, data.id)).for("update"))[0];
      if (data.id !== undefined && !lama) throw new GalatTidakDitemukan("Bus");

      // Kelas dan denah nonaktif hanya boleh tetap dipakai bus yang sudah memakainya.
      const galat: Record<string, string[]> = {};
      if (!kls || (!kls.aktif && lama?.kelasId !== kls.id)) galat.kelasId = ["Kelas tidak ada atau sudah nonaktif."];
      if (!denah || (!denah.aktif && lama?.denahId !== denah.id)) galat.denahId = ["Denah kursi tidak ada atau sudah nonaktif."];
      if (Object.keys(galat).length > 0) throw new GalatValidasi(galat);

      const ringkas = { nomorPolisi: data.nomorPolisi, kelas: kls!.nama, denah: denah!.nama };

      if (!lama) {
        const [baru] = await tx.insert(bus).values({ nomorPolisi: data.nomorPolisi, kelasId: data.kelasId, denahId: data.denahId }).returning();
        await catatAudit(tx, aktor, {
          aksi: "tambah",
          entitas: "bus",
          entitasId: baru!.id,
          ringkasan: `Menambah bus ${baru!.nomorPolisi} (${kls!.nama}, denah ${denah!.nama}).`,
          sesudah: ringkas,
        });
        return { id: baru!.id, pesan: `Bus ${baru!.nomorPolisi} ditambahkan` };
      }

      const gantiDenah = lama.denahId !== data.denahId;
      const gantiKelas = lama.kelasId !== data.kelasId;
      if (gantiDenah || gantiKelas) {
        // PRD: denah terkunci bila ada tiket aktif; memakai fitur ganti bus.
        const tiket = await tiketAktifDiBus(tx, lama.id);
        if (tiket > 0) {
          const kolom = gantiDenah ? "denahId" : "kelasId";
          throw new GalatAturan(`Bus ini punya ${tulisTiket(tiket)}, jadi denah dan kelasnya terkunci.`, {
            [kolom]: [`Terkunci selama masih ada ${tulisTiket(tiket)}. Untuk memindahkan penumpang, pakai fitur ganti bus.`],
          });
        }
      }
      const [[klsLama], [denahLama]] = await Promise.all([
        tx.select({ nama: kelas.nama }).from(kelas).where(eq(kelas.id, lama.kelasId)),
        tx.select({ nama: denahKursi.nama }).from(denahKursi).where(eq(denahKursi.id, lama.denahId)),
      ]);
      await tx.update(bus).set({ nomorPolisi: data.nomorPolisi, kelasId: data.kelasId, denahId: data.denahId }).where(eq(bus.id, lama.id));
      if (gantiDenah || gantiKelas || lama.nomorPolisi !== data.nomorPolisi) {
        await catatAudit(tx, aktor, {
          aksi: "ubah",
          entitas: "bus",
          entitasId: lama.id,
          ringkasan: `Mengubah bus ${lama.nomorPolisi}.`,
          sebelum: { nomorPolisi: lama.nomorPolisi, kelas: klsLama?.nama, denah: denahLama?.nama },
          sesudah: ringkas,
        });
      }
      return { id: lama.id, pesan: `Bus ${data.nomorPolisi} disimpan` };
    });
  } catch (e) {
    tangkapKembar(e, "bus_nomor_polisi_unik", "nomorPolisi", `Bus dengan nomor polisi ${data.nomorPolisi} sudah terdaftar.`);
  }
}

function rencanaBus(b: Bus, pakai: PemakaianBus): RencanaHapus {
  if (pakai.tercatat === 0) {
    return { cara: "hapus", judul: `Hapus bus ${b.nomorPolisi}?`, penjelasan: "Bus ini belum pernah dijadwalkan, jadi bisa dihapus permanen." };
  }
  const sebab = pakai.pernahJalan > 0 ? "sudah pernah jalan" : "sudah tercatat di jadwal";
  if (!b.aktif) {
    return { cara: "tolak", judul: `${b.nomorPolisi} sudah nonaktif`, penjelasan: `Bus ini ${sebab}, jadi tidak bisa dihapus permanen. Riwayat perjalanannya tetap tersimpan.` };
  }
  if (pakai.jadwalAktif > 0 || pakai.mendatang > 0) {
    return {
      cara: "tolak",
      judul: `${b.nomorPolisi} masih dijadwalkan`,
      penjelasan: `Bus ini dipakai ${pakai.jadwalAktif} jadwal aktif dan ${pakai.mendatang} perjalanan mendatang. Ganti busnya di jadwal itu lebih dulu, baru nonaktifkan.`,
    };
  }
  return {
    cara: "nonaktifkan",
    judul: `Nonaktifkan bus ${b.nomorPolisi}?`,
    penjelasan: `Bus ini ${sebab}, jadi tidak dihapus permanen. Bus nonaktif tidak bisa dipilih untuk jadwal baru dan bisa diaktifkan lagi.`,
  };
}

export async function rencanaHapusBus(aktor: AktorMungkin, id: number): Promise<RencanaHapus> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(bus).where(eq(bus.id, id));
    if (!b) throw new GalatTidakDitemukan("Bus");
    return rencanaBus(b, await pemakaianBus(tx, id));
  });
}

/** Menghapus bus; bus yang sudah pernah jalan atau tercatat di jadwal hanya dinonaktifkan. */
export async function hapusBus(aktor: AktorMungkin, id: number): Promise<{ cara: "hapus" | "nonaktifkan"; pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(bus).where(eq(bus.id, id)).for("update");
    if (!b) throw new GalatTidakDitemukan("Bus");
    const rencana = rencanaBus(b, await pemakaianBus(tx, id));
    if (rencana.cara === "tolak") throw new GalatAturan(rencana.penjelasan);
    if (rencana.cara === "hapus") {
      await tx.delete(bus).where(eq(bus.id, id));
      await catatAudit(tx, aktor, {
        aksi: "hapus",
        entitas: "bus",
        entitasId: id,
        ringkasan: `Menghapus bus ${b.nomorPolisi} (belum pernah dijadwalkan).`,
        sebelum: { nomorPolisi: b.nomorPolisi },
      });
      return { cara: "hapus" as const, pesan: `Bus ${b.nomorPolisi} dihapus` };
    }
    await tx.update(bus).set({ aktif: false }).where(eq(bus.id, id));
    await catatAudit(tx, aktor, {
      aksi: "nonaktifkan",
      entitas: "bus",
      entitasId: id,
      ringkasan: `Menonaktifkan bus ${b.nomorPolisi} (sudah pernah dijadwalkan, jadi tidak dihapus).`,
      sebelum: { aktif: true },
      sesudah: { aktif: false },
    });
    return { cara: "nonaktifkan" as const, pesan: `Bus ${b.nomorPolisi} dinonaktifkan, tidak dihapus, karena sudah pernah dijadwalkan` };
  });
}

export async function aktifkanBus(aktor: AktorMungkin, id: number): Promise<{ pesan: string }> {
  wajibIzin(aktor, "master:ubah");
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(bus).where(eq(bus.id, id)).for("update");
    if (!b) throw new GalatTidakDitemukan("Bus");
    if (!b.aktif) {
      await tx.update(bus).set({ aktif: true }).where(eq(bus.id, id));
      await catatAudit(tx, aktor, {
        aksi: "aktifkan",
        entitas: "bus",
        entitasId: id,
        ringkasan: `Mengaktifkan lagi bus ${b.nomorPolisi}.`,
        sebelum: { aktif: false },
        sesudah: { aktif: true },
      });
    }
    return { pesan: `Bus ${b.nomorPolisi} aktif lagi` };
  });
}
