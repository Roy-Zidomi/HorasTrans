/** Data yang boleh dilihat siapa pun tanpa login: jalur dan jam keberangkatan. */
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db/klien";
import { aturanLayanan, jadwal, kota, rute, ruteKota } from "@/db/skema";

/** Aturan layanan yang perlu diketahui penumpang sebelum memesan; angkanya diatur admin. */
export type AturanPublik = {
  menitKunciKursi: number;
  menitTutupPenjualanWeb: number;
  maksPesananBelumBayar: number;
  jamRefundAtas: number;
  jamRefundBawah: number;
  persenRefundAtas: number;
  persenRefundTengah: number;
  persenRefundBawah: number;
  persenRefundDibatalkanPo: number;
};

/** Angka yang sedang berlaku, untuk halaman syarat layanan. Tidak memuat siapa atau kapan mengubahnya. */
export async function aturanPublik(): Promise<AturanPublik | null> {
  const [a] = await db
    .select({
      menitKunciKursi: aturanLayanan.menitKunciKursi,
      menitTutupPenjualanWeb: aturanLayanan.menitTutupPenjualanWeb,
      maksPesananBelumBayar: aturanLayanan.maksPesananBelumBayar,
      jamRefundAtas: aturanLayanan.jamRefundAtas,
      jamRefundBawah: aturanLayanan.jamRefundBawah,
      persenRefundAtas: aturanLayanan.persenRefundAtas,
      persenRefundTengah: aturanLayanan.persenRefundTengah,
      persenRefundBawah: aturanLayanan.persenRefundBawah,
      persenRefundDibatalkanPo: aturanLayanan.persenRefundDibatalkanPo,
    })
    .from(aturanLayanan)
    .where(eq(aturanLayanan.id, 1));
  return a ?? null;
}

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
