/**
 * Pengiriman e-tiket (P-07, P-08, Aturan 8) dan pemberitahuan perubahan ke penumpang (O-05, O-07).
 *
 * - Saat tiket terbit, satu baris antrean dibuat untuk email dan satu untuk WhatsApp, di
 *   transaksi yang sama dengan penerbitan. Pengirimannya terjadi setelah transaksi selesai,
 *   jadi gangguan penyedia pesan tidak pernah menahan atau membatalkan tiket.
 * - Tiap kanal berdiri sendiri. Email gagal tidak menahan WhatsApp, dan sebaliknya.
 * - WhatsApp yang gagal diganti SMS berisi tautan tiket.
 * - Antrean diproses langsung setelah pembayaran terkonfirmasi dan diulang oleh worker.
 * - Pesanan loket boleh tanpa email; kanal email lalu tidak diantrekan.
 * - Pemberitahuan (bus diganti, kursi pengganti, perjalanan batal, refund) memakai antrean yang
 *   sama. Berbeda dari e-tiket, pemberitahuan tetap dikirim walaupun pesanannya sudah batal.
 */
import { and, asc, eq, lte } from "drizzle-orm";
import { db, type Tx } from "@/db/klien";
import { pengiriman, peristiwaPesanan, pesanan, type KanalPengiriman, type Pengiriman, type Pesanan } from "@/db/skema";
import { GalatAturan } from "@/lib/galat";
import { samarkanEmail, samarkanTelepon } from "@/lib/pesanan";
import { pengirimEmail, pengirimSms, pengirimWhatsApp } from "../adapter";
import type { HasilKirim } from "../adapter/pesan";
import { catatPercobaan, periksaJatah, tulisTunggu } from "../auth/batas-laju";
import { pdfTiket } from "../tiket/pdf";
import { emailKabar, emailTiket, JENIS_KABAR, smsKabar, smsTiket, whatsappKabar, whatsappTiket, type DataKabar, type JenisKabar } from "../tiket/pesan";
import { tautanTiket } from "../tiket/tautan";
import { urai, z } from "../validasi";
import { wajibAksesPesanan, type Pemesan } from "./akses";
import { muatRincian } from "./rincian";

/** Jumlah percobaan per kanal sebelum menyerah. WhatsApp cepat menyerah supaya SMS segera menyusul. */
const MAKS_COBA: Record<KanalPengiriman, number> = { email: 5, whatsapp: 2, sms: 3 };
/** Jeda sebelum percobaan berikutnya, dalam detik. */
const JEDA_DETIK = [20, 60, 300, 900] as const;
/** Lama sebuah baris "dipegang" satu proses. Bila proses itu mati, baris boleh diambil proses lain sesudahnya. */
const DETIK_PEGANG = 120;
const BATAS_KIRIM_ULANG = { maks: 3, jendelaDetik: 15 * 60 };

const tambahDetik = (saat: Date, detik: number) => new Date(saat.getTime() + detik * 1000);

/** Dipanggil di dalam transaksi penerbitan tiket. */
export async function antrekanTiket(
  tx: Tx,
  p: Pick<Pesanan, "id" | "email" | "telepon">,
  sekarang: Date,
  pemicu: "otomatis" | "kirim_ulang" = "otomatis",
  kanal: readonly KanalPengiriman[] = ["email", "whatsapp"],
): Promise<void> {
  const baris = kanal.flatMap((k) => {
    const tujuan = k === "email" ? p.email : p.telepon;
    return tujuan ? [{ pesananId: p.id, kanal: k, pemicu, tujuan, cobaBerikutPada: sekarang }] : [];
  });
  if (baris.length > 0) await tx.insert(pengiriman).values(baris);
}

/**
 * Mengantrekan pemberitahuan ke penumpang lewat email (bila ada) dan WhatsApp. Dipanggil di
 * dalam transaksi yang mengubah perjalanan atau refundnya, supaya perubahan tanpa pemberitahuan
 * tidak mungkin tersimpan (O-05).
 */
export async function antrekanKabar(tx: Tx, p: Pick<Pesanan, "id" | "email" | "telepon">, sekarang: Date, jenis: JenisKabar, data: DataKabar): Promise<void> {
  const baris = (["email", "whatsapp"] as const).flatMap((k) => {
    const tujuan = k === "email" ? p.email : p.telepon;
    return tujuan ? [{ pesananId: p.id, kanal: k, jenis, data, tujuan, cobaBerikutPada: sekarang }] : [];
  });
  if (baris.length > 0) await tx.insert(pengiriman).values(baris);
}

