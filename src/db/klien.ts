import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as skema from "./skema";

export type Db = PostgresJsDatabase<typeof skema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** Koneksi biasa atau transaksi yang sedang berjalan. */
export type DbAtauTx = Db | Tx;

type Sql = ReturnType<typeof postgres>;

// Disimpan di globalThis supaya hot reload Next.js tidak membuka koneksi baru terus-menerus.
const wadah = globalThis as unknown as { __htSql?: Sql; __htDb?: Db };

export function buatKoneksi(url: string, opsi: { maks?: number } = {}): { sql: Sql; db: Db } {
  const sql = postgres(url, {
    max: opsi.maks ?? 10,
    idle_timeout: 30,
    connect_timeout: 15,
    onnotice: () => {},
    connection: { TimeZone: "UTC", application_name: "horastrans" },
  });
  return { sql, db: drizzle(sql, { schema: skema }) };
}

function ambilDb(): Db {
  if (!wadah.__htDb) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error("DATABASE_URL belum diisi. Salin .env.example ke .env atau jalankan `npm run siapkan`.");
    }
    const koneksi = buatKoneksi(url);
    wadah.__htSql = koneksi.sql;
    wadah.__htDb = koneksi.db;
  }
  return wadah.__htDb;
}

/**
 * Koneksi bersama. Dibuat saat pertama dipakai, bukan saat modul dimuat,
 * supaya `next build` dan tes bisa memuat modul tanpa basis data.
 */
export const db: Db = new Proxy({} as Db, {
  get(_target, prop) {
    const asli = ambilDb();
    const nilai = Reflect.get(asli, prop, asli) as unknown;
    return typeof nilai === "function" ? (nilai as (...a: unknown[]) => unknown).bind(asli) : nilai;
  },
});

export async function tutupKoneksi(): Promise<void> {
  const sql = wadah.__htSql;
  wadah.__htSql = undefined;
  wadah.__htDb = undefined;
  if (sql) await sql.end({ timeout: 5 });
}

/** Kode galat PostgreSQL yang ditangani aplikasi. */
export const KODE_PG = {
  unikDilanggar: "23505",
  fkDilanggar: "23503",
  /** Menghapus baris yang masih dirujuk (ON DELETE RESTRICT). PostgreSQL 18 memakai kode ini, bukan 23503. */
  restrikDilanggar: "23001",
  cekDilanggar: "23514",
  eksklusiDilanggar: "23P01",
  /**
   * Dua transaksi bersamaan yang saling menunggu pada exclusion constraint yang sama:
   * PostgreSQL membatalkan salah satunya dengan kode ini. Bagi pemesan artinya sama
   * dengan 23P01: kursi sudah diambil orang lain.
   */
  kebuntuan: "40P01",
} as const;

export type GalatPg = { code?: string; constraint_name?: string; message: string };

/** Mengambil galat PostgreSQL dari galat yang mungkin dibungkus Drizzle. */
export function sebagaiGalatPg(e: unknown): GalatPg | null {
  let kini: unknown = e;
  for (let i = 0; i < 4 && kini && typeof kini === "object"; i++) {
    const o = kini as { code?: unknown; constraint_name?: unknown; message?: unknown; cause?: unknown };
    if (typeof o.code === "string" && /^[0-9A-Z]{5}$/.test(o.code)) {
      return {
        code: o.code,
        constraint_name: typeof o.constraint_name === "string" ? o.constraint_name : undefined,
        message: typeof o.message === "string" ? o.message : "",
      };
    }
    kini = o.cause;
  }
  return null;
}
