/**
 * Keuangan (O-07): transaksi, refund, setoran kas loket, dan rekonsiliasi harian.
 *
 * - Refund ditandai sistem (pembatalan, dana terlambat, bayar ganda, dibatalkan PO). Keuangan
 *   mengirim dananya di luar aplikasi lalu mencatat saluran dan nomor buktinya di sini.
 *   Aplikasi tidak memanggil API refund gateway dan tidak menyimpan nomor rekening penumpang
 *   (PRD "Privasi": hanya nama, email, dan nomor telepon).
 * - Rekonsiliasi membandingkan tiga catatan untuk satu hari (WIB):
 *     gateway : pembayaran lunas menurut sistem dengan transaksi lunas menurut gateway, per transaksi;
 *     loket   : uang tunai yang dicatat sistem per petugas dengan setoran yang diterima Keuangan;
 *     sistem  : uang masuk harus terurai habis menjadi tiket berlaku, potongan pembatalan, dan refund.
 *   Selisih dihitung sebagai jumlah nilai mutlak perbedaan, jadi dua kesalahan yang berlawanan
 *   arah tidak saling menutupi. Hari ditutup bila selisihnya nol atau diberi penjelasan
 *   (PRD "Tujuan": selisih rekonsiliasi yang belum dijelaskan Rp0).
 */
import { and, asc, desc, eq, gte, ilike, inArray, lt, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, KODE_PG, sebagaiGalatPg } from "@/db/klien";
import {
  pembayaran,
  pengguna,
  peristiwaPesanan,
  pesanan,
  refund,
  rekonsiliasiHarian,
  setoranKas,
  tiket,
  type AlasanRefund,
  type MetodePembayaran,
  type SaluranRefund,
  type StatusPesanan,
  type StatusRefund,
} from "@/db/skema";
import { bungkusDaftar, PER_HALAMAN, polaCari, type HasilDaftar } from "@/lib/daftar";
import { GalatAturan, GalatTidakDitemukan, GalatValidasi } from "@/lib/galat";
import { formatRupiah } from "@/lib/uang";
import { formatTanggal, hariIniWib, tambahHari, tanggalSah, wibKeUtc } from "@/lib/waktu";
import { gerbangBernama, gerbangPembayaran } from "../adapter";
import { catatAudit } from "../audit";
import { wajibIzin } from "../izin";
import { teksOpsional, urai, z } from "../validasi";
import type { AktorMungkin } from "./bersama";
import { antrekanKabar, prosesAntrean } from "./pengiriman";
import { log } from "../log";

const HARI_MS = 86_400_000;
type Opsi = { sekarang?: Date };

function selangHari(tanggal: string): { awal: Date; akhir: Date } {
  return { awal: wibKeUtc(tanggal, "00:00"), akhir: wibKeUtc(tambahHari(tanggal, 1), "00:00") };
}

const tanggalHari = z.string({ error: "Tanggal wajib diisi." }).refine(tanggalSah, "Tanggal tidak sah.");

// ---------------------------------------------------------------------------
// Transaksi
// ---------------------------------------------------------------------------

export type BarisTransaksi = {
  referensi: string;
  kode: string;
  kanal: "web" | "loket";
  penyedia: string;
  metode: MetodePembayaran;
  nilai: number;
  lunasPada: Date;
  sumberKonfirmasi: string | null;
  petugas: string | null;
  statusPesanan: StatusPesanan;
};

export type DaftarTransaksi = HasilDaftar<BarisTransaksi> & { tanggal: string; jalur: "semua" | "gateway" | "loket"; jumlahNilai: number };

const petugasBayar = alias(pengguna, "petugas_bayar");

