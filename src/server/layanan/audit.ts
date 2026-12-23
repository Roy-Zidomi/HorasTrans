/** Membaca log audit (PRD O-08). Hanya Admin. Log tidak bisa diubah atau dihapus dari aplikasi. */
import { and, desc, eq, gte, ilike, lt, or, sql } from "drizzle-orm";
import { db } from "@/db/klien";
import { logAudit, type LogAudit } from "@/db/skema";
import { bungkusDaftar, PER_HALAMAN, polaCari, type HasilDaftar } from "@/lib/daftar";
import { GalatTidakDitemukan } from "@/lib/galat";
import { tambahHari, tanggalSah, wibKeUtc } from "@/lib/waktu";
import { AKSI_AUDIT, ENTITAS_AUDIT } from "../audit";
import { wajibIzin } from "../izin";
import type { AktorMungkin } from "./bersama";

export type SaringAudit = { q?: string; entitas?: string; aksi?: string; dari?: string; sampai?: string; halaman?: number };

export async function daftarAudit(aktor: AktorMungkin, saring: SaringAudit = {}): Promise<HasilDaftar<LogAudit>> {
  wajibIzin(aktor, "audit:lihat");
  const halaman = saring.halaman ?? 1;
  const entitas = ENTITAS_AUDIT.find((e) => e === saring.entitas);
  const aksi = AKSI_AUDIT.find((a) => a === saring.aksi);
  const syarat = and(
    saring.q ? or(ilike(logAudit.ringkasan, polaCari(saring.q)), ilike(logAudit.pelakuNama, polaCari(saring.q))) : undefined,
    entitas ? eq(logAudit.entitas, entitas) : undefined,
    aksi ? eq(logAudit.aksi, aksi) : undefined,
    // Tanggal saringan adalah tanggal WIB.
    saring.dari && tanggalSah(saring.dari) ? gte(logAudit.waktu, wibKeUtc(saring.dari, "00:00")) : undefined,
    saring.sampai && tanggalSah(saring.sampai) ? lt(logAudit.waktu, wibKeUtc(tambahHari(saring.sampai, 1), "00:00")) : undefined,
  );
  const [baris, total] = await Promise.all([
    db
      .select()
      .from(logAudit)
      .where(syarat)
      .orderBy(desc(logAudit.waktu), desc(logAudit.id))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db.$count(logAudit, syarat),
  ]);
  return bungkusDaftar(baris, total, halaman);
}

export async function ambilAudit(aktor: AktorMungkin, id: number): Promise<LogAudit> {
  wajibIzin(aktor, "audit:lihat");
  const [baris] = await db.select().from(logAudit).where(eq(logAudit.id, id));
  if (!baris) throw new GalatTidakDitemukan("Catatan audit");
  return baris;
}

export async function auditTerbaru(aktor: AktorMungkin, jumlah = 6): Promise<LogAudit[]> {
  wajibIzin(aktor, "audit:lihat");
  return db
    .select()
    .from(logAudit)
    .where(sql`${logAudit.aksi} NOT IN ('masuk', 'masuk_gagal')`)
    .orderBy(desc(logAudit.waktu), desc(logAudit.id))
    .limit(jumlah);
}
