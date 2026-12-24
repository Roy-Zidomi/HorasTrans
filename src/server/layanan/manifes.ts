/**
 * Manifes per perjalanan dan pemindaian tiket (O-04).
 *
 * - Manifes memuat tiket terjual saja, dikelompokkan per kota: siapa naik dan siapa turun di
 *   tiap kota. Bisa diekspor ke CSV dan dicetak (PRD "Sinyal lemah": manifes cetak sebagai cadangan).
 * - Kru hanya bisa membuka dan memindai perjalanan yang ditugaskan kepadanya. Izin peran
 *   diperiksa lebih dulu, lalu penugasannya; keduanya di server (Aturan 11).
 * - QR hanya berisi token acak (Aturan 10). QR yang sudah dipakai, tiketnya dibatalkan, atau
 *   milik perjalanan lain ditolak dengan alasan, dan setiap pemindaian dicatat di tabel `pindai`.
 * - Kru tidak melihat nomor telepon atau email penumpang; admin melihat nomor telepon pemesan.
 */
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, type DbAtauTx } from "@/db/klien";
import { bus, jadwal, kelas, kota, kursi, pengguna, penugasanKru, perjalanan, perjalananKota, pesanan, pindai, rute, tiket, titikNaik, type StatusNaik } from "@/db/skema";
import { GalatAkses, GalatAturan, GalatTidakDitemukan } from "@/lib/galat";
import { formatJam, formatTanggal, formatTanggalJam, tambahMenit, tanggalWib } from "@/lib/waktu";
import { wajibIzin, type Aktor } from "../izin";
import { urai, z } from "../validasi";
import type { AktorMungkin } from "./bersama";
import { jamBasisData } from "./ruas";

/** Pemindaian dibuka sejak sekian menit sebelum bus berangkat dari kota pertama sampai sekian menit setelah tiba di kota terakhir. */
const MENIT_BUKA_SEBELUM = 6 * 60;
const MENIT_TUTUP_SESUDAH = 12 * 60;

async function ditugaskan(dbx: DbAtauTx, aktor: Aktor, perjalananId: number): Promise<boolean> {
  const [baris] = await dbx
    .select({ perjalananId: penugasanKru.perjalananId })
    .from(penugasanKru)
    .where(and(eq(penugasanKru.perjalananId, perjalananId), eq(penugasanKru.penggunaId, aktor.id)));
  return baris !== undefined;
}

/** Kru: hanya perjalanan yang ditugaskan. Peran lain yang lolos izin (admin) boleh semua perjalanan. */
async function wajibTugas(dbx: DbAtauTx, aktor: Aktor, perjalananId: number): Promise<void> {
  if (aktor.peran !== "kru") return;
  if (!(await ditugaskan(dbx, aktor, perjalananId))) throw new GalatAkses("DILARANG");
}

// ---------------------------------------------------------------------------
// Perjalanan milik kru
// ---------------------------------------------------------------------------

export type PerjalananKru = {
  id: number;
  tanggal: string;
  berangkatPada: Date;
  tibaPada: Date;
  status: "terjadwal" | "dibatalkan";
  namaRute: string;
  nomorPolisi: string;
  penumpang: number;
  sudahNaik: number;
};

/** Perjalanan yang ditugaskan kepada kru yang sedang masuk: dari kemarin sampai dua minggu ke depan. */
export async function perjalananKru(aktor: AktorMungkin, opsi: { sekarang?: Date } = {}): Promise<PerjalananKru[]> {
  wajibIzin(aktor, "manifes:lihat");
  const sekarang = opsi.sekarang ?? new Date();
  return db
    .select({
      id: perjalanan.id,
      tanggal: perjalanan.tanggal,
      berangkatPada: perjalanan.berangkatPada,
      tibaPada: perjalanan.tibaPada,
      status: perjalanan.status,
      namaRute: rute.nama,
      nomorPolisi: bus.nomorPolisi,
      penumpang: sql<number>`(SELECT count(*)::int FROM tiket t WHERE t.perjalanan_id = "perjalanan"."id" AND t.status = 'terjual')`,
      sudahNaik: sql<number>`(SELECT count(*)::int FROM tiket t WHERE t.perjalanan_id = "perjalanan"."id" AND t.status = 'terjual' AND t.status_naik = 'naik')`,
    })
    .from(penugasanKru)
    .innerJoin(perjalanan, eq(perjalanan.id, penugasanKru.perjalananId))
    .innerJoin(rute, eq(rute.id, perjalanan.ruteId))
    .innerJoin(bus, eq(bus.id, perjalanan.busId))
    .where(
      and(
        eq(penugasanKru.penggunaId, aktor.id),
        gte(perjalanan.tibaPada, tambahMenit(sekarang, -24 * 60)),
        lte(perjalanan.berangkatPada, tambahMenit(sekarang, 14 * 24 * 60)),
      ),
    )
    .orderBy(asc(perjalanan.berangkatPada), asc(perjalanan.id));
}