/** O-07: pembayaran yang lunas pada satu tanggal (WIB), lewat gateway maupun tunai di loket. */
export async function daftarTransaksi(aktor: AktorMungkin, saring: { tanggal?: string; jalur?: string; halaman?: number } = {}): Promise<DaftarTransaksi> {
  wajibIzin(aktor, "keuangan:kelola");
  const tanggal = saring.tanggal && tanggalSah(saring.tanggal) ? saring.tanggal : hariIniWib();
  const jalur = saring.jalur === "gateway" || saring.jalur === "loket" ? saring.jalur : "semua";
  const halaman = saring.halaman ?? 1;
  const { awal, akhir } = selangHari(tanggal);
  const syarat = and(
    eq(pembayaran.status, "lunas"),
    gte(pembayaran.lunasPada, awal),
    lt(pembayaran.lunasPada, akhir),
    jalur === "loket" ? eq(pembayaran.penyedia, "loket") : jalur === "gateway" ? ne(pembayaran.penyedia, "loket") : undefined,
  );
  const [baris, [hitung]] = await Promise.all([
    db
      .select({
        referensi: pembayaran.referensi,
        kode: pesanan.kodeBooking,
        kanal: pesanan.kanal,
        penyedia: pembayaran.penyedia,
        metode: pembayaran.metode,
        nilai: pembayaran.nilai,
        lunasPada: pembayaran.lunasPada,
        sumberKonfirmasi: pembayaran.sumberKonfirmasi,
        petugas: petugasBayar.nama,
        statusPesanan: pesanan.status,
      })
      .from(pembayaran)
      .innerJoin(pesanan, eq(pesanan.id, pembayaran.pesananId))
      .leftJoin(petugasBayar, eq(petugasBayar.id, pembayaran.petugasId))
      .where(syarat)
      .orderBy(desc(pembayaran.lunasPada), asc(pembayaran.referensi))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db
      .select({ jumlah: sql<number>`count(*)::int`, nilai: sql<number>`coalesce(sum(${pembayaran.nilai}), 0)::float8` })
      .from(pembayaran)
      .where(syarat),
  ]);
  return {
    ...bungkusDaftar(
      baris.map((b) => ({ ...b, lunasPada: b.lunasPada! })),
      hitung?.jumlah ?? 0,
      halaman,
    ),
    tanggal,
    jalur,
    jumlahNilai: hitung?.nilai ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Refund
// ---------------------------------------------------------------------------

export type BarisRefund = {
  id: string;
  kode: string;
  namaPemesan: string;
  /** Keuangan menghubungi pemesan untuk mengirim dananya. */
  telepon: string;
  email: string | null;
  kanal: "web" | "loket";
  alasan: AlasanRefund;
  /** Diisi bila refund hanya untuk satu tiket (kursi tidak ada di bus pengganti). */
  kursi: string | null;
  persen: number;
  nilai: number;
  status: StatusRefund;
  metodeAsal: MetodePembayaran;
  referensiAsal: string;
  /** Benar bila pembayaran asalnya lewat gateway tiruan: tidak pernah ada uang yang masuk, jadi tidak ada yang dikembalikan. */
  tanpaUang: boolean;
  /** Benar bila gateway sudah melaporkan dana transaksi asalnya dikembalikan: mengirim lagi lewat jalan lain berarti membayar dua kali. */
  sudahDikembalikanGateway: boolean;
  saluran: SaluranRefund | null;
  referensiBukti: string | null;
  catatan: string | null;
  dibuatPada: Date;
  diselesaikanPada: Date | null;
  diprosesOleh: string | null;
};

export type DaftarRefund = HasilDaftar<BarisRefund> & {
  saring: "belum" | "selesai" | "semua";
  /** Seluruh refund yang dananya belum dikirim, bukan hanya halaman ini. */
  belumDikirim: { jumlah: number; nilai: number };
};

const pemroses = alias(pengguna, "pemroses");
const BELUM_DIKIRIM: StatusRefund[] = ["menunggu", "diproses", "gagal"];

/** O-07: daftar refund. Bawaan: yang dananya belum dikirim, yang paling lama menunggu di atas. */
export async function daftarRefund(aktor: AktorMungkin, saring: { status?: string; q?: string; halaman?: number } = {}): Promise<DaftarRefund> {
  wajibIzin(aktor, "keuangan:kelola");
  const pilih = saring.status === "selesai" || saring.status === "semua" ? saring.status : "belum";
  const halaman = saring.halaman ?? 1;
  const q = saring.q?.trim();
  const syarat = and(
    pilih === "belum" ? inArray(refund.status, BELUM_DIKIRIM) : pilih === "selesai" ? eq(refund.status, "selesai") : undefined,
    q ? or(ilike(pesanan.kodeBooking, polaCari(q)), ilike(pesanan.namaPemesan, polaCari(q)), ilike(pesanan.telepon, polaCari(q))) : undefined,
  );
  const [baris, [total], [belum]] = await Promise.all([
    db
      .select({
        id: refund.id,
        kode: pesanan.kodeBooking,
        namaPemesan: pesanan.namaPemesan,
        telepon: pesanan.telepon,
        email: pesanan.email,
        kanal: pesanan.kanal,
        alasan: refund.alasan,
        kursi: tiket.nomorKursi,
        persen: refund.persen,
        nilai: refund.nilai,
        status: refund.status,
        metodeAsal: pembayaran.metode,
        referensiAsal: pembayaran.referensi,
        tanpaUang: sql<boolean>`${pembayaran.penyedia} = 'tiruan'`,
        sudahDikembalikanGateway: sql<boolean>`${pembayaran.dikembalikanGatewayPada} IS NOT NULL`,
        saluran: refund.saluran,
        referensiBukti: refund.referensiBukti,
        catatan: refund.catatan,
        dibuatPada: refund.dibuatPada,
        diselesaikanPada: refund.diselesaikanPada,
        diprosesOleh: pemroses.nama,
      })
      .from(refund)
      .innerJoin(pesanan, eq(pesanan.id, refund.pesananId))
      .innerJoin(pembayaran, eq(pembayaran.id, refund.pembayaranId))
      .leftJoin(tiket, eq(tiket.id, refund.tiketId))
      .leftJoin(pemroses, eq(pemroses.id, refund.diprosesOleh))
      .where(syarat)
      .orderBy(pilih === "belum" ? asc(refund.dibuatPada) : desc(refund.dibuatPada), asc(refund.id))
      .limit(PER_HALAMAN)
      .offset((halaman - 1) * PER_HALAMAN),
    db
      .select({ jumlah: sql<number>`count(*)::int` })
      .from(refund)
      .innerJoin(pesanan, eq(pesanan.id, refund.pesananId))
      .where(syarat),
    db
      .select({ jumlah: sql<number>`count(*)::int`, nilai: sql<number>`coalesce(sum(${refund.nilai}), 0)::float8` })
      .from(refund)
      .where(inArray(refund.status, BELUM_DIKIRIM)),
  ]);
  return { ...bungkusDaftar(baris, total?.jumlah ?? 0, halaman), saring: pilih, belumDikirim: { jumlah: belum?.jumlah ?? 0, nilai: belum?.nilai ?? 0 } };
}

const LABEL_SALURAN: Record<SaluranRefund, string> = { transfer_bank: "transfer bank", tunai: "uang tunai", gateway: "gateway pembayaran" };

const skemaSelesai = z
  .object({
    id: z.uuid("Refund tidak dikenali."),
    saluran: z.enum(["transfer_bank", "tunai", "gateway"], { error: "Pilih cara dana dikembalikan." }),
    referensiBukti: teksOpsional("Nomor bukti", 80),
    catatan: teksOpsional("Catatan", 200),
  })
  .superRefine((v, ctx) => {
    if (v.saluran !== "tunai" && (v.referensiBukti?.length ?? 0) < 3) {
      ctx.addIssue({ code: "custom", path: ["referensiBukti"], message: "Isi nomor bukti transfer atau id refund di gateway, minimal 3 karakter." });
    }
  });

/**
 * O-07: mencatat bahwa dana refund sudah dikirim ke penumpang, beserta saluran dan nomor
 * buktinya. Refund yang sudah selesai tidak bisa diubah lagi (dijaga trigger basis data).
 */
export async function selesaikanRefund(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<{ pesan: string }> {
  wajibIzin(aktor, "keuangan:kelola");
  const data = urai(skemaSelesai, masukan);

  const hasil = await db.transaction(async (tx) => {
    const [r] = await tx.select().from(refund).where(eq(refund.id, data.id)).for("update");
    if (!r) throw new GalatTidakDitemukan("Refund");
    if (r.status === "selesai") throw new GalatAturan("Refund ini sudah dicatat selesai.");
    const [ps] = await tx.select().from(pesanan).where(eq(pesanan.id, r.pesananId));
    if (!ps) throw new Error(`Refund ${r.id} tanpa pesanan.`);
    const sekarang = opsi.sekarang ?? new Date();

    await tx
      .update(refund)
      .set({ status: "selesai", saluran: data.saluran, referensiBukti: data.referensiBukti, catatan: data.catatan ?? r.catatan, diprosesOleh: aktor.id, diselesaikanPada: sekarang })
      .where(eq(refund.id, r.id));
    await tx.insert(peristiwaPesanan).values({
      pesananId: ps.id,
      jenis: "refund_selesai",
      keterangan: `Refund ${formatRupiah(r.nilai)} dikirim lewat ${LABEL_SALURAN[data.saluran]}${data.referensiBukti ? `, bukti ${data.referensiBukti}` : ""}.`,
      data: { refundId: r.id, saluran: data.saluran, nilai: r.nilai },
      waktu: sekarang,
    });
    await antrekanKabar(tx, ps, sekarang, "refund_selesai", { nilai: r.nilai, saluran: data.saluran, referensi: data.referensiBukti });
    await catatAudit(tx, aktor, {
      aksi: "ubah",
      entitas: "refund",
      entitasId: ps.kodeBooking,
      ringkasan: `Mencatat refund ${formatRupiah(r.nilai)} pesanan ${ps.kodeBooking} selesai lewat ${LABEL_SALURAN[data.saluran]}`,
      sebelum: { status: r.status },
      sesudah: { status: "selesai", saluran: data.saluran, referensiBukti: data.referensiBukti, nilai: r.nilai },
    });
    return { pesananId: ps.id, pesan: `Refund ${formatRupiah(r.nilai)} untuk pesanan ${ps.kodeBooking} dicatat selesai. Penumpang diberi tahu.` };
  });

  try {
    await prosesAntrean({ pesananId: hasil.pesananId, sekarang: opsi.sekarang });
  } catch (e) {
    log.waspada("pengiriman.ditunda", "pemberitahuan refund belum terkirim; worker akan mencobanya lagi", { pesananId: hasil.pesananId }, e);
  }
  return { pesan: hasil.pesan };
}

const skemaGagal = z.object({
  id: z.uuid("Refund tidak dikenali."),
  catatan: z
    .string({ error: "Tulis apa yang membuat pengiriman dana gagal." })
    .trim()
    .min(5, "Tulis apa yang membuat pengiriman dana gagal, minimal 5 karakter.")
    .max(200, "Catatan maksimal 200 karakter."),
});

/** O-07: menandai pengiriman dana gagal (misalnya rekening ditolak bank). Refund tetap terhitung belum dikirim dan bisa diselesaikan lagi. */
export async function gagalkanRefund(aktor: AktorMungkin, masukan: unknown): Promise<{ pesan: string }> {
  wajibIzin(aktor, "keuangan:kelola");
  const data = urai(skemaGagal, masukan);
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(refund).where(eq(refund.id, data.id)).for("update");
    if (!r) throw new GalatTidakDitemukan("Refund");
    if (r.status === "selesai") throw new GalatAturan("Refund ini sudah dicatat selesai dan tidak bisa diubah.");
    const [ps] = await tx.select({ kode: pesanan.kodeBooking }).from(pesanan).where(eq(pesanan.id, r.pesananId));
    await tx.update(refund).set({ status: "gagal", catatan: data.catatan, diprosesOleh: aktor.id }).where(eq(refund.id, r.id));
    await catatAudit(tx, aktor, {
      aksi: "ubah",
      entitas: "refund",
      entitasId: ps?.kode ?? r.id,
      ringkasan: `Menandai pengiriman refund ${formatRupiah(r.nilai)} pesanan ${ps?.kode ?? ""} gagal`,
      sebelum: { status: r.status },
      sesudah: { status: "gagal", catatan: data.catatan },
    });
    return { pesan: "Pengiriman dana ditandai gagal. Refund ini tetap ada di daftar belum dikirim." };
  });
}

// ---------------------------------------------------------------------------
// Setoran kas loket
// ---------------------------------------------------------------------------

async function hariDitutup(dbx: Pick<typeof db, "select">, tanggal: string): Promise<boolean> {
  const [ada] = await dbx.select({ tanggal: rekonsiliasiHarian.tanggal }).from(rekonsiliasiHarian).where(eq(rekonsiliasiHarian.tanggal, tanggal));
  return ada !== undefined;
}

const skemaSetoran = z.object({
  petugasId: z.uuid("Pilih petugas."),
  tanggal: tanggalHari,
  nilai: z.number({ error: "Isi jumlah setoran." }).int("Jumlah setoran harus rupiah bulat.").min(1, "Isi jumlah setoran.").max(1_000_000_000, "Jumlah setoran terlalu besar."),
  catatan: teksOpsional("Catatan", 200),
});

/** O-07: mencatat uang tunai yang diterima Keuangan dari seorang petugas loket untuk penjualan satu tanggal. */
export async function catatSetoran(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<{ id: number; pesan: string }> {
  wajibIzin(aktor, "keuangan:kelola");
  const data = urai(skemaSetoran, masukan);
  if (data.tanggal > hariIniWib(opsi.sekarang ?? new Date())) throw new GalatValidasi({ tanggal: ["Tanggal penjualan belum terjadi."] });

  return db.transaction(async (tx) => {
    if (await hariDitutup(tx, data.tanggal)) throw new GalatAturan(`Rekonsiliasi ${formatTanggal(data.tanggal)} sudah ditutup. Buka dulu sebelum mengubah setorannya.`);
    const [petugas] = await tx.select({ id: pengguna.id, nama: pengguna.nama, peran: pengguna.peran }).from(pengguna).where(eq(pengguna.id, data.petugasId));
    if (!petugas || (petugas.peran !== "loket" && petugas.peran !== "admin")) throw new GalatValidasi({ petugasId: ["Pilih petugas yang menjual di loket."] });
    const [baru] = await tx
      .insert(setoranKas)
      .values({ petugasId: petugas.id, tanggal: data.tanggal, nilai: data.nilai, catatan: data.catatan, dicatatOleh: aktor.id })
      .returning({ id: setoranKas.id });
    if (!baru) throw new Error("Setoran gagal disimpan.");
    await catatAudit(tx, aktor, {
      aksi: "tambah",
      entitas: "setoran_kas",
      entitasId: baru.id,
      ringkasan: `Mencatat setoran ${formatRupiah(data.nilai)} dari ${petugas.nama} untuk penjualan ${formatTanggal(data.tanggal)}`,
      sesudah: { petugas: petugas.nama, tanggal: data.tanggal, nilai: data.nilai, catatan: data.catatan },
    });
    return { id: baru.id, pesan: `Setoran ${formatRupiah(data.nilai)} dari ${petugas.nama} dicatat.` };
  });
}

/** O-07: menghapus setoran yang salah catat. Tidak bisa pada hari yang rekonsiliasinya sudah ditutup. */
export async function hapusSetoran(aktor: AktorMungkin, id: number): Promise<{ pesan: string }> {
  wajibIzin(aktor, "keuangan:kelola");
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(setoranKas).where(eq(setoranKas.id, id)).for("update");
    if (!s) throw new GalatTidakDitemukan("Setoran");
    if (await hariDitutup(tx, s.tanggal)) throw new GalatAturan(`Rekonsiliasi ${formatTanggal(s.tanggal)} sudah ditutup. Buka dulu sebelum mengubah setorannya.`);
    const [petugas] = await tx.select({ nama: pengguna.nama }).from(pengguna).where(eq(pengguna.id, s.petugasId));
    await tx.delete(setoranKas).where(eq(setoranKas.id, s.id));
    await catatAudit(tx, aktor, {
      aksi: "hapus",
      entitas: "setoran_kas",
      entitasId: s.id,
      ringkasan: `Menghapus setoran ${formatRupiah(s.nilai)} dari ${petugas?.nama ?? "petugas"} untuk penjualan ${formatTanggal(s.tanggal)}`,
      sebelum: { petugas: petugas?.nama ?? null, tanggal: s.tanggal, nilai: s.nilai, catatan: s.catatan },
    });
    return { pesan: "Setoran dihapus." };
  });
}

