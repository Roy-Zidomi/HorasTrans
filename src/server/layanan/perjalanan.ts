/**
 * Pembangkit perjalanan: jadwal berulang menjadi perjalanan bertanggal (O-02).
 *
 * Satu fungsi murni menghitung rencana (`rencanakanSinkron`), satu lagi menerapkannya.
 * Rencana yang sama dipakai untuk pratinjau di form jadwal, penyimpanan, dan worker harian.
 *
 * Aturan:
 * - Perjalanan yang sudah berangkat tidak pernah disentuh.
 * - Perjalanan dengan tiket aktif tidak diubah dan tidak dihapus (dilaporkan sebagai "dibiarkan").
 *   Mengubah perjalanan bertiket dilakukan lewat ganti bus atau batalkan perjalanan, yang
 *   memberi tahu penumpangnya (O-05, src/server/layanan/operasi.ts).
 * - Bus yang diganti dengan tangan (`bus_manual`) tidak dikembalikan ke giliran jadwal.
 * - Perjalanan yang pernah punya tiket (kedaluwarsa atau dibatalkan) tidak dihapus; bila
 *   tidak lagi dijadwalkan, statusnya menjadi dibatalkan supaya riwayat tetap utuh.
 * - Satu bus tidak boleh berada di dua perjalanan yang waktunya bertabrakan.
 */
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, ne, sql } from "drizzle-orm";
import { db, type DbAtauTx, type Tx } from "@/db/klien";
import { bus, jadwal, jadwalBus, kelas, kota, perjalanan, perjalananKota, rute, ruteKota } from "@/db/skema";
import { bungkusDaftar, PER_HALAMAN, polaCari, type HasilDaftar } from "@/lib/daftar";
import { GalatAturan, GalatTidakDitemukan } from "@/lib/galat";
import { formatJam, formatTanggal, hariIniWib, hariIso, rentangTanggal, selisihHari, tambahHari, tambahMenit, wibKeUtc } from "@/lib/waktu";
import { wajibIzin } from "../izin";
import type { AktorMungkin } from "./bersama";

/** Jadwal tanpa batas akhir: perjalanan disiapkan sejauh ini ke depan, lalu diperpanjang worker tiap hari. */
export const HARI_CAKRAWALA = 90;
/** Masa berlaku jadwal yang punya tanggal akhir paling lama setahun; semuanya langsung dibuat. */
export const HARI_MAKS_MASA_BERLAKU = 366;

export type DataJadwal = {
  ruteId: number;
  jamBerangkat: string;
  hariOperasi: number[];
  berlakuDari: string;
  berlakuSampai: string | null;
  aktif: boolean;
  busIds: number[];
};

export type Perhentian = { kotaId: number; menitTempuh: number; menitSinggah: number };
export type WaktuKota = { urutan: number; kotaId: number; tiba: Date | null; berangkat: Date | null };

/** Jam tiba dan berangkat di tiap kota untuk satu tanggal berangkat (WIB). */
export function hitungWaktuKota(perhentian: Perhentian[], tanggal: string, jamBerangkat: string): { berangkat: Date; tiba: Date; kota: WaktuKota[] } {
  const awal = wibKeUtc(tanggal, jamBerangkat);
  const hasil: WaktuKota[] = [];
  let pergi = awal;
  let tiba = awal;
  perhentian.forEach((p, i) => {
    if (i === 0) {
      hasil.push({ urutan: 0, kotaId: p.kotaId, tiba: null, berangkat: awal });
      return;
    }
    tiba = tambahMenit(pergi, p.menitTempuh);
    const terakhir = i === perhentian.length - 1;
    pergi = terakhir ? tiba : tambahMenit(tiba, p.menitSinggah);
    hasil.push({ urutan: i, kotaId: p.kotaId, tiba, berangkat: terakhir ? null : pergi });
  });
  return { berangkat: awal, tiba, kota: hasil };
}

/** Total menit dari kota pertama sampai kota terakhir, termasuk singgah. */
export function menitTotal(perhentian: Perhentian[]): number {
  return perhentian.reduce((jumlah, p, i) => jumlah + p.menitTempuh + (i > 0 && i < perhentian.length - 1 ? p.menitSinggah : 0), 0);
}