// ---------------------------------------------------------------------------
// Manifes
// ---------------------------------------------------------------------------

export type PenumpangManifes = {
  tiketId: string;
  nomorKursi: string;
  nama: string;
  kodeBooking: string;
  kanal: "web" | "loket";
  urutanNaik: number;
  urutanTurun: number;
  kotaNaik: string;
  kotaTurun: string;
  titikNaik: string;
  statusNaik: StatusNaik;
  naikPada: Date | null;
  /** Salah bila bus diganti dan kursi ini tidak ada di bus pengganti (O-05). */
  kursiAda: boolean;
  /** Nomor telepon pemesan; hanya diisi untuk admin. */
  telepon: string | null;
};

export type KotaManifes = {
  urutan: number;
  nama: string;
  tibaPada: Date | null;
  berangkatPada: Date | null;
  naik: PenumpangManifes[];
  turun: PenumpangManifes[];
  /** Penumpang di dalam bus saat meninggalkan kota ini. */
  diDalam: number;
};

export type Manifes = {
  perjalanan: {
    id: number;
    tanggal: string;
    berangkatPada: Date;
    tibaPada: Date;
    status: "terjadwal" | "dibatalkan";
    alasanBatal: string | null;
    namaJadwal: string;
    namaRute: string;
    nomorPolisi: string;
    kelas: string;
    jumlahKursi: number;
  };
  kota: KotaManifes[];
  penumpang: PenumpangManifes[];
  hitung: { total: number; naik: number; tidakHadir: number; belum: number; tanpaKursi: number };
  kru: { id: string; nama: string }[];
  /** Peminta boleh memindai dan menandai penumpang pada perjalanan ini. */
  bolehPindai: boolean;
  /** Pemindaian sedang dibuka menurut jam (lihat jendela di atas). */
  pindaiDibuka: boolean;
  /** Jendela pemindaian perjalanan ini, untuk ditampilkan saat belum dibuka atau sudah ditutup. */
  pindaiMulai: Date;
  pindaiSampai: Date;
};

const naik = alias(perjalananKota, "naik");
const turun = alias(perjalananKota, "turun");
const kotaNaik = alias(kota, "kota_naik");
const kotaTurun = alias(kota, "kota_turun");

function dalamJendela(p: { berangkatPada: Date; tibaPada: Date }, sekarang: Date): boolean {
  return sekarang >= tambahMenit(p.berangkatPada, -MENIT_BUKA_SEBELUM) && sekarang <= tambahMenit(p.tibaPada, MENIT_TUTUP_SESUDAH);
}