// ---------------------------------------------------------------------------
// Rekonsiliasi harian
// ---------------------------------------------------------------------------

export type BedaGateway = {
  referensi: string;
  kode: string | null;
  /** Nilai menurut sistem; null bila sistem tidak mencatatnya lunas. */
  sistem: number | null;
  /** Nilai menurut gateway; null bila gateway tidak mencatatnya lunas atau tidak bisa ditanya. */
  gateway: number | null;
  keterangan: string;
};

export type BarisGateway = {
  penyedia: string;
  /** laporan = daftar transaksi lunas dari gateway; cek_status = ditanya per transaksi; tidak_tersedia = gateway tidak terpasang. */
  cara: "laporan" | "cek_status" | "tidak_tersedia";
  sistem: { jumlah: number; nilai: number };
  gateway: { jumlah: number; nilai: number };
  selisih: number;
  beda: BedaGateway[];
  catatan: string | null;
};

export type BarisKas = {
  petugasId: string;
  nama: string;
  /** Jumlah pembayaran tunai dan nilainya menurut sistem. */
  jumlah: number;
  tunai: number;
  setoran: number;
  selisih: number;
  daftarSetoran: { id: number; nilai: number; catatan: string | null; dibuatPada: Date }[];
};

export type Anomali = { kode: string; keterangan: string; nilai: number };