/** Tanggal operasi jadwal mulai hari ini sampai akhir masa berlaku atau cakrawala. */
export function tanggalOperasi(data: Pick<DataJadwal, "hariOperasi" | "berlakuDari" | "berlakuSampai" | "aktif">, hariIni: string): string[] {
  if (!data.aktif) return [];
  const mulai = data.berlakuDari > hariIni ? data.berlakuDari : hariIni;
  const akhir = data.berlakuSampai ?? tambahHari(hariIni, HARI_CAKRAWALA);
  if (akhir < mulai) return [];
  const hari = new Set(data.hariOperasi);
  return [...rentangTanggal(mulai, akhir)].filter((t) => hari.has(hariIso(t)));
}

/** Bus bergilir tiap hari menurut urutan, dihitung dari tanggal mulai berlaku. */
export function busUntukTanggal(busIds: number[], berlakuDari: string, tanggal: string): number {
  const n = busIds.length;
  const indeks = ((selisihHari(berlakuDari, tanggal) % n) + n) % n;
  return busIds[indeks]!;
}

type Target = { tanggal: string; busId: number; berangkat: Date; tiba: Date; kota: WaktuKota[] };

export type Bentrok = { tanggal: string; nomorPolisi: string; denganJadwal: string; berangkat: Date; tiba: Date };

export type RencanaSinkron = {
  buat: Target[];
  ubah: { id: number; target: Target; tulisUlangKota: boolean }[];
  hapus: number[];
  batalkan: number[];
  /** Perjalanan mendatang yang tidak diubah karena masih punya tiket. */
  dibiarkan: { id: number; tanggal: string; tiketAktif: number }[];
  bentrok: Bentrok[];
};

export type HasilSinkron = { dibuat: number; diubah: number; dihapus: number; dibatalkan: number; dibiarkan: number; tiketDibiarkan: number };

function tandaKota(daftar: { urutan: number; kotaId: number; tiba: Date | null; berangkat: Date | null }[], denganWaktu: boolean): string {
  return [...daftar]
    .sort((a, b) => a.urutan - b.urutan)
    .map((k) => (denganWaktu ? `${k.kotaId}@${k.tiba?.getTime() ?? ""}@${k.berangkat?.getTime() ?? ""}` : String(k.kotaId)))
    .join("|");
}

/**
 * Menghitung apa yang harus dilakukan supaya perjalanan mendatang cocok dengan jadwal.
 * `jadwalId` null berarti jadwal belum disimpan (pratinjau jadwal baru).
 */