function jenisKabar(jenis: string): JenisKabar | null {
  return JENIS_KABAR.find((j) => j === jenis) ?? null;
}

/** Mengambil satu baris yang sudah waktunya dikirim dan memegangnya, supaya tidak dikirim dua proses sekaligus. */
async function ambilSatu(sekarang: Date, pesananId?: string): Promise<Pengiriman | null> {
  return db.transaction(async (tx) => {
    const [baris] = await tx
      .select()
      .from(pengiriman)
      .where(and(eq(pengiriman.status, "antre"), lte(pengiriman.cobaBerikutPada, sekarang), pesananId ? eq(pengiriman.pesananId, pesananId) : undefined))
      .orderBy(asc(pengiriman.cobaBerikutPada), asc(pengiriman.id))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!baris) return null;
    const percobaan = baris.percobaan + 1;
    await tx
      .update(pengiriman)
      .set({ percobaan, cobaBerikutPada: tambahDetik(sekarang, DETIK_PEGANG) })
      .where(eq(pengiriman.id, baris.id));
    return { ...baris, percobaan };
  });
}

async function kirim(baris: Pengiriman, p: Pesanan, sekarang: Date): Promise<HasilKirim> {
  const r = await muatRincian(db, p, sekarang);
  const tautan = tautanTiket(p.kodeBooking, p.versiAkses);
  const kabar = jenisKabar(baris.jenis);
  if (kabar) {
    const data = baris.data ?? {};
    if (baris.kanal === "sms") return pengirimSms().kirim({ kepada: baris.tujuan, teks: smsKabar(kabar, r, data, tautan) });
    if (baris.kanal === "whatsapp") return pengirimWhatsApp().kirim({ kepada: baris.tujuan, teks: whatsappKabar(kabar, r, data, tautan) });
    return pengirimEmail().kirim({ kepada: baris.tujuan, ...emailKabar(kabar, r, data, tautan) });
  }
  if (baris.kanal === "sms") return pengirimSms().kirim({ kepada: baris.tujuan, teks: smsTiket(r, tautan) });
  const lampiran = { nama: `e-tiket-${p.kodeBooking}.pdf`, tipe: "application/pdf", isi: Buffer.from(await pdfTiket(r)) };
  if (baris.kanal === "whatsapp") return pengirimWhatsApp().kirim({ kepada: baris.tujuan, teks: whatsappTiket(r, tautan), lampiran });
  return pengirimEmail().kirim({ kepada: baris.tujuan, ...emailTiket(r, tautan), lampiran: [lampiran] });
}

type Akhir = "terkirim" | "gagal" | "ditunda";

async function prosesSatu(baris: Pengiriman, sekarang: Date): Promise<Akhir> {
  const [p] = await db.select().from(pesanan).where(eq(pesanan.id, baris.pesananId));
  let hasil: HasilKirim;
  // E-tiket hanya untuk pesanan yang tiketnya berlaku; pemberitahuan justru sering tentang pesanan yang batal.
  const layakKirim = p !== undefined && (baris.jenis !== "tiket" || p.status === "terbit");
  if (!p || !layakKirim) {
    // Pesanan dibatalkan sebelum pesannya terkirim: tiketnya sudah tidak berlaku, jangan dikirim.
    hasil = { ok: false, galat: "Pesanan tidak lagi berstatus tiket terbit.", sementara: false };
  } else {
    try {
      hasil = await kirim(baris, p, sekarang);
    } catch (e) {
      // Adapter yang melempar galat diperlakukan sebagai gangguan sementara.
      hasil = { ok: false, galat: e instanceof Error ? e.message : String(e), sementara: true };
    }
  }

  if (hasil.ok) {
    await db
      .update(pengiriman)
      .set({ status: "terkirim", terkirimPada: sekarang, idPesanPenyedia: hasil.idPesan, cobaBerikutPada: null, galatTerakhir: null })
      .where(eq(pengiriman.id, baris.id));
    return "terkirim";
  }
  const galat = hasil.galat.slice(0, 500);
  if (hasil.sementara && baris.percobaan < MAKS_COBA[baris.kanal]) {
    const jeda = JEDA_DETIK[Math.min(baris.percobaan, JEDA_DETIK.length) - 1] ?? JEDA_DETIK[0];
    await db
      .update(pengiriman)
      .set({ cobaBerikutPada: tambahDetik(sekarang, jeda), galatTerakhir: galat })
      .where(eq(pengiriman.id, baris.id));
    return "ditunda";
  }
  await db.transaction(async (tx) => {
    await tx.update(pengiriman).set({ status: "gagal", cobaBerikutPada: null, galatTerakhir: galat }).where(eq(pengiriman.id, baris.id));
    // ATURAN 8: bila WhatsApp gagal, kirim SMS berisi tautan tiket.
    if (baris.kanal === "whatsapp" && layakKirim) {
      await tx
        .insert(pengiriman)
        .values({ pesananId: baris.pesananId, kanal: "sms", jenis: baris.jenis, data: baris.data, pemicu: "cadangan", tujuan: baris.tujuan, cobaBerikutPada: sekarang });
    }
  });
  return "gagal";
}

