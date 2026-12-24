/**
 * Alamat pengunjung dari kepala `X-Forwarded-For`.
 *
 * Kepala itu bisa diisi siapa saja, jadi nilai paling kiri tidak boleh dipercaya: penyerang
 * cukup mengganti-ganti isinya untuk lolos dari batas percobaan per alamat. Yang bisa dipercaya
 * hanya bagian yang ditambahkan proxy milik sendiri, yaitu dari kanan. Dengan N proxy tepercaya
 * di depan aplikasi (JUMLAH_PROXY_TEPERCAYA, bawaan 1 = Caddy saja), alamat pengunjung adalah
 * butir ke-N dari kanan. Bila di depan Caddy ada CDN, nilainya 2.
 *
 * Nilai 0 berarti tidak ada proxy: kepala diabaikan seluruhnya dan alamat dianggap tidak diketahui.
 */
import { isIP } from "node:net";

export function jumlahProxyTepercaya(nilai: string | undefined = process.env.JUMLAH_PROXY_TEPERCAYA): number {
  if (nilai === undefined || nilai.trim() === "") return 1;
  const n = Number(nilai);
  return Number.isInteger(n) && n >= 0 && n <= 10 ? n : 1;
}

export function ipDariTerusan(terusan: string | null | undefined, jumlahProxy: number = jumlahProxyTepercaya()): string | null {
  if (!terusan || jumlahProxy < 1 || terusan.length > 2000) return null;
  const butir = terusan.split(",").map((b) => b.trim());
  // Lebih sedikit butir daripada proxy yang diharapkan: permintaan tidak lewat jalur resmi; jangan menebak.
  const calon = butir[butir.length - jumlahProxy];
  if (!calon) return null;
  // IPv6 kadang ditulis "[::1]:1234", IPv4 "203.0.113.7:1234".
  const tanpaPort = calon.startsWith("[") ? calon.slice(1, calon.indexOf("]")) : calon.split(":").length === 2 ? calon.split(":")[0]! : calon;
  return isIP(tanpaPort) ? tanpaPort.toLowerCase() : null;
}
