/**
 * Menghitung tiket yang terkena sebuah perubahan (PRD "Panel admin": sebelum menyimpan
 * perubahan yang berdampak ke penumpang, admin melihat jumlah tiket yang terkena).
 *
 * "Tiket aktif" = kursi terjual, atau terkunci dan kuncinya belum habis, pada perjalanan terjadwal
 * yang belum tiba. Kunci yang sudah habis tidak dihitung walaupun worker belum melepasnya.
 */
import { sql, type SQL } from "drizzle-orm";
import type { DbAtauTx } from "@/db/klien";

const TIKET_AKTIF = sql`
  FROM tiket t
  JOIN perjalanan p ON p.id = t.perjalanan_id
  WHERE (t.status = 'terjual' OR (t.status = 'terkunci' AND t.kunci_kedaluwarsa_pada > now()))
    AND p.status = 'terjadwal'
    AND p.tiba_pada > now()
`;

async function hitung(dbx: DbAtauTx, syarat: SQL): Promise<number> {
  const hasil = await dbx.execute<{ jumlah: number }>(sql`SELECT count(*)::int AS jumlah ${TIKET_AKTIF} AND ${syarat}`);
  return hasil[0]?.jumlah ?? 0;
}

/** Tiket aktif yang naik atau turun di kota ini. */
export function tiketAktifDiKota(dbx: DbAtauTx, kotaId: number): Promise<number> {
  return hitung(
    dbx,
    sql`EXISTS (
      SELECT 1 FROM perjalanan_kota pk
      WHERE pk.perjalanan_id = t.perjalanan_id
        AND pk.urutan IN (t.urutan_naik, t.urutan_turun)
        AND pk.kota_id = ${kotaId}
    )`,
  );
}

export function tiketAktifDiRute(dbx: DbAtauTx, ruteId: number): Promise<number> {
  return hitung(dbx, sql`p.rute_id = ${ruteId}`);
}

export function tiketAktifDiJadwal(dbx: DbAtauTx, jadwalId: number): Promise<number> {
  return hitung(dbx, sql`p.jadwal_id = ${jadwalId}`);
}

export function tiketAktifDiBus(dbx: DbAtauTx, busId: number): Promise<number> {
  return hitung(dbx, sql`p.bus_id = ${busId}`);
}

/** Tiket aktif pada semua bus yang memakai denah ini. */
export function tiketAktifDiDenah(dbx: DbAtauTx, denahId: number): Promise<number> {
  return hitung(dbx, sql`p.bus_id IN (SELECT id FROM bus WHERE denah_id = ${denahId})`);
}

/** "3 tiket aktif" atau "1 tiket aktif". */
export function tulisTiket(jumlah: number): string {
  return `${jumlah} tiket aktif`;
}
