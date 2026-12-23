/**
 * Sisi "pihak ketiga" selama pengembangan: simulator gateway pembayaran dan kotak keluar pesan.
 * Semua fungsi di sini hanya hidup selama adapter tiruan aktif; dengan adapter sungguhan
 * jawabannya kosong dan halamannya menjadi 404.
 *
 * Simulator bertindak sebagai gateway, bukan sebagai aplikasi: ia mengubah buku besar gateway
 * tiruan lalu mengirim notifikasi ke webhook lewat HTTP. Tiket tetap hanya terbit lewat
 * webhook bertanda tangan atau cek status (Aturan 3).
 */
import { desc } from "drizzle-orm";
import { db } from "@/db/klien";
import { pesanTiruan } from "@/db/skema";
import { GalatAturan, GalatTidakDitemukan } from "@/lib/galat";
import { normalKode } from "@/lib/pesanan";
import { pembayaranTiruanAktif, pesanTiruanAktif } from "../adapter";
import type { StatusGateway } from "../adapter/pembayaran";
import { bayarDiGatewayTiruan, gagalkanDiGatewayTiruan, kirimNotifikasiTiruan, transaksiTiruan, type TransaksiTiruan } from "../adapter/tiruan-pembayaran";
import { punyaIzin, type Aktor } from "../izin";
import { urai, z } from "../validasi";

const POLA_REFERENSI = /^[A-Z0-9]{6,10}-\d{1,3}$/;

export type TransaksiSimulasi = TransaksiTiruan & { kodePesanan: string | null; lewatWaktu: boolean };

/** Transaksi di buku besar gateway tiruan. Null bila gateway tiruan tidak aktif atau referensinya tidak dikenal. */
export async function transaksiSimulasi(referensi: unknown): Promise<TransaksiSimulasi | null> {
  if (!pembayaranTiruanAktif() || typeof referensi !== "string" || !POLA_REFERENSI.test(referensi)) return null;
  const t = await transaksiTiruan(referensi);
  return t ? { ...t, kodePesanan: normalKode(referensi.slice(0, referensi.lastIndexOf("-"))), lewatWaktu: t.kedaluwarsaPada.getTime() <= Date.now() } : null;
}

const skemaTindakan = z.object({
  tindakan: z.enum(["bayar", "bayar_terlambat", "gagal", "notifikasi_ganda"], { error: "Tindakan tidak dikenal." }),
});

export type HasilSimulasi = {
  /** Keadaan transaksi di gateway tiruan setelah tindakan. */
  status: StatusGateway;
  /** Kode jawaban HTTP webhook untuk tiap notifikasi yang dikirim; 0 berarti tidak tersambung. */
  notifikasi: number[];
};

/**
 * Tindakan di gateway tiruan:
 * - `bayar`: dana diterima, satu notifikasi dikirim;
 * - `bayar_terlambat`: gateway menerima dana walau batas waktunya sudah lewat (Aturan 5);
 * - `gagal`: pembayaran ditolak;
 * - `notifikasi_ganda`: notifikasi untuk keadaan sekarang dikirim dua kali (Aturan 4).
 */
export async function simulasikan(referensi: unknown, masukan: unknown): Promise<HasilSimulasi> {
  if (!pembayaranTiruanAktif()) throw new GalatAturan("Gateway tiruan tidak aktif.");
  const { tindakan } = urai(skemaTindakan, masukan);
  if (typeof referensi !== "string" || !POLA_REFERENSI.test(referensi)) throw new GalatTidakDitemukan("Transaksi");

  let status: StatusGateway | null;
  if (tindakan === "bayar") status = await bayarDiGatewayTiruan(referensi);
  else if (tindakan === "bayar_terlambat") status = await bayarDiGatewayTiruan(referensi, { paksa: true });
  else if (tindakan === "gagal") status = await gagalkanDiGatewayTiruan(referensi);
  else status = (await transaksiTiruan(referensi))?.status ?? null;
  if (!status) throw new GalatTidakDitemukan("Transaksi");

  return { status, notifikasi: await kirimNotifikasiTiruan(referensi, tindakan === "notifikasi_ganda" ? 2 : 1) };
}

export type PesanKeluar = {
  id: number;
  kanal: "email" | "whatsapp" | "sms";
  tujuan: string;
  subjek: string | null;
  isi: string;
  lampiran: { nama: string; tipe: string; ukuran: number }[];
  berhasil: boolean;
  dibuatPada: Date;
};

/**
 * Pesan yang "dikirim" pengirim tiruan, terbaru lebih dulu. Isinya memuat kontak dan tautan
 * tiket, jadi pada build produksi hanya admin yang boleh membukanya; saat pengembangan terbuka.
 * Null bila tidak boleh dibuka atau pengirim tiruan tidak aktif.
 */
export async function kotakKeluar(pembuka: Aktor | null): Promise<PesanKeluar[] | null> {
  if (!pesanTiruanAktif()) return null;
  if (process.env.NODE_ENV === "production" && !punyaIzin(pembuka, "audit:lihat")) return null;
  const baris = await db.select().from(pesanTiruan).orderBy(desc(pesanTiruan.id)).limit(60);
  return baris.map((b) => ({ id: b.id, kanal: b.kanal, tujuan: b.tujuan, subjek: b.subjek, isi: b.isi, lampiran: b.lampiran ?? [], berhasil: b.berhasil, dibuatPada: b.dibuatPada }));
}
