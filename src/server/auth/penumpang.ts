/**
 * Akun penumpang (P-04): daftar dan masuk dengan email + kata sandi, atau dengan Google.
 *
 * Akun staf tidak bisa masuk lewat jalur ini. Jalur staf mewajibkan verifikasi dua langkah
 * (src/server/auth/masuk.ts); menerima akun staf di sini akan membuka jalan pintas di sekitarnya.
 *
 * Sesi Auth.js dibuat dengan "bukti masuk": tanda tangan HMAC berumur pendek yang hanya
 * dibuat server setelah kata sandi diperiksa. Endpoint kredensial Auth.js bisa dipanggil
 * siapa saja, jadi ia hanya menerima bukti ini, bukan id akun.
 */
import { and, eq, sql } from "drizzle-orm";
import { db, KODE_PG, sebagaiGalatPg } from "@/db/klien";
import { akunOauth, pengguna, type Pengguna } from "@/db/skema";
import { GalatAturan, GalatValidasi } from "@/lib/galat";
import { tandaCocok, tandaTangani } from "../konfig";
import { email as skemaEmail, telepon as skemaTelepon, urai, z } from "../validasi";
import { catatPercobaan, hapusJatah, periksaJatah, tulisTunggu, type AturanJatah } from "./batas-laju";
import type { PenggunaSesi } from "./masuk";
import { cocokSandi, hashSandi, PANJANG_SANDI_MAKS } from "./sandi";
import { hashToken } from "./token";

export const SANDI_PENUMPANG_MIN = 8;

const BATAS_EMAIL: AturanJatah = { maks: 5, jendelaDetik: 15 * 60 };
const BATAS_IP: AturanJatah = { maks: 20, jendelaDetik: 15 * 60 };
/**
 * Batas gagal untuk satu email dari semua alamat sekaligus. Penumpang tidak punya langkah kedua,
 * jadi tebakan dari banyak alamat tetap harus berhenti di suatu titik. Angkanya sepuluh kali
 * batas per alamat, supaya satu orang iseng tidak bisa mengunci akun orang lain.
 */
const BATAS_EMAIL_SEMUA: AturanJatah = { maks: 50, jendelaDetik: 15 * 60 };
const BATAS_DAFTAR_IP: AturanJatah = { maks: 10, jendelaDetik: 60 * 60 };
const PESAN_SALAH = "Email atau kata sandi salah.";
const DETIK_BUKTI = 60;
const KEGUNAAN_BUKTI = "masuk-penumpang";

type Konteks = { ip: string | null };

const sebagaiSesi = (p: Pengguna): PenggunaSesi => ({ id: p.id, nama: p.nama, email: p.email, peran: p.peran, versiSesi: p.versiSesi });

// ---------------------------------------------------------------------------
// Bukti masuk
// ---------------------------------------------------------------------------

export function buatBuktiMasuk(akun: Pick<Pengguna, "id" | "versiSesi">, sekarang: Date = new Date()): string {
  const isi = `${akun.id}.${akun.versiSesi}.${Math.floor(sekarang.getTime() / 1000) + DETIK_BUKTI}`;
  return `${isi}.${tandaTangani(KEGUNAAN_BUKTI, isi)}`;
}

/** Dipanggil Auth.js. Null bila bukti palsu, habis, atau akunnya bukan penumpang aktif. */
export async function tukarBuktiMasuk(bukti: string, sekarang: Date = new Date()): Promise<PenggunaSesi | null> {
  const bagian = bukti.split(".");
  if (bagian.length !== 4) return null;
  const [id, versi, habis, tanda] = bagian as [string, string, string, string];
  if (!tandaCocok(KEGUNAAN_BUKTI, `${id}.${versi}.${habis}`, tanda)) return null;
  if (Number(habis) * 1000 <= sekarang.getTime()) return null;
  const [akun] = await db.select().from(pengguna).where(eq(pengguna.id, id));
  if (!akun || !akun.aktif || akun.peran !== "penumpang" || akun.versiSesi !== Number(versi)) return null;
  await db.update(pengguna).set({ masukTerakhirPada: sql`now()` }).where(eq(pengguna.id, akun.id));
  return sebagaiSesi(akun);
}

// ---------------------------------------------------------------------------
// Email dan kata sandi
// ---------------------------------------------------------------------------