export async function rencanakanSinkron(dbx: DbAtauTx, jadwalId: number | null, data: DataJadwal, sekarang: Date = new Date()): Promise<RencanaSinkron> {
  const hariIni = hariIniWib(sekarang);
  const perhentian = await dbx
    .select({ kotaId: ruteKota.kotaId, menitTempuh: ruteKota.menitTempuh, menitSinggah: ruteKota.menitSinggah })
    .from(ruteKota)
    .where(eq(ruteKota.ruteId, data.ruteId))
    .orderBy(asc(ruteKota.urutan));

  const target = new Map<string, Target>();
  if (perhentian.length >= 2 && data.busIds.length > 0) {
    for (const tanggal of tanggalOperasi(data, hariIni)) {
      const waktu = hitungWaktuKota(perhentian, tanggal, data.jamBerangkat);
      if (waktu.berangkat <= sekarang) continue; // sudah lewat hari ini
      target.set(tanggal, { tanggal, busId: busUntukTanggal(data.busIds, data.berlakuDari, tanggal), ...waktu });
    }
  }

  const rencana: RencanaSinkron = { buat: [], ubah: [], hapus: [], batalkan: [], dibiarkan: [], bentrok: [] };
  const tetap: { busId: number; berangkat: Date; tiba: Date; tanggal: string }[] = [];

  if (jadwalId !== null) {
    const ada = await dbx
      .select({
        id: perjalanan.id,
        tanggal: perjalanan.tanggal,
        busId: perjalanan.busId,
        ruteId: perjalanan.ruteId,
        berangkat: perjalanan.berangkatPada,
        tiba: perjalanan.tibaPada,
        status: perjalanan.status,
        busManual: perjalanan.busManual,
        tiketAktif: sql<number>`(SELECT count(*)::int FROM tiket t WHERE t.perjalanan_id = "perjalanan"."id" AND t.status IN ('terkunci', 'terjual'))`,
        tiketSemua: sql<number>`(SELECT count(*)::int FROM tiket t WHERE t.perjalanan_id = "perjalanan"."id")`,
      })
      .from(perjalanan)
      .where(and(eq(perjalanan.jadwalId, jadwalId), gt(perjalanan.berangkatPada, sekarang)));
    const idAda = ada.map((p) => p.id);
    const kotaAda = idAda.length
      ? await dbx.select().from(perjalananKota).where(inArray(perjalananKota.perjalananId, idAda))
      : [];
    const kotaPer = new Map<number, typeof kotaAda>();
    for (const k of kotaAda) kotaPer.set(k.perjalananId, [...(kotaPer.get(k.perjalananId) ?? []), k]);

    for (const p of ada) {
      const menurutJadwal = target.get(p.tanggal);
      // Bus pengganti yang dipilih admin (O-05) dipertahankan; jam dan kota tetap mengikuti jadwal.
      const t = menurutJadwal && p.busManual ? { ...menurutJadwal, busId: p.busId } : menurutJadwal;
      target.delete(p.tanggal);
      // Perjalanan yang sudah dibatalkan tidak dihidupkan lagi oleh pembangkit.
      if (p.status === "dibatalkan") continue;

      const kotaLama = (kotaPer.get(p.id) ?? []).map((k) => ({ urutan: k.urutan, kotaId: k.kotaId, tiba: k.tibaPada, berangkat: k.berangkatPada }));
      if (!t) {
        if (p.tiketAktif > 0) {
          rencana.dibiarkan.push({ id: p.id, tanggal: p.tanggal, tiketAktif: p.tiketAktif });
          tetap.push(p);
        } else if (p.tiketSemua > 0) rencana.batalkan.push(p.id);
        else rencana.hapus.push(p.id);
        continue;
      }
      const sama =
        p.busId === t.busId &&
        p.ruteId === data.ruteId &&
        p.berangkat.getTime() === t.berangkat.getTime() &&
        p.tiba.getTime() === t.tiba.getTime() &&
        tandaKota(kotaLama, true) === tandaKota(t.kota, true);
      if (sama) {
        tetap.push(p);
        continue;
      }
      const urutanSama = tandaKota(kotaLama, false) === tandaKota(t.kota, false);
      if (p.tiketAktif > 0 || (p.tiketSemua > 0 && !urutanSama)) {
        rencana.dibiarkan.push({ id: p.id, tanggal: p.tanggal, tiketAktif: p.tiketAktif });
        tetap.push(p);
        continue;
      }
      // Tanpa tiket sama sekali: kota boleh ditulis ulang. Dengan tiket lama: hanya jamnya yang diperbarui.
      rencana.ubah.push({ id: p.id, target: t, tulisUlangKota: p.tiketSemua === 0 });
    }
  }
  rencana.buat.push(...target.values());

  rencana.bentrok = await cariBentrok(dbx, jadwalId, rencana, tetap);
  return rencana;
}

