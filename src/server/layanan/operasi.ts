/**
 * Perubahan pada perjalanan yang sudah punya penumpang (O-05), dan penugasan kru (O-04).
 *
 * - Ganti bus: nomor kursi dipertahankan. Tiket yang nomor kursinya tidak ada di bus pengganti
 *   TIDAK dihapus dan tidak dibatalkan; penumpangnya tampil sebagai "belum mendapat kursi"
 *   sampai admin menetapkan kursi pengganti atau mengembalikan dana tiket itu 100%.
 * - Batalkan perjalanan: semua pesanan yang sudah dibayar ditandai refund 100% termasuk biaya
 *   layanan (PRD "Refund"), pesanan yang belum dibayar dibatalkan, dan busnya bebas dipakai lagi.
 * - Setiap perubahan mengantrekan pemberitahuan ke penumpang di transaksi yang sama, jadi
 *   perubahan tanpa pemberitahuan tidak mungkin tersimpan.
 * - Semua transaksi di sini mengikuti aturan kunci di ruas.ts: kunci perjalanan lebih dulu,
 *   lalu baris pesanan, lalu pembayaran dan tiket. Penjualan web dan loket memakai urutan yang
 *   sama, sehingga ganti bus dan penjualan kursi berjalan bergantian.
 * - Penugasan kru ditetapkan admin dengan tangan. Penjadwalan kru otomatis ada di kolom
 *   "Ditunda" PRD dan tidak dibuat.
 */
import { and, asc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, KODE_PG, sebagaiGalatPg, type DbAtauTx, type Tx } from "@/db/klien";
import {
  aturanLayanan,
  bus,
  jadwal,
  kelas,
  kota,
  kursi,
  pembayaran,
  pengguna,
  penugasanKru,
  perjalanan,
  perjalananKota,
  peristiwaPesanan,
  pesanan,
  refund,
  rute,
  tiket,
  type Pembayaran,
  type StatusNaik,
} from "@/db/skema";
import { GalatAturan, GalatTidakDitemukan, GalatValidasi } from "@/lib/galat";
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggal, formatTanggalJam, formatTanggalPanjang, tanggalWib, wibKeUtc } from "@/lib/waktu";
import { catatAudit } from "../audit";
import { wajibIzin } from "../izin";
import { idData, idPilihan, jam, urai, z } from "../validasi";
import type { AktorMungkin } from "./bersama";
import { pembayaranPokok, tutupPercobaanBayar } from "./pembayaran";
import { antrekanKabar, prosesAntrean } from "./pengiriman";
import { jamBasisData, kunciPerjalanan, kursiBentrok, lepasKunciPerjalanan } from "./ruas";
import { log } from "../log";

type Opsi = { sekarang?: Date };
type Tertutup = Pick<Pembayaran, "penyedia" | "referensi">;

/** Urutan kursi alami: 2A sebelum 10A. */
const urutKursi = (a: string, b: string) => a.localeCompare(b, "id", { numeric: true });

const alasan = (label: string) =>
  z
    .string({ error: `${label} wajib diisi.` })
    .trim()
    .min(5, `${label} minimal 5 karakter, supaya penumpang mengerti.`)
    .max(200, `${label} maksimal 200 karakter.`);

const nomorKursi = z
  .string({ error: "Pilih kursi pengganti." })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{1,4}$/, "Pilih kursi pengganti.");

// ---------------------------------------------------------------------------
// Membaca
// ---------------------------------------------------------------------------

type BarisPerjalanan = {
  id: number;
  tanggal: string;
  berangkatPada: Date;
  tibaPada: Date;
  status: "terjadwal" | "dibatalkan";
  alasanBatal: string | null;
  dibatalkanPada: Date | null;
  busManual: boolean;
  namaJadwal: string;
  namaRute: string;
  busId: number;
  nomorPolisi: string;
  kelasId: number;
  kelas: string;
  denahId: number;
};

async function muatPerjalanan(dbx: DbAtauTx, id: number): Promise<BarisPerjalanan> {
  const [p] = await dbx
    .select({
      id: perjalanan.id,
      tanggal: perjalanan.tanggal,
      berangkatPada: perjalanan.berangkatPada,
      tibaPada: perjalanan.tibaPada,
      status: perjalanan.status,
      alasanBatal: perjalanan.alasanBatal,
      dibatalkanPada: perjalanan.dibatalkanPada,
      busManual: perjalanan.busManual,
      namaJadwal: jadwal.nama,
      namaRute: rute.nama,
      busId: bus.id,
      nomorPolisi: bus.nomorPolisi,
      kelasId: bus.kelasId,
      kelas: kelas.nama,
      denahId: bus.denahId,
    })
    .from(perjalanan)
    .innerJoin(jadwal, eq(jadwal.id, perjalanan.jadwalId))
    .innerJoin(rute, eq(rute.id, perjalanan.ruteId))
    .innerJoin(bus, eq(bus.id, perjalanan.busId))
    .innerJoin(kelas, eq(kelas.id, bus.kelasId))
    .where(eq(perjalanan.id, id));
  if (!p) throw new GalatTidakDitemukan("Perjalanan");
  return p;
}

/** Memuat perjalanan sambil mengunci barisnya, setelah kunci perjalanan dipegang. */
async function kunciBaris(tx: Tx, id: number): Promise<BarisPerjalanan> {
  const [ada] = await tx.select({ id: perjalanan.id }).from(perjalanan).where(eq(perjalanan.id, id)).for("update");
  if (!ada) throw new GalatTidakDitemukan("Perjalanan");
  return muatPerjalanan(tx, id);
}

/** Perjalanan masih bisa diubah selama belum dibatalkan dan bus belum tiba di kota terakhir. */
function wajibBerjalan(p: BarisPerjalanan, sekarang: Date): void {
  if (p.status !== "terjadwal") throw new GalatAturan("Perjalanan ini sudah dibatalkan.");
  if (p.tibaPada <= sekarang) throw new GalatAturan("Perjalanan ini sudah selesai, jadi tidak bisa diubah lagi.");
}

function tulisPerjalanan(p: BarisPerjalanan): string {
  return `${p.namaJadwal} ${formatTanggal(p.tanggal)} pukul ${formatJam(p.berangkatPada)}`;
}