async function muatManifes(aktor: Aktor, perjalananId: number, sekarang: Date): Promise<Manifes> {
  const [p] = await db
    .select({
      id: perjalanan.id,
      tanggal: perjalanan.tanggal,
      berangkatPada: perjalanan.berangkatPada,
      tibaPada: perjalanan.tibaPada,
      status: perjalanan.status,
      alasanBatal: perjalanan.alasanBatal,
      namaJadwal: jadwal.nama,
      namaRute: rute.nama,
      nomorPolisi: bus.nomorPolisi,
      kelas: kelas.nama,
      denahId: bus.denahId,
    })
    .from(perjalanan)
    .innerJoin(jadwal, eq(jadwal.id, perjalanan.jadwalId))
    .innerJoin(rute, eq(rute.id, perjalanan.ruteId))
    .innerJoin(bus, eq(bus.id, perjalanan.busId))
    .innerJoin(kelas, eq(kelas.id, bus.kelasId))
    .where(eq(perjalanan.id, perjalananId));
  if (!p) throw new GalatTidakDitemukan("Perjalanan");

  const [daftarKota, daftarKursi, baris, kru] = await Promise.all([
    db
      .select({ urutan: perjalananKota.urutan, nama: kota.nama, tibaPada: perjalananKota.tibaPada, berangkatPada: perjalananKota.berangkatPada })
      .from(perjalananKota)
      .innerJoin(kota, eq(kota.id, perjalananKota.kotaId))
      .where(eq(perjalananKota.perjalananId, perjalananId))
      .orderBy(asc(perjalananKota.urutan)),
    db.select({ nomor: kursi.nomor }).from(kursi).where(eq(kursi.denahId, p.denahId)),
    db
      .select({
        tiketId: tiket.id,
        nomorKursi: tiket.nomorKursi,
        nama: tiket.namaPenumpang,
        kodeBooking: pesanan.kodeBooking,
        kanal: pesanan.kanal,
        urutanNaik: tiket.urutanNaik,
        urutanTurun: tiket.urutanTurun,
        kotaNaik: kotaNaik.nama,
        kotaTurun: kotaTurun.nama,
        titikNaik: titikNaik.nama,
        statusNaik: tiket.statusNaik,
        naikPada: tiket.naikPada,
        telepon: pesanan.telepon,
      })
      .from(tiket)
      .innerJoin(pesanan, eq(pesanan.id, tiket.pesananId))
      .innerJoin(naik, and(eq(naik.perjalananId, tiket.perjalananId), eq(naik.urutan, tiket.urutanNaik)))
      .innerJoin(turun, and(eq(turun.perjalananId, tiket.perjalananId), eq(turun.urutan, tiket.urutanTurun)))
      .innerJoin(kotaNaik, eq(kotaNaik.id, naik.kotaId))
      .innerJoin(kotaTurun, eq(kotaTurun.id, turun.kotaId))
      .innerJoin(titikNaik, eq(titikNaik.id, pesanan.titikNaikId))
      .where(and(eq(tiket.perjalananId, perjalananId), eq(tiket.status, "terjual")))
      // Urutan kursi alami: 2A sebelum 10A.
      .orderBy(sql`length(${tiket.nomorKursi})`, asc(tiket.nomorKursi), asc(tiket.urutanNaik)),
    db
      .select({ id: pengguna.id, nama: pengguna.nama })
      .from(penugasanKru)
      .innerJoin(pengguna, eq(pengguna.id, penugasanKru.penggunaId))
      .where(eq(penugasanKru.perjalananId, perjalananId))
      .orderBy(asc(pengguna.nama)),
  ]);

  const adaDiBus = new Set(daftarKursi.map((k) => k.nomor));
  const lihatTelepon = aktor.peran === "admin";
  const penumpang: PenumpangManifes[] = baris.map((b) => ({ ...b, kursiAda: adaDiBus.has(b.nomorKursi), telepon: lihatTelepon ? b.telepon : null }));

  const bolehPindai = aktor.peran === "kru" && kru.some((k) => k.id === aktor.id);
  return {
    perjalanan: { ...p, jumlahKursi: daftarKursi.length },
    kota: daftarKota.map((k) => ({
      ...k,
      naik: penumpang.filter((x) => x.urutanNaik === k.urutan),
      turun: penumpang.filter((x) => x.urutanTurun === k.urutan),
      diDalam: penumpang.filter((x) => x.urutanNaik <= k.urutan && x.urutanTurun > k.urutan).length,
    })),
    penumpang,
    hitung: {
      total: penumpang.length,
      naik: penumpang.filter((x) => x.statusNaik === "naik").length,
      tidakHadir: penumpang.filter((x) => x.statusNaik === "tidak_hadir").length,
      belum: penumpang.filter((x) => x.statusNaik === "belum").length,
      tanpaKursi: penumpang.filter((x) => !x.kursiAda).length,
    },
    kru,
    bolehPindai,
    pindaiDibuka: p.status === "terjadwal" && dalamJendela(p, sekarang),
    pindaiMulai: tambahMenit(p.berangkatPada, -MENIT_BUKA_SEBELUM),
    pindaiSampai: tambahMenit(p.tibaPada, MENIT_TUTUP_SESUDAH),
  };
}

/** O-04: manifes satu perjalanan. Kru: hanya perjalanan yang ditugaskan kepadanya. */
export async function ambilManifes(aktor: AktorMungkin, perjalananId: number, opsi: { sekarang?: Date } = {}): Promise<Manifes> {
  wajibIzin(aktor, "manifes:lihat");
  await wajibTugas(db, aktor, perjalananId);
  return muatManifes(aktor, perjalananId, opsi.sekarang ?? new Date());
}

const LABEL_NAIK: Record<StatusNaik, string> = { belum: "Belum naik", naik: "Naik", tidak_hadir: "Tidak hadir" };

