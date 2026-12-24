/**
 * Pembayaran (P-06; Aturan 3, 4, 5).
 *
 * ATURAN 3: tiket hanya terbit lewat dua pintu di berkas ini.
 * - Web: `prosesKabar`, yang hanya dipanggil dengan kabar dari gateway: notifikasi webhook yang
 *   tanda tangannya sudah diverifikasi adapter, atau jawaban cek status ke gateway. Tidak ada
 *   jalur dari halaman peramban; peramban hanya boleh meminta server bertanya ke gateway
 *   (`periksaPembayaran`).
 * - Loket: `terbitkanTunai`, yang mencatat uang tunai atas nama petugas loket yang menerimanya.
 *
 * ATURAN 4: `pembayaran.referensi` unik dan barisnya dikunci selama diproses, jadi kabar
 * "lunas" kedua untuk referensi yang sama mendapati baris sudah lunas dan tidak berbuat apa-apa.
 *
 * ATURAN 5: dana yang masuk setelah kursi dilepas mencoba mengunci lagi kursi yang sama.
 * Berhasil: tiket terbit. Kursi sudah diambil orang lain: refund 100%.
 *
 * Urutan kunci di semua transaksi: kunci perjalanan, baris pesanan, baris pembayaran, tiket.
 */
import { createHash } from "node:crypto";
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { db, KODE_PG, sebagaiGalatPg, type Tx } from "@/db/klien";
import { bus, kursi, notifikasiPembayaran, pembayaran, peristiwaPesanan, perjalanan, pesanan, refund, tiket, type AlasanRefund, type Pembayaran, type Pesanan, type StatusPesanan } from "@/db/skema";
import { GalatAkses, GalatAturan } from "@/lib/galat";
import { LABEL_METODE, METODE_BAYAR } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { gerbangBernama, gerbangPembayaran } from "../adapter";
import { GalatTandaTangan, type KabarPembayaran } from "../adapter/pembayaran";
import { punyaIzin, type Aktor } from "../izin";
import { urlAplikasi } from "../konfig";
import { urai, z } from "../validasi";
import { wajibAksesPesanan, type Pemesan } from "./akses";
import { antrekanTiket } from "./pengiriman";
import { jamBasisData, kunciPerjalanan, kursiBentrok, lepasKunciPerjalanan, muatRuas } from "./ruas";
import { log } from "../log";
import { laporkan } from "../pemantauan";

type Sumber = "webhook" | "cek_status";

/** Jarak minimal antar cek status yang dipicu halaman pesanan, per pembayaran. */
const DETIK_JEDA_PERIKSA = 4;
/** Bila gateway tidak bisa dihubungi saat kunci habis, pelepasan kursi ditunda paling lama selama ini. */
const MENIT_TENGGANG_GATEWAY = 5;
/**
 * Percobaan bayar yang sudah tertutup (kedaluwarsa, gagal, atau diganti metode lain) masih ditanyakan
 * ke gateway selama ini setelah batas waktunya, untuk menangkap dana yang tetap masuk. Gateway tidak
 * selalu bisa menutup transaksi: di Snap Midtrans, satu order boleh dicoba berkali-kali dan halaman
 * yang metodenya belum dipilih tidak bisa ditutup (docs/rujukan/midtrans.md bagian 14 dan 15).
 */
const MENIT_PANTAU_TERLAMBAT = 90;
/** Percobaan yang sudah tertutup cukup ditanyakan sejarang ini selagi halaman pesanan terbuka. */
const DETIK_JEDA_PERIKSA_TERTUTUP = 60;
const STATUS_TERTUTUP = ["kedaluwarsa", "gagal", "dibatalkan"] as const;

// ---------------------------------------------------------------------------
// Memulai pembayaran
// ---------------------------------------------------------------------------

const skemaMulai = z.object({ metode: z.enum(METODE_BAYAR, { error: "Pilih metode pembayaran." }) });

async function tutupDiam(bayar: Pick<Pembayaran, "penyedia" | "referensi">): Promise<void> {
  try {
    await gerbangBernama(bayar.penyedia)?.tutup(bayar.referensi);
  } catch (e) {
    // Gagal menutup tidak berbahaya: dana yang tetap masuk diproses sebagai dana terlambat atau bayar ganda.
    log.waspada("gateway.gagal_menutup", "transaksi tidak bisa ditutup di gateway", { referensi: bayar.referensi, penyedia: bayar.penyedia }, e);
  }
}

/**
 * Menutup di gateway percobaan bayar yang sudah ditutup di catatan kita, misalnya karena
 * perjalanannya dibatalkan PO (O-05). Dipanggil setelah transaksi basis data selesai.
 */
export async function tutupPercobaanBayar(daftar: Pick<Pembayaran, "penyedia" | "referensi">[]): Promise<void> {
  for (const bayar of daftar) await tutupDiam(bayar);
}

/**
 * P-06: membuat transaksi di gateway untuk metode yang dipilih. Nilainya selalu total yang
 * tersimpan di pesanan (Aturan 6), bukan angka dari peramban. Memilih metode lain menutup
 * percobaan sebelumnya; satu pesanan hanya punya satu percobaan yang menunggu.
 */
