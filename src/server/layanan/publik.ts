/** Data yang boleh dilihat siapa pun tanpa login: jalur dan jam keberangkatan. */
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db/klien";
import { jadwal, kota, rute, ruteKota } from "@/db/skema";

export type JalurPublik = { nama: string; kota: string[]; jamBerangkat: string[] };

/** Rute aktif dengan jadwal aktif terbanyak yang dijual di web, beserta jam berangkatnya. */
export async function jalurUtama(): Promise<JalurPublik | null> {
  const [utama] = await db
    .select({ id: rute.id, nama: rute.nama, jumlah: sql<number>`count(${jadwal.id})::int` })
    .from(rute)
    .leftJoin(jadwal, and(eq(jadwal.ruteId, rute.id), eq(jadwal.aktif, true), eq(jadwal.dijualDiWeb, true)))
    .where(eq(rute.aktif, true))
    .groupBy(rute.id)
    .orderBy(sql`count(${jadwal.id}) DESC`, asc(rute.id))
    .limit(1);
  if (!utama) return null;
  const [perhentian, jam] = await Promise.all([
    db
      .select({ nama: kota.nama })
      .from(ruteKota)
      .innerJoin(kota, eq(kota.id, ruteKota.kotaId))
      .where(eq(ruteKota.ruteId, utama.id))
      .orderBy(asc(ruteKota.urutan)),
    db
      .selectDistinct({ jam: jadwal.jamBerangkat })
      .from(jadwal)
      .where(and(eq(jadwal.ruteId, utama.id), eq(jadwal.aktif, true), eq(jadwal.dijualDiWeb, true)))
      .orderBy(asc(jadwal.jamBerangkat)),
  ]);
  return { nama: utama.nama, kota: perhentian.map((p) => p.nama), jamBerangkat: jam.map((j) => j.jam) };
}