export type Rekonsiliasi = {
  tanggal: string;
  /** Hari itu sudah lewat (WIB), jadi angkanya tidak akan bertambah lagi dan boleh ditutup. */
  hariBerakhir: boolean;
  masuk: { gateway: number; loket: number; total: number };
  gateway: { baris: BarisGateway[]; selisih: number };
  kas: { baris: BarisKas[]; tunai: number; setoran: number; selisih: number };
  refund: {
    /** Ditandai pada hari itu. */
    ditandai: { jumlah: number; nilai: number };
    /** Dananya dikirim pada hari itu. */
    dikirim: { jumlah: number; nilai: number };
    /** Semua refund yang dananya belum dikirim sampai sekarang. */
    belumDikirim: { jumlah: number; nilai: number };
  };
  /**
   * Seluruh uang yang pernah masuk, diurai habis: tiket yang masih berlaku, potongan
   * pembatalan, refund yang sudah dikirim, dan refund yang belum dikirim. Sisa yang tidak
   * terurai adalah selisih.
   */
  sistem: { masuk: number; tiketBerlaku: number; potongan: number; refundDikirim: number; refundBelumDikirim: number; selisih: number; anomali: Anomali[] };
  selisihTotal: number;
  tutup: { ditutupPada: Date; oleh: string | null; penjelasan: string | null; selisihGateway: number; selisihKas: number; ringkasan: Record<string, number> } | null;
  /** Petugas yang bisa dipilih saat mencatat setoran. */
  pilihanPetugas: { id: string; nama: string }[];
};

type BayarSistem = { referensi: string; nilai: number; kode: string };

/** Batas jumlah pertanyaan ke gateway untuk satu hari, supaya halaman tidak menggantung. */
const MAKS_TANYA = 400;

async function berkelompok<T, H>(daftar: T[], ukuran: number, kerja: (butir: T) => Promise<H>): Promise<H[]> {
  const hasil: H[] = [];
  for (let i = 0; i < daftar.length; i += ukuran) hasil.push(...(await Promise.all(daftar.slice(i, i + ukuran).map(kerja))));
  return hasil;
}