export async function mulaiPembayaran(pemesan: Pemesan, kode: unknown, masukan: unknown, opsi: { sekarang?: Date } = {}): Promise<{ referensi: string }> {
  const awal = await wajibAksesPesanan(pemesan, kode);
  const { metode } = urai(skemaMulai, masukan);
  const gerbang = gerbangPembayaran();

  const siap = await db.transaction(async (tx) => {
    const [p] = await tx.select().from(pesanan).where(eq(pesanan.id, awal.id)).for("update");
    const sekarang = opsi.sekarang ?? (await jamBasisData(tx));
    if (!p || p.status !== "menunggu_bayar") throw new GalatAturan("Pesanan ini tidak lagi menunggu pembayaran.");
    // Pesanan loket dibayar tunai kepada petugas; tidak pernah lewat gateway.
    if (p.kanal !== "web" || !p.email) throw new GalatAturan("Pesanan ini dibayar tunai di loket.");
    if (p.batasBayarPada <= sekarang) throw new GalatAturan("Batas bayar sudah lewat dan kursi dilepas. Pesan ulang untuk melanjutkan.");

    const [berjalan] = await tx
      .select()
      .from(pembayaran)
      .where(and(eq(pembayaran.pesananId, p.id), eq(pembayaran.status, "menunggu")))
      .for("update");
    if (berjalan && berjalan.metode === metode && berjalan.penyedia === gerbang.nama && berjalan.instruksi) {
      return { p, sekarang, baris: berjalan, baru: false, diganti: null };
    }
    if (berjalan) await tx.update(pembayaran).set({ status: "dibatalkan" }).where(eq(pembayaran.id, berjalan.id));

    const [{ jumlah } = { jumlah: 0 }] = await tx.select({ jumlah: count() }).from(pembayaran).where(eq(pembayaran.pesananId, p.id));
    const [baris] = await tx
      .insert(pembayaran)
      .values({
        pesananId: p.id,
        penyedia: gerbang.nama,
        metode,
        nilai: p.total,
        referensi: `${p.kodeBooking}-${jumlah + 1}`,
        // Gateway diminta menolak pembayaran setelah kunci kursi habis.
        kedaluwarsaPada: p.batasBayarPada,
      })
      .returning();
    await tx.insert(peristiwaPesanan).values({
      pesananId: p.id,
      jenis: "pembayaran_dimulai",
      keterangan: `Pembayaran ${LABEL_METODE[metode]} dimulai.`,
      data: { referensi: baris!.referensi, metode },
      waktu: sekarang,
    });
    return { p, sekarang, baris: baris!, baru: true, diganti: berjalan ?? null };
  });

  if (!siap.baru) return { referensi: siap.baris.referensi };
  if (siap.diganti) await tutupDiam(siap.diganti);

  // Panggilan ke gateway dilakukan di luar transaksi supaya tidak menahan kunci baris.
  const { p, baris } = siap;
  try {
    const daftarTiket = await db.select({ harga: tiket.harga, jumlah: count() }).from(tiket).where(eq(tiket.pesananId, p.id)).groupBy(tiket.harga);
    const butir = daftarTiket.map((t, i) => ({ id: `TIKET-${i + 1}`, nama: "Tiket bus Horas Trans", harga: t.harga, jumlah: t.jumlah }));
    if (p.biayaLayanan > 0) butir.push({ id: "BIAYA", nama: "Biaya layanan", harga: p.biayaLayanan, jumlah: 1 });
    const dibuat = await gerbang.buatTransaksi({
      referensi: baris.referensi,
      nilai: baris.nilai,
      metode,
      kedaluwarsaPada: baris.kedaluwarsaPada,
      sekarang: siap.sekarang,
      pemesan: { nama: p.namaPemesan, email: p.email ?? "", telepon: p.telepon },
      butir,
      urlSelesai: `${urlAplikasi()}/pesanan/${p.kodeBooking}`,
    });
    await db.update(pembayaran).set({ idTransaksiGateway: dibuat.idTransaksiGateway, instruksi: dibuat.instruksi }).where(eq(pembayaran.id, baris.id));
  } catch (e) {
    log.galat("gateway.gagal_membuat", "gateway gagal membuat transaksi", { referensi: baris.referensi, penyedia: gerbang.nama }, e);
    await laporkan({ jenis: "gateway_gagal", kunci: gerbang.nama, ringkasan: `Gateway ${gerbang.nama} gagal membuat transaksi pembayaran. Penumpang diminta mencoba lagi.`, data: { penyedia: gerbang.nama, referensi: baris.referensi } });
    await db
      .update(pembayaran)
      .set({ status: "gagal" })
      .where(and(eq(pembayaran.id, baris.id), eq(pembayaran.status, "menunggu")));
    throw new GalatAturan("Gateway pembayaran sedang tidak bisa dihubungi. Coba lagi sebentar lagi atau pilih metode lain.");
  }
  return { referensi: baris.referensi };
}

// ---------------------------------------------------------------------------
// Memproses kabar dari gateway
// ---------------------------------------------------------------------------

export type HasilKabar =
  /** Tiket terbit oleh kabar ini. */
  | { hasil: "terbit"; pesananId: string; terlambat: boolean }
  /** Kabar lunas untuk pembayaran yang sudah lunas: tidak ada yang berubah (Aturan 4). */
  | { hasil: "sudah_lunas"; pesananId: string }
  | { hasil: "refund"; pesananId: string; alasan: AlasanRefund }
  /** Status selain lunas dicatat; tiket tidak tersentuh. */
  | { hasil: "dicatat"; pesananId: string }
  | { hasil: "ditolak"; pesananId: string; keterangan: string }
  | { hasil: "diabaikan"; keterangan: string };

type Tertutup = Pick<Pembayaran, "penyedia" | "referensi">;