/** Perjalanan lain yang memakai bus-bus ini pada waktu yang bertabrakan dengan perjalanan `p`. */
async function pemakaianBus(dbx: DbAtauTx, p: BarisPerjalanan, busIds: number[]): Promise<{ busId: number; jadwal: string; berangkat: Date; tiba: Date }[]> {
  if (busIds.length === 0) return [];
  return dbx
    .select({ busId: perjalanan.busId, jadwal: jadwal.nama, berangkat: perjalanan.berangkatPada, tiba: perjalanan.tibaPada })
    .from(perjalanan)
    .innerJoin(jadwal, eq(jadwal.id, perjalanan.jadwalId))
    .where(
      and(
        inArray(perjalanan.busId, busIds),
        ne(perjalanan.id, p.id),
        ne(perjalanan.status, "dibatalkan"),
        gt(perjalanan.tibaPada, p.berangkatPada),
        lt(perjalanan.berangkatPada, p.tibaPada),
      ),
    )
    .orderBy(asc(perjalanan.berangkatPada));
}

const tulisPakai = (b: { jadwal: string; berangkat: Date; tiba: Date }) => `Dipakai jadwal ${b.jadwal}, ${formatTanggalJam(b.berangkat)} sampai ${formatJam(b.tiba)}`;

export type TiketTanpaKursi = {
  tiketId: string;
  nomorKursi: string;
  nama: string;
  kodeBooking: string;
  kotaNaik: string;
  kotaTurun: string;
  harga: number;
  statusNaik: StatusNaik;
  /** Kursi bus sekarang yang kosong sepanjang ruas penumpang ini. */
  kursiKosong: string[];
  /** Dana yang kembali bila tiket ini direfund oleh PO. */
  nilaiRefund: number;
};

export type RincianOperasi = {
  perjalanan: Omit<BarisPerjalanan, "denahId"> & { jumlahKursi: number };
  kota: { urutan: number; nama: string; tibaPada: Date | null; berangkatPada: Date | null }[];
  hitung: { terjual: number; terkunci: number; sudahNaik: number; pesananTerbit: number; pesananMenunggu: number; dibayar: number };
  /** Benar selama perjalanan belum dibatalkan dan belum tiba di kota terakhir. */
  bisaDiubah: boolean;
  kru: { id: string; nama: string }[];
  pilihanKru: { id: string; nama: string; email: string }[];
  /** Bus aktif sekelas selain bus sekarang. `bentrok` berisi alasan bila bus itu sedang dipakai perjalanan lain. */
  pilihanBus: { id: number; nomorPolisi: string; jumlahKursi: number; bentrok: string | null }[];
  /** Penumpang bertiket sah yang nomor kursinya tidak ada di bus sekarang. Tiketnya tetap ada. */
  tanpaKursi: TiketTanpaKursi[];
};

const naik = alias(perjalananKota, "naik");
const turun = alias(perjalananKota, "turun");
const kotaNaik = alias(kota, "kota_naik");
const kotaTurun = alias(kota, "kota_turun");

function nilaiRefundTiket(harga: number, biayaLayanan: number, tiketTerakhir: boolean, persen: number): { dasar: number; nilai: number } {
  // PRD "Refund": dibatalkan PO 100% termasuk biaya layanan. Biaya layanan ikut pada tiket terakhir pesanan itu.
  const dasar = harga + (tiketTerakhir ? biayaLayanan : 0);
  return { dasar, nilai: Math.floor((dasar * persen) / 100) };
}

