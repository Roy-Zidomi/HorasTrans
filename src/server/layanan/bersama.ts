import { KODE_PG, sebagaiGalatPg } from "@/db/klien";
import { GalatValidasi } from "@/lib/galat";
import type { Aktor } from "../izin";

export type AktorMungkin = Aktor | null | undefined;

/** Mengubah pelanggaran batasan unik menjadi pesan pada isian yang bersangkutan. */
export function tangkapKembar(e: unknown, batasan: string, kolom: string, pesan: string): never {
  const pg = sebagaiGalatPg(e);
  if (pg?.code === KODE_PG.unikDilanggar && pg.constraint_name === batasan) throw new GalatValidasi({ [kolom]: [pesan] });
  throw e;
}

export function saringAktif(status: string | undefined): boolean | undefined {
  return status === "aktif" ? true : status === "nonaktif" ? false : undefined;
}