/** Sel CSV: selalu dikutip, dan isi yang bisa dibaca sebagai rumus oleh aplikasi lembar kerja diberi tanda petik di depannya. */
function sel(nilai: string | number | null): string {
  const teks = nilai == null ? "" : String(nilai);
  const aman = /^[=+\-@\t\r]/.test(teks) ? `'${teks}` : teks;
  return `"${aman.replaceAll('"', '""')}"`;
}

export type BerkasCsv = { nama: string; isi: string };

/**
 * O-04: manifes sebagai CSV. Tiap penumpang muncul dua kali: sekali sebagai "Naik" di kota
 * naiknya dan sekali sebagai "Turun" di kota turunnya, berurutan menurut kota yang dilewati bus.
 */
export async function csvManifes(aktor: AktorMungkin, perjalananId: number): Promise<BerkasCsv> {
  wajibIzin(aktor, "manifes:lihat");
  await wajibTugas(db, aktor, perjalananId);
  const m = await muatManifes(aktor, perjalananId, new Date());
  const denganTelepon = aktor.peran === "admin";
  const kepala = ["Urutan kota", "Kota", "Jam", "Kegiatan", "Kursi", "Nama penumpang", "Kode booking", "Dari", "Ke", "Titik naik", "Status naik", ...(denganTelepon ? ["Telepon pemesan"] : [])];
  const baris: string[] = [kepala.map(sel).join(",")];
  for (const k of m.kota) {
    const jam = k.berangkatPada ?? k.tibaPada;
    const tulis = (kegiatan: "Naik" | "Turun", x: PenumpangManifes) =>
      baris.push(
        [
          k.urutan + 1,
          k.nama,
          jam ? formatJam(jam) : "",
          kegiatan,
          x.kursiAda ? x.nomorKursi : `${x.nomorKursi} (tidak ada di bus pengganti)`,
          x.nama,
          x.kodeBooking,
          x.kotaNaik,
          x.kotaTurun,
          x.titikNaik,
          LABEL_NAIK[x.statusNaik],
          ...(denganTelepon ? [x.telepon] : []),
        ]
          .map(sel)
          .join(","),
      );
    k.turun.forEach((x) => tulis("Turun", x));
    k.naik.forEach((x) => tulis("Naik", x));
  }
  const polisi = m.perjalanan.nomorPolisi.replace(/[^A-Za-z0-9]+/g, "");
  // BOM supaya huruf beraksen terbaca benar di aplikasi lembar kerja.
  return { nama: `manifes-${m.perjalanan.tanggal}-${formatJam(m.perjalanan.berangkatPada).replace(".", "")}-${polisi}.csv`, isi: `\uFEFF${baris.join("\r\n")}\r\n` };
}

// ---------------------------------------------------------------------------
// Pindai dan tanda naik
// ---------------------------------------------------------------------------

export const ALASAN_TOLAK = ["tidak_dikenal", "salah_perjalanan", "sudah_dipakai", "tiket_dibatalkan", "belum_dibayar", "perjalanan_dibatalkan"] as const;
export type AlasanTolak = (typeof ALASAN_TOLAK)[number];

export type OrangDipindai = { nama: string; nomorKursi: string; kotaNaik: string; kotaTurun: string };

export type HasilPindai =
  | { diterima: true; penumpang: OrangDipindai; /** Hal yang perlu diperhatikan kru, misalnya kursi belum ditetapkan. */ peringatan: string | null; sudahNaik: number; total: number }
  | { diterima: false; alasan: AlasanTolak; pesan: string; penumpang: OrangDipindai | null };

const skemaPindai = z.object({
  perjalananId: z.number({ error: "Perjalanan tidak dikenali." }).int().positive(),
  token: z.string({ error: "QR tidak terbaca." }).trim().max(300),
});

/** Perjalanan yang sedang dikerjakan kru: harus ditugaskan, masih jalan, dan dalam jendela waktu pindai. */
async function bukaUntukPindai(dbx: DbAtauTx, aktor: Aktor, perjalananId: number, sekarang: Date | undefined): Promise<{ status: "terjadwal" | "dibatalkan"; sekarang: Date }> {
  await wajibTugas(dbx, aktor, perjalananId);
  const [p] = await dbx
    .select({ status: perjalanan.status, berangkatPada: perjalanan.berangkatPada, tibaPada: perjalanan.tibaPada })
    .from(perjalanan)
    .where(eq(perjalanan.id, perjalananId));
  if (!p) throw new GalatTidakDitemukan("Perjalanan");
  const saat = sekarang ?? (await jamBasisData(dbx));
  if (p.status === "terjadwal" && !dalamJendela(p, saat)) {
    throw new GalatAturan(
      saat < p.berangkatPada
        ? `Pemindaian untuk perjalanan ini dibuka mulai ${formatTanggalJam(tambahMenit(p.berangkatPada, -MENIT_BUKA_SEBELUM))}.`
        : "Perjalanan ini sudah selesai. Pemindaian ditutup.",
    );
  }
  return { status: p.status, sekarang: saat };
}