/** O-05: keadaan satu perjalanan untuk admin: bus, kru, dan penumpang yang belum mendapat kursi. */
export async function ambilOperasi(aktor: AktorMungkin, perjalananId: number, opsi: Opsi = {}): Promise<RincianOperasi> {
  wajibIzin(aktor, "perjalanan:kelola");
  const p = await muatPerjalanan(db, perjalananId);
  const sekarang = opsi.sekarang ?? new Date();

  const [daftarKota, daftarKursi, daftarTiket, kru, pilihanKru, calonBus, [uang], [aturan]] = await Promise.all([
    db
      .select({ urutan: perjalananKota.urutan, nama: kota.nama, tibaPada: perjalananKota.tibaPada, berangkatPada: perjalananKota.berangkatPada })
      .from(perjalananKota)
      .innerJoin(kota, eq(kota.id, perjalananKota.kotaId))
      .where(eq(perjalananKota.perjalananId, p.id))
      .orderBy(asc(perjalananKota.urutan)),
    db.select({ nomor: kursi.nomor }).from(kursi).where(eq(kursi.denahId, p.denahId)),
    db
      .select({
        id: tiket.id,
        pesananId: tiket.pesananId,
        nomorKursi: tiket.nomorKursi,
        nama: tiket.namaPenumpang,
        status: tiket.status,
        statusNaik: tiket.statusNaik,
        kunciKedaluwarsaPada: tiket.kunciKedaluwarsaPada,
        urutanNaik: tiket.urutanNaik,
        urutanTurun: tiket.urutanTurun,
        harga: tiket.harga,
        kodeBooking: pesanan.kodeBooking,
        statusPesanan: pesanan.status,
        biayaLayanan: pesanan.biayaLayanan,
        kotaNaik: kotaNaik.nama,
        kotaTurun: kotaTurun.nama,
      })
      .from(tiket)
      .innerJoin(pesanan, eq(pesanan.id, tiket.pesananId))
      .innerJoin(naik, and(eq(naik.perjalananId, tiket.perjalananId), eq(naik.urutan, tiket.urutanNaik)))
      .innerJoin(turun, and(eq(turun.perjalananId, tiket.perjalananId), eq(turun.urutan, tiket.urutanTurun)))
      .innerJoin(kotaNaik, eq(kotaNaik.id, naik.kotaId))
      .innerJoin(kotaTurun, eq(kotaTurun.id, turun.kotaId))
      .where(and(eq(tiket.perjalananId, p.id), inArray(tiket.status, ["terkunci", "terjual"]))),
    db
      .select({ id: pengguna.id, nama: pengguna.nama })
      .from(penugasanKru)
      .innerJoin(pengguna, eq(pengguna.id, penugasanKru.penggunaId))
      .where(eq(penugasanKru.perjalananId, p.id))
      .orderBy(asc(pengguna.nama)),
    db
      .select({ id: pengguna.id, nama: pengguna.nama, email: pengguna.email })
      .from(pengguna)
      .where(and(eq(pengguna.peran, "kru"), eq(pengguna.aktif, true)))
      .orderBy(asc(pengguna.nama)),
    db
      .select({ id: bus.id, nomorPolisi: bus.nomorPolisi, jumlahKursi: sql<number>`(SELECT count(*)::int FROM kursi k WHERE k.denah_id = "bus"."denah_id")` })
      .from(bus)
      .where(and(eq(bus.aktif, true), eq(bus.kelasId, p.kelasId), ne(bus.id, p.busId)))
      .orderBy(asc(bus.nomorPolisi)),
    db
      .select({ dibayar: sql<number>`coalesce(sum(${pesanan.total}), 0)::int` })
      .from(pesanan)
      .where(and(eq(pesanan.perjalananId, p.id), eq(pesanan.status, "terbit"))),
    db.select({ persen: aturanLayanan.persenRefundDibatalkanPo }).from(aturanLayanan).where(eq(aturanLayanan.id, 1)),
  ]);
  const dipakai = await pemakaianBus(db, p, calonBus.map((b) => b.id));

  // Kunci yang sudah habis dianggap kosong walaupun worker belum melepasnya.
  const aktif = daftarTiket.filter((t) => t.status === "terjual" || (t.kunciKedaluwarsaPada !== null && t.kunciKedaluwarsaPada > sekarang));
  const terjual = aktif.filter((t) => t.status === "terjual");
  const nomorAda = daftarKursi.map((k) => k.nomor).sort(urutKursi);
  const adaDiBus = new Set(nomorAda);
  const persen = aturan?.persen ?? 100;

  const tanpaKursi: TiketTanpaKursi[] = terjual
    .filter((t) => !adaDiBus.has(t.nomorKursi))
    .sort((a, b) => urutKursi(a.nomorKursi, b.nomorKursi))
    .map((t) => {
      const terisi = new Set(aktif.filter((x) => x.id !== t.id && x.urutanNaik < t.urutanTurun && x.urutanTurun > t.urutanNaik).map((x) => x.nomorKursi));
      const terakhir = !terjual.some((x) => x.pesananId === t.pesananId && x.id !== t.id);
      return {
        tiketId: t.id,
        nomorKursi: t.nomorKursi,
        nama: t.nama,
        kodeBooking: t.kodeBooking,
        kotaNaik: t.kotaNaik,
        kotaTurun: t.kotaTurun,
        harga: t.harga,
        statusNaik: t.statusNaik,
        kursiKosong: nomorAda.filter((n) => !terisi.has(n)),
        nilaiRefund: nilaiRefundTiket(t.harga, t.biayaLayanan, terakhir, persen).nilai,
      };
    });

  const { denahId: _denah, ...tampil } = p;
  void _denah;
  return {
    perjalanan: { ...tampil, jumlahKursi: nomorAda.length },
    kota: daftarKota,
    hitung: {
      terjual: terjual.length,
      terkunci: aktif.length - terjual.length,
      sudahNaik: terjual.filter((t) => t.statusNaik === "naik").length,
      pesananTerbit: new Set(terjual.map((t) => t.pesananId)).size,
      pesananMenunggu: new Set(aktif.filter((t) => t.status === "terkunci").map((t) => t.pesananId)).size,
      dibayar: uang?.dibayar ?? 0,
    },
    bisaDiubah: p.status === "terjadwal" && p.tibaPada > sekarang,
    kru,
    pilihanKru,
    pilihanBus: calonBus.map((b) => {
      const pakai = dipakai.find((d) => d.busId === b.id);
      return { ...b, bentrok: pakai ? tulisPakai(pakai) : null };
    }),
    tanpaKursi,
  };
}

// ---------------------------------------------------------------------------
// Penugasan kru (O-04)
// ---------------------------------------------------------------------------

const MAKS_KRU = 6;

const skemaKru = z.object({
  perjalananId: idData,
  kruIds: z.array(z.uuid("Akun kru tidak dikenali."), { error: "Daftar kru tidak terbaca." }).max(MAKS_KRU, `Satu perjalanan maksimal ${MAKS_KRU} kru.`),
});

/** O-04: menetapkan kru yang boleh membuka manifes dan memindai tiket pada satu perjalanan. Daftar kosong mencabut semuanya. */
export async function aturKru(aktor: AktorMungkin, masukan: unknown): Promise<{ pesan: string }> {
  wajibIzin(aktor, "perjalanan:kelola");
  const data = urai(skemaKru, masukan);
  const ids = [...new Set(data.kruIds)];

  return db.transaction(async (tx) => {
    const p = await kunciBaris(tx, data.perjalananId);
    const lama = await tx
      .select({ id: pengguna.id, nama: pengguna.nama })
      .from(penugasanKru)
      .innerJoin(pengguna, eq(pengguna.id, penugasanKru.penggunaId))
      .where(eq(penugasanKru.perjalananId, p.id))
      .orderBy(asc(pengguna.nama));
    const akun = ids.length ? await tx.select({ id: pengguna.id, nama: pengguna.nama, peran: pengguna.peran, aktif: pengguna.aktif }).from(pengguna).where(inArray(pengguna.id, ids)) : [];
    const baru = ids.filter((id) => !lama.some((l) => l.id === id));
    // Kru yang sudah ditugaskan boleh tetap walau akunnya dinonaktifkan; yang baru harus kru aktif.
    for (const id of baru) {
      const a = akun.find((x) => x.id === id);
      if (!a || a.peran !== "kru" || !a.aktif) throw new GalatValidasi({ kruIds: ["Pilih akun kru yang masih aktif."] });
    }
    const lepas = lama.filter((l) => !ids.includes(l.id));
    if (baru.length === 0 && lepas.length === 0) return { pesan: "Penugasan kru tidak berubah." };

    if (lepas.length) {
      await tx.delete(penugasanKru).where(and(eq(penugasanKru.perjalananId, p.id), inArray(penugasanKru.penggunaId, lepas.map((l) => l.id))));
    }
    if (baru.length) await tx.insert(penugasanKru).values(baru.map((id) => ({ perjalananId: p.id, penggunaId: id, ditugaskanOleh: aktor.id })));

    const sesudah = akun
      .filter((a) => ids.includes(a.id))
      .map((a) => a.nama)
      .sort();
    await catatAudit(tx, aktor, {
      aksi: "ubah",
      entitas: "penugasan_kru",
      entitasId: p.id,
      ringkasan: sesudah.length ? `Menugaskan ${sesudah.join(", ")} ke perjalanan ${tulisPerjalanan(p)}` : `Mencabut semua kru dari perjalanan ${tulisPerjalanan(p)}`,
      sebelum: { kru: lama.map((l) => l.nama) },
      sesudah: { kru: sesudah },
    });
    return { pesan: sesudah.length ? `Kru perjalanan ini: ${sesudah.join(", ")}.` : "Tidak ada kru yang ditugaskan ke perjalanan ini." };
  });
}