async function bandingkanGateway(penyedia: string, sistem: BayarSistem[], awal: Date, akhir: Date): Promise<BarisGateway> {
  const nilaiSistem = sistem.reduce((n, s) => n + s.nilai, 0);
  const dasar = { penyedia, sistem: { jumlah: sistem.length, nilai: nilaiSistem } };
  const gerbang = gerbangBernama(penyedia);
  if (!gerbang) {
    return {
      ...dasar,
      cara: "tidak_tersedia",
      gateway: { jumlah: 0, nilai: 0 },
      selisih: nilaiSistem,
      beda: [],
      catatan: `Gateway "${penyedia}" tidak terpasang di server ini, jadi catatannya tidak bisa dibandingkan.`,
    };
  }

  const beda: BedaGateway[] = [];
  const gateway = { jumlah: 0, nilai: 0 };
  let selisih = 0;
  let sisaTanya = MAKS_TANYA;
  let catatan: string | null = null;

  /** Nilai lunas menurut gateway untuk satu referensi; null bila tidak lunas; "galat" bila gateway tidak menjawab. */
  const tanya = async (referensi: string, nilaiBawaan: number): Promise<number | null | "galat"> => {
    if (sisaTanya <= 0) return "galat";
    sisaTanya -= 1;
    try {
      const kabar = await gerbang.cekStatus(referensi);
      // "dikembalikan" berarti dananya pernah diterima gateway, lalu dikembalikan lewat gateway.
      return kabar && (kabar.status === "lunas" || kabar.status === "dikembalikan") ? (kabar.nilai ?? nilaiBawaan) : null;
    } catch {
      return "galat";
    }
  };

  // Laporan diambil sehari lebih lebar di kedua sisi: dana yang dibayar 23.59 bisa baru tercatat lunas 00.00.
  let laporan: Map<string, { nilai: number; dibayarPada: Date }> | null = null;
  if (gerbang.laporanLunas) {
    try {
      laporan = new Map((await gerbang.laporanLunas(new Date(awal.getTime() - HARI_MS), new Date(akhir.getTime() + HARI_MS))).map((g) => [g.referensi, g]));
    } catch {
      catatan = "Laporan harian gateway tidak bisa diambil; dibandingkan per transaksi.";
    }
  }

  const jawaban = await berkelompok(sistem, 5, async (s) => ({ s, g: laporan?.get(s.referensi)?.nilai ?? (await tanya(s.referensi, s.nilai)) }));
  for (const { s, g } of jawaban) {
    if (g === "galat") {
      selisih += s.nilai;
      beda.push({ referensi: s.referensi, kode: s.kode, sistem: s.nilai, gateway: null, keterangan: "Gateway tidak bisa ditanya untuk transaksi ini" });
      continue;
    }
    if (g === null) {
      selisih += s.nilai;
      beda.push({ referensi: s.referensi, kode: s.kode, sistem: s.nilai, gateway: null, keterangan: "Lunas di sistem, tidak lunas di gateway" });
      continue;
    }
    gateway.jumlah += 1;
    gateway.nilai += g;
    if (g !== s.nilai) {
      selisih += Math.abs(s.nilai - g);
      beda.push({ referensi: s.referensi, kode: s.kode, sistem: s.nilai, gateway: g, keterangan: "Nilai berbeda" });
    }
  }

  // Sisi sebaliknya: dana yang sudah diterima gateway hari itu tetapi tidak lunas di sistem.
  const dikenal = new Set(sistem.map((s) => s.referensi));
  let calon: { referensi: string; nilai: number }[];
  if (laporan) {
    calon = [...laporan].filter(([referensi, g]) => !dikenal.has(referensi) && g.dibayarPada >= awal && g.dibayarPada < akhir).map(([referensi, g]) => ({ referensi, nilai: g.nilai }));
  } else {
    // Tanpa laporan: tanyakan percobaan bayar hari itu yang menurut sistem tidak lunas.
    const belum = await db
      .select({ referensi: pembayaran.referensi, nilai: pembayaran.nilai })
      .from(pembayaran)
      .where(and(eq(pembayaran.penyedia, penyedia), ne(pembayaran.status, "lunas"), gte(pembayaran.dibuatPada, awal), lt(pembayaran.dibuatPada, akhir)))
      .orderBy(asc(pembayaran.dibuatPada))
      .limit(MAKS_TANYA);
    const terbayar = await berkelompok(belum, 5, async (b) => ({ referensi: b.referensi, g: await tanya(b.referensi, b.nilai) }));
    calon = terbayar.flatMap((t) => (typeof t.g === "number" ? [{ referensi: t.referensi, nilai: t.g }] : []));
  }
  if (calon.length > 0) {
    const milik = await db
      .select({ referensi: pembayaran.referensi, status: pembayaran.status, kode: pesanan.kodeBooking })
      .from(pembayaran)
      .innerJoin(pesanan, eq(pesanan.id, pembayaran.pesananId))
      .where(inArray(pembayaran.referensi, calon.map((c) => c.referensi)));
    for (const c of calon) {
      const m = milik.find((x) => x.referensi === c.referensi);
      // Lunas di sistem pada hari lain: dihitung pada rekonsiliasi hari itu.
      if (m?.status === "lunas") continue;
      gateway.jumlah += 1;
      gateway.nilai += c.nilai;
      selisih += c.nilai;
      beda.push({ referensi: c.referensi, kode: m?.kode ?? null, sistem: null, gateway: c.nilai, keterangan: m ? "Lunas di gateway, belum lunas di sistem" : "Ada di gateway, tidak dikenal sistem" });
    }
  }
  if (sisaTanya <= 0) catatan = `Lebih dari ${MAKS_TANYA} transaksi perlu ditanyakan ke gateway; sisanya dihitung sebagai selisih sampai diperiksa.`;

  return { ...dasar, cara: laporan ? "laporan" : "cek_status", gateway, selisih, beda, catatan };
}

type UraianSistem = { masuk: number; tiket_berlaku: number; potongan: number; refund_dikirim: number; refund_belum: number; dana_tanpa_tiket: number; tiket_tanpa_dana: number };

