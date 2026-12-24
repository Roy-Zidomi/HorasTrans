/**
 * Pemantauan (Tahap 4): peringatan untuk hal yang perlu dilihat orang, detak worker, dan
 * penerusan peringatan ke saluran jaga.
 *
 * `laporkan` dipanggil dari tempat kegagalan terjadi (webhook, pengiriman pesan, worker,
 * galat server). Ia tidak pernah melempar dan tidak ikut transaksi pemanggil: gangguan pada
 * pemantauan tidak boleh menggagalkan atau menahan pekerjaan utamanya, dan peringatan tetap
 * tersimpan walaupun transaksi pemanggil dibatalkan.
 */
import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db/klien";
import { detakWorker, peringatan, type Peringatan } from "@/db/skema";
import { formatTanggalJam } from "@/lib/waktu";
import { penerusPeringatan } from "./adapter";
import { urlAplikasi } from "./konfig";
import { log, saringData, saringTeks } from "./log";

export const JENIS_PERINGATAN = {
  webhook_ditolak: { label: "Webhook pembayaran ditolak", tingkat: "sedang" },
  kursi_dikunci_massal: { label: "Banyak pesanan belum dibayar dari satu alamat", tingkat: "sedang" },
  webhook_gagal: { label: "Webhook pembayaran gagal diproses", tingkat: "tinggi" },
  gateway_gagal: { label: "Gateway pembayaran tidak menjawab", tingkat: "sedang" },
  tiket_tidak_terkirim: { label: "E-tiket tidak terkirim", tingkat: "tinggi" },
  pesan_tidak_terkirim: { label: "Pemberitahuan tidak terkirim", tingkat: "sedang" },
  worker_gagal: { label: "Tugas worker gagal", tingkat: "tinggi" },
  galat_server: { label: "Galat server", tingkat: "tinggi" },
  dana_ditarik_gateway: { label: "Gateway mengembalikan dana tanpa refund tercatat", tingkat: "tinggi" },
  pindai_luring_bentrok: { label: "Penumpang naik dengan tiket yang ditolak server", tingkat: "sedang" },
  arsip_wal_gagal: { label: "Arsip cadangan basis data gagal", tingkat: "tinggi" },
} as const satisfies Record<string, { label: string; tingkat: "tinggi" | "sedang" }>;

export type JenisPeringatan = keyof typeof JENIS_PERINGATAN;
export type DataPeringatan = Record<string, string | number | boolean | null>;

/** Kueri mentah mengembalikan timestamptz sebagai teks; kolom lewat pembangun kueri sudah berupa Date. */
export function keTanggal(nilai: Date | string | null | undefined): Date | null {
  return nilai == null ? null : new Date(nilai);
}

export function labelPeringatan(jenis: string): string {
  return (JENIS_PERINGATAN as Record<string, { label: string }>)[jenis]?.label ?? jenis;
}

/**
 * Mencatat satu kejadian yang perlu dilihat orang. Kejadian dengan jenis dan kunci yang sama
 * selama belum ditangani hanya menambah hitungan. Ringkasan dan data disaring dari data pribadi.
 */
export async function laporkan(p: { jenis: JenisPeringatan; kunci: string; ringkasan: string; data?: DataPeringatan }): Promise<void> {
  const { tingkat } = JENIS_PERINGATAN[p.jenis];
  const ringkasan = saringTeks(p.ringkasan).slice(0, 500);
  const data = p.data ? (saringData(p.data) as DataPeringatan) : null;
  const kunci = saringTeks(p.kunci).slice(0, 200);
  log[tingkat === "tinggi" ? "galat" : "waspada"](`peringatan.${p.jenis}`, ringkasan, { kunci, ...data });
  try {
    await db
      .insert(peringatan)
      .values({ jenis: p.jenis, kunci, tingkat, ringkasan, data })
      .onConflictDoUpdate({
        target: [peringatan.jenis, peringatan.kunci],
        targetWhere: sql`status = 'baru'`,
        set: { jumlah: sql`${peringatan.jumlah} + 1`, terakhirPada: sql`now()`, ringkasan, data },
      });
  } catch (e) {
    log.galat("peringatan.tidak_tersimpan", "peringatan tidak bisa disimpan ke basis data", { jenis: p.jenis, kunci }, e);
  }
}