export type HasilAntrean = { terkirim: number; gagal: number; ditunda: number };

/**
 * Mengirim pesan yang sudah waktunya. Dipanggil setelah tiket terbit (untuk satu pesanan)
 * dan berkala oleh worker (untuk semuanya). Aman dijalankan beberapa proses sekaligus.
 */
export async function prosesAntrean(opsi: { pesananId?: string; sekarang?: Date; maks?: number } = {}): Promise<HasilAntrean> {
  const hasil: HasilAntrean = { terkirim: 0, gagal: 0, ditunda: 0 };
  for (let i = 0; i < (opsi.maks ?? 50); i++) {
    const sekarang = opsi.sekarang ?? new Date();
    const baris = await ambilSatu(sekarang, opsi.pesananId);
    if (!baris) break;
    hasil[await prosesSatu(baris, sekarang)]++;
  }
  return hasil;
}

const skemaKirimUlang = z.object({ kanal: z.enum(["email", "whatsapp"], { error: "Pilih email atau WhatsApp." }) });

export type HasilKirimUlang = { kanal: "email" | "whatsapp"; terkirim: boolean; tujuan: string; lewatSms: boolean };

/** P-08: penumpang meminta tiketnya dikirim lagi ke kontak yang tercatat di pesanan. */
export async function kirimUlangTiket(pemesan: Pemesan, kode: unknown, masukan: unknown): Promise<HasilKirimUlang> {
  const p = await wajibAksesPesanan(pemesan, kode);
  const { kanal } = urai(skemaKirimUlang, masukan);
  if (p.status !== "terbit") throw new GalatAturan("Tiket hanya bisa dikirim ulang selama pesanan berstatus tiket terbit.");
  if (kanal === "email" && !p.email) throw new GalatAturan("Pesanan ini tidak punya alamat email. Pilih WhatsApp.");

  const kunci = `kirim-ulang:${p.id}`;
  const jatah = await periksaJatah(db, kunci, BATAS_KIRIM_ULANG);
  if (!jatah.boleh) throw new GalatAturan(`Tiket baru saja dikirim ulang beberapa kali. Coba lagi dalam ${tulisTunggu(jatah.cobaLagiDetik)}.`);
  await catatPercobaan(db, kunci, BATAS_KIRIM_ULANG);

  const sekarang = new Date();
  await db.transaction(async (tx) => {
    await antrekanTiket(tx, p, sekarang, "kirim_ulang", [kanal]);
    await tx.insert(peristiwaPesanan).values({
      pesananId: p.id,
      jenis: "kirim_ulang",
      keterangan: `Tiket diminta dikirim ulang lewat ${kanal === "email" ? "email" : "WhatsApp"}.`,
    });
  });
  await prosesAntrean({ pesananId: p.id });

  const baris = await db.select().from(pengiriman).where(eq(pengiriman.pesananId, p.id)).orderBy(asc(pengiriman.id));
  const terakhir = baris.findLast((b) => b.kanal === kanal && b.pemicu === "kirim_ulang");
  const sms = baris.findLast((b) => b.kanal === "sms" && b.pemicu === "cadangan" && b.jenis === "tiket");
  const lewatSms = kanal === "whatsapp" && terakhir?.status === "gagal" && sms?.status === "terkirim";
  return {
    kanal,
    terkirim: terakhir?.status === "terkirim" || lewatSms,
    tujuan: kanal === "email" ? samarkanEmail(p.email ?? "") : samarkanTelepon(p.telepon),
    lewatSms,
  };
}
