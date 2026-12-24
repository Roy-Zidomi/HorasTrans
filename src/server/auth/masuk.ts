/**
 * Login staf dua langkah.
 *
 * Langkah 1: email + kata sandi benar -> dibuat "tantangan" berumur pendek.
 * Langkah 2: tantangan lulus setelah kode TOTP (atau kode pemulihan) benar.
 * Sesi Auth.js hanya dibuat dengan menukar tantangan yang sudah lulus (`tukarTantangan`),
 * jadi tidak ada jalan masuk yang melewati verifikasi dua langkah.
 */
import { randomInt } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, type Tx } from "@/db/klien";
import { kodePemulihan, pengguna, tantanganMasuk, type Pengguna } from "@/db/skema";
import { GalatAturan, GalatValidasi } from "@/lib/galat";
import { catatAudit } from "../audit";
import { PERAN_STAF, type Aktor } from "../izin";
import { urai, z } from "../validasi";
import { catatPercobaan, hapusJatah, periksaJatah, tulisTunggu, type AturanJatah } from "./batas-laju";
import { dekripsi, enkripsi, sidikBerkunci } from "./enkripsi";
import { cocokSandi, hashSandi, PANJANG_SANDI_MAKS, PANJANG_SANDI_MIN } from "./sandi";
import { hashToken, tokenAcak } from "./token";
import { buatRahasiaTotp, cocokTotp, formatRahasia, uriTotp } from "./totp";

export const MENIT_TANTANGAN = 10;
export const MAKS_PERCOBAAN_KODE = 5;
export const JUMLAH_KODE_PEMULIHAN = 8;

/** Lima sandi salah untuk satu email dalam 15 menit menutup email itu sampai jendela habis. */
const BATAS_EMAIL: AturanJatah = { maks: 5, jendelaDetik: 15 * 60 };
/** Dua puluh percobaan dari satu alamat IP dalam 15 menit. */
const BATAS_IP: AturanJatah = { maks: 20, jendelaDetik: 15 * 60 };
/**
 * Sepuluh kode verifikasi salah per akun dalam 15 menit, dihitung lintas tantangan.
 * Tanpa ini, pemilik kata sandi curian bisa memulai tantangan baru terus-menerus untuk menebak kode enam angka.
 */
const BATAS_KODE: AturanJatah = { maks: 10, jendelaDetik: 15 * 60 };
const kunciKode = (penggunaId: string) => `kode:akun:${penggunaId}`;

const PESAN_SALAH = "Email atau kata sandi salah.";
const PESAN_TANTANGAN_HABIS = "Sesi masuk sudah habis. Ulangi dari email dan kata sandi.";

export type Tahap = (typeof tantanganMasuk.$inferSelect)["tahap"];
type Konteks = { ip: string | null };

const SANDI_UMUM = new Set(["1234567890", "0123456789", "password123", "qwertyuiop", "sandisandi", "katasandi123", "horastrans"]);

export const skemaSandiBaru = z
  .string({ error: "Kata sandi baru wajib diisi." })
  .min(PANJANG_SANDI_MIN, `Kata sandi minimal ${PANJANG_SANDI_MIN} karakter.`)
  .max(PANJANG_SANDI_MAKS, `Kata sandi maksimal ${PANJANG_SANDI_MAKS} karakter.`)
  .refine((v) => !SANDI_UMUM.has(v.toLowerCase()), "Kata sandi ini terlalu mudah ditebak. Pakai yang lain.");

function sebagaiAktor(p: Pengguna, ip: string | null): Aktor {
  return { id: p.id, nama: p.nama, email: p.email, peran: p.peran, kotaTugasId: p.kotaTugasId, ip };
}

function tahapKode(p: Pengguna): { tahap: Tahap; rahasiaSementara: string | null } {
  if (p.totpRahasia && p.totpAktifPada) return { tahap: "totp", rahasiaSementara: null };
  return { tahap: "daftar_totp", rahasiaSementara: enkripsi(buatRahasiaTotp()) };
}

// ---------------------------------------------------------------------------
// Langkah 1
// ---------------------------------------------------------------------------

const skemaMasuk = z.object({
  email: z.string({ error: "Email wajib diisi." }).trim().toLowerCase().min(1, "Email wajib diisi.").max(254, "Email terlalu panjang."),
  sandi: z.string({ error: "Kata sandi wajib diisi." }).min(1, "Kata sandi wajib diisi.").max(PANJANG_SANDI_MAKS, "Kata sandi terlalu panjang."),
});