/** Peringatan yang belum diteruskan, dan yang kejadiannya bertambah setelah diteruskan lebih dari sekian menit lalu. */
const MENIT_ULANG = 60;

/** Dipanggil worker: meneruskan peringatan terbuka ke saluran jaga. */
export async function teruskanPeringatan(opsi: { sekarang?: Date } = {}): Promise<{ diteruskan: number; gagal: number }> {
  const sekarang = opsi.sekarang ?? new Date();
  const batasUlang = new Date(sekarang.getTime() - MENIT_ULANG * 60_000);
  const antre = await db
    .select()
    .from(peringatan)
    .where(
      and(
        eq(peringatan.status, "baru"),
        or(isNull(peringatan.diberitahukanPada), and(lt(peringatan.diberitahukanPada, peringatan.terakhirPada), lt(peringatan.diberitahukanPada, batasUlang))),
      ),
    )
    .orderBy(asc(peringatan.id))
    .limit(20);
  if (antre.length === 0) return { diteruskan: 0, gagal: 0 };

  const penerus = penerusPeringatan();
  let diteruskan = 0;
  let gagal = 0;
  for (const p of antre) {
    const hasil = await penerus.kirim(isiPenerusan(p)).catch((e: unknown) => ({ ok: false as const, galat: e instanceof Error ? e.message : String(e) }));
    if (hasil.ok) {
      await db.update(peringatan).set({ diberitahukanPada: sekarang }).where(eq(peringatan.id, p.id));
      diteruskan += 1;
    } else {
      // Tidak dilaporkan sebagai peringatan baru (akan berputar); cukup dicatat dan dicoba lagi pada putaran berikutnya.
      log.galat("peringatan.gagal_diteruskan", "peringatan tidak bisa diteruskan ke saluran jaga", { id: p.id, jenis: p.jenis, penerus: penerus.nama, sebab: hasil.galat });
      gagal += 1;
    }
  }
  return { diteruskan, gagal };
}

export function isiPenerusan(p: Pick<Peringatan, "jenis" | "tingkat" | "ringkasan" | "jumlah" | "pertamaPada">): { judul: string; teks: string } {
  const kali = p.jumlah > 1 ? ` Terjadi ${p.jumlah} kali sejak ${formatTanggalJam(p.pertamaPada)}.` : "";
  return {
    judul: `[Horas Trans] ${p.tingkat === "tinggi" ? "Perlu segera: " : ""}${labelPeringatan(p.jenis)}`,
    teks: `${p.ringkasan}${kali}\nRincian: ${urlAplikasi()}/admin/pemantauan`,
  };
}

// ---------------------------------------------------------------------------
// Detak worker
// ---------------------------------------------------------------------------

/** Dipanggil worker setelah tiap tugas. Tidak pernah melempar. */
export async function catatDetak(p: { tugas: string; tiapDetik: number; berhasil: boolean; lamaMs: number; galat?: string | null }): Promise<void> {
  const kini = sql`now()`;
  try {
    await db
      .insert(detakWorker)
      .values({
        tugas: p.tugas,
        tiapDetik: p.tiapDetik,
        lamaMs: p.lamaMs,
        terakhirSelesaiPada: p.berhasil ? kini : null,
        terakhirGagalPada: p.berhasil ? null : kini,
        galatTerakhir: p.berhasil ? null : saringTeks(p.galat ?? "").slice(0, 500),
      })
      .onConflictDoUpdate({
        target: detakWorker.tugas,
        set: p.berhasil
          ? { tiapDetik: p.tiapDetik, lamaMs: p.lamaMs, terakhirSelesaiPada: kini, diubahPada: kini }
          : { tiapDetik: p.tiapDetik, lamaMs: p.lamaMs, terakhirGagalPada: kini, galatTerakhir: saringTeks(p.galat ?? "").slice(0, 500), diubahPada: kini },
      });
  } catch (e) {
    log.galat("worker.detak_tidak_tersimpan", "detak worker tidak bisa disimpan", { tugas: p.tugas }, e);
  }
}