/** Mengembalikan percobaan bayar lain yang ikut ditutup, supaya pemanggil menutupnya juga di gateway. */
async function terbitkan(tx: Tx, p: Pesanan, bayar: Pembayaran, sekarang: Date, terlambat: boolean): Promise<Tertutup[]> {
  await tx.update(pesanan).set({ status: "terbit", dibayarPada: sekarang, terbitPada: sekarang, dibatalkanPada: null }).where(eq(pesanan.id, p.id));
  // Pesanan sudah lunas: percobaan bayar lain yang masih menunggu tidak boleh bisa dibayar lagi.
  const tertutup = await tx
    .update(pembayaran)
    .set({ status: "dibatalkan" })
    .where(and(eq(pembayaran.pesananId, p.id), eq(pembayaran.status, "menunggu")))
    .returning({ penyedia: pembayaran.penyedia, referensi: pembayaran.referensi });
  await tx.insert(peristiwaPesanan).values([
    {
      pesananId: p.id,
      jenis: "lunas",
      keterangan: `Pembayaran ${formatRupiah(bayar.nilai)} lewat ${LABEL_METODE[bayar.metode]} terkonfirmasi.`,
      data: { referensi: bayar.referensi },
      waktu: sekarang,
    },
    {
      pesananId: p.id,
      jenis: "terbit",
      keterangan: terlambat ? "Dana masuk setelah batas bayar. Kursi masih kosong, tiket terbit." : "Tiket terbit.",
      waktu: sekarang,
    },
  ]);
  await antrekanTiket(tx, p, sekarang);
  return tertutup;
}

async function tandaiRefundPenuh(tx: Tx, p: Pesanan, bayar: Pembayaran, alasan: "dana_terlambat" | "bayar_ganda", sekarang: Date): Promise<void> {
  // Satu pembayaran paling banyak satu refund (batasan unik), jadi kabar ganda tidak menggandakannya.
  await tx
    .insert(refund)
    .values({ pesananId: p.id, pembayaranId: bayar.id, alasan, dasar: bayar.nilai, persen: 100, nilai: bayar.nilai })
    .onConflictDoNothing({ target: refund.pembayaranId, where: sql`alasan IN ('dana_terlambat', 'bayar_ganda')` });
  // Pesanan yang tiketnya sah (bayar ganda) tetap berstatus tiket terbit; hanya dana kedua yang dikembalikan.
  if (alasan === "dana_terlambat") await tx.update(pesanan).set({ status: "refund", dibayarPada: sekarang }).where(eq(pesanan.id, p.id));
  await tx.insert(peristiwaPesanan).values({
    pesananId: p.id,
    jenis: "refund",
    keterangan:
      alasan === "dana_terlambat"
        ? `Dana ${formatRupiah(bayar.nilai)} masuk setelah batas bayar dan kursi sudah tidak tersedia. Refund 100%.`
        : `Pesanan sudah dibayar lewat pembayaran lain. Dana ${formatRupiah(bayar.nilai)} dikembalikan 100%.`,
    data: { referensi: bayar.referensi, alasan, nilai: bayar.nilai },
    waktu: sekarang,
  });
}

/**
 * ATURAN 5: mencoba mengambil lagi kursi yang sama untuk pesanan yang kuncinya sudah lepas.
 * Semua kursi atau tidak sama sekali. Kursi yang sedang dikunci pembeli lain dianggap tidak tersedia.
 */
async function kunciUlang(tx: Tx, p: Pesanan, sekarang: Date): Promise<boolean> {
  const ruas = await muatRuas(tx, p.perjalananId, p.urutanNaik, p.urutanTurun);
  // Tiket untuk bus yang batal atau sudah meninggalkan kota naik tidak ada gunanya: kembalikan dananya.
  if (!ruas || ruas.statusPerjalanan !== "terjadwal" || ruas.berangkatPada <= sekarang) return false;
  await lepasKunciPerjalanan(tx, p.perjalananId, sekarang);
  const milik = await tx.select({ nomor: tiket.nomorKursi }).from(tiket).where(eq(tiket.pesananId, p.id));
  if (milik.length === 0) return false;
  // Bus bisa diganti selagi pesanan ini kedaluwarsa (O-05): kursinya harus masih ada di bus yang sekarang.
  const [{ ada } = { ada: 0 }] = await tx
    .select({ ada: count() })
    .from(kursi)
    .innerJoin(bus, eq(bus.denahId, kursi.denahId))
    .innerJoin(perjalanan, eq(perjalanan.busId, bus.id))
    .where(and(eq(perjalanan.id, p.perjalananId), inArray(kursi.nomor, milik.map((m) => m.nomor))));
  if (ada !== milik.length) return false;
  const bentrok = await kursiBentrok(tx, {
    perjalananId: p.perjalananId,
    urutanNaik: p.urutanNaik,
    urutanTurun: p.urutanTurun,
    kursi: milik.map((m) => m.nomor),
    kecualiPesananId: p.id,
  });
  if (bentrok.length > 0) return false;
  try {
    // Savepoint: bila exclusion constraint tetap menolak, hanya langkah ini yang dibatalkan.
    await tx.transaction(async (sp) => {
      await sp.update(tiket).set({ status: "terjual", terbitPada: sekarang, kunciKedaluwarsaPada: null }).where(eq(tiket.pesananId, p.id));
    });
    return true;
  } catch (e) {
    const pg = sebagaiGalatPg(e);
    if (pg?.code === KODE_PG.eksklusiDilanggar) return false;
    throw e;
  }
}