export async function mulaiMasuk(masukan: unknown, konteks: Konteks): Promise<{ token: string; tahap: Tahap }> {
  const { email, sandi } = urai(skemaMasuk, masukan);
  const kunciIp = `masuk:ip:${konteks.ip ?? "tidak-diketahui"}`;
  // Hitungan gagal dipegang per email DAN per alamat. Bila hanya per email, orang luar yang tahu
  // email seorang staf bisa menguncinya kapan saja dengan lima sandi asal. Tebakan dari banyak
  // alamat tetap terbentur langkah kedua (kode verifikasi) dan tercatat di log audit.
  const kunciEmail = `masuk:email:${hashToken(email)}:${konteks.ip ?? "tidak-diketahui"}`;

  const jatahIp = await periksaJatah(db, kunciIp, BATAS_IP);
  if (!jatahIp.boleh) {
    throw new GalatAturan(`Terlalu banyak percobaan masuk. Coba lagi dalam ${tulisTunggu(jatahIp.cobaLagiDetik)}.`);
  }
  await catatPercobaan(db, kunciIp, BATAS_IP);

  // Berlaku sama untuk email terdaftar maupun tidak, supaya tidak membocorkan email mana yang ada.
  const jatahEmail = await periksaJatah(db, kunciEmail, BATAS_EMAIL);
  if (!jatahEmail.boleh) {
    throw new GalatAturan(
      `Terlalu banyak percobaan gagal untuk email ini dari jaringan Anda. Coba lagi dalam ${tulisTunggu(jatahEmail.cobaLagiDetik)}, atau minta admin mengatur ulang kata sandi.`,
    );
  }

  const [akun] = await db.select().from(pengguna).where(eq(pengguna.email, email)).limit(1);
  const sandiBenar = await cocokSandi(sandi, akun?.kataSandiHash);
  const staf = akun && PERAN_STAF.includes(akun.peran) ? akun : null;

  if (!staf || !sandiBenar) {
    await catatPercobaan(db, kunciEmail, BATAS_EMAIL);
    if (staf) {
      await catatAudit(db, sebagaiAktor(staf, konteks.ip), {
        aksi: "masuk_gagal",
        entitas: "akun",
        entitasId: staf.id,
        ringkasan: `Percobaan masuk gagal untuk ${staf.email} (kata sandi salah).`,
      });
    }
    throw new GalatAturan(PESAN_SALAH, { sandi: [PESAN_SALAH] });
  }
  if (!staf.aktif) {
    await catatAudit(db, sebagaiAktor(staf, konteks.ip), {
      aksi: "masuk_gagal",
      entitas: "akun",
      entitasId: staf.id,
      ringkasan: `Percobaan masuk ke akun nonaktif ${staf.email}.`,
    });
    throw new GalatAturan("Akun ini dinonaktifkan. Hubungi admin untuk mengaktifkannya lagi.");
  }

  await hapusJatah(db, kunciEmail);
  const token = tokenAcak();
  const lanjut = staf.wajibGantiSandi ? { tahap: "ganti_sandi" as const, rahasiaSementara: null } : tahapKode(staf);
  await db.transaction(async (tx) => {
    // Satu akun hanya punya satu tantangan yang belum selesai.
    await tx.delete(tantanganMasuk).where(and(eq(tantanganMasuk.penggunaId, staf.id), isNull(tantanganMasuk.dipakaiPada)));
    await tx.insert(tantanganMasuk).values({
      tokenHash: hashToken(token),
      penggunaId: staf.id,
      tahap: lanjut.tahap,
      rahasiaSementara: lanjut.rahasiaSementara,
      kedaluwarsaPada: sql`now() + make_interval(mins => ${MENIT_TANTANGAN})`,
    });
  });
  return { token, tahap: lanjut.tahap };
}

// ---------------------------------------------------------------------------
// Membaca tantangan
// ---------------------------------------------------------------------------

export type KeadaanTantangan = {
  tahap: Tahap;
  nama: string;
  email: string;
  /** Hanya ada pada tahap daftar_totp. */
  totp?: { rahasia: string; rahasiaTerbaca: string; uri: string };
};

async function ambilTantangan(tx: Tx, token: string, kunci: boolean) {
  const kueri = tx
    .select({ tantangan: tantanganMasuk, akun: pengguna })
    .from(tantanganMasuk)
    .innerJoin(pengguna, eq(pengguna.id, tantanganMasuk.penggunaId))
    .where(
      and(
        eq(tantanganMasuk.tokenHash, hashToken(token)),
        isNull(tantanganMasuk.dipakaiPada),
        sql`${tantanganMasuk.kedaluwarsaPada} > now()`,
      ),
    )
    .limit(1);
  const [baris] = await (kunci ? kueri.for("update", { of: tantanganMasuk }) : kueri);
  if (!baris || !baris.akun.aktif || !PERAN_STAF.includes(baris.akun.peran)) return null;
  return baris;
}

