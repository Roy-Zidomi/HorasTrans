/**
 * Gateway pembayaran tiruan untuk pengembangan dan tes, supaya aplikasi berjalan tanpa akun
 * pihak ketiga. Ia berperilaku seperti gateway sungguhan dari sudut pandang aplikasi:
 *
 * - punya buku besar sendiri (`gateway_tiruan`), terpisah dari tabel `pembayaran`, sehingga
 *   "cek status ke gateway" benar-benar bertanya ke sumber lain;
 * - mengirim notifikasi webhook yang ditandatangani (HMAC-SHA256 dengan RAHASIA_WEBHOOK_TIRUAN);
 * - menolak pembayaran setelah batas waktu.
 *
 * Halaman simulatornya ada di /tiruan/bayar/[referensi]. JANGAN dipakai di server publik:
 * siapa pun yang membuka simulator bisa "membayar" tanpa uang.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db/klien";
import { gatewayTiruan } from "@/db/skema";
import { urlAplikasi } from "../konfig";
import { GalatTandaTangan, type GerbangPembayaran, type KabarPembayaran, type StatusGateway } from "./pembayaran";

export const HEADER_TANDA_TIRUAN = "x-tanda-tangan";
export const JALUR_WEBHOOK_TIRUAN = "/api/webhook/pembayaran/tiruan";

type Baris = typeof gatewayTiruan.$inferSelect;
// "dikembalikan" hanya muncul di notifikasi (refund atau chargeback); transaksi tiruan sendiri tidak pernah berstatus itu.
const STATUS_TIRUAN: readonly StatusGateway[] = ["menunggu", "lunas", "gagal", "kedaluwarsa", "dibatalkan", "dikembalikan"];

function rahasia(): string {
  const nilai = process.env.RAHASIA_WEBHOOK_TIRUAN;
  if (!nilai) throw new Error("RAHASIA_WEBHOOK_TIRUAN belum diisi. Jalankan `npm run siapkan`.");
  return nilai;
}

export function tandaTanganTiruan(badan: string): string {
  return createHmac("sha256", rahasia()).update(badan).digest("hex");
}

function sebagaiStatus(nilai: string): StatusGateway {
  return STATUS_TIRUAN.find((s) => s === nilai) ?? "gagal";
}

function sebagaiKabar(b: Baris): KabarPembayaran {
  return {
    referensi: b.referensi,
    status: sebagaiStatus(b.status),
    nilai: b.nilai,
    idTransaksiGateway: `TIRUAN-${b.referensi}`,
    statusMentah: b.status,
    jenisMentah: b.metode,
  };
}

/** Transaksi yang lewat batas waktunya dianggap kedaluwarsa oleh gateway, seperti gateway sungguhan. */
async function baca(referensi: string): Promise<Baris | null> {
  await db
    .update(gatewayTiruan)
    .set({ status: "kedaluwarsa" })
    .where(and(eq(gatewayTiruan.referensi, referensi), eq(gatewayTiruan.status, "menunggu"), sql`${gatewayTiruan.kedaluwarsaPada} <= now()`));
  const [baris] = await db.select().from(gatewayTiruan).where(eq(gatewayTiruan.referensi, referensi));
  return baris ?? null;
}

/** Nomor virtual account contoh yang tetap untuk satu referensi. */
function nomorVa(referensi: string): string {
  const angka = createHmac("sha256", "va-tiruan").update(referensi).digest().readBigUInt64BE(0) % 10_000_000_000n;
  return `880899${angka.toString().padStart(10, "0")}`;
}

