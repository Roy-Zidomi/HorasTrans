/**
 * Halaman pemantauan admin (Tahap 4): peringatan yang belum ditangani, detak worker, antrean
 * pesan ke penumpang, notifikasi gateway, dan arsip cadangan basis data.
 *
 * Tidak ada data pribadi di sini: peringatan hanya memuat kode booking, nama tugas, dan nama
 * penyedia (lihat src/server/pemantauan.ts).
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { ringkasAdapter, type RingkasAdapter } from "../adapter";
import { db } from "@/db/klien";
import { pengguna, peringatan, type Peringatan } from "@/db/skema";
import { GalatTidakDitemukan } from "@/lib/galat";
import { catatAudit } from "../audit";
import { wajibIzin } from "../izin";
import { kesehatanWorker, keTanggal, labelPeringatan, periksaArsipWal, type KesehatanWorker } from "../pemantauan";
import { urai, z } from "../validasi";
import type { AktorMungkin } from "./bersama";

export type PeringatanDitangani = Peringatan & { namaPenangan: string | null };

export type Pemantauan = {
  /** Adapter yang sedang dipakai; `tiruan` tidak kosong berarti belum siap menerima penumpang sungguhan. */
  adapter: RingkasAdapter;
  worker: KesehatanWorker;
  /** Null bila arsip WAL tidak diaktifkan di basis data ini (pengembangan dan tes). */
  arsip: { terakhirArsipPada: Date | null; terakhirGagalPada: Date | null; gagal: boolean } | null;
  /** Pesan ke penumpang: e-tiket, pemberitahuan, dan pengingat. */
  pesan: { antre: number; antreTertuaPada: Date | null; terkirim24Jam: number; gagal24Jam: number };
  /** Notifikasi gateway pembayaran dalam 24 jam terakhir. */
  webhook: { diterima: number; ditolak: number; galat: number; terakhirPada: Date | null };
  terbuka: Peringatan[];
  ditangani: PeringatanDitangani[];
};

export async function ambilPemantauan(aktor: AktorMungkin): Promise<Pemantauan> {
  wajibIzin(aktor, "pemantauan:lihat");
  const [worker, arsip, pesan, webhook, terbuka, ditangani] = await Promise.all([
    kesehatanWorker(),
    periksaArsipWal().catch(() => null),
    db.execute<{ antre: number; tertua: string | null; terkirim: number; gagal: number }>(sql`
      SELECT
        count(*) FILTER (WHERE status = 'antre')::int AS antre,
        min(dibuat_pada) FILTER (WHERE status = 'antre') AS tertua,
        count(*) FILTER (WHERE status = 'terkirim' AND terkirim_pada > now() - interval '24 hours')::int AS terkirim,
        count(*) FILTER (WHERE status = 'gagal' AND diubah_pada > now() - interval '24 hours')::int AS gagal
      FROM pengiriman
    `),
    db.execute<{ diterima: number; ditolak: number; galat: number; terakhir: string | null }>(sql`
      SELECT
        coalesce(sum(jumlah_terima) FILTER (WHERE tanda_tangan_sah AND hasil <> 'galat'), 0)::int AS diterima,
        coalesce(sum(jumlah_terima) FILTER (WHERE NOT tanda_tangan_sah), 0)::int AS ditolak,
        coalesce(sum(jumlah_terima) FILTER (WHERE hasil = 'galat'), 0)::int AS galat,
        max(terakhir_pada) AS terakhir
      FROM notifikasi_pembayaran
      WHERE terakhir_pada > now() - interval '24 hours'
    `),
    db.select().from(peringatan).where(eq(peringatan.status, "baru")).orderBy(sql`CASE tingkat WHEN 'tinggi' THEN 0 ELSE 1 END`, desc(peringatan.terakhirPada)).limit(100),
    db
      .select({ p: peringatan, namaPenangan: pengguna.nama })
      .from(peringatan)
      .leftJoin(pengguna, eq(pengguna.id, peringatan.ditanganiOleh))
      .where(eq(peringatan.status, "ditangani"))
      .orderBy(desc(peringatan.ditanganiPada))
      .limit(20),
  ]);
  return {
    adapter: ringkasAdapter(),
    worker,
    arsip: arsip ? { terakhirArsipPada: arsip.terakhirArsipPada, terakhirGagalPada: arsip.terakhirGagalPada, gagal: arsip.gagal } : null,
    pesan: { antre: pesan[0]?.antre ?? 0, antreTertuaPada: keTanggal(pesan[0]?.tertua), terkirim24Jam: pesan[0]?.terkirim ?? 0, gagal24Jam: pesan[0]?.gagal ?? 0 },
    webhook: { diterima: webhook[0]?.diterima ?? 0, ditolak: webhook[0]?.ditolak ?? 0, galat: webhook[0]?.galat ?? 0, terakhirPada: keTanggal(webhook[0]?.terakhir) },
    terbuka,
    ditangani: ditangani.map((d) => ({ ...d.p, namaPenangan: d.namaPenangan })),
  };
}

const skemaTangani = z.object({
  id: z.number({ error: "Peringatan tidak dikenali." }).int().positive(),
  catatan: z.string().trim().max(300, "Catatan paling panjang 300 huruf.").optional().default(""),
});

/**
 * Menandai peringatan sudah ditangani. Kejadian yang sama sesudahnya membuat peringatan baru,
 * jadi menandai tidak menyembunyikan masalah yang masih berlangsung.
 */
export async function tanganiPeringatan(aktor: AktorMungkin, masukan: unknown): Promise<{ pesan: string }> {
  wajibIzin(aktor, "pemantauan:kelola");
  const data = urai(skemaTangani, masukan);
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(peringatan).where(eq(peringatan.id, data.id)).for("update");
    if (!p) throw new GalatTidakDitemukan("Peringatan");
    if (p.status === "ditangani") return { pesan: "Peringatan ini sudah ditandai ditangani" };
    await tx
      .update(peringatan)
      .set({ status: "ditangani", ditanganiOleh: aktor.id, ditanganiPada: sql`now()`, catatan: data.catatan || null })
      .where(and(eq(peringatan.id, p.id), eq(peringatan.status, "baru")));
    await catatAudit(tx, aktor, {
      aksi: "ubah",
      entitas: "peringatan",
      entitasId: p.id,
      ringkasan: `Menandai peringatan "${labelPeringatan(p.jenis)}" sudah ditangani${data.catatan ? `: ${data.catatan}` : ""}.`,
      sebelum: { status: "baru", jumlah: p.jumlah },
      sesudah: { status: "ditangani" },
    });
    return { pesan: "Peringatan ditandai sudah ditangani" };
  });
}