const POLA_NAMA = /^[\p{L}\p{M}][\p{L}\p{M} .,'’-]*$/u;

const skemaDaftar = z.object({
  nama: z
    .string({ error: "Nama wajib diisi." })
    .trim()
    .min(2, "Nama minimal 2 huruf.")
    .max(80, "Nama maksimal 80 karakter.")
    .regex(POLA_NAMA, "Nama hanya boleh berisi huruf, spasi, titik, dan tanda hubung.")
    .transform((v) => v.replace(/\s+/g, " ")),
  email: skemaEmail,
  telepon: skemaTelepon,
  sandi: z
    .string({ error: "Kata sandi wajib diisi." })
    .min(SANDI_PENUMPANG_MIN, `Kata sandi minimal ${SANDI_PENUMPANG_MIN} karakter.`)
    .max(PANJANG_SANDI_MAKS, `Kata sandi maksimal ${PANJANG_SANDI_MAKS} karakter.`),
});

/** Membuat akun penumpang. Mengembalikan bukti masuk supaya pendaftar langsung masuk. */
export async function daftarPenumpang(masukan: unknown, konteks: Konteks): Promise<{ bukti: string }> {
  const data = urai(skemaDaftar, masukan);
  const kunciIp = `daftar:ip:${konteks.ip ?? "tidak-diketahui"}`;
  const jatah = await periksaJatah(db, kunciIp, BATAS_DAFTAR_IP);
  if (!jatah.boleh) throw new GalatAturan(`Terlalu banyak pendaftaran dari jaringan ini. Coba lagi dalam ${tulisTunggu(jatah.cobaLagiDetik)}.`);
  await catatPercobaan(db, kunciIp, BATAS_DAFTAR_IP);

  try {
    const [akun] = await db
      .insert(pengguna)
      .values({ nama: data.nama, email: data.email, telepon: data.telepon, kataSandiHash: await hashSandi(data.sandi), peran: "penumpang" })
      .returning();
    return { bukti: buatBuktiMasuk(akun!) };
  } catch (e) {
    const pg = sebagaiGalatPg(e);
    if (pg?.code === KODE_PG.unikDilanggar && pg.constraint_name === "pengguna_email_unik") {
      throw new GalatValidasi({ email: ["Email ini sudah terdaftar. Masuk dengan email itu."] });
    }
    throw e;
  }
}

const skemaMasuk = z.object({
  email: z.string({ error: "Email wajib diisi." }).trim().toLowerCase().min(1, "Email wajib diisi.").max(254, "Email terlalu panjang."),
  sandi: z.string({ error: "Kata sandi wajib diisi." }).min(1, "Kata sandi wajib diisi.").max(PANJANG_SANDI_MAKS, "Kata sandi terlalu panjang."),
});

/** Memeriksa email dan kata sandi penumpang. Email staf dijawab sama dengan sandi salah. */
export async function masukPenumpang(masukan: unknown, konteks: Konteks): Promise<{ bukti: string }> {
  const { email, sandi } = urai(skemaMasuk, masukan);
  const kunciIp = `masuk-penumpang:ip:${konteks.ip ?? "tidak-diketahui"}`;
  // Per email dan per alamat: lima sandi salah dari satu jaringan tidak mengunci pemilik akun di jaringan lain.
  const kunciEmail = `masuk-penumpang:email:${hashToken(email)}:${konteks.ip ?? "tidak-diketahui"}`;
  const kunciEmailSemua = `masuk-penumpang:email-semua:${hashToken(email)}`;

  const jatahIp = await periksaJatah(db, kunciIp, BATAS_IP);
  if (!jatahIp.boleh) throw new GalatAturan(`Terlalu banyak percobaan masuk. Coba lagi dalam ${tulisTunggu(jatahIp.cobaLagiDetik)}.`);
  await catatPercobaan(db, kunciIp, BATAS_IP);
  // Berlaku sama untuk email terdaftar maupun tidak, supaya tidak membocorkan email mana yang ada.
  const jatahEmail = await periksaJatah(db, kunciEmail, BATAS_EMAIL);
  if (!jatahEmail.boleh) throw new GalatAturan(`Terlalu banyak percobaan gagal untuk email ini dari jaringan Anda. Coba lagi dalam ${tulisTunggu(jatahEmail.cobaLagiDetik)}.`);
  const jatahSemua = await periksaJatah(db, kunciEmailSemua, BATAS_EMAIL_SEMUA);
  if (!jatahSemua.boleh) throw new GalatAturan(`Terlalu banyak percobaan gagal untuk email ini. Coba lagi dalam ${tulisTunggu(jatahSemua.cobaLagiDetik)}.`);

  const [akun] = await db.select().from(pengguna).where(eq(pengguna.email, email)).limit(1);
  const sandiBenar = await cocokSandi(sandi, akun?.kataSandiHash);
  if (!akun || !sandiBenar || akun.peran !== "penumpang") {
    await catatPercobaan(db, kunciEmail, BATAS_EMAIL);
    await catatPercobaan(db, kunciEmailSemua, BATAS_EMAIL_SEMUA);
    throw new GalatAturan(PESAN_SALAH, { sandi: [PESAN_SALAH] });
  }
  if (!akun.aktif) throw new GalatAturan("Akun ini dinonaktifkan. Hubungi Horas Trans untuk mengaktifkannya lagi.");
  await hapusJatah(db, kunciEmail);
  return { bukti: buatBuktiMasuk(akun) };
}

// ---------------------------------------------------------------------------
// Google
// ---------------------------------------------------------------------------

export type ProfilGoogle = { sub: string; email: string; emailTerverifikasi: boolean; nama: string | null };
export type HasilGoogle = { ok: true; akun: PenggunaSesi } | { ok: false; kode: "email_belum_verifikasi" | "akun_staf" | "akun_nonaktif" };

const PENYEDIA_GOOGLE = "google";

export function googleAktif(): boolean {
  return Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
}

/**
 * Menyambungkan login Google ke akun penumpang. Dipanggil dari callback `signIn` Auth.js
 * setelah Google memastikan identitasnya.
 *
 * - Akun Google dikenali dari `sub`, bukan dari email, karena email bisa berganti.
 * - Email yang belum diverifikasi Google ditolak: tanpa itu siapa pun bisa mengaku pemilik email.
 * - Bila sudah ada akun bersandi dengan email itu yang emailnya belum pernah terbukti, sandinya
 *   dihapus dan sesi lamanya diputus: akun itu mungkin dibuat orang lain yang menebak email ini.
 */
export async function masukGoogle(profil: ProfilGoogle): Promise<HasilGoogle> {
  if (!profil.emailTerverifikasi) return { ok: false, kode: "email_belum_verifikasi" };
  const email = profil.email.trim().toLowerCase();

  return db.transaction(async (tx): Promise<HasilGoogle> => {
    const [tersambung] = await tx
      .select({ akun: pengguna })
      .from(akunOauth)
      .innerJoin(pengguna, eq(pengguna.id, akunOauth.penggunaId))
      .where(and(eq(akunOauth.penyedia, PENYEDIA_GOOGLE), eq(akunOauth.idPenyedia, profil.sub)));
    let akun = tersambung?.akun;

    if (!akun) {
      const [ada] = await tx.select().from(pengguna).where(eq(pengguna.email, email)).for("update");
      if (ada && ada.peran !== "penumpang") return { ok: false, kode: "akun_staf" };
      if (ada) {
        const belumTerbukti = ada.emailTerverifikasiPada === null && ada.kataSandiHash !== null;
        const [baru] = await tx
          .update(pengguna)
          .set({
            emailTerverifikasiPada: ada.emailTerverifikasiPada ?? sql`now()`,
            ...(belumTerbukti ? { kataSandiHash: null, versiSesi: ada.versiSesi + 1 } : {}),
          })
          .where(eq(pengguna.id, ada.id))
          .returning();
        akun = baru;
      } else {
        const nama = (profil.nama ?? "").trim().slice(0, 80) || email.split("@")[0]!;
        const [baru] = await tx.insert(pengguna).values({ nama, email, peran: "penumpang", emailTerverifikasiPada: sql`now()` }).returning();
        akun = baru;
      }
      await tx.insert(akunOauth).values({ penyedia: PENYEDIA_GOOGLE, idPenyedia: profil.sub, penggunaId: akun!.id });
    }

    if (!akun || akun.peran !== "penumpang") return { ok: false, kode: "akun_staf" };
    if (!akun.aktif) return { ok: false, kode: "akun_nonaktif" };
    await tx.update(pengguna).set({ masukTerakhirPada: sql`now()` }).where(eq(pengguna.id, akun.id));
    return { ok: true, akun: sebagaiSesi(akun) };
  });
}

/** Akun penumpang untuk sebuah akun Google yang sudah tersambung. Dipakai callback `jwt` Auth.js. */
export async function akunDariGoogle(sub: string): Promise<PenggunaSesi | null> {
  const [baris] = await db
    .select({ akun: pengguna })
    .from(akunOauth)
    .innerJoin(pengguna, eq(pengguna.id, akunOauth.penggunaId))
    .where(and(eq(akunOauth.penyedia, PENYEDIA_GOOGLE), eq(akunOauth.idPenyedia, sub)));
  return baris && baris.akun.aktif && baris.akun.peran === "penumpang" ? sebagaiSesi(baris.akun) : null;
}