/**
 * ATURAN 3, jalur loket (O-03): konfirmasi berasal dari petugas yang mencatat uang tunai.
 * Dipanggil layanan loket di dalam transaksi yang membuat pesanannya, sambil memegang kunci
 * perjalanan. Mencatat pembayaran tunai lunas atas nama petugas, lalu menerbitkan tiketnya.
 *
 * Fungsi ini memeriksa sendiri bahwa pencatatnya memang berhak menjual di loket dan bahwa
 * pesanan itu pesanan loket miliknya, supaya tidak bisa dipakai sebagai jalan pintas dari
 * tempat lain. tests/unit/struktur.test.ts menjaga hanya layanan loket yang memanggilnya.
 */
export async function terbitkanTunai(tx: Tx, p: Pesanan, petugas: Aktor, sekarang: Date): Promise<{ referensi: string }> {
  if (!punyaIzin(petugas, "loket:jual")) throw new GalatAkses("DILARANG");
  if (p.kanal !== "loket" || p.petugasId !== petugas.id || p.status !== "menunggu_bayar") {
    throw new Error(`Pesanan ${p.kodeBooking} bukan pesanan loket milik petugas ini yang menunggu bayar.`);
  }
  // Pembayaran dicatat lunas lebih dulu: trigger basis data menolak tiket terjual tanpa pembayaran lunas.
  const [bayar] = await tx
    .insert(pembayaran)
    .values({
      pesananId: p.id,
      penyedia: "loket",
      metode: "tunai",
      nilai: p.total,
      referensi: `${p.kodeBooking}-1`,
      status: "lunas",
      kedaluwarsaPada: p.batasBayarPada,
      lunasPada: sekarang,
      sumberKonfirmasi: "loket",
      petugasId: petugas.id,
    })
    .returning();
  const terbit = await tx
    .update(tiket)
    .set({ status: "terjual", terbitPada: sekarang, kunciKedaluwarsaPada: null })
    .where(and(eq(tiket.pesananId, p.id), eq(tiket.status, "terkunci")))
    .returning({ id: tiket.id });
  if (!bayar || terbit.length === 0) throw new Error(`Pesanan ${p.kodeBooking} tidak punya kursi terkunci untuk diterbitkan.`);
  await terbitkan(tx, p, bayar, sekarang, false);
  return { referensi: bayar.referensi };
}

/**
 * Pembayaran yang menerbitkan tiket sebuah pesanan: lunas dan bukan dana terlambat atau bayar
 * ganda (keduanya dikembalikan 100% dan tidak pernah menjadi dasar tiket). Refund pembatalan
 * dicatat atas pembayaran ini.
 */
/**
 * Memindahkan tiket yang SUDAH terjual ke keberangkatan dan kursi lain (Panel admin › Pesanan › Ubah jadwal).
 * Bukan pintu penerbitan: tiket yang belum dibayar tidak pernah menjadi terjual lewat sini (Aturan 3),
 * karena hanya baris berstatus terjual yang disentuh dan jumlahnya harus sama dengan kursi yang diminta.
 *
 * Tiket mengikuti pesanannya lewat foreign key (ON UPDATE CASCADE). Selama berpindah, tiket dikeluarkan
 * dulu dari exclusion constraint supaya nomor kursi lama tidak diadu dengan penumpang di keberangkatan
 * tujuan; begitu nomor barunya terpasang, constraint memeriksanya lagi (Aturan 1).
 */
export async function pindahkanTiketTerjual(
  tx: Tx,
  p: Pick<Pesanan, "id">,
  tujuan: { perjalananId: number; urutanNaik: number; urutanTurun: number; kursi: { tiketId: string; nomor: string }[] },
): Promise<void> {
  const id = tujuan.kursi.map((k) => k.tiketId);
  const keluar = await tx
    .update(tiket)
    .set({ status: "dibatalkan" })
    .where(and(eq(tiket.pesananId, p.id), eq(tiket.status, "terjual"), inArray(tiket.id, id)))
    .returning({ id: tiket.id });
  if (keluar.length !== id.length || new Set(id).size !== id.length) throw new GalatAturan("Tiket pesanan ini baru saja berubah. Muat ulang halaman.");
  await tx.update(pesanan).set({ perjalananId: tujuan.perjalananId, urutanNaik: tujuan.urutanNaik, urutanTurun: tujuan.urutanTurun }).where(eq(pesanan.id, p.id));
  for (const k of tujuan.kursi) {
    await tx
      .update(tiket)
      .set({ nomorKursi: k.nomor, status: "terjual" })
      .where(and(eq(tiket.id, k.tiketId), eq(tiket.pesananId, p.id)));
  }
}

export async function pembayaranPokok(tx: Tx, pesananId: string): Promise<Pembayaran | null> {
  const [bayar] = await tx
    .select()
    .from(pembayaran)
    .where(
      and(
        eq(pembayaran.pesananId, pesananId),
        eq(pembayaran.status, "lunas"),
        sql`NOT EXISTS (SELECT 1 FROM refund r WHERE r.pembayaran_id = "pembayaran"."id" AND r.alasan IN ('dana_terlambat', 'bayar_ganda'))`,
      ),
    )
    .orderBy(desc(pembayaran.lunasPada))
    .limit(1);
  return bayar ?? null;
}

/**
 * Pintu jalur web yang mengubah pembayaran menjadi lunas dan menerbitkan tiket.
 * Idempoten: memanggilnya berulang dengan kabar yang sama menghasilkan keadaan yang sama.
 */