/** Keadaan tantangan untuk ditampilkan di langkah 2, atau null bila sudah tidak berlaku. */
export async function bacaTantangan(token: string | null | undefined, penerbit: string): Promise<KeadaanTantangan | null> {
  if (!token) return null;
  const baris = await db.transaction((tx) => ambilTantangan(tx, token, false));
  if (!baris) return null;
  const hasil: KeadaanTantangan = { tahap: baris.tantangan.tahap, nama: baris.akun.nama, email: baris.akun.email };
  if (baris.tantangan.tahap === "daftar_totp" && baris.tantangan.rahasiaSementara) {
    const rahasia = dekripsi(baris.tantangan.rahasiaSementara);
    hasil.totp = { rahasia, rahasiaTerbaca: formatRahasia(rahasia), uri: uriTotp({ rahasia, akun: baris.akun.email, penerbit }) };
  }
  return hasil;
}

/** Menolak verifikasi bila akun ini sudah terlalu sering memasukkan kode salah. */
async function pastikanJatahKode(tx: Tx, penggunaId: string): Promise<void> {
  const jatah = await periksaJatah(tx, kunciKode(penggunaId), BATAS_KODE);
  if (!jatah.boleh) {
    throw new GalatAturan(`Terlalu banyak kode salah untuk akun ini. Coba lagi dalam ${tulisTunggu(jatah.cobaLagiDetik)}.`);
  }
}

/** Menambah hitungan salah; tantangan hangus setelah batas tercapai. */
async function catatKodeSalah(tx: Tx, id: string, penggunaId: string, percobaan: number): Promise<never> {
  await catatPercobaan(tx, kunciKode(penggunaId), BATAS_KODE);
  const baru = percobaan + 1;
  if (baru >= MAKS_PERCOBAAN_KODE) {
    await tx.delete(tantanganMasuk).where(eq(tantanganMasuk.id, id));
    throw new GalatAturan("Kode salah terlalu sering. Ulangi dari email dan kata sandi.");
  }
  await tx.update(tantanganMasuk).set({ percobaan: baru }).where(eq(tantanganMasuk.id, id));
  const sisa = MAKS_PERCOBAAN_KODE - baru;
  throw new GalatValidasi({ kode: [`Kode tidak cocok. Sisa ${sisa} percobaan.`] });
}

/**
 * Galat validasi harus tetap menyimpan hitungan percobaan, jadi transaksi tidak boleh
 * dibatalkan olehnya. Hasil galat dibawa keluar transaksi lalu dilempar ulang.
 */
async function dalamTransaksi<T>(kerja: (tx: Tx) => Promise<T>): Promise<T> {
  const hasil = await db.transaction(async (tx) => {
    try {
      return { ok: true as const, nilai: await kerja(tx) };
    } catch (e) {
      if (e instanceof GalatValidasi || e instanceof GalatAturan) return { ok: false as const, galat: e };
      throw e;
    }
  });
  if (!hasil.ok) throw hasil.galat;
  return hasil.nilai;
}

// ---------------------------------------------------------------------------
// Langkah antara: ganti sandi sementara
// ---------------------------------------------------------------------------

const skemaGantiSandi = z
  .object({ sandiBaru: skemaSandiBaru, ulangi: z.string({ error: "Ulangi kata sandi baru." }) })
  .refine((v) => v.sandiBaru === v.ulangi, { path: ["ulangi"], message: "Kedua kata sandi belum sama." });