async function cariBentrok(
  dbx: DbAtauTx,
  jadwalId: number | null,
  rencana: RencanaSinkron,
  tetap: { busId: number; berangkat: Date; tiba: Date; tanggal: string }[],
): Promise<Bentrok[]> {
  const usulan = [...rencana.buat, ...rencana.ubah.map((u) => u.target)];
  if (usulan.length === 0) return [];
  const busIds = [...new Set(usulan.map((u) => u.busId))];
  const awal = new Date(Math.min(...usulan.map((u) => u.berangkat.getTime())));
  const akhir = new Date(Math.max(...usulan.map((u) => u.tiba.getTime())));

  const [lain, daftarBus] = await Promise.all([
    dbx
      .select({ busId: perjalanan.busId, berangkat: perjalanan.berangkatPada, tiba: perjalanan.tibaPada, jadwal: jadwal.nama })
      .from(perjalanan)
      .innerJoin(jadwal, eq(jadwal.id, perjalanan.jadwalId))
      .where(
        and(
          inArray(perjalanan.busId, busIds),
          ne(perjalanan.status, "dibatalkan"),
          gt(perjalanan.tibaPada, awal),
          lt(perjalanan.berangkatPada, akhir),
          jadwalId === null ? undefined : ne(perjalanan.jadwalId, jadwalId),
        ),
      ),
    dbx.select({ id: bus.id, nomorPolisi: bus.nomorPolisi }).from(bus).where(inArray(bus.id, busIds)),
  ]);
  const nomor = new Map(daftarBus.map((b) => [b.id, b.nomorPolisi]));

  // Pembanding: perjalanan jadwal lain, perjalanan jadwal ini yang tidak berubah, dan usulan lain.
  type Selang = { busId: number; berangkat: Date; tiba: Date; label: string; usulan?: Target };
  const perBus = new Map<number, Selang[]>();
  const tambah = (s: Selang) => perBus.set(s.busId, [...(perBus.get(s.busId) ?? []), s]);
  lain.forEach((l) => tambah({ busId: l.busId, berangkat: l.berangkat, tiba: l.tiba, label: l.jadwal }));
  tetap.forEach((t) => tambah({ busId: t.busId, berangkat: t.berangkat, tiba: t.tiba, label: "jadwal ini" }));
  usulan.forEach((u) => tambah({ busId: u.busId, berangkat: u.berangkat, tiba: u.tiba, label: "jadwal ini", usulan: u }));

  const bentrok: Bentrok[] = [];
  for (const [busId, daftar] of perBus) {
    daftar.sort((a, b) => a.berangkat.getTime() - b.berangkat.getTime());
    for (let i = 0; i < daftar.length; i++) {
      for (let j = i + 1; j < daftar.length && daftar[j]!.berangkat < daftar[i]!.tiba; j++) {
        const a = daftar[i]!;
        const b = daftar[j]!;
        const baru = a.usulan ?? b.usulan;
        if (!baru) continue; // dua perjalanan lama: bukan urusan rencana ini
        const lawan = a.usulan === baru ? b : a;
        bentrok.push({ tanggal: baru.tanggal, nomorPolisi: nomor.get(busId) ?? "", denganJadwal: lawan.label, berangkat: lawan.berangkat, tiba: lawan.tiba });
      }
    }
  }
  return bentrok.sort((a, b) => a.tanggal.localeCompare(b.tanggal));
}

export function tulisBentrok(daftar: Bentrok[]): string {
  const contoh = daftar
    .slice(0, 3)
    .map((b) => `bus ${b.nomorPolisi} pada ${formatTanggal(b.tanggal)} sudah dipakai ${b.denganJadwal === "jadwal ini" ? "jadwal ini" : `jadwal ${b.denganJadwal}`} (${formatJam(b.berangkat)}–${formatJam(b.tiba)})`);
  const lebih = daftar.length > 3 ? `, dan ${daftar.length - 3} bentrokan lain` : "";
  return `${contoh.join("; ")}${lebih}`;
}

const POTONG = 200;

/** Menulis rencana ke basis data. Harus dipanggil di dalam transaksi. */
export async function terapkanSinkron(tx: Tx, jadwalId: number, ruteId: number, rencana: RencanaSinkron): Promise<HasilSinkron> {
  // Banyak perjalanan bergeser sekaligus; pemeriksaan bentrok bus dilakukan di akhir transaksi.
  await tx.execute(sql`SET CONSTRAINTS perjalanan_bus_tidak_bentrok DEFERRED`);

  if (rencana.hapus.length) await tx.delete(perjalanan).where(inArray(perjalanan.id, rencana.hapus));
  if (rencana.batalkan.length) await tx.update(perjalanan).set({ status: "dibatalkan" }).where(inArray(perjalanan.id, rencana.batalkan));

  for (const { id, target, tulisUlangKota } of rencana.ubah) {
    await tx
      .update(perjalanan)
      .set({ busId: target.busId, ruteId, berangkatPada: target.berangkat, tibaPada: target.tiba })
      .where(eq(perjalanan.id, id));
    if (tulisUlangKota) {
      await tx.delete(perjalananKota).where(eq(perjalananKota.perjalananId, id));
      await tx.insert(perjalananKota).values(target.kota.map((k) => ({ perjalananId: id, urutan: k.urutan, kotaId: k.kotaId, tibaPada: k.tiba, berangkatPada: k.berangkat })));
    } else {
      for (const k of target.kota) {
        await tx
          .update(perjalananKota)
          .set({ tibaPada: k.tiba, berangkatPada: k.berangkat })
          .where(and(eq(perjalananKota.perjalananId, id), eq(perjalananKota.urutan, k.urutan)));
      }
    }
  }

  for (let i = 0; i < rencana.buat.length; i += POTONG) {
    const potongan = rencana.buat.slice(i, i + POTONG);
    const baru = await tx
      .insert(perjalanan)
      .values(potongan.map((t) => ({ jadwalId, ruteId, busId: t.busId, tanggal: t.tanggal, berangkatPada: t.berangkat, tibaPada: t.tiba })))
      .returning({ id: perjalanan.id, tanggal: perjalanan.tanggal });
    const idPer = new Map(baru.map((b) => [b.tanggal, b.id]));
    await tx.insert(perjalananKota).values(
      potongan.flatMap((t) =>
        t.kota.map((k) => ({ perjalananId: idPer.get(t.tanggal)!, urutan: k.urutan, kotaId: k.kotaId, tibaPada: k.tiba, berangkatPada: k.berangkat })),
      ),
    );
  }

  // Bentrok yang lolos dari pemeriksaan awal (misalnya perubahan bersamaan) tertangkap di sini.
  await tx.execute(sql`SET CONSTRAINTS perjalanan_bus_tidak_bentrok IMMEDIATE`);

  return {
    dibuat: rencana.buat.length,
    diubah: rencana.ubah.length,
    dihapus: rencana.hapus.length,
    dibatalkan: rencana.batalkan.length,
    dibiarkan: rencana.dibiarkan.length,
    tiketDibiarkan: rencana.dibiarkan.reduce((n, d) => n + d.tiketAktif, 0),
  };
}