export async function prosesKabar(kabar: KabarPembayaran, sumber: Sumber, opsi: { penyedia?: string; sekarang?: Date } = {}): Promise<HasilKabar> {
  const [kenal] = await db
    .select({ id: pembayaran.id, pesananId: pembayaran.pesananId, penyedia: pembayaran.penyedia, perjalananId: pesanan.perjalananId })
    .from(pembayaran)
    .innerJoin(pesanan, eq(pesanan.id, pembayaran.pesananId))
    .where(eq(pembayaran.referensi, kabar.referensi));
  if (!kenal) return { hasil: "diabaikan", keterangan: "Referensi tidak dikenal." };
  if (opsi.penyedia && kenal.penyedia !== opsi.penyedia) return { hasil: "diabaikan", keterangan: "Referensi milik gateway lain." };

  const tertutup: Tertutup[] = [];
  /** Dana ditarik gateway tanpa refund yang tercatat: dilaporkan ke admin setelah transaksi selesai. */
  let ditarik: { kode: string; referensi: string; statusMentah: string; tiketBerlaku: boolean } | null = null;
  const hasil = await db.transaction(async (tx): Promise<HasilKabar> => {
    ditarik = null;
    await kunciPerjalanan(tx, kenal.perjalananId);
    const [p] = await tx.select().from(pesanan).where(eq(pesanan.id, kenal.pesananId)).for("update");
    const [bayar] = await tx.select().from(pembayaran).where(eq(pembayaran.id, kenal.id)).for("update");
    if (!p || !bayar) return { hasil: "diabaikan", keterangan: "Pembayaran tidak ditemukan." };
    const sekarang = opsi.sekarang ?? (await jamBasisData(tx));

    if (kabar.status !== "lunas") {
      if ((kabar.status === "gagal" || kabar.status === "kedaluwarsa" || kabar.status === "dibatalkan") && bayar.status === "menunggu") {
        await tx.update(pembayaran).set({ status: kabar.status }).where(eq(pembayaran.id, bayar.id));
      }
      // ATURAN 4: kabar pengembalian yang sama dua kali hanya dicatat sekali.
      if (kabar.status === "dikembalikan" && bayar.dikembalikanGatewayPada === null) {
        await tx.update(pembayaran).set({ dikembalikanGatewayPada: sekarang }).where(eq(pembayaran.id, bayar.id));
        // Refund yang ditandai sistem dan dikirim Keuangan lewat gateway memang berakhir dengan kabar ini.
        // Tanpa refund apa pun, dananya ditarik dari luar (chargeback atau refund langsung di dasbor gateway).
        const [adaRefund] = await tx.select({ id: refund.id }).from(refund).where(and(eq(refund.pesananId, p.id), ne(refund.status, "gagal"))).limit(1);
        const takTerduga = !adaRefund && bayar.status === "lunas";
        await tx.insert(peristiwaPesanan).values({
          pesananId: p.id,
          jenis: "gateway_dikembalikan",
          keterangan: takTerduga
            ? "Gateway melaporkan dana transaksi ini dikembalikan, padahal sistem tidak mencatat refund untuknya. Tiket tidak dibatalkan otomatis; admin dan keuangan diberi tahu."
            : "Gateway melaporkan dana transaksi ini dikembalikan.",
          data: { referensi: bayar.referensi, statusMentah: kabar.statusMentah },
          waktu: sekarang,
        });
        if (takTerduga) ditarik = { kode: p.kodeBooking, referensi: bayar.referensi, statusMentah: kabar.statusMentah, tiketBerlaku: p.status === "terbit" };
      }
      return { hasil: "dicatat", pesananId: p.id };
    }

    // ATURAN 4: sudah lunas, tidak ada yang dikerjakan lagi.
    if (bayar.status === "lunas") return { hasil: "sudah_lunas", pesananId: p.id };

    if (kabar.nilai !== null && kabar.nilai !== bayar.nilai) {
      const keterangan = `Nilai dari gateway ${formatRupiah(kabar.nilai)} tidak sama dengan tagihan ${formatRupiah(bayar.nilai)}. Tiket tidak diterbitkan; perlu diperiksa.`;
      await tx.insert(peristiwaPesanan).values({ pesananId: p.id, jenis: "nilai_tidak_cocok", keterangan, data: { referensi: bayar.referensi }, waktu: sekarang });
      return { hasil: "ditolak", pesananId: p.id, keterangan };
    }

    // Pembayaran ditandai lunas lebih dulu: trigger basis data menolak tiket terjual tanpa pembayaran lunas.
    await tx
      .update(pembayaran)
      .set({ status: "lunas", lunasPada: sekarang, sumberKonfirmasi: sumber, idTransaksiGateway: kabar.idTransaksiGateway ?? bayar.idTransaksiGateway })
      .where(eq(pembayaran.id, bayar.id));

    // Pesanan ini sudah pernah menerima dana lewat pembayaran lain.
    if (p.dibayarPada !== null) {
      await tandaiRefundPenuh(tx, p, bayar, "bayar_ganda", sekarang);
      return { hasil: "refund", pesananId: p.id, alasan: "bayar_ganda" };
    }

    if (p.status === "menunggu_bayar") {
      // Kursi masih dipegang pesanan ini, walaupun batasnya mungkin baru saja lewat dan belum dilepas.
      const terbit = await tx
        .update(tiket)
        .set({ status: "terjual", terbitPada: sekarang, kunciKedaluwarsaPada: null })
        .where(and(eq(tiket.pesananId, p.id), eq(tiket.status, "terkunci")))
        .returning({ id: tiket.id });
      if (terbit.length > 0) {
        tertutup.push(...(await terbitkan(tx, p, bayar, sekarang, false)));
        return { hasil: "terbit", pesananId: p.id, terlambat: false };
      }
    }

    // Kursi sudah dilepas (kedaluwarsa) atau pesanan dibatalkan sebelum dibayar.
    if (await kunciUlang(tx, p, sekarang)) {
      tertutup.push(...(await terbitkan(tx, p, bayar, sekarang, true)));
      return { hasil: "terbit", pesananId: p.id, terlambat: true };
    }
    await tandaiRefundPenuh(tx, p, bayar, "dana_terlambat", sekarang);
    return { hasil: "refund", pesananId: p.id, alasan: "dana_terlambat" };
  });
  // Setelah transaksi selesai: tutup juga di gateway. Gagal menutup tidak membatalkan tiket.
  for (const b of tertutup) await tutupDiam(b);
  const tarikan = ditarik as { kode: string; referensi: string; statusMentah: string; tiketBerlaku: boolean } | null;
  if (tarikan) {
    await laporkan({
      jenis: "dana_ditarik_gateway",
      kunci: tarikan.referensi,
      ringkasan: `Gateway melaporkan dana pesanan ${tarikan.kode} dikembalikan (${tarikan.statusMentah}) tanpa refund yang tercatat di sistem. ${tarikan.tiketBerlaku ? "Tiketnya masih berlaku. " : ""}Periksa di dasbor gateway, lalu batalkan pesanannya bila dananya memang ditarik`,
      data: { kode: tarikan.kode, referensi: tarikan.referensi, statusMentah: tarikan.statusMentah },
    });
  }
  return hasil;
}

