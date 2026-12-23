import { eq, sql } from "drizzle-orm";
import type { DbAtauTx } from "@/db/klien";
import { batasLaju } from "@/db/skema";

export type HasilJatah = { boleh: boolean; sisa: number; cobaLagiDetik: number };

/**
 * Pembatas laju jendela tetap, disimpan di PostgreSQL supaya berlaku untuk semua proses.
 * Setiap panggilan memakai satu jatah.
 */
export async function pakaiJatah(
  dbx: DbAtauTx,
  kunci: string,
  opsi: { maks: number; jendelaDetik: number },
): Promise<HasilJatah> {
  const jendela = sql`make_interval(secs => ${opsi.jendelaDetik})`;
  const [baris] = await dbx
    .insert(batasLaju)
    .values({ kunci, jumlah: 1, mulaiPada: sql`now()` })
    .onConflictDoUpdate({
      target: batasLaju.kunci,
      set: {
        jumlah: sql`CASE WHEN ${batasLaju.mulaiPada} < now() - ${jendela} THEN 1 ELSE ${batasLaju.jumlah} + 1 END`,
        mulaiPada: sql`CASE WHEN ${batasLaju.mulaiPada} < now() - ${jendela} THEN now() ELSE ${batasLaju.mulaiPada} END`,
      },
    })
    .returning({
      jumlah: batasLaju.jumlah,
      sisaDetik: sql<number>`GREATEST(0, CEIL(EXTRACT(EPOCH FROM (${batasLaju.mulaiPada} + ${jendela} - now()))))::int`,
    });
  const jumlah = baris?.jumlah ?? 1;
  return { boleh: jumlah <= opsi.maks, sisa: Math.max(0, opsi.maks - jumlah), cobaLagiDetik: baris?.sisaDetik ?? opsi.jendelaDetik };
}

export async function hapusJatah(dbx: DbAtauTx, kunci: string): Promise<void> {
  await dbx.delete(batasLaju).where(eq(batasLaju.kunci, kunci));
}