export const gerbangTiruan: GerbangPembayaran = {
  nama: "tiruan",

  async buatTransaksi(p) {
    await db
      .insert(gatewayTiruan)
      .values({ referensi: p.referensi, nilai: p.nilai, metode: p.metode, kedaluwarsaPada: p.kedaluwarsaPada })
      .onConflictDoNothing();
    const url = `${urlAplikasi()}/tiruan/bayar/${encodeURIComponent(p.referensi)}`;
    const id = `TIRUAN-${p.referensi}`;
    if (p.metode === "va") return { idTransaksiGateway: id, instruksi: { jenis: "va", bank: "Bank Tiruan", nomor: nomorVa(p.referensi), url } };
    if (p.metode === "qris") return { idTransaksiGateway: id, instruksi: { jenis: "qris", teksQr: `TIRUAN.QRIS.${p.referensi}.${p.nilai}`, url } };
    return { idTransaksiGateway: id, instruksi: { jenis: "ewallet", nama: "Dompet Tiruan", url } };
  },

  async cekStatus(referensi) {
    const baris = await baca(referensi);
    return baris ? sebagaiKabar(baris) : null;
  },

  async tutup(referensi) {
    await db
      .update(gatewayTiruan)
      .set({ status: "dibatalkan" })
      .where(and(eq(gatewayTiruan.referensi, referensi), eq(gatewayTiruan.status, "menunggu")));
  },

  async laporanLunas(awal, akhir) {
    const baris = await db
      .select({ referensi: gatewayTiruan.referensi, nilai: gatewayTiruan.nilai, dibayarPada: gatewayTiruan.dibayarPada })
      .from(gatewayTiruan)
      .where(and(eq(gatewayTiruan.status, "lunas"), gte(gatewayTiruan.dibayarPada, awal), lt(gatewayTiruan.dibayarPada, akhir)));
    return baris.flatMap((b) => (b.dibayarPada ? [{ referensi: b.referensi, nilai: b.nilai, dibayarPada: b.dibayarPada }] : []));
  },

  uraiNotifikasi(badanMentah, header) {
    const diberikan = Buffer.from(header.get(HEADER_TANDA_TIRUAN) ?? "");
    const harapan = Buffer.from(tandaTanganTiruan(badanMentah));
    if (diberikan.length !== harapan.length || !timingSafeEqual(diberikan, harapan)) throw new GalatTandaTangan();
    let isi: unknown;
    try {
      isi = JSON.parse(badanMentah);
    } catch {
      throw new GalatTandaTangan("Isi notifikasi tidak terbaca.");
    }
    const o = (isi ?? {}) as Record<string, unknown>;
    if (typeof o.referensi !== "string" || typeof o.status !== "string") throw new GalatTandaTangan("Isi notifikasi tidak lengkap.");
    return {
      referensi: o.referensi,
      status: sebagaiStatus(o.status),
      nilai: typeof o.nilai === "number" && Number.isInteger(o.nilai) ? o.nilai : null,
      idTransaksiGateway: typeof o.id_transaksi === "string" ? o.id_transaksi : null,
      statusMentah: o.status,
      jenisMentah: typeof o.metode === "string" ? o.metode : null,
    };
  },
};

// ---------------------------------------------------------------------------
// Sisi "gateway": dipakai halaman simulator dan tes, bukan oleh layanan aplikasi
// ---------------------------------------------------------------------------

export type TransaksiTiruan = { referensi: string; nilai: number; metode: string; status: StatusGateway; kedaluwarsaPada: Date };

export async function transaksiTiruan(referensi: string): Promise<TransaksiTiruan | null> {
  const b = await baca(referensi);
  return b ? { referensi: b.referensi, nilai: b.nilai, metode: b.metode, status: sebagaiStatus(b.status), kedaluwarsaPada: b.kedaluwarsaPada } : null;
}

/**
 * Penumpang membayar di gateway. Ditolak bila transaksi sudah tertutup atau lewat waktu.
 * `paksa` meniru gateway yang tetap menerima dana setelah batas waktu (dipakai tes dana terlambat).
 */
export async function bayarDiGatewayTiruan(referensi: string, opsi: { paksa?: boolean } = {}): Promise<StatusGateway | null> {
  const kini = await baca(referensi);
  if (!kini) return null;
  const boleh = kini.status === "menunggu" || (opsi.paksa && kini.status !== "lunas");
  if (boleh) {
    await db.update(gatewayTiruan).set({ status: "lunas", dibayarPada: sql`now()` }).where(eq(gatewayTiruan.referensi, referensi));
    return "lunas";
  }
  return sebagaiStatus(kini.status);
}

export async function gagalkanDiGatewayTiruan(referensi: string): Promise<StatusGateway | null> {
  await db
    .update(gatewayTiruan)
    .set({ status: "gagal" })
    .where(and(eq(gatewayTiruan.referensi, referensi), eq(gatewayTiruan.status, "menunggu")));
  const kini = await baca(referensi);
  return kini ? sebagaiStatus(kini.status) : null;
}

export type NotifikasiTiruan = { badan: string; header: Record<string, string> };

/** Notifikasi bertanda tangan untuk keadaan transaksi saat ini. `ubah` dipakai tes untuk memalsukan isi. */
export async function notifikasiTiruan(referensi: string, ubah: Partial<{ status: string; nilai: number }> = {}): Promise<NotifikasiTiruan | null> {
  const b = await baca(referensi);
  if (!b) return null;
  const badan = JSON.stringify({
    referensi: b.referensi,
    status: ubah.status ?? b.status,
    nilai: ubah.nilai ?? b.nilai,
    metode: b.metode,
    id_transaksi: `TIRUAN-${b.referensi}`,
  });
  return { badan, header: { "content-type": "application/json", [HEADER_TANDA_TIRUAN]: tandaTanganTiruan(badan) } };
}

/** Gateway memanggil webhook aplikasi lewat HTTP, seperti gateway sungguhan. Mengembalikan kode jawaban tiap kiriman. */
export async function kirimNotifikasiTiruan(referensi: string, kali = 1): Promise<number[]> {
  const n = await notifikasiTiruan(referensi);
  if (!n) return [];
  const hasil: number[] = [];
  for (let i = 0; i < kali; i++) {
    try {
      const jawab = await fetch(`${urlAplikasi()}${JALUR_WEBHOOK_TIRUAN}`, { method: "POST", headers: n.header, body: n.badan, signal: AbortSignal.timeout(15_000) });
      hasil.push(jawab.status);
    } catch {
      hasil.push(0);
    }
  }
  return hasil;
}