// ---------------------------------------------------------------------------
// Setelah transaksi selesai
// ---------------------------------------------------------------------------

/**
 * Menutup percobaan bayar di gateway dan mengirim pemberitahuan yang baru diantrekan. Keduanya
 * di luar transaksi: gangguan gateway atau penyedia pesan tidak membatalkan perubahan, dan
 * worker mengulang pengiriman yang belum berhasil.
 */
async function sesudahSimpan(tutup: Tertutup[], opsi: Opsi): Promise<void> {
  try {
    await tutupPercobaanBayar(tutup);
    await prosesAntrean({ sekarang: opsi.sekarang, maks: 200 });
  } catch (e) {
    log.waspada("pengiriman.ditunda", "pemberitahuan perubahan perjalanan belum terkirim; worker akan mencobanya lagi", {}, e);
  }
}

/** Membatalkan pesanan yang belum dibayar: kursi dilepas dan percobaan bayarnya ditutup. */
async function batalkanBelumBayar(tx: Tx, pesananId: string, keterangan: string, sekarang: Date): Promise<Tertutup[]> {
  await tx.update(tiket).set({ status: "dibatalkan" }).where(and(eq(tiket.pesananId, pesananId), eq(tiket.status, "terkunci")));
  const tutup = await tx
    .update(pembayaran)
    .set({ status: "dibatalkan" })
    .where(and(eq(pembayaran.pesananId, pesananId), eq(pembayaran.status, "menunggu")))
    .returning({ penyedia: pembayaran.penyedia, referensi: pembayaran.referensi });
  await tx.update(pesanan).set({ status: "dibatalkan", dibatalkanPada: sekarang }).where(eq(pesanan.id, pesananId));
  await tx.insert(peristiwaPesanan).values({ pesananId, jenis: "dibatalkan", keterangan, waktu: sekarang });
  return tutup;
}

// ---------------------------------------------------------------------------
// Ganti bus (O-05)
// ---------------------------------------------------------------------------

const skemaGantiBus = z.object({ perjalananId: idData, busId: idPilihan("bus pengganti"), alasan: alasan("Alasan") });

export type HasilGantiBus = {
  busLama: string;
  busBaru: string;
  /** Pesanan bertiket yang diberi tahu. */
  diberitahu: number;
  /** Tiket sah yang nomor kursinya tidak ada di bus pengganti. Tiketnya tetap ada. */
  tanpaKursi: number;
  /** Pesanan belum dibayar yang dibatalkan karena kursinya tidak ada di bus pengganti. */
  dibatalkan: number;
  pesan: string;
};

/**
 * O-05: mengganti bus satu perjalanan. Bus pengganti harus aktif, sekelas (harga yang sudah
 * dibayar tetap sesuai), dan tidak sedang dipakai perjalanan lain pada waktu yang sama.
 */
