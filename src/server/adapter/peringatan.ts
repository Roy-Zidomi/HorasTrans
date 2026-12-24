/**
 * Penerus peringatan ke orang yang berjaga (Tahap 4). Peringatan selalu tersimpan di tabel
 * `peringatan` dan tampil di /admin/pemantauan; adapter ini hanya meneruskannya ke luar
 * supaya tidak perlu menunggu seseorang membuka panel.
 *
 * - `tiruan` (bawaan): hanya mencatat di log, tidak ada yang keluar dari mesin ini.
 * - `webhook`: POST JSON `{ "text": "..." }` ke URL_WEBHOOK_PERINGATAN. Bentuk ini diterima
 *   incoming webhook Slack dan Mattermost; layanan lain perlu perantara. Belum pernah dicoba
 *   ke layanan sungguhan.
 *
 * Teks peringatan tidak memuat data pribadi: hanya jenis kejadian, kode booking, nama tugas
 * atau penyedia, hitungan, dan alamat panel.
 */
import { log } from "../log";

export type IsiPeringatan = { judul: string; teks: string };
export type HasilTerus = { ok: true } | { ok: false; galat: string };

export interface PenerusPeringatan {
  readonly nama: string;
  kirim(isi: IsiPeringatan): Promise<HasilTerus>;
}

export const peringatanTiruan: PenerusPeringatan = {
  nama: "tiruan",
  async kirim(isi) {
    log.info("peringatan.diteruskan", isi.judul, { penerus: "tiruan", teks: isi.teks });
    return { ok: true };
  },
};

const BATAS_MS = 5000;

export function buatPenerusWebhook(url: string, ambil: typeof fetch = fetch): PenerusPeringatan {
  const alamat = new URL(url);
  if (alamat.protocol !== "https:" && alamat.hostname !== "localhost" && alamat.hostname !== "127.0.0.1") {
    throw new Error("URL_WEBHOOK_PERINGATAN harus memakai https.");
  }
  return {
    nama: "webhook",
    async kirim(isi) {
      try {
        const jawab = await ambil(alamat, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: `${isi.judul}\n${isi.teks}` }),
          signal: AbortSignal.timeout(BATAS_MS),
        });
        return jawab.ok ? { ok: true } : { ok: false, galat: `Saluran peringatan menjawab ${jawab.status}.` };
      } catch (e) {
        return { ok: false, galat: e instanceof Error ? e.message : String(e) };
      }
    },
  };
}