// ---------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------

export type JawabanWebhook = { kode: 200 | 401 | 404 | 503; hasil: string; pesananTerbit?: string };

async function catatNotifikasi(n: { penyedia: string; sidik: string; referensi: string | null; sah: boolean; statusGateway: string | null; hasil: string; keterangan: string | null }): Promise<void> {
  await db
    .insert(notifikasiPembayaran)
    .values({ penyedia: n.penyedia, sidik: n.sidik, referensi: n.referensi, tandaTanganSah: n.sah, statusGateway: n.statusGateway, hasil: n.hasil, keterangan: n.keterangan })
    .onConflictDoUpdate({
      target: [notifikasiPembayaran.penyedia, notifikasiPembayaran.sidik],
      set: { jumlahTerima: sql`${notifikasiPembayaran.jumlahTerima} + 1`, terakhirPada: sql`now()`, hasil: n.hasil, keterangan: n.keterangan },
    });
}

/**
 * Alamat webhook terbuka untuk siapa saja, jadi orang luar bisa mengirim notifikasi bertanda
 * tangan salah sebanyak yang ia mau. Tiap gateway hanya dicatat sekian kali per menit; sisanya
 * tetap ditolak (401) tetapi tidak menulis apa pun ke basis data, peringatan, atau log.
 */
const MAKS_CATAT_TOLAK_PER_MENIT = 10;
const jendelaTolak = new Map<string, { mulai: number; jumlah: number }>();

function catatTolakan(penyedia: string, kini: number): "catat" | "batas_tercapai" | "lewati" {
  const j = jendelaTolak.get(penyedia);
  if (!j || kini - j.mulai >= 60_000 || kini < j.mulai) {
    jendelaTolak.set(penyedia, { mulai: kini, jumlah: 1 });
    return "catat";
  }
  j.jumlah += 1;
  if (j.jumlah <= MAKS_CATAT_TOLAK_PER_MENIT) return "catat";
  return j.jumlah === MAKS_CATAT_TOLAK_PER_MENIT + 1 ? "batas_tercapai" : "lewati";
}

/**
 * Menerima notifikasi gateway. Tanda tangan diperiksa adapter sebelum isinya dipercaya;
 * notifikasi yang tanda tangannya salah ditolak dan tidak mengubah apa pun.
 * Jawaban 200 berarti "sudah diterima, jangan kirim lagi"; 503 meminta gateway mengulang. Dipilih 503,
 * bukan 500, karena Midtrans mengulang 503 empat kali dan 500 hanya sekali (docs/rujukan/midtrans.md
 * bagian 12). Kabar yang tetap tidak sampai ditangkap cek status berkala.
 */