export async function gantiSandiAwal(token: string, masukan: unknown, konteks: Konteks): Promise<{ tahap: Tahap }> {
  const { sandiBaru } = urai(skemaGantiSandi, masukan);
  return dalamTransaksi(async (tx) => {
    const baris = await ambilTantangan(tx, token, true);
    if (!baris || baris.tantangan.tahap !== "ganti_sandi") throw new GalatAturan(PESAN_TANTANGAN_HABIS);
    const { akun } = baris;
    if (sandiBaru.toLowerCase() === akun.email || (await cocokSandi(sandiBaru, akun.kataSandiHash))) {
      throw new GalatValidasi({ sandiBaru: ["Kata sandi baru harus berbeda dari kata sandi sementara dan dari email."] });
    }
    const [baru] = await tx
      .update(pengguna)
      .set({ kataSandiHash: await hashSandi(sandiBaru), wajibGantiSandi: false, versiSesi: sql`${pengguna.versiSesi} + 1` })
      .where(eq(pengguna.id, akun.id))
      .returning();
    const lanjut = tahapKode(baru!);
    await tx
      .update(tantanganMasuk)
      .set({ tahap: lanjut.tahap, rahasiaSementara: lanjut.rahasiaSementara, percobaan: 0 })
      .where(eq(tantanganMasuk.id, baris.tantangan.id));
    await catatAudit(tx, sebagaiAktor(akun, konteks.ip), {
      aksi: "keamanan",
      entitas: "akun",
      entitasId: akun.id,
      ringkasan: `${akun.nama} mengganti kata sandi sementara saat masuk pertama.`,
    });
    return { tahap: lanjut.tahap };
  });
}

// ---------------------------------------------------------------------------
// Langkah 2: daftar TOTP atau verifikasi kode
// ---------------------------------------------------------------------------

const ABJAD_PEMULIHAN = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function buatKodePemulihan(): string {
  let kode = "";
  for (let i = 0; i < 10; i++) kode += ABJAD_PEMULIHAN[randomInt(ABJAD_PEMULIHAN.length)];
  return `${kode.slice(0, 5)}-${kode.slice(5)}`;
}

function normalKodePemulihan(kode: string): string | null {
  const bersih = kode.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return bersih.length === 10 ? `${bersih.slice(0, 5)}-${bersih.slice(5)}` : null;
}

/**
 * Kode pemulihan hanya 10 karakter (50 bit): SHA-256 polos atasnya bisa ditebak-coba dari salinan
 * basis data. Yang disimpan adalah sidik berkunci, digarami dengan id akunnya.
 */
const sidikKodePemulihan = (penggunaId: string, kode: string) => sidikBerkunci("kode-pemulihan", `${penggunaId}:${kode}`);

/** Mengganti semua kode pemulihan akun dengan yang baru. Hanya sidiknya yang disimpan. */
export async function terbitkanKodePemulihan(tx: Tx, penggunaId: string): Promise<string[]> {
  const kode = Array.from({ length: JUMLAH_KODE_PEMULIHAN }, buatKodePemulihan);
  await tx.delete(kodePemulihan).where(eq(kodePemulihan.penggunaId, penggunaId));
  await tx.insert(kodePemulihan).values(kode.map((k) => ({ penggunaId, kodeHash: sidikKodePemulihan(penggunaId, k) })));
  return kode;
}

const skemaKode = z.object({ kode: z.string({ error: "Kode wajib diisi." }).trim().min(1, "Kode wajib diisi.").max(20, "Kode terlalu panjang.") });

/** Mengaktifkan verifikasi dua langkah. Mengembalikan kode pemulihan yang hanya ditampilkan sekali. */
export async function konfirmasiDaftarTotp(token: string, masukan: unknown, konteks: Konteks): Promise<{ kodePemulihan: string[] }> {
  const { kode } = urai(skemaKode, masukan);
  return dalamTransaksi(async (tx) => {
    const baris = await ambilTantangan(tx, token, true);
    if (!baris || baris.tantangan.tahap !== "daftar_totp" || !baris.tantangan.rahasiaSementara) {
      throw new GalatAturan(PESAN_TANTANGAN_HABIS);
    }
    await pastikanJatahKode(tx, baris.akun.id);
    const rahasia = dekripsi(baris.tantangan.rahasiaSementara);
    const langkah = cocokTotp(rahasia, kode);
    if (langkah === null) return catatKodeSalah(tx, baris.tantangan.id, baris.akun.id, baris.tantangan.percobaan);

    await tx
      .update(pengguna)
      .set({ totpRahasia: baris.tantangan.rahasiaSementara, totpAktifPada: sql`now()`, totpLangkahTerakhir: langkah })
      .where(eq(pengguna.id, baris.akun.id));
    const kodeBaru = await terbitkanKodePemulihan(tx, baris.akun.id);
    await tx
      .update(tantanganMasuk)
      .set({ tahap: "kode_baru", rahasiaSementara: null, lulusPada: sql`now()` })
      .where(eq(tantanganMasuk.id, baris.tantangan.id));
    await catatAudit(tx, sebagaiAktor(baris.akun, konteks.ip), {
      aksi: "keamanan",
      entitas: "akun",
      entitasId: baris.akun.id,
      ringkasan: `${baris.akun.nama} mengaktifkan verifikasi dua langkah.`,
    });
    return { kodePemulihan: kodeBaru };
  });
}