async function hitungNaik(dbx: DbAtauTx, perjalananId: number): Promise<{ sudahNaik: number; total: number }> {
  const [h] = await dbx
    .select({
      total: sql<number>`count(*)::int`,
      sudahNaik: sql<number>`count(*) FILTER (WHERE ${tiket.statusNaik} = 'naik')::int`,
    })
    .from(tiket)
    .where(and(eq(tiket.perjalananId, perjalananId), eq(tiket.status, "terjual")));
  return { sudahNaik: h?.sudahNaik ?? 0, total: h?.total ?? 0 };
}

/**
 * O-04: memindai QR tiket untuk satu perjalanan. QR yang sudah dipakai, tiketnya dibatalkan,
 * belum dibayar, atau milik perjalanan lain ditolak dengan alasan. Semua pemindaian dicatat.
 */
export async function pindaiTiket(aktor: AktorMungkin, masukan: unknown, opsi: { sekarang?: Date } = {}): Promise<HasilPindai> {
  wajibIzin(aktor, "tiket:pindai");
  const data = urai(skemaPindai, masukan);

  return db.transaction(async (tx): Promise<HasilPindai> => {
    const buka = await bukaUntukPindai(tx, aktor, data.perjalananId, opsi.sekarang);
    const sekarang = buka.sekarang;
    const tolak = async (alasan: AlasanTolak, pesan: string, tiketId: string | null, penumpang: OrangDipindai | null): Promise<HasilPindai> => {
      await tx.insert(pindai).values({ perjalananId: data.perjalananId, tiketId, kruId: aktor.id, cara: "qr", hasil: "ditolak", alasan, waktu: sekarang });
      return { diterima: false, alasan, pesan, penumpang };
    };

    // Isi QR hanya token acak. Bentuk lain (tautan, teks bebas) pasti bukan tiket Horas Trans.
    if (!/^[A-Za-z0-9_-]{10,64}$/.test(data.token)) return tolak("tidak_dikenal", "QR ini bukan tiket Horas Trans.", null, null);

    const [t] = await tx
      .select({
        id: tiket.id,
        perjalananId: tiket.perjalananId,
        status: tiket.status,
        statusNaik: tiket.statusNaik,
        naikPada: tiket.naikPada,
        nama: tiket.namaPenumpang,
        nomorKursi: tiket.nomorKursi,
        urutanNaik: tiket.urutanNaik,
        urutanTurun: tiket.urutanTurun,
      })
      .from(tiket)
      .where(eq(tiket.tokenQr, data.token))
      .for("update");
    if (!t) return tolak("tidak_dikenal", "QR tidak dikenali. Minta penumpang membuka lagi e-tiketnya.", null, null);

    if (t.perjalananId !== data.perjalananId) {
      // Cukup tanggal, jam, dan kota naik perjalanan yang benar; tanpa nama penumpang.
      const [lain] = await tx
        .select({ berangkatPada: perjalananKota.berangkatPada, kota: kota.nama })
        .from(perjalananKota)
        .innerJoin(kota, eq(kota.id, perjalananKota.kotaId))
        .where(and(eq(perjalananKota.perjalananId, t.perjalananId), eq(perjalananKota.urutan, t.urutanNaik)));
      const kapan = lain?.berangkatPada ? ` Tiket ini untuk keberangkatan ${formatTanggal(tanggalWib(lain.berangkatPada))} pukul ${formatJam(lain.berangkatPada)} WIB dari ${lain.kota}.` : "";
      return tolak("salah_perjalanan", `Tiket ini bukan untuk perjalanan ini.${kapan}`, t.id, null);
    }

    const kotaTiket = await tx
      .select({ urutan: perjalananKota.urutan, nama: kota.nama })
      .from(perjalananKota)
      .innerJoin(kota, eq(kota.id, perjalananKota.kotaId))
      .where(and(eq(perjalananKota.perjalananId, t.perjalananId), inArray(perjalananKota.urutan, [t.urutanNaik, t.urutanTurun])));
    const orang: OrangDipindai = {
      nama: t.nama,
      nomorKursi: t.nomorKursi,
      kotaNaik: kotaTiket.find((k) => k.urutan === t.urutanNaik)?.nama ?? "",
      kotaTurun: kotaTiket.find((k) => k.urutan === t.urutanTurun)?.nama ?? "",
    };

    if (buka.status === "dibatalkan") return tolak("perjalanan_dibatalkan", "Perjalanan ini dibatalkan. Tiket tidak berlaku dan dananya dikembalikan.", t.id, orang);
    if (t.status === "dibatalkan") return tolak("tiket_dibatalkan", "Tiket ini sudah dibatalkan dan tidak berlaku.", t.id, orang);
    if (t.status !== "terjual") return tolak("belum_dibayar", "Tiket ini belum dibayar, jadi belum berlaku.", t.id, orang);
    if (t.statusNaik === "naik") {
      return tolak("sudah_dipakai", `Tiket ini sudah dipakai naik${t.naikPada ? ` pada ${formatTanggalJam(t.naikPada)}` : ""}.`, t.id, orang);
    }

    await tx.update(tiket).set({ statusNaik: "naik", naikPada: sekarang }).where(eq(tiket.id, t.id));
    await tx.insert(pindai).values({ perjalananId: data.perjalananId, tiketId: t.id, kruId: aktor.id, cara: "qr", hasil: "naik", waktu: sekarang });

    const [adaKursi] = await tx
      .select({ nomor: kursi.nomor })
      .from(kursi)
      .innerJoin(bus, eq(bus.denahId, kursi.denahId))
      .innerJoin(perjalanan, eq(perjalanan.busId, bus.id))
      .where(and(eq(perjalanan.id, data.perjalananId), eq(kursi.nomor, t.nomorKursi)));
    return {
      diterima: true,
      penumpang: orang,
      peringatan: adaKursi ? null : `Kursi ${t.nomorKursi} tidak ada di bus pengganti. Tempatkan penumpang di kursi kosong dan kabari admin.`,
      ...(await hitungNaik(tx, data.perjalananId)),
    };
  });
}

