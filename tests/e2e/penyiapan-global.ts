import { eq } from "drizzle-orm";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { buatKoneksi } from "@/db/klien";
import { AKUN_CONTOH, isiDataContoh } from "@/db/seed";
import { pengguna } from "@/db/skema";
import { buatUlangBasisData } from "../penunjang/basis-data";
import { BERKAS_AKUN, ENV_SERVER, FOLDER_AUTH, PERAN_STAF, URL_E2E, type AkunE2e, type PeranStaf } from "./lingkungan";

/**
 * Dijalankan sekali sebelum tes end-to-end:
 * 1. basis data e2e dibuat ulang dari migrasi;
 * 2. seed yang sama dengan `npm run db:seed` dijalankan, dengan kata sandi acak yang dicatat untuk tes;
 * 3. tiap akun staf diberi rahasia TOTP, seolah sudah menyiapkan verifikasi dua langkah.
 *
 * Login pertama (ganti sandi sementara dan mendaftarkan TOTP) diuji tersendiri dengan akun baru.
 */
export default async function penyiapan(): Promise<void> {
  // Rahasia TOTP dienkripsi dengan kunci yang sama dengan yang dipakai server aplikasi.
  Object.assign(process.env, { KUNCI_ENKRIPSI: ENV_SERVER.KUNCI_ENKRIPSI });
  const { enkripsi } = await import("@/server/auth/enkripsi");
  const { buatSandiSementara } = await import("@/server/auth/sandi");
  const { buatRahasiaTotp } = await import("@/server/auth/totp");

  try {
    await buatUlangBasisData(URL_E2E);
  } catch (e) {
    throw new Error(`Gagal menyiapkan basis data e2e. Pastikan PostgreSQL jalan (npm run db:up). Rincian: ${e instanceof Error ? e.message : e}`);
  }

  const { sql, db } = buatKoneksi(URL_E2E, { maks: 1 });
  try {
    const sandi = Object.fromEntries(AKUN_CONTOH.map((a) => [a.peran, buatSandiSementara(18)]));
    const hasil = await isiDataContoh(db, { sandi });

    const akun = {} as Record<PeranStaf, AkunE2e>;
    for (const peran of PERAN_STAF) {
      const baris = hasil.akun.find((a) => a.peran === peran)!;
      const rahasia = buatRahasiaTotp();
      await db.update(pengguna).set({ totpRahasia: enkripsi(rahasia), totpAktifPada: new Date() }).where(eq(pengguna.email, baris.email));
      akun[peran] = { email: baris.email, sandi: baris.sandi, rahasia };
    }

    rmSync(FOLDER_AUTH, { recursive: true, force: true });
    mkdirSync(FOLDER_AUTH, { recursive: true });
    writeFileSync(BERKAS_AKUN, JSON.stringify(akun), { mode: 0o600 });
  } finally {
    await sql.end({ timeout: 5 });
  }
}