/** Memeriksa kode TOTP enam angka atau kode pemulihan sekali pakai. */
export async function verifikasiKode(token: string, masukan: unknown, konteks: Konteks): Promise<void> {
  const { kode } = urai(skemaKode, masukan);
  await dalamTransaksi(async (tx) => {
    const baris = await ambilTantangan(tx, token, true);
    if (!baris || baris.tantangan.tahap !== "totp" || !baris.akun.totpRahasia) throw new GalatAturan(PESAN_TANTANGAN_HABIS);
    const { akun, tantangan } = baris;
    await pastikanJatahKode(tx, akun.id);

    const langkah = cocokTotp(dekripsi(akun.totpRahasia!), kode, { langkahTerakhir: akun.totpLangkahTerakhir });
    if (langkah !== null) {
      await tx.update(pengguna).set({ totpLangkahTerakhir: langkah }).where(eq(pengguna.id, akun.id));
    } else {
      const pemulihan = normalKodePemulihan(kode);
      const [terpakai] = pemulihan
        ? await tx
            .update(kodePemulihan)
            .set({ dipakaiPada: sql`now()` })
            .where(
              and(
                eq(kodePemulihan.penggunaId, akun.id),
                // Kode yang terbit sebelum sidik berkunci dipakai masih tersimpan sebagai SHA-256 polos;
                // kode itu tetap berlaku sekali dan hilang saat kode pemulihan diterbitkan ulang.
                inArray(kodePemulihan.kodeHash, [sidikKodePemulihan(akun.id, pemulihan), hashToken(pemulihan)]),
                isNull(kodePemulihan.dipakaiPada),
              ),
            )
            .returning({ id: kodePemulihan.id })
        : [];
      if (!terpakai) return catatKodeSalah(tx, tantangan.id, akun.id, tantangan.percobaan);
      await catatAudit(tx, sebagaiAktor(akun, konteks.ip), {
        aksi: "keamanan",
        entitas: "akun",
        entitasId: akun.id,
        ringkasan: `${akun.nama} masuk memakai kode pemulihan.`,
      });
    }
    await tx.update(tantanganMasuk).set({ lulusPada: sql`now()` }).where(eq(tantanganMasuk.id, tantangan.id));
  });
}

// ---------------------------------------------------------------------------
// Menukar tantangan lulus menjadi sesi (dipanggil Auth.js)
// ---------------------------------------------------------------------------

export type PenggunaSesi = Pick<Pengguna, "id" | "nama" | "email" | "peran" | "versiSesi">;

export async function tukarTantangan(token: string, konteks: Konteks): Promise<PenggunaSesi | null> {
  if (!token) return null;
  return db.transaction(async (tx) => {
    const baris = await ambilTantangan(tx, token, true);
    if (!baris || !baris.tantangan.lulusPada) return null;
    await tx.update(tantanganMasuk).set({ dipakaiPada: sql`now()` }).where(eq(tantanganMasuk.id, baris.tantangan.id));
    await tx.update(pengguna).set({ masukTerakhirPada: sql`now()` }).where(eq(pengguna.id, baris.akun.id));
    await catatAudit(tx, sebagaiAktor(baris.akun, konteks.ip), {
      aksi: "masuk",
      entitas: "akun",
      entitasId: baris.akun.id,
      ringkasan: `${baris.akun.nama} masuk dengan verifikasi dua langkah.`,
    });
    const { id, nama, email, peran, versiSesi } = baris.akun;
    return { id, nama, email, peran, versiSesi };
  });
}

/**
 * Keluar: versi sesi dinaikkan, sehingga cookie sesi yang masih beredar (di perangkat lain
 * atau yang tersalin) langsung tidak berlaku, bukan hanya cookie di peramban ini.
 */
export async function akhiriSemuaSesi(penggunaId: string): Promise<void> {
  await db.update(pengguna).set({ versiSesi: sql`${pengguna.versiSesi} + 1` }).where(eq(pengguna.id, penggunaId));
}

/** Dipanggil worker: membuang tantangan yang sudah habis. */
export async function bersihkanTantangan(): Promise<number> {
  const terhapus = await db
    .delete(tantanganMasuk)
    .where(sql`${tantanganMasuk.kedaluwarsaPada} < now() - interval '1 hour'`)
    .returning({ id: tantanganMasuk.id });
  return terhapus.length;
}
