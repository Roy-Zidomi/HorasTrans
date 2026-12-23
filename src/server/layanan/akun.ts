/**
 * Akun staf dan peran (PRD "Panel admin", O-08).
 *
 * - Tambah: nama, email, peran, kota tugas.
 * - Ubah: peran dan status aktif.
 * - Hapus: dinonaktifkan; admin terakhir tidak bisa dihapus.
 *
 * Akun staf tidak pernah dihapus permanen karena namanya tercatat di log audit.
 */
import { and, asc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db/klien";
import { kodePemulihan, kota, pengguna, type Pengguna, type Peran } from "@/db/skema";
import { bungkusDaftar, PER_HALAMAN, polaCari, type HasilDaftar } from "@/lib/daftar";
import { GalatAturan, GalatTidakDitemukan, GalatValidasi } from "@/lib/galat";
import type { RencanaHapus } from "@/lib/rencana";
import { catatAudit } from "../audit";
import { buatSandiSementara, hashSandi } from "../auth/sandi";
import { LABEL_PERAN, PERAN_STAF, wajibIzin, type Aktor } from "../izin";
import { email, teks, urai, z } from "../validasi";
import { saringAktif, tangkapKembar, type AktorMungkin } from "./bersama";

const PESAN_ADMIN_TERAKHIR = "Ini satu-satunya admin aktif. Jadikan akun lain admin lebih dulu supaya panel tetap bisa dikelola.";

const peranStaf = z.enum(["admin", "loket", "kru", "keuangan"], { error: "Pilih peran." });
const idAkun = z.uuid({ error: "Akun tidak dikenali." });

const kotaTugas = z
  .number({ error: "Pilih kota tugas." })
  .int()
  .positive()
  .nullish()
  .transform((v) => v ?? null);

function periksaKotaTugas(v: { peran: Peran; kotaTugasId: number | null }, ctx: z.RefinementCtx) {
  if (v.peran === "loket" && v.kotaTugasId === null) {
    ctx.addIssue({ code: "custom", path: ["kotaTugasId"], message: "Petugas loket atau agen harus punya kota tugas." });
  }
}

const skemaAkunBaru = z
  .object({ nama: teks("Nama", 80), email, peran: peranStaf, kotaTugasId: kotaTugas })
  .superRefine(periksaKotaTugas);

const skemaAkunUbah = z
  .object({ id: idAkun, peran: peranStaf, kotaTugasId: kotaTugas, aktif: z.boolean({ error: "Status tidak dikenali." }) })
  .superRefine(periksaKotaTugas);

export type BarisAkun = Pick<Pengguna, "id" | "nama" | "email" | "peran" | "aktif" | "kotaTugasId" | "masukTerakhirPada" | "wajibGantiSandi"> & {
  namaKotaTugas: string | null;
  duaLangkah: boolean;
};

const KOLOM_AKUN = {
  id: pengguna.id,
  nama: pengguna.nama,
  email: pengguna.email,
  peran: pengguna.peran,
  aktif: pengguna.aktif,
  kotaTugasId: pengguna.kotaTugasId,
  masukTerakhirPada: pengguna.masukTerakhirPada,
  wajibGantiSandi: pengguna.wajibGantiSandi,
  namaKotaTugas: kota.nama,
  duaLangkah: sql<boolean>`${pengguna.totpAktifPada} IS NOT NULL`,
};

export async function daftarAkun(
  aktor: AktorMungkin,
  saring: { q?: string; peran?: string; status?: string; halaman?: number } = {},
): Promise<HasilDaftar<BarisAkun>> {
  wajibIzin(aktor, "akun:kelola");
  const halaman = saring.halaman ?? 1;
  const aktif = saringAktif(saring.status);
  const peranDipilih = PERAN_STAF.find((p) => p === saring.peran);
  const syarat = and(
    inArray(pengguna.peran, [...PERAN_STAF]),
    saring.q ? or(ilike(pengguna.nama, polaCari(saring.q)), ilike(pengguna.email, polaCari(saring.q))) : undefined,
    peranDipilih ? eq(pengguna.peran, peranDipilih) : undefined,
    aktif === undefined ? undefined : eq(pengguna.aktif, aktif),
  );
  const [baris, total] = await Promise.all([
    db
      .select(KOLOM_AKUN)
      .from(pengguna)
      .leftJoin(kota, eq(kota.id, pengguna.kotaTugasId))
      .where(syarat)
      .orderBy(asc(pengguna.nama))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db.$count(pengguna, syarat),
  ]);
  return bungkusDaftar(baris, total, halaman);
}

export async function ambilAkun(aktor: AktorMungkin, id: string): Promise<BarisAkun> {
  wajibIzin(aktor, "akun:kelola");
  const idSah = urai(idAkun, id);
  const [baris] = await db
    .select(KOLOM_AKUN)
    .from(pengguna)
    .leftJoin(kota, eq(kota.id, pengguna.kotaTugasId))
    .where(and(eq(pengguna.id, idSah), inArray(pengguna.peran, [...PERAN_STAF])));
  if (!baris) throw new GalatTidakDitemukan("Akun");
  return baris;
}

async function pastikanKota(tx: Tx, kotaTugasId: number | null): Promise<string | null> {
  if (kotaTugasId === null) return null;
  const [k] = await tx.select().from(kota).where(eq(kota.id, kotaTugasId));
  if (!k?.aktif) throw new GalatValidasi({ kotaTugasId: ["Kota tugas tidak ada atau sudah nonaktif."] });
  return k.nama;
}

/** Membuat akun staf dengan kata sandi sementara yang hanya ditampilkan sekali kepada admin. */
export async function buatAkun(aktor: AktorMungkin, masukan: unknown): Promise<{ id: string; nama: string; email: string; sandiSementara: string }> {
  wajibIzin(aktor, "akun:kelola");
  const data = urai(skemaAkunBaru, masukan);
  const sandiSementara = buatSandiSementara();
  const kataSandiHash = await hashSandi(sandiSementara);
  try {
    return await db.transaction(async (tx) => {
      const namaKota = await pastikanKota(tx, data.kotaTugasId);
      const [baru] = await tx
        .insert(pengguna)
        .values({ nama: data.nama, email: data.email, peran: data.peran, kotaTugasId: data.kotaTugasId, kataSandiHash, wajibGantiSandi: true })
        .returning();
      await catatAudit(tx, aktor, {
        aksi: "tambah",
        entitas: "akun",
        entitasId: baru!.id,
        ringkasan: `Menambah akun ${baru!.nama} (${baru!.email}) sebagai ${LABEL_PERAN[baru!.peran]}.`,
        sesudah: { nama: baru!.nama, email: baru!.email, peran: baru!.peran, kotaTugas: namaKota },
      });
      return { id: baru!.id, nama: baru!.nama, email: baru!.email, sandiSementara };
    });
  } catch (e) {
    tangkapKembar(e, "pengguna_email_unik", "email", "Email ini sudah dipakai akun lain.");
  }
}

/** Memastikan masih ada admin aktif selain akun ini. Kunci baris mencegah dua perubahan bersamaan lolos. */
async function pastikanBukanAdminTerakhir(tx: Tx, akun: Pengguna): Promise<void> {
  if (akun.peran !== "admin" || !akun.aktif) return;
  const lain = await tx
    .select({ id: pengguna.id })
    .from(pengguna)
    .where(and(eq(pengguna.peran, "admin"), eq(pengguna.aktif, true), ne(pengguna.id, akun.id)))
    .for("update");
  if (lain.length === 0) throw new GalatAturan(PESAN_ADMIN_TERAKHIR);
}

async function ambilUntukUbah(tx: Tx, id: string): Promise<Pengguna> {
  const [akun] = await tx
    .select()
    .from(pengguna)
    .where(and(eq(pengguna.id, id), inArray(pengguna.peran, [...PERAN_STAF])))
    .for("update");
  if (!akun) throw new GalatTidakDitemukan("Akun");
  return akun;
}

/** Mengubah peran, kota tugas, dan status aktif. Sesi akun itu langsung tidak berlaku. */
export async function ubahAkun(aktor: AktorMungkin, masukan: unknown): Promise<{ id: string; pesan: string }> {
  wajibIzin(aktor, "akun:kelola");
  const data = urai(skemaAkunUbah, masukan);
  return db.transaction(async (tx) => {
    const lama = await ambilUntukUbah(tx, data.id);
    const turunPeran = lama.peran === "admin" && data.peran !== "admin";
    const dinonaktifkan = lama.aktif && !data.aktif;
    if (lama.id === (aktor as Aktor).id && (turunPeran || dinonaktifkan)) {
      throw new GalatAturan("Anda tidak bisa menurunkan peran atau menonaktifkan akun sendiri. Minta admin lain melakukannya.");
    }
    if (turunPeran || dinonaktifkan) await pastikanBukanAdminTerakhir(tx, lama);
    const namaKota = await pastikanKota(tx, data.kotaTugasId);

    const berubah = lama.peran !== data.peran || lama.aktif !== data.aktif || lama.kotaTugasId !== data.kotaTugasId;
    if (!berubah) return { id: lama.id, pesan: `Akun ${lama.nama} tidak berubah` };

    await tx
      .update(pengguna)
      .set({ peran: data.peran, kotaTugasId: data.kotaTugasId, aktif: data.aktif, versiSesi: sql`${pengguna.versiSesi} + 1` })
      .where(eq(pengguna.id, lama.id));
    const [kotaLama] = lama.kotaTugasId ? await tx.select({ nama: kota.nama }).from(kota).where(eq(kota.id, lama.kotaTugasId)) : [];
    const bagian: string[] = [];
    if (lama.peran !== data.peran) bagian.push(`peran dari ${LABEL_PERAN[lama.peran]} menjadi ${LABEL_PERAN[data.peran]}`);
    if (lama.kotaTugasId !== data.kotaTugasId) bagian.push(`kota tugas menjadi ${namaKota ?? "tidak ada"}`);
    if (lama.aktif !== data.aktif) bagian.push(data.aktif ? "status menjadi aktif" : "status menjadi nonaktif");
    await catatAudit(tx, aktor, {
      aksi: lama.aktif !== data.aktif ? (data.aktif ? "aktifkan" : "nonaktifkan") : "ubah",
      entitas: "akun",
      entitasId: lama.id,
      ringkasan: `Mengubah akun ${lama.nama}: ${bagian.join(", ")}.`,
      sebelum: { peran: lama.peran, kotaTugas: kotaLama?.nama ?? null, aktif: lama.aktif },
      sesudah: { peran: data.peran, kotaTugas: namaKota, aktif: data.aktif },
    });
    return { id: lama.id, pesan: `Akun ${lama.nama} disimpan` };
  });
}

function rencanaAkun(akun: Pengguna, aktorId: string, adminLain: number): RencanaHapus {
  if (!akun.aktif) {
    return { cara: "tolak", judul: `${akun.nama} sudah nonaktif`, penjelasan: "Akun staf tidak dihapus permanen karena namanya tercatat di log audit." };
  }
  if (akun.id === aktorId) {
    return { cara: "tolak", judul: "Ini akun Anda sendiri", penjelasan: "Anda tidak bisa menonaktifkan akun sendiri. Minta admin lain melakukannya." };
  }
  if (akun.peran === "admin" && adminLain === 0) {
    return { cara: "tolak", judul: "Admin terakhir tidak bisa dihapus", penjelasan: PESAN_ADMIN_TERAKHIR };
  }
  return {
    cara: "nonaktifkan",
    judul: `Nonaktifkan akun ${akun.nama}?`,
    penjelasan: "Akun staf tidak dihapus permanen karena namanya tercatat di log audit. Akun nonaktif tidak bisa masuk, dan sesi yang sedang berjalan langsung berakhir.",
  };
}

async function hitungAdminLain(tx: Tx, id: string): Promise<number> {
  return tx.$count(pengguna, and(eq(pengguna.peran, "admin"), eq(pengguna.aktif, true), ne(pengguna.id, id)));
}

export async function rencanaHapusAkun(aktor: AktorMungkin, id: string): Promise<RencanaHapus> {
  wajibIzin(aktor, "akun:kelola");
  const idSah = urai(idAkun, id);
  return db.transaction(async (tx) => {
    const [akun] = await tx.select().from(pengguna).where(and(eq(pengguna.id, idSah), inArray(pengguna.peran, [...PERAN_STAF])));
    if (!akun) throw new GalatTidakDitemukan("Akun");
    return rencanaAkun(akun, aktor.id, await hitungAdminLain(tx, idSah));
  });
}

/** "Hapus" akun staf berarti menonaktifkannya. Admin aktif terakhir ditolak. */
export async function hapusAkun(aktor: AktorMungkin, id: string): Promise<{ cara: "nonaktifkan"; pesan: string }> {
  wajibIzin(aktor, "akun:kelola");
  const idSah = urai(idAkun, id);
  return db.transaction(async (tx) => {
    const akun = await ambilUntukUbah(tx, idSah);
    await pastikanBukanAdminTerakhir(tx, akun);
    const rencana = rencanaAkun(akun, aktor.id, await hitungAdminLain(tx, idSah));
    if (rencana.cara === "tolak") throw new GalatAturan(rencana.penjelasan);
    await tx.update(pengguna).set({ aktif: false, versiSesi: sql`${pengguna.versiSesi} + 1` }).where(eq(pengguna.id, akun.id));
    await catatAudit(tx, aktor, {
      aksi: "nonaktifkan",
      entitas: "akun",
      entitasId: akun.id,
      ringkasan: `Menonaktifkan akun ${akun.nama} (${LABEL_PERAN[akun.peran]}).`,
      sebelum: { aktif: true },
      sesudah: { aktif: false },
    });
    return { cara: "nonaktifkan" as const, pesan: `Akun ${akun.nama} dinonaktifkan` };
  });
}

/** Membuat kata sandi sementara baru. Akun harus menggantinya saat masuk berikutnya. */
export async function aturUlangSandi(aktor: AktorMungkin, id: string): Promise<{ nama: string; email: string; sandiSementara: string }> {
  wajibIzin(aktor, "akun:kelola");
  const idSah = urai(idAkun, id);
  const sandiSementara = buatSandiSementara();
  const kataSandiHash = await hashSandi(sandiSementara);
  return db.transaction(async (tx) => {
    const akun = await ambilUntukUbah(tx, idSah);
    await tx
      .update(pengguna)
      .set({ kataSandiHash, wajibGantiSandi: true, versiSesi: sql`${pengguna.versiSesi} + 1` })
      .where(eq(pengguna.id, akun.id));
    await catatAudit(tx, aktor, {
      aksi: "keamanan",
      entitas: "akun",
      entitasId: akun.id,
      ringkasan: `Mengatur ulang kata sandi akun ${akun.nama}.`,
    });
    return { nama: akun.nama, email: akun.email, sandiSementara };
  });
}

/** Menghapus verifikasi dua langkah akun (ponsel hilang). Akun mendaftar ulang saat masuk berikutnya. */
export async function aturUlangDuaLangkah(aktor: AktorMungkin, id: string): Promise<{ pesan: string }> {
  wajibIzin(aktor, "akun:kelola");
  const idSah = urai(idAkun, id);
  return db.transaction(async (tx) => {
    const akun = await ambilUntukUbah(tx, idSah);
    if (!akun.totpAktifPada) {
      throw new GalatAturan(`${akun.nama} belum menyiapkan verifikasi dua langkah, jadi tidak ada yang perlu diatur ulang.`);
    }
    await tx
      .update(pengguna)
      .set({ totpRahasia: null, totpAktifPada: null, totpLangkahTerakhir: null, versiSesi: sql`${pengguna.versiSesi} + 1` })
      .where(eq(pengguna.id, akun.id));
    await tx.delete(kodePemulihan).where(eq(kodePemulihan.penggunaId, akun.id));
    await catatAudit(tx, aktor, {
      aksi: "keamanan",
      entitas: "akun",
      entitasId: akun.id,
      ringkasan: `Mengatur ulang verifikasi dua langkah akun ${akun.nama}.`,
    });
    return { pesan: `Verifikasi dua langkah ${akun.nama} diatur ulang. Akun itu mendaftar ulang saat masuk berikutnya` };
  });
}