export async function muatDataJadwal(dbx: DbAtauTx, jadwalId: number): Promise<{ data: DataJadwal; nama: string } | null> {
  const [j] = await dbx.select().from(jadwal).where(eq(jadwal.id, jadwalId));
  if (!j) return null;
  const daftarBus = await dbx.select({ busId: jadwalBus.busId }).from(jadwalBus).where(eq(jadwalBus.jadwalId, jadwalId)).orderBy(asc(jadwalBus.urutan));
  return {
    nama: j.nama,
    data: {
      ruteId: j.ruteId,
      jamBerangkat: j.jamBerangkat,
      hariOperasi: j.hariOperasi,
      berlakuDari: j.berlakuDari,
      berlakuSampai: j.berlakuSampai,
      aktif: j.aktif,
      busIds: daftarBus.map((b) => b.busId),
    },
  };
}

/** Menyamakan perjalanan mendatang dengan jadwal yang tersimpan. Melempar GalatAturan bila bus bentrok. */
export async function sinkronkanJadwal(tx: Tx, jadwalId: number, sekarang: Date = new Date()): Promise<HasilSinkron> {
  const muatan = await muatDataJadwal(tx, jadwalId);
  if (!muatan) throw new GalatTidakDitemukan("Jadwal");
  const rencana = await rencanakanSinkron(tx, jadwalId, muatan.data, sekarang);
  if (rencana.bentrok.length > 0) {
    throw new GalatAturan(`Jadwal ${muatan.nama} membuat bus bentrok: ${tulisBentrok(rencana.bentrok)}.`, {
      busIds: [`Bus bentrok dengan perjalanan lain: ${tulisBentrok(rencana.bentrok)}.`],
    });
  }
  return terapkanSinkron(tx, jadwalId, muatan.data.ruteId, rencana);
}

/**
 * Dipanggil worker tiap hari: memperpanjang perjalanan jadwal aktif sampai cakrawala.
 * Tiap jadwal memakai transaksinya sendiri supaya satu jadwal bermasalah tidak menahan yang lain.
 */
export async function perpanjangSemuaJadwal(sekarang: Date = new Date()): Promise<{ jadwal: number; dibuat: number; gagal: { id: number; pesan: string }[] }> {
  const aktif = await db.select({ id: jadwal.id }).from(jadwal).where(eq(jadwal.aktif, true)).orderBy(asc(jadwal.id));
  let dibuat = 0;
  const gagal: { id: number; pesan: string }[] = [];
  for (const j of aktif) {
    try {
      const hasil = await db.transaction((tx) => sinkronkanJadwal(tx, j.id, sekarang));
      dibuat += hasil.dibuat;
    } catch (e) {
      gagal.push({ id: j.id, pesan: e instanceof Error ? e.message : String(e) });
    }
  }
  return { jadwal: aktif.length, dibuat, gagal };
}

// ---------------------------------------------------------------------------
// Daftar perjalanan untuk panel admin
// ---------------------------------------------------------------------------

