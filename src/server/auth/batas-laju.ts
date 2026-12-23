import { eq, sql } from "drizzle-orm";
import type { DbAtauTx } from "@/db/klien";
import { batasLaju } from "@/db/skema";

export type AturanJatah = { maks: number; jendelaDetik: number };
export type HasilJatah = { boleh: boolean; cobaLagiDetik: number };

/**
 * Pembatas laju jendela tetap, disimpan di PostgreSQL supaya berlaku untuk semua proses.
 * `periksaJatah` hanya membaca; `catatPercobaan` menambah hitungan.
 */
export async function periksaJatah(dbx: DbAtauTx, kunci: string, aturan: AturanJatah): Promise<HasilJatah> {
  const [baris] = await dbx
    .select({
      jumlah: batasLaju.jumlah,
      sisaDetik: sql<number>`CEIL(EXTRACT(EPOCH FROM (${batasLaju.mulaiPada} + make_interval(secs => ${aturan.jendelaDetik}) - now())))::int`,
    })
    .from(batasLaju)
    .where(eq(batasLaju.kunci, kunci));
  if (!baris || baris.sisaDetik <= 0) return { boleh: true, cobaLagiDetik: 0 };
  return { boleh: baris.jumlah < aturan.maks, cobaLagiDetik: baris.sisaDetik };
}

export async function catatPercobaan(dbx: DbAtauTx, kunci: string, aturan: AturanJatah): Promise<void> {
  const jendela = sql`make_interval(secs => ${aturan.jendelaDetik})`;
  await dbx
    .insert(batasLaju)
    .values({ kunci, jumlah: 1, mulaiPada: sql`now()` })
    .onConflictDoUpdate({
      target: batasLaju.kunci,
      set: {
        jumlah: sql`CASE WHEN ${batasLaju.mulaiPada} < now() - ${jendela} THEN 1 ELSE ${batasLaju.jumlah} + 1 END`,
        mulaiPada: sql`CASE WHEN ${batasLaju.mulaiPada} < now() - ${jendela} THEN now() ELSE ${batasLaju.mulaiPada} END`,
      },
    });
}

export async function hapusJatah(dbx: DbAtauTx, kunci: string): Promise<void> {
  await dbx.delete(batasLaju).where(eq(batasLaju.kunci, kunci));
}

/** "12 menit" atau "40 detik", untuk pesan "coba lagi dalam ...". */
export function tulisTunggu(detik: number): string {
  return detik >= 90 ? `${Math.ceil(detik / 60)} menit` : `${Math.max(1, detik)} detik`;
}