export async function terimaNotifikasi(penyedia: string, badanMentah: string, header: Headers, opsi: { sekarang?: Date } = {}): Promise<JawabanWebhook> {
  const gerbang = gerbangBernama(penyedia);
  if (!gerbang) return { kode: 404, hasil: "gateway_tidak_dikenal" };

  let kabar: KabarPembayaran;
  try {
    kabar = gerbang.uraiNotifikasi(badanMentah, header);
  } catch (e) {
    if (!(e instanceof GalatTandaTangan)) throw e;
    const saat = opsi.sekarang ?? new Date();
    const nasib = catatTolakan(penyedia, saat.getTime());
    if (nasib !== "catat") {
      if (nasib === "batas_tercapai") {
        log.waspada("webhook.ditolak_dibatasi", `lebih dari ${MAKS_CATAT_TOLAK_PER_MENIT} notifikasi bertanda tangan salah dalam satu menit; sisanya ditolak tanpa dicatat`, { penyedia });
      }
      return { kode: 401, hasil: "ditolak" };
    }
    // Notifikasi palsu dihitung per hari, bukan disimpan satu per satu, supaya tabel tidak bisa dibanjiri.
    const hari = saat.toISOString().slice(0, 10);
    await catatNotifikasi({ penyedia, sidik: `ditolak:${hari}`, referensi: null, sah: false, statusGateway: null, hasil: "ditolak", keterangan: e.message });
    // Bisa berarti percobaan pemalsuan, bisa juga kunci tanda tangan yang salah dipasang: keduanya perlu dilihat orang.
    await laporkan({
      jenis: "webhook_ditolak",
      kunci: `${penyedia}:${hari}`,
      ringkasan: `Notifikasi pembayaran dari ${penyedia} ditolak karena tanda tangannya tidak cocok. Bila terjadi pada pembayaran sungguhan, periksa kunci tanda tangan gateway.`,
      data: { penyedia, tanggal: hari },
    });
    return { kode: 401, hasil: "ditolak" };
  }

  const sidik = createHash("sha256").update(badanMentah).digest("hex");
  const dasar = { penyedia, sidik, referensi: kabar.referensi.slice(0, 100), sah: true, statusGateway: kabar.statusMentah.slice(0, 50) };
  try {
    const h = await prosesKabar(kabar, "webhook", { penyedia });
    const hasil = h.hasil === "sudah_lunas" ? "duplikat" : h.hasil === "diabaikan" ? "diabaikan" : h.hasil === "ditolak" ? "ditolak" : "diproses";
    await catatNotifikasi({ ...dasar, hasil, keterangan: "keterangan" in h ? h.keterangan : h.hasil });
    return { kode: 200, hasil: h.hasil, pesananTerbit: h.hasil === "terbit" ? h.pesananId : undefined };
  } catch (e) {
    log.galat("webhook.gagal_diproses", "gagal memproses notifikasi pembayaran", { penyedia, referensi: dasar.referensi }, e);
    await laporkan({
      jenis: "webhook_gagal",
      kunci: penyedia,
      ringkasan: `Notifikasi pembayaran dari ${penyedia} gagal diproses; gateway diminta mengirim ulang, dan cek status berkala akan menyusul.`,
      data: { penyedia, referensi: dasar.referensi },
    });
    await catatNotifikasi({ ...dasar, hasil: "galat", keterangan: e instanceof Error ? e.message.slice(0, 300) : "galat" }).catch(() => {});
    return { kode: 503, hasil: "galat" };
  }
}

// ---------------------------------------------------------------------------
// Cek status ke gateway
// ---------------------------------------------------------------------------

/** Bertanya ke gateway lalu memproses jawabannya. Null bila gateway tidak mengenal transaksinya. */
async function tanyaGateway(bayar: Pick<Pembayaran, "id" | "penyedia" | "referensi">, opsi: { sekarang?: Date } = {}): Promise<HasilKabar | null> {
  const gerbang = gerbangBernama(bayar.penyedia);
  if (!gerbang) return null;
  await db
    .update(pembayaran)
    .set({ diperiksaPada: sql`now()`, jumlahPeriksa: sql`${pembayaran.jumlahPeriksa} + 1` })
    .where(eq(pembayaran.id, bayar.id));
  const kabar = await gerbang.cekStatus(bayar.referensi);
  return kabar ? prosesKabar(kabar, "cek_status", { penyedia: bayar.penyedia, sekarang: opsi.sekarang }) : null;
}

export type StatusSegar = { status: StatusPesanan; pesananTerbit: string | null };

/**
 * Dipanggil halaman pesanan selagi menunggu pembayaran. Peramban tidak mengonfirmasi apa pun:
 * ia hanya meminta server bertanya ke gateway, paling sering sekali tiap beberapa detik.
 */
export async function periksaPembayaran(pemesan: Pemesan, kode: unknown): Promise<StatusSegar> {
  const p = await wajibAksesPesanan(pemesan, kode);
  if (p.status !== "menunggu_bayar" && p.status !== "kedaluwarsa") return { status: p.status, pesananTerbit: null };
  const lamaTakDiperiksa = (detik: number) => or(isNull(pembayaran.diperiksaPada), lt(pembayaran.diperiksaPada, sql`now() - make_interval(secs => ${detik})`));
  // Percobaan yang sedang berjalan ditanyakan sering; percobaan lain yang sudah tertutup (gagal atau
  // diganti metode) tetap ditanyakan, tetapi jarang, karena dananya masih bisa masuk di gateway.
  const daftar = await db
    .select({ id: pembayaran.id, penyedia: pembayaran.penyedia, referensi: pembayaran.referensi })
    .from(pembayaran)
    .where(
      and(
        eq(pembayaran.pesananId, p.id),
        or(
          and(inArray(pembayaran.status, ["menunggu", "kedaluwarsa"]), lamaTakDiperiksa(DETIK_JEDA_PERIKSA)),
          and(
            inArray(pembayaran.status, ["gagal", "dibatalkan"]),
            gt(pembayaran.kedaluwarsaPada, sql`now() - make_interval(mins => ${MENIT_PANTAU_TERLAMBAT})`),
            lamaTakDiperiksa(DETIK_JEDA_PERIKSA_TERTUTUP),
          ),
        ),
      ),
    )
    .orderBy(desc(pembayaran.dibuatPada))
    .limit(3);
  let terbit = false;
  for (const bayar of daftar) {
    try {
      const hasil = await tanyaGateway(bayar);
      if (hasil?.hasil === "terbit") terbit = true;
      // Dana sudah ditemukan: percobaan lain tidak perlu ditanyakan sekarang.
      if (hasil?.hasil === "terbit" || hasil?.hasil === "refund" || hasil?.hasil === "sudah_lunas") break;
    } catch (e) {
      log.waspada("gateway.tidak_menjawab", "cek status pembayaran ke gateway gagal", { referensi: bayar.referensi, penyedia: bayar.penyedia }, e);
    }
  }
  const [kini] = await db.select({ status: pesanan.status }).from(pesanan).where(eq(pesanan.id, p.id));
  return { status: kini?.status ?? p.status, pesananTerbit: terbit ? p.id : null };
}