export type BarisPerjalanan = {
  id: number;
  tanggal: string;
  berangkat: Date;
  tiba: Date;
  status: "terjadwal" | "dibatalkan";
  jadwalId: number;
  namaJadwal: string;
  namaRute: string;
  nomorPolisi: string;
  namaKelas: string;
  kursi: number;
  terisi: number;
  kota: { urutan: number; nama: string; tiba: Date | null; berangkat: Date | null }[];
};

export type SaringPerjalanan = { q?: string; dari?: string; sampai?: string; ruteId?: number | null; jadwalId?: number | null; busId?: number | null; status?: string; halaman?: number };

export async function daftarPerjalanan(aktor: AktorMungkin, saring: SaringPerjalanan = {}): Promise<HasilDaftar<BarisPerjalanan>> {
  wajibIzin(aktor, "master:lihat");
  const halaman = saring.halaman ?? 1;
  const syarat = and(
    // Pencarian teks: nama jadwal, nama rute, atau nomor polisi (dengan atau tanpa spasi).
    saring.q
      ? sql`EXISTS (
          SELECT 1 FROM jadwal j JOIN rute r ON r.id = "perjalanan"."rute_id" JOIN bus b ON b.id = "perjalanan"."bus_id"
          WHERE j.id = "perjalanan"."jadwal_id"
            AND (j.nama ILIKE ${polaCari(saring.q)} OR r.nama ILIKE ${polaCari(saring.q)}
              OR replace(b.nomor_polisi, ' ', '') ILIKE ${polaCari(saring.q.replace(/\s/g, ""))})
        )`
      : undefined,
    saring.dari ? gte(perjalanan.tanggal, saring.dari) : undefined,
    saring.sampai ? lte(perjalanan.tanggal, saring.sampai) : undefined,
    saring.ruteId ? eq(perjalanan.ruteId, saring.ruteId) : undefined,
    saring.jadwalId ? eq(perjalanan.jadwalId, saring.jadwalId) : undefined,
    saring.busId ? eq(perjalanan.busId, saring.busId) : undefined,
    saring.status === "terjadwal" || saring.status === "dibatalkan" ? eq(perjalanan.status, saring.status) : undefined,
  );
  const [baris, total] = await Promise.all([
    db
      .select({
        id: perjalanan.id,
        tanggal: perjalanan.tanggal,
        berangkat: perjalanan.berangkatPada,
        tiba: perjalanan.tibaPada,
        status: perjalanan.status,
        jadwalId: perjalanan.jadwalId,
        namaJadwal: jadwal.nama,
        namaRute: rute.nama,
        nomorPolisi: bus.nomorPolisi,
        namaKelas: kelas.nama,
        kursi: sql<number>`(SELECT count(*)::int FROM kursi k WHERE k.denah_id = "bus"."denah_id")`,
        terisi: sql<number>`(SELECT count(DISTINCT t.nomor_kursi)::int FROM tiket t WHERE t.perjalanan_id = "perjalanan"."id" AND t.status IN ('terkunci', 'terjual'))`,
      })
      .from(perjalanan)
      .innerJoin(jadwal, eq(jadwal.id, perjalanan.jadwalId))
      .innerJoin(rute, eq(rute.id, perjalanan.ruteId))
      .innerJoin(bus, eq(bus.id, perjalanan.busId))
      .innerJoin(kelas, eq(kelas.id, bus.kelasId))
      .where(syarat)
      .orderBy(saring.dari || !saring.sampai ? asc(perjalanan.berangkatPada) : desc(perjalanan.berangkatPada), asc(perjalanan.id))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db.$count(perjalanan, syarat),
  ]);
  const idBaris = baris.map((b) => b.id);
  const semuaKota = idBaris.length
    ? await db
        .select({ perjalananId: perjalananKota.perjalananId, urutan: perjalananKota.urutan, nama: kota.nama, tiba: perjalananKota.tibaPada, berangkat: perjalananKota.berangkatPada })
        .from(perjalananKota)
        .innerJoin(kota, eq(kota.id, perjalananKota.kotaId))
        .where(inArray(perjalananKota.perjalananId, idBaris))
        .orderBy(asc(perjalananKota.urutan))
    : [];
  return bungkusDaftar(
    baris.map((b) => ({ ...b, kota: semuaKota.filter((k) => k.perjalananId === b.id).map(({ urutan, nama, tiba, berangkat }) => ({ urutan, nama, tiba, berangkat })) })),
    total,
    halaman,
  );
}