/** Uang per pesanan yang pernah dibayar: masuk, refund, dan nilai tiket yang masih berlaku. */
const PER_PESANAN = sql`
  SELECT p.kode_booking, p.status, (p.terbit_pada IS NOT NULL) AS pernah_terbit,
         m.masuk, r.refund, r.dikirim,
         CASE WHEN p.status = 'terbit' THEN t.tiket + p.biaya_layanan ELSE 0 END AS berlaku
  FROM pesanan p
  JOIN LATERAL (SELECT coalesce(sum(b.nilai), 0)::float8 AS masuk FROM pembayaran b WHERE b.pesanan_id = p.id AND b.status = 'lunas') m ON m.masuk > 0
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(x.nilai), 0)::float8 AS refund, coalesce(sum(x.nilai) FILTER (WHERE x.status = 'selesai'), 0)::float8 AS dikirim
    FROM refund x WHERE x.pesanan_id = p.id
  ) r
  CROSS JOIN LATERAL (SELECT coalesce(sum(k.harga), 0)::float8 AS tiket FROM tiket k WHERE k.pesanan_id = p.id AND k.status = 'terjual') t
`;

async function uraiSistem(): Promise<Rekonsiliasi["sistem"]> {
  const [[u], ganjil] = await Promise.all([
    db.execute<UraianSistem>(sql`
      WITH o AS (${PER_PESANAN})
      SELECT coalesce(sum(masuk), 0)::float8 AS masuk,
             coalesce(sum(berlaku), 0)::float8 AS tiket_berlaku,
             coalesce(sum(CASE WHEN pernah_terbit THEN greatest(masuk - refund - berlaku, 0) ELSE 0 END), 0)::float8 AS potongan,
             coalesce(sum(dikirim), 0)::float8 AS refund_dikirim,
             coalesce(sum(refund - dikirim), 0)::float8 AS refund_belum,
             coalesce(sum(CASE WHEN NOT pernah_terbit THEN abs(masuk - refund) ELSE 0 END), 0)::float8 AS dana_tanpa_tiket,
             coalesce(sum(CASE WHEN pernah_terbit THEN greatest(berlaku - (masuk - refund), 0) ELSE 0 END), 0)::float8 AS tiket_tanpa_dana
      FROM o
    `),
    db.execute<{ kode_booking: string; pernah_terbit: boolean; masuk: number; refund: number; berlaku: number }>(sql`
      WITH o AS (${PER_PESANAN})
      SELECT kode_booking, pernah_terbit, masuk, refund, berlaku FROM o
      WHERE (NOT pernah_terbit AND masuk <> refund) OR (pernah_terbit AND berlaku > masuk - refund)
      ORDER BY kode_booking LIMIT 25
    `),
  ]);
  const anomali: Anomali[] = ganjil.map((g) =>
    g.pernah_terbit
      ? { kode: g.kode_booking, keterangan: "Tiket berlaku bernilai lebih besar daripada dana yang tersisa", nilai: g.berlaku - (g.masuk - g.refund) }
      : { kode: g.kode_booking, keterangan: "Dana masuk tanpa tiket terbit dan belum seluruhnya ditandai refund", nilai: Math.abs(g.masuk - g.refund) },
  );
  return {
    masuk: u?.masuk ?? 0,
    tiketBerlaku: u?.tiket_berlaku ?? 0,
    potongan: u?.potongan ?? 0,
    refundDikirim: u?.refund_dikirim ?? 0,
    refundBelumDikirim: u?.refund_belum ?? 0,
    selisih: (u?.dana_tanpa_tiket ?? 0) + (u?.tiket_tanpa_dana ?? 0),
    anomali,
  };
}

const penutup = alias(pengguna, "penutup");