// ---------------------------------------------------------------------------
// Pekerjaan worker
// ---------------------------------------------------------------------------

export type HasilLepas = { dilepas: number; terbit: number; ditunda: number };

/**
 * Melepas kursi pesanan yang batas bayarnya lewat. Sebelum dilepas, status pembayarannya
 * ditanyakan sekali lagi ke gateway (PRD "Risiko": status dicek ulang sebelum kunci dilepas),
 * supaya penumpang yang membayar di detik terakhir tetap mendapat tiketnya.
 */
export async function lepasKunciKedaluwarsa(opsi: { sekarang?: Date; maks?: number } = {}): Promise<HasilLepas> {
  const sekarang = opsi.sekarang ?? (await jamBasisData(db));
  const jatuhTempo = await db
    .select({ id: pesanan.id, perjalananId: pesanan.perjalananId, batasBayarPada: pesanan.batasBayarPada })
    .from(pesanan)
    .where(and(eq(pesanan.status, "menunggu_bayar"), lte(pesanan.batasBayarPada, sekarang)))
    .orderBy(asc(pesanan.batasBayarPada))
    .limit(opsi.maks ?? 200);

  const hasil: HasilLepas = { dilepas: 0, terbit: 0, ditunda: 0 };
  for (const p of jatuhTempo) {
    const [bayar] = await db
      .select({ id: pembayaran.id, penyedia: pembayaran.penyedia, referensi: pembayaran.referensi })
      .from(pembayaran)
      .where(and(eq(pembayaran.pesananId, p.id), eq(pembayaran.status, "menunggu")));
    if (bayar) {
      try {
        const h = await tanyaGateway(bayar, { sekarang: opsi.sekarang });
        if (h?.hasil === "terbit") {
          hasil.terbit++;
          continue;
        }
      } catch (e) {
        // Gateway tidak menjawab: beri tenggang sebelum kursi dilepas juga.
        if (sekarang.getTime() - p.batasBayarPada.getTime() < MENIT_TENGGANG_GATEWAY * 60_000) {
          log.waspada("gateway.tidak_menjawab", "gateway tidak menjawab; pelepasan kursi ditunda", { referensi: bayar.referensi, penyedia: bayar.penyedia }, e);
          hasil.ditunda++;
          continue;
        }
      }
    }
    const lepas = await db.transaction(async (tx) => {
      await kunciPerjalanan(tx, p.perjalananId);
      return lepasKunciPerjalanan(tx, p.perjalananId, sekarang, { hanyaPesananId: p.id });
    });
    hasil.dilepas += lepas.length;
    if (bayar && lepas.length > 0) await tutupDiam(bayar);
  }
  return hasil;
}

export type HasilCek = { diperiksa: number; terbit: number; refund: number; gagal: number };

/**
 * Cek ulang pembayaran yang notifikasinya mungkin tidak sampai: yang masih menunggu, dan yang
 * baru tertutup (kedaluwarsa, gagal, atau diganti metode lain) untuk menangkap dana terlambat.
 */
export async function cekPembayaranTertunda(opsi: { sekarang?: Date; maks?: number } = {}): Promise<HasilCek> {
  const sekarang = opsi.sekarang ?? (await jamBasisData(db));
  const menitLalu = (menit: number) => new Date(sekarang.getTime() - menit * 60_000);
  const daftar = await db
    .select({ id: pembayaran.id, penyedia: pembayaran.penyedia, referensi: pembayaran.referensi })
    .from(pembayaran)
    .where(
      or(
        and(eq(pembayaran.status, "menunggu"), or(isNull(pembayaran.diperiksaPada), lt(pembayaran.diperiksaPada, menitLalu(0.75)))),
        and(
          inArray(pembayaran.status, STATUS_TERTUTUP),
          gt(pembayaran.kedaluwarsaPada, menitLalu(MENIT_PANTAU_TERLAMBAT)),
          or(isNull(pembayaran.diperiksaPada), lt(pembayaran.diperiksaPada, menitLalu(5))),
        ),
      ),
    )
    // Yang belum pernah diperiksa didahulukan, lalu yang paling lama tidak diperiksa.
    .orderBy(sql`${pembayaran.diperiksaPada} ASC NULLS FIRST`)
    .limit(opsi.maks ?? 100);

  const hasil: HasilCek = { diperiksa: 0, terbit: 0, refund: 0, gagal: 0 };
  for (const bayar of daftar) {
    try {
      const h = await tanyaGateway(bayar, { sekarang: opsi.sekarang });
      hasil.diperiksa++;
      if (h?.hasil === "terbit") hasil.terbit++;
      if (h?.hasil === "refund") hasil.refund++;
    } catch (e) {
      hasil.gagal++;
      log.waspada("gateway.tidak_menjawab", "cek ulang pembayaran ke gateway gagal", { referensi: bayar.referensi, penyedia: bayar.penyedia }, e);
    }
  }
  return hasil;
}