export async function gantiBus(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<HasilGantiBus> {
  wajibIzin(aktor, "perjalanan:kelola");
  const data = urai(skemaGantiBus, masukan);

  let selesai: { hasil: HasilGantiBus; tutup: Tertutup[] };
  try {
    selesai = await db.transaction(async (tx) => {
      await kunciPerjalanan(tx, data.perjalananId);
      const sekarang = opsi.sekarang ?? (await jamBasisData(tx));
      const p = await kunciBaris(tx, data.perjalananId);
      wajibBerjalan(p, sekarang);
      if (p.busId === data.busId) throw new GalatValidasi({ busId: ["Pilih bus yang berbeda dari bus sekarang."] });

      const [baru] = await tx.select().from(bus).where(eq(bus.id, data.busId));
      if (!baru || !baru.aktif) throw new GalatValidasi({ busId: ["Bus pengganti tidak ditemukan atau sudah nonaktif."] });
      if (baru.kelasId !== p.kelasId) {
        throw new GalatValidasi({ busId: [`Bus pengganti harus sekelas dengan bus sekarang (${p.kelas}), supaya harga yang sudah dibayar penumpang tetap sesuai.`] });
      }
      const [pakai] = await pemakaianBus(tx, p, [baru.id]);
      if (pakai) throw new GalatValidasi({ busId: [`Bus ${baru.nomorPolisi} tidak bisa dipakai. ${tulisPakai(pakai)}.`] });

      // ATURAN 2: kunci yang sudah habis dilepas dulu, supaya tidak ikut dihitung sebagai penumpang.
      await lepasKunciPerjalanan(tx, p.id, sekarang);
      await tx.update(perjalanan).set({ busId: baru.id, busManual: true }).where(eq(perjalanan.id, p.id));

      const kursiBaru = new Set((await tx.select({ nomor: kursi.nomor }).from(kursi).where(eq(kursi.denahId, baru.denahId))).map((k) => k.nomor));
      const aktif = await tx
        .select({ pesananId: tiket.pesananId, nomorKursi: tiket.nomorKursi, status: tiket.status })
        .from(tiket)
        .where(and(eq(tiket.perjalananId, p.id), inArray(tiket.status, ["terkunci", "terjual"])));
      const idPesanan = [...new Set(aktif.map((t) => t.pesananId))];
      const daftar = idPesanan.length ? await tx.select().from(pesanan).where(inArray(pesanan.id, idPesanan)).orderBy(asc(pesanan.id)).for("update") : [];

      const hasil: HasilGantiBus = { busLama: p.nomorPolisi, busBaru: baru.nomorPolisi, diberitahu: 0, tanpaKursi: 0, dibatalkan: 0, pesan: "" };
      const tutup: Tertutup[] = [];
      for (const ps of daftar) {
        const hilang = aktif
          .filter((t) => t.pesananId === ps.id && !kursiBaru.has(t.nomorKursi))
          .map((t) => t.nomorKursi)
          .sort(urutKursi);
        const bahan = { busLama: p.nomorPolisi, busBaru: baru.nomorPolisi, alasan: data.alasan, tanpaKursi: hilang.length ? hilang.join(", ") : null };

        if (ps.status === "menunggu_bayar") {
          // Kursinya masih ada: tidak ada yang berubah bagi pesanan ini selain nomor polisi di halaman pesanan.
          if (hilang.length === 0) continue;
          // Belum dibayar dan kursinya tidak ada lagi: jangan biarkan orang membayar kursi yang tidak ada.
          tutup.push(...(await batalkanBelumBayar(tx, ps.id, `Bus diganti menjadi ${baru.nomorPolisi} dan kursi ${hilang.join(", ")} tidak ada di bus itu. Pesanan belum dibayar, jadi dibatalkan.`, sekarang)));
          await antrekanKabar(tx, ps, sekarang, "bus_diganti", { ...bahan, belumBayar: 1 });
          hasil.dibatalkan += 1;
          continue;
        }
        if (ps.status !== "terbit") continue;
        hasil.tanpaKursi += hilang.length;
        hasil.diberitahu += 1;
        await tx.insert(peristiwaPesanan).values({
          pesananId: ps.id,
          jenis: "bus_diganti",
          keterangan: hilang.length
            ? `Bus diganti dari ${p.nomorPolisi} menjadi ${baru.nomorPolisi}. Kursi ${hilang.join(", ")} tidak ada di bus pengganti dan menunggu kursi pengganti atau refund.`
            : `Bus diganti dari ${p.nomorPolisi} menjadi ${baru.nomorPolisi}. Nomor kursi tidak berubah.`,
          data: bahan,
          waktu: sekarang,
        });
        await antrekanKabar(tx, ps, sekarang, "bus_diganti", bahan);
      }

      await catatAudit(tx, aktor, {
        aksi: "ubah",
        entitas: "perjalanan",
        entitasId: p.id,
        ringkasan: `Mengganti bus perjalanan ${tulisPerjalanan(p)} dari ${p.nomorPolisi} menjadi ${baru.nomorPolisi}`,
        sebelum: { busId: p.busId, nomorPolisi: p.nomorPolisi },
        sesudah: { busId: baru.id, nomorPolisi: baru.nomorPolisi, alasan: data.alasan, tanpaKursi: hasil.tanpaKursi, pesananDibatalkan: hasil.dibatalkan },
      });

      hasil.pesan =
        `Bus diganti menjadi ${baru.nomorPolisi}. ${hasil.diberitahu} pesanan diberi tahu.` +
        (hasil.tanpaKursi > 0 ? ` ${hasil.tanpaKursi} penumpang belum mendapat kursi.` : "") +
        (hasil.dibatalkan > 0 ? ` ${hasil.dibatalkan} pesanan yang belum dibayar dibatalkan.` : "");
      return { hasil, tutup };
    });
  } catch (e) {
    // Penjaga terakhir: dua admin menaruh bus yang sama di dua perjalanan pada saat bersamaan.
    const pg = sebagaiGalatPg(e);
    if (pg?.code === KODE_PG.eksklusiDilanggar && pg.constraint_name === "perjalanan_bus_tidak_bentrok") {
      throw new GalatValidasi({ busId: ["Bus itu baru saja dipakai perjalanan lain pada waktu yang sama. Pilih bus lain."] });
    }
    throw e;
  }
  await sesudahSimpan(selesai.tutup, opsi);
  return selesai.hasil;
}

// ---------------------------------------------------------------------------
// Kursi pengganti dan refund per tiket (O-05)
// ---------------------------------------------------------------------------

const skemaPindah = z.object({ tiketId: z.uuid("Tiket tidak dikenali."), kursi: nomorKursi });

/** O-05: menetapkan kursi pengganti untuk satu tiket. Token QR tidak berubah, jadi e-tiket yang sudah dipegang penumpang tetap berlaku. */
export async function pindahKursi(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<{ dari: string; ke: string; pesan: string }> {
  wajibIzin(aktor, "perjalanan:kelola");
  const data = urai(skemaPindah, masukan);
  const [awal] = await db.select({ perjalananId: tiket.perjalananId }).from(tiket).where(eq(tiket.id, data.tiketId));
  if (!awal) throw new GalatTidakDitemukan("Tiket");
  const penuh = () => new GalatValidasi({ kursi: [`Kursi ${data.kursi} sudah terisi pada ruas penumpang ini. Pilih kursi lain.`] });

  let hasil: { dari: string; ke: string; pesan: string };
  try {
    hasil = await db.transaction(async (tx) => {
      await kunciPerjalanan(tx, awal.perjalananId);
      const sekarang = opsi.sekarang ?? (await jamBasisData(tx));
      const p = await kunciBaris(tx, awal.perjalananId);
      wajibBerjalan(p, sekarang);
      const [t] = await tx.select().from(tiket).where(eq(tiket.id, data.tiketId)).for("update");
      if (!t || t.status !== "terjual") throw new GalatAturan("Tiket ini sudah tidak berlaku, jadi kursinya tidak bisa dipindah.");
      if (t.nomorKursi === data.kursi) throw new GalatValidasi({ kursi: ["Penumpang ini sudah di kursi itu."] });
      const [ada] = await tx
        .select({ nomor: kursi.nomor })
        .from(kursi)
        .where(and(eq(kursi.denahId, p.denahId), eq(kursi.nomor, data.kursi)));
      if (!ada) throw new GalatValidasi({ kursi: [`Kursi ${data.kursi} tidak ada di bus ${p.nomorPolisi}.`] });

      await lepasKunciPerjalanan(tx, p.id, sekarang);
      const bentrok = await kursiBentrok(tx, { perjalananId: p.id, urutanNaik: t.urutanNaik, urutanTurun: t.urutanTurun, kursi: [data.kursi] });
      if (bentrok.length > 0) throw penuh();
      await tx.update(tiket).set({ nomorKursi: data.kursi }).where(eq(tiket.id, t.id));

      const [ps] = await tx.select().from(pesanan).where(eq(pesanan.id, t.pesananId));
      if (!ps) throw new Error(`Tiket ${t.id} tanpa pesanan.`);
      await tx.insert(peristiwaPesanan).values({
        pesananId: ps.id,
        jenis: "kursi_diganti",
        keterangan: `Kursi ${t.nomorKursi} diganti menjadi ${data.kursi} oleh admin.`,
        data: { dari: t.nomorKursi, ke: data.kursi },
        waktu: sekarang,
      });
      await antrekanKabar(tx, ps, sekarang, "kursi_diganti", { dari: t.nomorKursi, ke: data.kursi });
      await catatAudit(tx, aktor, {
        aksi: "ubah",
        entitas: "tiket",
        entitasId: ps.kodeBooking,
        ringkasan: `Memindahkan penumpang pesanan ${ps.kodeBooking} dari kursi ${t.nomorKursi} ke ${data.kursi} pada perjalanan ${tulisPerjalanan(p)}`,
        sebelum: { nomorKursi: t.nomorKursi },
        sesudah: { nomorKursi: data.kursi },
      });
      return { dari: t.nomorKursi, ke: data.kursi, pesan: `Kursi ${t.nomorKursi} diganti menjadi ${data.kursi}. Penumpang diberi tahu.` };
    });
  } catch (e) {
    // ATURAN 1: exclusion constraint tetap penjaga terakhir.
    if (sebagaiGalatPg(e)?.code === KODE_PG.eksklusiDilanggar) throw penuh();
    throw e;
  }
  await sesudahSimpan([], opsi);
  return hasil;
}

const skemaRefundTiket = z.object({ tiketId: z.uuid("Tiket tidak dikenali.") });

/**
 * O-05: mengembalikan dana satu tiket 100% karena kursinya tidak tersedia di bus pengganti.
 * Hanya untuk tiket yang memang belum mendapat kursi; tiket lain pada pesanan itu tetap berlaku.
 * Dananya dikirim Keuangan lewat daftar refund (O-07).
 */
export async function refundTiketPo(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<{ nilai: number; pesan: string }> {
  wajibIzin(aktor, "perjalanan:kelola");
  const data = urai(skemaRefundTiket, masukan);
  const [awal] = await db.select({ perjalananId: tiket.perjalananId, pesananId: tiket.pesananId }).from(tiket).where(eq(tiket.id, data.tiketId));
  if (!awal) throw new GalatTidakDitemukan("Tiket");

  const hasil = await db.transaction(async (tx) => {
    await kunciPerjalanan(tx, awal.perjalananId);
    const sekarang = opsi.sekarang ?? (await jamBasisData(tx));
    const p = await kunciBaris(tx, awal.perjalananId);
    if (p.status !== "terjadwal") throw new GalatAturan("Perjalanan ini sudah dibatalkan dan semua dananya sudah ditandai refund.");
    const [ps] = await tx.select().from(pesanan).where(eq(pesanan.id, awal.pesananId)).for("update");
    const [t] = await tx.select().from(tiket).where(eq(tiket.id, data.tiketId)).for("update");
    if (!ps || !t || t.status !== "terjual") throw new GalatAturan("Tiket ini sudah tidak berlaku.");
    if (t.statusNaik === "naik") throw new GalatAturan("Penumpang ini sudah naik bus. Tetapkan kursi pengganti, bukan refund.");
    const [ada] = await tx
      .select({ nomor: kursi.nomor })
      .from(kursi)
      .where(and(eq(kursi.denahId, p.denahId), eq(kursi.nomor, t.nomorKursi)));
    if (ada) throw new GalatAturan(`Kursi ${t.nomorKursi} ada di bus ${p.nomorPolisi}. Refund oleh PO hanya untuk penumpang yang kursinya tidak tersedia di bus pengganti.`);

    const lunas = await pembayaranPokok(tx, ps.id);
    if (!lunas) throw new Error(`Pesanan ${ps.kodeBooking} punya tiket terjual tanpa pembayaran lunas.`);
    const [aturan] = await tx.select({ persen: aturanLayanan.persenRefundDibatalkanPo }).from(aturanLayanan).where(eq(aturanLayanan.id, 1));
    const sisa = await tx.$count(tiket, and(eq(tiket.pesananId, ps.id), eq(tiket.status, "terjual"), ne(tiket.id, t.id)));
    const persen = aturan?.persen ?? 100;
    const { dasar, nilai } = nilaiRefundTiket(t.harga, ps.biayaLayanan, sisa === 0, persen);

    await tx.update(tiket).set({ status: "dibatalkan" }).where(eq(tiket.id, t.id));
    if (nilai > 0) await tx.insert(refund).values({ pesananId: ps.id, pembayaranId: lunas.id, tiketId: t.id, alasan: "dibatalkan_po", dasar, persen, nilai });
    if (sisa === 0) {
      await tx
        .update(pesanan)
        .set({ status: nilai > 0 ? "refund" : "dibatalkan", dibatalkanPada: sekarang })
        .where(eq(pesanan.id, ps.id));
    }
    await tx.insert(peristiwaPesanan).values({
      pesananId: ps.id,
      jenis: "refund",
      keterangan: `Kursi ${t.nomorKursi} tidak tersedia di bus pengganti. Tiket itu dibatalkan Horas Trans, refund ${persen}% = ${formatRupiah(nilai)}.`,
      data: { alasan: "dibatalkan_po", kursi: t.nomorKursi, persen, dasar, nilai },
      waktu: sekarang,
    });
    await antrekanKabar(tx, ps, sekarang, "refund_po", { kursi: t.nomorKursi, nilai, sisa });
    await catatAudit(tx, aktor, {
      aksi: "tambah",
      entitas: "refund",
      entitasId: ps.kodeBooking,
      ringkasan: `Menandai refund ${formatRupiah(nilai)} untuk kursi ${t.nomorKursi} pesanan ${ps.kodeBooking} (kursi tidak ada di bus pengganti)`,
      sesudah: { tiketId: t.id, kursi: t.nomorKursi, alasan: "dibatalkan_po", persen, nilai },
    });
    return { nilai, pesan: `Tiket kursi ${t.nomorKursi} dibatalkan dan ${formatRupiah(nilai)} ditandai untuk dikembalikan. Penumpang diberi tahu.` };
  });
  await sesudahSimpan([], opsi);
  return hasil;
}

// ---------------------------------------------------------------------------
// Ubah jam berangkat perjalanan yang sudah punya tiket (PRD "Panel admin", baris Jadwal)
// ---------------------------------------------------------------------------

const skemaJam = z.object({ perjalananId: idData, jam: jam("Jam berangkat baru"), alasan: alasan("Alasan perubahan jam") });

export type HasilUbahJam = { pesanan: number; tiket: number; pesan: string };

/**
 * Menggeser jam berangkat satu perjalanan yang sudah punya tiket, pada tanggal yang sama.
 * Jam di semua kota bergeser sama banyak; lama tempuh dan singgah tidak berubah.
 *
 * PRD: "Bila sudah ada tiket, penumpang diberi tahu dan boleh refund penuh." Setiap pesanan
 * yang masih berlaku diberi tahu di transaksi yang sama dan ditandai berhak refund penuh
 * (lihat hitungBatal di pesanan.ts); tidak ada yang dibatalkan otomatis.
 *
 * Perjalanan tanpa tiket mengikuti jadwalnya dan diubah dari halaman jadwal: pembangkit
 * perjalanan akan mengembalikan jam perjalanan kosong ke jam jadwal.
 */
export async function ubahJamPerjalanan(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<HasilUbahJam> {
  wajibIzin(aktor, "perjalanan:kelola");
  const data = urai(skemaJam, masukan);

  let hasil: HasilUbahJam;
  try {
    hasil = await db.transaction(async (tx) => {
      await kunciPerjalanan(tx, data.perjalananId);
      const sekarang = opsi.sekarang ?? (await jamBasisData(tx));
      const p = await kunciBaris(tx, data.perjalananId);
      wajibBerjalan(p, sekarang);
      if (p.berangkatPada <= sekarang) throw new GalatAturan("Bus perjalanan ini sudah berangkat, jadi jamnya tidak bisa diubah lagi.");
      const baru = wibKeUtc(p.tanggal, data.jam);
      const menit = Math.round((baru.getTime() - p.berangkatPada.getTime()) / 60_000);
      if (menit === 0) throw new GalatValidasi({ jam: ["Jam itu sama dengan jam berangkat sekarang."] });
      if (baru <= sekarang) throw new GalatValidasi({ jam: ["Jam berangkat baru sudah lewat."] });
      await lepasKunciPerjalanan(tx, p.id, sekarang);

      const daftar = await tx
        .select({ ps: pesanan, berangkatLama: naik.berangkatPada })
        .from(pesanan)
        .innerJoin(naik, and(eq(naik.perjalananId, pesanan.perjalananId), eq(naik.urutan, pesanan.urutanNaik)))
        .where(and(eq(pesanan.perjalananId, p.id), inArray(pesanan.status, ["menunggu_bayar", "terbit"])))
        .orderBy(asc(pesanan.id))
        .for("update", { of: pesanan });
      if (daftar.length === 0) {
        throw new GalatAturan("Perjalanan ini belum punya tiket. Ubah jam berangkat di halaman jadwalnya; perjalanan tanpa tiket mengikuti jadwal.");
      }
      const [hitung] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(tiket)
        .where(and(eq(tiket.perjalananId, p.id), inArray(tiket.status, ["terkunci", "terjual"])));
      if (await tx.$count(tiket, and(eq(tiket.perjalananId, p.id), eq(tiket.statusNaik, "naik")))) {
        throw new GalatAturan("Sudah ada penumpang yang naik bus ini, jadi jamnya tidak bisa diubah lagi.");
      }

      const geser = sql`make_interval(mins => ${menit})`;
      await tx
        .update(perjalanan)
        .set({ berangkatPada: sql`${perjalanan.berangkatPada} + ${geser}`, tibaPada: sql`${perjalanan.tibaPada} + ${geser}` })
        .where(eq(perjalanan.id, p.id));
      await tx
        .update(perjalananKota)
        .set({ tibaPada: sql`${perjalananKota.tibaPada} + ${geser}`, berangkatPada: sql`${perjalananKota.berangkatPada} + ${geser}` })
        .where(eq(perjalananKota.perjalananId, p.id));

      const tulis = (saat: Date) => `${formatTanggalPanjang(tanggalWib(saat))}, ${formatJam(saat)} WIB`;
      for (const { ps, berangkatLama } of daftar) {
        const jamLama = tulis(berangkatLama!);
        await tx.update(pesanan).set({ jadwalDiubahPada: sekarang }).where(eq(pesanan.id, ps.id));
        await tx.insert(peristiwaPesanan).values({
          pesananId: ps.id,
          jenis: "jam_diubah",
          keterangan: `Jam berangkat diubah Horas Trans dari ${jamLama} menjadi ${tulis(new Date(berangkatLama!.getTime() + menit * 60_000))}: ${data.alasan}. Pesanan boleh dibatalkan dengan refund penuh sebelum bus berangkat.`,
          data: { menit },
          waktu: sekarang,
        });
        await antrekanKabar(tx, ps, sekarang, "jam_diubah", { jamLama, alasan: data.alasan });
      }
      await catatAudit(tx, aktor, {
        aksi: "ubah",
        entitas: "perjalanan",
        entitasId: p.id,
        ringkasan: `Mengubah jam berangkat perjalanan ${tulisPerjalanan(p)} menjadi ${formatJam(baru)} (${hitung?.n ?? 0} tiket, ${daftar.length} pesanan diberi tahu). Alasan: ${data.alasan}`,
        sebelum: { berangkatPada: p.berangkatPada.toISOString(), tibaPada: p.tibaPada.toISOString() },
        sesudah: { berangkatPada: baru.toISOString(), tibaPada: new Date(p.tibaPada.getTime() + menit * 60_000).toISOString(), pesanan: daftar.length, tiket: hitung?.n ?? 0 },
      });
      return {
        pesanan: daftar.length,
        tiket: hitung?.n ?? 0,
        pesan: `Jam berangkat diubah menjadi ${formatJam(baru)}. ${daftar.length} pesanan diberi tahu dan boleh refund penuh.`,
      };
    });
  } catch (e) {
    const pg = sebagaiGalatPg(e);
    if (pg?.code === KODE_PG.eksklusiDilanggar && pg.constraint_name === "perjalanan_bus_tidak_bentrok") {
      throw new GalatValidasi({ jam: ["Pada jam itu bus ini masih dipakai perjalanan lain. Pilih jam lain atau ganti busnya dulu."] });
    }
    throw e;
  }
  await sesudahSimpan([], opsi);
  return hasil;
}

// ---------------------------------------------------------------------------
// Batalkan perjalanan (O-05)
// ---------------------------------------------------------------------------

const skemaBatal = z.object({ perjalananId: idData, alasan: alasan("Alasan pembatalan") });

export type HasilBatalPerjalanan = {
  /** Pesanan sudah dibayar yang ditandai refund. */
  pesananRefund: number;
  /** Pesanan belum dibayar yang dibatalkan. */
  pesananDibatalkan: number;
  nilaiRefund: number;
  pesan: string;
};

/**
 * O-05: membatalkan satu perjalanan. Semua pesanan yang sudah dibayar ditandai refund 100%
 * termasuk biaya layanan (dikurangi tiket yang sudah direfund lebih dulu), pesanan yang belum
 * dibayar dibatalkan, semua penumpang diberi tahu, dan busnya bebas dipakai perjalanan lain.
 */
export async function batalkanPerjalanan(aktor: AktorMungkin, masukan: unknown, opsi: Opsi = {}): Promise<HasilBatalPerjalanan> {
  wajibIzin(aktor, "perjalanan:kelola");
  const data = urai(skemaBatal, masukan);

  const { hasil, tutup } = await db.transaction(async (tx) => {
    await kunciPerjalanan(tx, data.perjalananId);
    const sekarang = opsi.sekarang ?? (await jamBasisData(tx));
    const p = await kunciBaris(tx, data.perjalananId);
    wajibBerjalan(p, sekarang);
    await lepasKunciPerjalanan(tx, p.id, sekarang);

    const daftar = await tx
      .select()
      .from(pesanan)
      .where(and(eq(pesanan.perjalananId, p.id), inArray(pesanan.status, ["menunggu_bayar", "terbit"])))
      .orderBy(asc(pesanan.id))
      .for("update");
    const [aturan] = await tx.select({ persen: aturanLayanan.persenRefundDibatalkanPo }).from(aturanLayanan).where(eq(aturanLayanan.id, 1));
    const persen = aturan?.persen ?? 100;

    const hasil: HasilBatalPerjalanan = { pesananRefund: 0, pesananDibatalkan: 0, nilaiRefund: 0, pesan: "" };
    const tutup: Tertutup[] = [];
    for (const ps of daftar) {
      if (ps.status === "menunggu_bayar") {
        tutup.push(...(await batalkanBelumBayar(tx, ps.id, `Perjalanan dibatalkan Horas Trans: ${data.alasan}. Pesanan belum dibayar, kursi dilepas.`, sekarang)));
        await antrekanKabar(tx, ps, sekarang, "perjalanan_batal", { alasan: data.alasan, nilai: null });
        hasil.pesananDibatalkan += 1;
        continue;
      }
      const lunas = await pembayaranPokok(tx, ps.id);
      if (!lunas) throw new Error(`Pesanan ${ps.kodeBooking} berstatus terbit tanpa pembayaran lunas.`);
      // Dana yang belum ditandai kembali: seluruh pembayaran dikurangi tiket yang sudah direfund lebih dulu.
      const [lalu] = await tx
        .select({ dasar: sql<number>`coalesce(sum(${refund.dasar}), 0)::int` })
        .from(refund)
        .where(eq(refund.pembayaranId, lunas.id));
      const dasar = lunas.nilai - (lalu?.dasar ?? 0);
      const nilai = Math.floor((dasar * persen) / 100);

      await tx.update(tiket).set({ status: "dibatalkan" }).where(and(eq(tiket.pesananId, ps.id), eq(tiket.status, "terjual")));
      if (nilai > 0) await tx.insert(refund).values({ pesananId: ps.id, pembayaranId: lunas.id, alasan: "dibatalkan_po", dasar, persen, nilai });
      await tx
        .update(pesanan)
        .set({ status: nilai > 0 ? "refund" : "dibatalkan", dibatalkanPada: sekarang })
        .where(eq(pesanan.id, ps.id));
      await tx.insert(peristiwaPesanan).values({
        pesananId: ps.id,
        jenis: "dibatalkan",
        keterangan: `Perjalanan dibatalkan Horas Trans: ${data.alasan}. Refund ${persen}% = ${formatRupiah(nilai)}, termasuk biaya layanan.`,
        data: { alasan: "dibatalkan_po", persen, dasar, nilai },
        waktu: sekarang,
      });
      await antrekanKabar(tx, ps, sekarang, "perjalanan_batal", { alasan: data.alasan, nilai });
      hasil.pesananRefund += 1;
      hasil.nilaiRefund += nilai;
    }

    await tx.update(perjalanan).set({ status: "dibatalkan", dibatalkanPada: sekarang, alasanBatal: data.alasan }).where(eq(perjalanan.id, p.id));
    await catatAudit(tx, aktor, {
      aksi: "batalkan",
      entitas: "perjalanan",
      entitasId: p.id,
      ringkasan: `Membatalkan perjalanan ${tulisPerjalanan(p)} (bus ${p.nomorPolisi})`,
      sebelum: { status: "terjadwal" },
      sesudah: { status: "dibatalkan", alasan: data.alasan, pesananRefund: hasil.pesananRefund, pesananDibatalkan: hasil.pesananDibatalkan, nilaiRefund: hasil.nilaiRefund },
    });

    hasil.pesan =
      hasil.pesananRefund + hasil.pesananDibatalkan === 0
        ? "Perjalanan dibatalkan. Belum ada pesanan pada perjalanan ini."
        : `Perjalanan dibatalkan. ${hasil.pesananRefund} pesanan ditandai refund ${formatRupiah(hasil.nilaiRefund)}` +
          (hasil.pesananDibatalkan > 0 ? `, ${hasil.pesananDibatalkan} pesanan yang belum dibayar dibatalkan` : "") +
          ". Semua penumpang diberi tahu.";
    return { hasil, tutup };
  });
  await sesudahSimpan(tutup, opsi);
  return hasil;
}