export type KeadaanTugas = {
  tugas: string;
  tiapDetik: number;
  terakhirSelesaiPada: Date | null;
  terakhirGagalPada: Date | null;
  galatTerakhir: string | null;
  lamaMs: number | null;
  /** Benar bila tugas ini belum selesai dalam tenggang yang wajar: worker mati, macet, atau tugasnya terus gagal. */
  terlambat: boolean;
};

export type KesehatanWorker = { sehat: boolean; diperiksaPada: Date; tugas: KeadaanTugas[] };

/** Tenggang sebelum sebuah tugas dianggap terlambat: tiga kali jedanya, paling sedikit dua menit. */
export function tenggangDetik(tiapDetik: number): number {
  return Math.max(tiapDetik * 3, 120);
}

/**
 * Worker dianggap sehat bila pernah berdetak dan tidak ada tugas yang terlambat. Dibaca
 * /api/sehat/worker (untuk pemantau luar: worker yang mati tidak bisa melaporkan dirinya
 * sendiri) dan halaman pemantauan.
 */
export async function kesehatanWorker(opsi: { sekarang?: Date } = {}): Promise<KesehatanWorker> {
  const baris = await db.select().from(detakWorker).orderBy(asc(detakWorker.tugas));
  // Jam basis data, bukan jam proses web: detak ditulis dengan now() basis data.
  const sekarang = opsi.sekarang ?? keTanggal((await db.execute<{ kini: string }>(sql`SELECT now() AS kini`))[0]!.kini)!;
  const tugas = baris.map((b): KeadaanTugas => {
    const batas = new Date(sekarang.getTime() - tenggangDetik(b.tiapDetik) * 1000);
    return {
      tugas: b.tugas,
      tiapDetik: b.tiapDetik,
      terakhirSelesaiPada: b.terakhirSelesaiPada,
      terakhirGagalPada: b.terakhirGagalPada,
      galatTerakhir: b.galatTerakhir,
      lamaMs: b.lamaMs,
      terlambat: !b.terakhirSelesaiPada || b.terakhirSelesaiPada < batas,
    };
  });
  return { sehat: tugas.length > 0 && tugas.every((t) => !t.terlambat), diperiksaPada: sekarang, tugas };
}

/**
 * Memeriksa arsip WAL (cadangan berkelanjutan, lihat docs/CADANGAN.md). Batas kehilangan data
 * 15 menit hanya terpenuhi selama arsip berjalan, jadi arsip yang gagal dilaporkan.
 * Null bila arsip tidak diaktifkan di basis data ini (pengembangan dan tes).
 */
export async function periksaArsipWal(): Promise<{ aktif: boolean; terakhirArsipPada: Date | null; terakhirGagalPada: Date | null; gagal: boolean } | null> {
  const [atur] = await db.execute<{ mode: string }>(sql`SELECT current_setting('archive_mode') AS mode`);
  if (!atur || atur.mode === "off") return null;
  const [a] = await db.execute<{ last_archived_time: string | null; last_failed_time: string | null; telat: boolean }>(sql`
    SELECT last_archived_time, last_failed_time,
           (last_archived_time IS NULL AND stats_reset < now() - interval '15 minutes')
             OR last_archived_time < now() - interval '15 minutes' AS telat
    FROM pg_stat_archiver
  `);
  if (!a) return null;
  const arsip = keTanggal(a.last_archived_time);
  const gagal = keTanggal(a.last_failed_time);
  const gagalTerbaru = gagal !== null && (arsip === null || gagal > arsip);
  return { aktif: true, terakhirArsipPada: arsip, terakhirGagalPada: gagal, gagal: gagalTerbaru || a.telat === true };
}

/** Dipanggil worker saat mulai: membuang detak tugas yang sudah tidak ada, supaya tidak selamanya terhitung terlambat. */
export async function rapikanDetak(tugasAda: string[]): Promise<void> {
  try {
    const semua = await db.select({ tugas: detakWorker.tugas }).from(detakWorker);
    for (const b of semua) if (!tugasAda.includes(b.tugas)) await db.delete(detakWorker).where(eq(detakWorker.tugas, b.tugas));
  } catch (e) {
    log.galat("worker.detak_tidak_tersimpan", "detak lama tidak bisa dirapikan", {}, e);
  }
}
