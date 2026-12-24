/**
 * Pencarian perjalanan dan denah kursi untuk penumpang (P-01, P-02, P-03).
 * Data di sini boleh dilihat siapa pun tanpa login, jadi tidak ada pemeriksaan peran;
 * yang dikembalikan hanya jam, kelas, harga, dan persediaan kursi, tanpa data penumpang.
 *
 * Tanggal yang dicari adalah tanggal berangkat di kota asal penumpang (WIB). Bus jadwal
 * Malam yang meninggalkan Kualanamu tanggal 4 dan melewati Sidikalang pukul 03.15 tanggal 5
 * muncul pada pencarian Sidikalang tanggal 5.
 */
import { and, asc, eq, gt, gte, inArray, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/klien";
import { bus, jadwal, kelas, kota, perjalanan, perjalananKota } from "@/db/skema";
import { BAGIAN_HARI, bagianHari, MAKS_PENUMPANG, statusJual, type AlasanTutup, type BagianHari, type StatusJual } from "@/lib/penjualan";
import { hariIniWib, lewatHari, tambahHari, tanggalWib, wibKeUtc } from "@/lib/waktu";
import { bilangan, idPilihan, tanggal, urai, z } from "../validasi";
import { aturanJual, kursiRuas, muatRuas, titikAktif, type KursiRuas, type Ruas, type TitikPilihan } from "./ruas";
import { tarifBerlaku } from "./tarif";

export type KotaPilihan = { id: number; nama: string };

/**
 * Kota untuk form pencarian dan pasangan asal-tujuan yang benar-benar dilayani:
 * keduanya aktif, punya titik naik aktif, dan berurutan pada rute aktif yang berjadwal.
 * Untuk web, jadwalnya juga harus dijual di web.
 */
export async function pilihanPencarian(opsi: { kanal?: "web" | "loket" } = {}): Promise<{ kota: KotaPilihan[]; pasangan: [number, number][] }> {
  const hanyaWeb = opsi.kanal !== "loket";
  const baris = await db.execute<{ asal: number; tujuan: number }>(sql`
    SELECT DISTINCT a.kota_id AS asal, b.kota_id AS tujuan
    FROM rute r
    JOIN rute_kota a ON a.rute_id = r.id
    JOIN rute_kota b ON b.rute_id = r.id AND b.urutan > a.urutan
    JOIN kota ka ON ka.id = a.kota_id AND ka.aktif
    JOIN kota kb ON kb.id = b.kota_id AND kb.aktif
    WHERE r.aktif
      AND EXISTS (SELECT 1 FROM jadwal j WHERE j.rute_id = r.id AND j.aktif AND (j.dijual_di_web OR NOT ${hanyaWeb}))
      AND EXISTS (SELECT 1 FROM titik_naik t WHERE t.kota_id = a.kota_id AND t.aktif)
      AND EXISTS (SELECT 1 FROM titik_naik t WHERE t.kota_id = b.kota_id AND t.aktif)
  `);
  const pasangan = baris.map((b): [number, number] => [b.asal, b.tujuan]);
  const idKota = [...new Set(pasangan.flat())];
  if (idKota.length === 0) return { kota: [], pasangan: [] };
  const daftar = await db.select({ id: kota.id, nama: kota.nama }).from(kota).where(inArray(kota.id, idKota)).orderBy(asc(kota.id));
  return { kota: daftar, pasangan };
}

const skemaCari = z
  .object({
    asalId: idPilihan("kota asal"),
    tujuanId: idPilihan("kota tujuan"),
    tanggal: tanggal("Tanggal berangkat"),
    penumpang: bilangan("Jumlah penumpang", 1, MAKS_PENUMPANG).default(1),
    urut: z.enum(["jam", "harga"]).default("jam"),
    waktu: z.array(z.enum(BAGIAN_HARI)).max(BAGIAN_HARI.length).default([]),
    kelasId: z.number().int().positive().nullish(),
  })
  .superRefine((v, ctx) => {
    if (v.asalId === v.tujuanId) ctx.addIssue({ code: "custom", path: ["tujuanId"], message: "Kota tujuan harus berbeda dari kota asal." });
  });

export type MasukanCari = z.input<typeof skemaCari>;

export type PilihanPerjalanan = {
  perjalananId: number;
  urutanNaik: number;
  urutanTurun: number;
  /** Jam berangkat di kota asal dan jam tiba di kota tujuan penumpang. */
  berangkatPada: Date;
  tibaPada: Date;
  /** Selisih hari kalender antara berangkat dan tiba, untuk penanda "+1 hari". */
  lewatHari: number;
  menitTempuh: number;
  bagian: BagianHari;
  kelasId: number;
  kelas: string;
  /** Harga per kursi untuk ruas ini. */
  harga: number;
  /** Kursi yang kosong di seluruh ruas yang dicari, bukan di seluruh perjalanan. */
  sisaKursi: number;
  jumlahKursi: number;
  bisaDipesan: boolean;
  /** Mengapa belum bisa dipesan; null bila bisa. */
  alasan: AlasanTutup | "kursi_kurang" | null;
  dibukaPada: string | null;
};

export type HasilCari = {
  asal: KotaPilihan;
  tujuan: KotaPilihan;
  tanggal: string;
  penumpang: number;
  urut: "jam" | "harga";
  waktu: BagianHari[];
  kelasId: number | null;
  /** Kelas yang ada pada hasil sebelum disaring, untuk pilihan saringan. */
  kelasTersedia: { id: number; nama: string }[];
  /** Jumlah keberangkatan sebelum disaring. */
  jumlahSemua: number;
  perjalanan: PilihanPerjalanan[];
  /** Tanggal lebih awal dari hari ini. */
  tanggalLewat: boolean;
  /** Keberangkatan pada tanggal ini yang tidak dijual di web (hanya di loket). Selalu nol untuk kanal loket. */
  hanyaLoket: number;
};

const naik = alias(perjalananKota, "naik");
const turun = alias(perjalananKota, "turun");

/**
 * Kanal menentukan batas penjualan yang ditampilkan: web tutup beberapa menit sebelum berangkat,
 * loket menjual sampai bus meninggalkan kota naik (PRD "Batas penjualan"). Ini hanya tampilan;
 * yang memutuskan boleh tidaknya menjual adalah layanan pesanan dan layanan loket.
 */
export type OpsiCari = { sekarang?: Date; kanal?: "web" | "loket" };

/** P-01 dan P-02: keberangkatan untuk asal, tujuan, tanggal, dan jumlah penumpang. */
export async function cariPerjalanan(masukan: unknown, opsi: OpsiCari = {}): Promise<HasilCari> {
  const data = urai(skemaCari, masukan);
  const sekarang = opsi.sekarang ?? new Date();

  const dua = await db.select({ id: kota.id, nama: kota.nama, aktif: kota.aktif }).from(kota).where(inArray(kota.id, [data.asalId, data.tujuanId]));
  const asal = dua.find((k) => k.id === data.asalId);
  const tujuan = dua.find((k) => k.id === data.tujuanId);
  const dasar = {
    tanggal: data.tanggal,
    penumpang: data.penumpang,
    urut: data.urut,
    waktu: data.waktu,
    kelasId: data.kelasId ?? null,
  };
  if (!asal || !tujuan) {
    return { asal: asal ?? { id: data.asalId, nama: "" }, tujuan: tujuan ?? { id: data.tujuanId, nama: "" }, ...dasar, kelasTersedia: [], jumlahSemua: 0, perjalanan: [], tanggalLewat: false, hanyaLoket: 0 };
  }
  const kepala = { asal: { id: asal.id, nama: asal.nama }, tujuan: { id: tujuan.id, nama: tujuan.nama }, ...dasar, hanyaLoket: 0 };
  if (data.tanggal < hariIniWib(sekarang)) return { ...kepala, kelasTersedia: [], jumlahSemua: 0, perjalanan: [], tanggalLewat: true };
  // Kota nonaktif tetap dilewati bus, tetapi tidak bisa dipilih penumpang.
  if (!asal.aktif || !tujuan.aktif) return { ...kepala, kelasTersedia: [], jumlahSemua: 0, perjalanan: [], tanggalLewat: false };

  const awal = wibKeUtc(data.tanggal, "00:00");
  const akhir = wibKeUtc(tambahHari(data.tanggal, 1), "00:00");
  const iso = sekarang.toISOString();

  const [baris, { aturan, hariMasaJual }, adaTitikNaik, adaTitikTurun] = await Promise.all([
    db
      .select({
        perjalananId: perjalanan.id,
        urutanNaik: naik.urutan,
        urutanTurun: turun.urutan,
        berangkatPada: naik.berangkatPada,
        tibaPada: turun.tibaPada,
        kelasId: bus.kelasId,
        kelas: kelas.nama,
        dijualDiWeb: jadwal.dijualDiWeb,
        jumlahKursi: sql<number>`(SELECT count(*)::int FROM kursi k WHERE k.denah_id = "bus"."denah_id")`,
        // Kosong di SELURUH ruas [naik, turun): kursi yang terisi di sebagian ruas saja tidak dihitung.
        sisaKursi: sql<number>`(
          SELECT count(*)::int FROM kursi k
          WHERE k.denah_id = "bus"."denah_id" AND NOT EXISTS (
            SELECT 1 FROM tiket t
            WHERE t.perjalanan_id = "perjalanan"."id" AND t.nomor_kursi = k.nomor
              AND (t.status = 'terjual' OR (t.status = 'terkunci' AND t.kunci_kedaluwarsa_pada > ${iso}::timestamptz))
              AND t.ruas && int4range("naik"."urutan", "turun"."urutan")
          )
        )`,
        // Tarif pada tanggal berangkat di kota naik; baris dengan tanggal mulai paling baru yang berlaku.
        harga: sql<number | null>`(
          SELECT tr.harga FROM tarif tr
          WHERE tr.kota_asal_id = "naik"."kota_id" AND tr.kota_tujuan_id = "turun"."kota_id" AND tr.kelas_id = "bus"."kelas_id"
            AND tr.berlaku_dari <= ${data.tanggal}::date AND (tr.berlaku_sampai IS NULL OR tr.berlaku_sampai >= ${data.tanggal}::date)
          ORDER BY tr.berlaku_dari DESC LIMIT 1
        )`,
      })
      .from(naik)
      .innerJoin(turun, and(eq(turun.perjalananId, naik.perjalananId), gt(turun.urutan, naik.urutan), eq(turun.kotaId, tujuan.id)))
      .innerJoin(perjalanan, and(eq(perjalanan.id, naik.perjalananId), eq(perjalanan.status, "terjadwal")))
      .innerJoin(jadwal, eq(jadwal.id, perjalanan.jadwalId))
      .innerJoin(bus, eq(bus.id, perjalanan.busId))
      .innerJoin(kelas, eq(kelas.id, bus.kelasId))
      // Yang sudah meninggalkan kota asal tidak muncul (P-01).
      .where(and(eq(naik.kotaId, asal.id), gte(naik.berangkatPada, awal), lt(naik.berangkatPada, akhir), gt(naik.berangkatPada, sekarang)))
      .orderBy(asc(naik.berangkatPada), asc(perjalanan.id)),
    aturanJual(db, asal.id, tujuan.id),
    titikAktif(db, asal.id),
    titikAktif(db, tujuan.id),
  ]);
  if (adaTitikNaik.length === 0 || adaTitikTurun.length === 0) return { ...kepala, kelasTersedia: [], jumlahSemua: 0, perjalanan: [], tanggalLewat: false };

  const semua: PilihanPerjalanan[] = [];
  let hanyaLoket = 0;
  for (const b of baris) {
    // Pasangan kota tanpa tarif belum bisa dijual.
    if (b.harga == null || !b.berangkatPada || !b.tibaPada) continue;
    // Jadwal yang tidak dijual di web tidak ditawarkan di web; penumpang hanya diberi tahu jumlahnya.
    if (opsi.kanal !== "loket" && !b.dijualDiWeb) {
      hanyaLoket += 1;
      continue;
    }
    const jual = statusJual({ sekarang, berangkatPada: b.berangkatPada, menitTutupWeb: opsi.kanal === "loket" ? 0 : aturan.menitTutupPenjualanWeb, hariMasaJual });
    const cukup = b.sisaKursi >= data.penumpang;
    semua.push({
      perjalananId: b.perjalananId,
      urutanNaik: b.urutanNaik,
      urutanTurun: b.urutanTurun,
      berangkatPada: b.berangkatPada,
      tibaPada: b.tibaPada,
      lewatHari: lewatHari(b.berangkatPada, b.tibaPada),
      menitTempuh: Math.round((b.tibaPada.getTime() - b.berangkatPada.getTime()) / 60_000),
      bagian: bagianHari(b.berangkatPada),
      kelasId: b.kelasId,
      kelas: b.kelas,
      harga: b.harga,
      sisaKursi: b.sisaKursi,
      jumlahKursi: b.jumlahKursi,
      bisaDipesan: jual.bisa && cukup,
      alasan: !jual.bisa ? jual.alasan : cukup ? null : "kursi_kurang",
      dibukaPada: !jual.bisa && jual.dibukaPada ? jual.dibukaPada : null,
    });
  }

  const kelasTersedia = [...new Map(semua.map((p) => [p.kelasId, { id: p.kelasId, nama: p.kelas }])).values()].sort((x, y) => x.nama.localeCompare(y.nama, "id"));
  const tersaring = semua.filter((p) => (data.waktu.length === 0 || data.waktu.includes(p.bagian)) && (!data.kelasId || p.kelasId === data.kelasId));
  if (data.urut === "harga") tersaring.sort((x, y) => x.harga - y.harga || x.berangkatPada.getTime() - y.berangkatPada.getTime());

  return { ...kepala, kelasTersedia, jumlahSemua: semua.length, perjalanan: tersaring, tanggalLewat: false, hanyaLoket };
}

// ---------------------------------------------------------------------------
// Rincian satu ruas: denah kursi, titik naik, titik turun (P-03)
// ---------------------------------------------------------------------------

const skemaRuas = z.object({
  perjalananId: z.number().int().positive(),
  urutanNaik: z.number().int().min(0).max(100),
  urutanTurun: z.number().int().min(1).max(100),
});

export type Perhentian = { urutan: number; nama: string; tibaPada: Date | null; berangkatPada: Date | null };

export type RincianRuas = {
  ruas: Ruas;
  /** Tanggal berangkat di kota naik (WIB). */
  tanggal: string;
  lewatHari: number;
  menitTempuh: number;
  /** Null bila pasangan kota ini belum bertarif. */
  harga: number | null;
  jual: StatusJual;
  /** Benar bila ruas ini boleh dipesan sekarang: perjalanan jalan, kota aktif, bertarif, dalam masa jual, dan (untuk web) jadwalnya dijual di web. */
  bisaDipesan: boolean;
  /** Benar bila satu-satunya penghalang di web adalah jadwalnya hanya dijual di loket. */
  hanyaLoket: boolean;
  menitKunci: number;
  titikNaik: TitikPilihan[];
  titikTurun: TitikPilihan[];
  denah: { jumlahBaris: number; jumlahKolom: number; kursi: KursiRuas[] };
  sisaKursi: number;
  /** Semua kota yang dilewati bus, untuk gambar garis rute. */
  perhentian: Perhentian[];
};

/** Null bila perjalanan atau ruasnya tidak ada. */
export async function rincianRuas(masukan: unknown, opsi: OpsiCari = {}): Promise<RincianRuas | null> {
  const hasil = skemaRuas.safeParse(masukan);
  if (!hasil.success) return null;
  const { perjalananId, urutanNaik, urutanTurun } = hasil.data;
  const sekarang = opsi.sekarang ?? new Date();

  const ruas = await muatRuas(db, perjalananId, urutanNaik, urutanTurun);
  if (!ruas) return null;
  const tanggalNaik = tanggalWib(ruas.berangkatPada);

  const [{ aturan, hariMasaJual }, tarif, titikNaik, titikTurun, kursi, denah, perhentian] = await Promise.all([
    aturanJual(db, ruas.kotaNaik.id, ruas.kotaTurun.id),
    tarifBerlaku(db, { kotaAsalId: ruas.kotaNaik.id, kotaTujuanId: ruas.kotaTurun.id, kelasId: ruas.kelasId, tanggal: tanggalNaik }),
    titikAktif(db, ruas.kotaNaik.id),
    titikAktif(db, ruas.kotaTurun.id),
    kursiRuas(db, ruas, sekarang),
    db.execute<{ jumlah_baris: number; jumlah_kolom: number }>(sql`SELECT jumlah_baris, jumlah_kolom FROM denah_kursi WHERE id = ${ruas.denahId}`),
    db
      .select({ urutan: perjalananKota.urutan, nama: kota.nama, tibaPada: perjalananKota.tibaPada, berangkatPada: perjalananKota.berangkatPada })
      .from(perjalananKota)
      .innerJoin(kota, eq(kota.id, perjalananKota.kotaId))
      .where(eq(perjalananKota.perjalananId, perjalananId))
      .orderBy(asc(perjalananKota.urutan)),
  ]);

  const jual = statusJual({ sekarang, berangkatPada: ruas.berangkatPada, menitTutupWeb: opsi.kanal === "loket" ? 0 : aturan.menitTutupPenjualanWeb, hariMasaJual });
  const hanyaLoket = opsi.kanal !== "loket" && !ruas.dijualDiWeb;
  const bisaDipesan =
    !hanyaLoket &&
    jual.bisa &&
    ruas.statusPerjalanan === "terjadwal" &&
    ruas.kotaNaik.aktif &&
    ruas.kotaTurun.aktif &&
    tarif !== null &&
    titikNaik.length > 0 &&
    titikTurun.length > 0;

  return {
    ruas,
    tanggal: tanggalNaik,
    lewatHari: lewatHari(ruas.berangkatPada, ruas.tibaPada),
    menitTempuh: Math.round((ruas.tibaPada.getTime() - ruas.berangkatPada.getTime()) / 60_000),
    harga: tarif?.harga ?? null,
    jual,
    bisaDipesan,
    hanyaLoket,
    menitKunci: aturan.menitKunciKursi,
    titikNaik,
    titikTurun,
    denah: { jumlahBaris: denah[0]?.jumlah_baris ?? 0, jumlahKolom: denah[0]?.jumlah_kolom ?? 0, kursi },
    sisaKursi: kursi.filter((k) => !k.terisi).length,
    perhentian,
  };
}