const skemaTanda = z.object({
  perjalananId: z.number({ error: "Perjalanan tidak dikenali." }).int().positive(),
  tiketId: z.uuid("Tiket tidak dikenali."),
  tanda: z.enum(["naik", "tidak_hadir", "belum"], { error: "Pilih tanda." }),
});

export type HasilTanda = { statusNaik: StatusNaik; sudahNaik: number; total: number };

/**
 * O-04: menandai penumpang dengan tangan dari manifes, untuk QR yang tidak bisa dipindai
 * (ponsel mati, layar retak) dan untuk penumpang yang tidak hadir. `belum` membatalkan tanda
 * yang salah tekan. Semua penandaan dicatat bersama pemindaian.
 */
export async function tandaiPenumpang(aktor: AktorMungkin, masukan: unknown, opsi: { sekarang?: Date } = {}): Promise<HasilTanda> {
  wajibIzin(aktor, "tiket:pindai");
  const data = urai(skemaTanda, masukan);

  return db.transaction(async (tx) => {
    const buka = await bukaUntukPindai(tx, aktor, data.perjalananId, opsi.sekarang);
    if (buka.status !== "terjadwal") throw new GalatAturan("Perjalanan ini dibatalkan. Penumpang tidak bisa ditandai.");
    const [t] = await tx
      .select({ id: tiket.id, status: tiket.status, statusNaik: tiket.statusNaik })
      .from(tiket)
      .where(and(eq(tiket.id, data.tiketId), eq(tiket.perjalananId, data.perjalananId)))
      .for("update");
    if (!t) throw new GalatTidakDitemukan("Tiket");
    if (t.status !== "terjual") throw new GalatAturan("Tiket ini sudah tidak berlaku, jadi tidak bisa ditandai.");
    if (t.statusNaik !== data.tanda) {
      await tx
        .update(tiket)
        .set({ statusNaik: data.tanda, naikPada: data.tanda === "naik" ? buka.sekarang : null })
        .where(eq(tiket.id, t.id));
      await tx.insert(pindai).values({
        perjalananId: data.perjalananId,
        tiketId: t.id,
        kruId: aktor.id,
        cara: "manual",
        hasil: data.tanda === "belum" ? "batal_tanda" : data.tanda,
        waktu: buka.sekarang,
      });
    }
    return { statusNaik: data.tanda, ...(await hitungNaik(tx, data.perjalananId)) };
  });
}