async function hitungRekonsiliasi(tanggal: string, sekarang: Date): Promise<Rekonsiliasi> {
  const { awal, akhir } = selangHari(tanggal);
  const diHari = (kolom: typeof pembayaran.lunasPada | typeof pembayaran.dikembalikanGatewayPada | typeof refund.dibuatPada | typeof refund.diselesaikanPada) => and(gte(kolom, awal), lt(kolom, akhir));

  const [lunas, setoran, [ditandai], [dikirim], [belum], sistem, [tutup], staf, ditarik] = await Promise.all([
    db
      .select({ referensi: pembayaran.referensi, penyedia: pembayaran.penyedia, nilai: pembayaran.nilai, petugasId: pembayaran.petugasId, kode: pesanan.kodeBooking })
      .from(pembayaran)
      .innerJoin(pesanan, eq(pesanan.id, pembayaran.pesananId))
      .where(and(eq(pembayaran.status, "lunas"), diHari(pembayaran.lunasPada))),
    db
      .select({ id: setoranKas.id, petugasId: setoranKas.petugasId, nilai: setoranKas.nilai, catatan: setoranKas.catatan, dibuatPada: setoranKas.dibuatPada })
      .from(setoranKas)
      .where(eq(setoranKas.tanggal, tanggal))
      .orderBy(asc(setoranKas.id)),
    db
      .select({ jumlah: sql<number>`count(*)::int`, nilai: sql<number>`coalesce(sum(${refund.nilai}), 0)::float8` })
      .from(refund)
      .where(diHari(refund.dibuatPada)),
    db
      .select({ jumlah: sql<number>`count(*)::int`, nilai: sql<number>`coalesce(sum(${refund.nilai}), 0)::float8` })
      .from(refund)
      .where(and(eq(refund.status, "selesai"), diHari(refund.diselesaikanPada))),
    db
      .select({ jumlah: sql<number>`count(*)::int`, nilai: sql<number>`coalesce(sum(${refund.nilai}), 0)::float8` })
      .from(refund)
      .where(inArray(refund.status, BELUM_DIKIRIM)),
    uraiSistem(),
    db
      .select({
        ditutupPada: rekonsiliasiHarian.ditutupPada,
        oleh: penutup.nama,
        penjelasan: rekonsiliasiHarian.penjelasan,
        selisihGateway: rekonsiliasiHarian.selisihGateway,
        selisihKas: rekonsiliasiHarian.selisihKas,
        ringkasan: rekonsiliasiHarian.ringkasan,
      })
      .from(rekonsiliasiHarian)
      .leftJoin(penutup, eq(penutup.id, rekonsiliasiHarian.ditutupOleh))
      .where(eq(rekonsiliasiHarian.tanggal, tanggal)),
    db
      .select({ id: pengguna.id, nama: pengguna.nama, peran: pengguna.peran, aktif: pengguna.aktif })
      .from(pengguna)
      .where(inArray(pengguna.peran, ["loket", "admin"]))
      .orderBy(asc(pengguna.nama)),
    // Dana yang dilaporkan gateway dikembalikan hari itu, tanpa refund lewat gateway yang tercatat selesai
    // untuk pembayaran yang sama: uangnya sudah keluar, tetapi sistem masih menghitungnya ada.
    db
      .select({ referensi: pembayaran.referensi, penyedia: pembayaran.penyedia, nilai: pembayaran.nilai, kode: pesanan.kodeBooking })
      .from(pembayaran)
      .innerJoin(pesanan, eq(pesanan.id, pembayaran.pesananId))
      .where(
        and(
          eq(pembayaran.status, "lunas"),
          diHari(pembayaran.dikembalikanGatewayPada),
          sql`NOT EXISTS (SELECT 1 FROM ${refund} x WHERE x.pembayaran_id = ${pembayaran.id} AND x.status = 'selesai' AND x.saluran = 'gateway')`,
        ),
      )
      .orderBy(asc(pembayaran.referensi)),
  ]);

  // Gateway: per penyedia, per transaksi.
  const lewatGateway = lunas.filter((l) => l.penyedia !== "loket");
  const penyedia = [...new Set([...lewatGateway, ...ditarik].map((l) => l.penyedia))].sort();
  // Gateway yang sedang dipakai ikut diperiksa walau sistem tidak mencatat apa pun hari itu:
  // dana bisa saja masuk ke gateway tanpa diketahui sistem.
  try {
    const utama = gerbangPembayaran();
    if (utama.laporanLunas && !penyedia.includes(utama.nama)) penyedia.push(utama.nama);
  } catch {
    // Gateway belum dikonfigurasi: yang dibandingkan hanya penyedia yang punya transaksi.
  }
  const barisGateway: BarisGateway[] = [];
  for (const nama of penyedia) {
    const baris = await bandingkanGateway(nama, lewatGateway.filter((l) => l.penyedia === nama), awal, akhir);
    for (const d of ditarik.filter((x) => x.penyedia === nama)) {
      baris.selisih += d.nilai;
      baris.beda.push({ referensi: d.referensi, kode: d.kode, sistem: d.nilai, gateway: null, keterangan: "Gateway mengembalikan dana ini, tetapi belum ada refund lewat gateway yang tercatat selesai" });
    }
    barisGateway.push(baris);
  }

  // Kas loket: per petugas.
  const tunai = lunas.filter((l) => l.penyedia === "loket");
  const idPetugas = [...new Set([...tunai.map((t) => t.petugasId), ...setoran.map((s) => s.petugasId)].filter((id): id is string => id !== null))];
  const barisKas: BarisKas[] = idPetugas
    .map((id) => {
      const milik = tunai.filter((t) => t.petugasId === id);
      const disetor = setoran.filter((s) => s.petugasId === id);
      const nilaiTunai = milik.reduce((n, t) => n + t.nilai, 0);
      const nilaiSetor = disetor.reduce((n, s) => n + s.nilai, 0);
      return {
        petugasId: id,
        nama: staf.find((s) => s.id === id)?.nama ?? "Petugas",
        jumlah: milik.length,
        tunai: nilaiTunai,
        setoran: nilaiSetor,
        selisih: nilaiTunai - nilaiSetor,
        daftarSetoran: disetor.map(({ id: idSetoran, nilai, catatan, dibuatPada }) => ({ id: idSetoran, nilai, catatan, dibuatPada })),
      };
    })
    .sort((a, b) => a.nama.localeCompare(b.nama, "id"));

  const selisihGateway = barisGateway.reduce((n, b) => n + b.selisih, 0);
  const selisihKas = barisKas.reduce((n, b) => n + Math.abs(b.selisih), 0);
  const masukGateway = lewatGateway.reduce((n, l) => n + l.nilai, 0);
  const masukLoket = tunai.reduce((n, l) => n + l.nilai, 0);

  return {
    tanggal,
    hariBerakhir: tanggal < hariIniWib(sekarang),
    masuk: { gateway: masukGateway, loket: masukLoket, total: masukGateway + masukLoket },
    gateway: { baris: barisGateway, selisih: selisihGateway },
    kas: { baris: barisKas, tunai: masukLoket, setoran: setoran.reduce((n, s) => n + s.nilai, 0), selisih: selisihKas },
    refund: {
      ditandai: { jumlah: ditandai?.jumlah ?? 0, nilai: ditandai?.nilai ?? 0 },
      dikirim: { jumlah: dikirim?.jumlah ?? 0, nilai: dikirim?.nilai ?? 0 },
      belumDikirim: { jumlah: belum?.jumlah ?? 0, nilai: belum?.nilai ?? 0 },
    },
    sistem,
    selisihTotal: selisihGateway + selisihKas + sistem.selisih,
    tutup: tutup ?? null,
    pilihanPetugas: staf.filter((s) => s.aktif || idPetugas.includes(s.id)).map((s) => ({ id: s.id, nama: s.nama })),
  };
}

/** O-07: uang di gateway, kas loket, dan sistem untuk satu tanggal (WIB), berdampingan beserta selisihnya. */
export async function rekonsiliasiHari(aktor: AktorMungkin, tanggal?: string, opsi: Opsi = {}): Promise<Rekonsiliasi> {
  wajibIzin(aktor, "keuangan:kelola");
  const sekarang = opsi.sekarang ?? new Date();
  return hitungRekonsiliasi(tanggal && tanggalSah(tanggal) ? tanggal : hariIniWib(sekarang), sekarang);
}

const skemaTutup = z.object({ tanggal: tanggalHari, penjelasan: teksOpsional("Penjelasan", 500) });

/**
 * O-07: menutup rekonsiliasi satu hari yang sudah lewat. Bila masih ada selisih, penjelasannya
 * wajib diisi (minimal 10 karakter) dan ikut tersimpan. Angka pokok hari itu disalin saat
 * ditutup, supaya laporan lama tidak berubah.
 */
export async function tutupHari(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<{ selisih: number; pesan: string }> {
  wajibIzin(aktor, "keuangan:kelola");
  const data = urai(skemaTutup, masukan);
  const sekarang = opsi.sekarang ?? new Date();
  if (data.tanggal >= hariIniWib(sekarang)) throw new GalatAturan("Hari ini belum berakhir. Rekonsiliasi ditutup setelah harinya lewat, supaya tidak ada uang yang masuk sesudah ditutup.");

  const r = await hitungRekonsiliasi(data.tanggal, sekarang);
  if (r.tutup) throw new GalatAturan(`Rekonsiliasi ${formatTanggal(data.tanggal)} sudah ditutup.`);
  if (r.selisihTotal !== 0 && (data.penjelasan?.length ?? 0) < 10) {
    throw new GalatValidasi({ penjelasan: [`Masih ada selisih ${formatRupiah(r.selisihTotal)}. Tulis penjelasannya, minimal 10 karakter.`] });
  }
  const ringkasan: Record<string, number> = {
    masukGateway: r.masuk.gateway,
    masukLoket: r.masuk.loket,
    menurutGateway: r.gateway.baris.reduce((n, b) => n + b.gateway.nilai, 0),
    setoranKas: r.kas.setoran,
    refundDitandai: r.refund.ditandai.nilai,
    refundDikirim: r.refund.dikirim.nilai,
    refundBelumDikirim: r.refund.belumDikirim.nilai,
    selisihGateway: r.gateway.selisih,
    selisihKas: r.kas.selisih,
    selisihSistem: r.sistem.selisih,
  };

  try {
    await db.transaction(async (tx) => {
      await tx.insert(rekonsiliasiHarian).values({
        tanggal: data.tanggal,
        selisihGateway: r.gateway.selisih,
        selisihKas: r.kas.selisih,
        penjelasan: data.penjelasan,
        ringkasan,
        ditutupOleh: aktor.id,
        ditutupPada: sekarang,
      });
      await catatAudit(tx, aktor, {
        aksi: "tambah",
        entitas: "rekonsiliasi",
        entitasId: data.tanggal,
        ringkasan: `Menutup rekonsiliasi ${formatTanggal(data.tanggal)} dengan selisih ${formatRupiah(r.selisihTotal)}`,
        sesudah: { ...ringkasan, penjelasan: data.penjelasan },
      });
    });
  } catch (e) {
    if (sebagaiGalatPg(e)?.code === KODE_PG.unikDilanggar) throw new GalatAturan(`Rekonsiliasi ${formatTanggal(data.tanggal)} sudah ditutup.`);
    throw e;
  }
  return {
    selisih: r.selisihTotal,
    pesan: r.selisihTotal === 0 ? `Rekonsiliasi ${formatTanggal(data.tanggal)} ditutup tanpa selisih.` : `Rekonsiliasi ${formatTanggal(data.tanggal)} ditutup dengan selisih ${formatRupiah(r.selisihTotal)} yang sudah dijelaskan.`,
  };
}

/** O-07: membuka lagi rekonsiliasi yang sudah ditutup, misalnya untuk membetulkan setoran. Tercatat di log audit. */
export async function bukaHari(aktor: AktorMungkin, masukan: unknown): Promise<{ pesan: string }> {
  wajibIzin(aktor, "keuangan:kelola");
  const data = urai(z.object({ tanggal: tanggalHari }), masukan);
  return db.transaction(async (tx) => {
    const [lama] = await tx.delete(rekonsiliasiHarian).where(eq(rekonsiliasiHarian.tanggal, data.tanggal)).returning();
    if (!lama) throw new GalatAturan(`Rekonsiliasi ${formatTanggal(data.tanggal)} belum ditutup.`);
    await catatAudit(tx, aktor, {
      aksi: "hapus",
      entitas: "rekonsiliasi",
      entitasId: data.tanggal,
      ringkasan: `Membuka lagi rekonsiliasi ${formatTanggal(data.tanggal)}`,
      sebelum: { ...lama.ringkasan, penjelasan: lama.penjelasan },
    });
    return { pesan: `Rekonsiliasi ${formatTanggal(data.tanggal)} dibuka lagi.` };
  });
}

export type HariTutup = { tanggal: string; selisih: number; penjelasan: string | null; ditutupPada: Date; oleh: string | null };

/** O-07: hari-hari yang rekonsiliasinya sudah ditutup, terbaru di atas. */
export async function riwayatTutup(aktor: AktorMungkin): Promise<HariTutup[]> {
  wajibIzin(aktor, "keuangan:kelola");
  const baris = await db
    .select({
      tanggal: rekonsiliasiHarian.tanggal,
      selisihGateway: rekonsiliasiHarian.selisihGateway,
      selisihKas: rekonsiliasiHarian.selisihKas,
      ringkasan: rekonsiliasiHarian.ringkasan,
      penjelasan: rekonsiliasiHarian.penjelasan,
      ditutupPada: rekonsiliasiHarian.ditutupPada,
      oleh: penutup.nama,
    })
    .from(rekonsiliasiHarian)
    .leftJoin(penutup, eq(penutup.id, rekonsiliasiHarian.ditutupOleh))
    .orderBy(desc(rekonsiliasiHarian.tanggal))
    .limit(31);
  return baris.map((b) => ({
    tanggal: b.tanggal,
    selisih: b.selisihGateway + b.selisihKas + (b.ringkasan.selisihSistem ?? 0),
    penjelasan: b.penjelasan,
    ditutupPada: b.ditutupPada,
    oleh: b.oleh,
  }));
}
