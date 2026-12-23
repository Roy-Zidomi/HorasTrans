/**
 * Isi pesan e-tiket untuk email, WhatsApp, dan SMS (P-07). Fungsi murni: menerima rincian
 * pesanan dan tautan tiket, mengembalikan teks.
 */
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggalPanjang, tanggalWib } from "@/lib/waktu";
import type { RincianPesanan } from "../layanan/rincian";

function amanHtml(teks: string): string {
  return teks.replace(/[&<>"']/g, (h) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[h] ?? h);
}

function barisPenumpang(r: RincianPesanan): string[] {
  return r.tiket.filter((t) => t.status === "terjual").map((t) => `Kursi ${t.nomorKursi}: ${t.namaPenumpang}`);
}

function berangkat(r: RincianPesanan): string {
  return `${formatTanggalPanjang(tanggalWib(r.berangkatPada))}, ${formatJam(r.berangkatPada)} WIB`;
}

export function emailTiket(r: RincianPesanan, tautan: string): { subjek: string; teks: string; html: string } {
  const penumpang = barisPenumpang(r);
  const teks = [
    `E-tiket Horas Trans ${r.kotaNaik.nama} – ${r.kotaTurun.nama}`,
    "",
    `Kode booking: ${r.kode}`,
    `Berangkat: ${berangkat(r)}`,
    `Titik naik: ${r.titikNaik.nama}, ${r.titikNaik.alamat}`,
    `Titik turun: ${r.titikTurun.nama}, ${r.titikTurun.alamat}`,
    ...penumpang,
    `Total dibayar: ${formatRupiah(r.total)}`,
    "",
    `Buka tiket dan QR: ${tautan}`,
    "E-tiket juga terlampir sebagai PDF. Tunjukkan QR tiap penumpang kepada kru saat naik bus.",
  ].join("\n");

  const baris = (label: string, nilai: string) =>
    `<tr><td style="padding:6px 16px 6px 0;color:#6b6963;vertical-align:top;white-space:nowrap">${label}</td><td style="padding:6px 0;color:#1c1b19">${nilai}</td></tr>`;
  const html = `<!doctype html>
<html lang="id"><body style="margin:0;padding:24px;background:#f6f5f2;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1c1b19">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #dedcd6;border-radius:12px;padding:24px">
<p style="margin:0 0 4px;font-size:13px;color:#6b6963">Horas Trans · E-tiket</p>
<h1 style="margin:0 0 16px;font-size:20px;font-weight:600">${amanHtml(r.kotaNaik.nama)} – ${amanHtml(r.kotaTurun.nama)}</h1>
<p style="margin:0;font-size:13px;color:#6b6963">Kode booking</p>
<p style="margin:0 0 16px;font-family:'Courier New',monospace;font-size:26px;font-weight:700;letter-spacing:2px">${r.kode}</p>
<table role="presentation" style="border-collapse:collapse;width:100%;font-size:14px">
${baris("Berangkat", amanHtml(berangkat(r)))}
${baris("Titik naik", `${amanHtml(r.titikNaik.nama)}<br><span style="color:#6b6963">${amanHtml(r.titikNaik.alamat)}</span>`)}
${baris("Titik turun", `${amanHtml(r.titikTurun.nama)}<br><span style="color:#6b6963">${amanHtml(r.titikTurun.alamat)}</span>`)}
${baris("Penumpang", penumpang.map(amanHtml).join("<br>"))}
${baris("Total dibayar", formatRupiah(r.total))}
</table>
<p style="margin:20px 0 0"><a href="${amanHtml(tautan)}" style="display:inline-block;background:#1c1b19;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px">Buka tiket dan QR</a></p>
<p style="margin:16px 0 0;font-size:13px;color:#6b6963">E-tiket juga terlampir sebagai PDF. Tunjukkan QR tiap penumpang kepada kru saat naik bus.</p>
</div>
</body></html>`;

  return { subjek: `E-tiket Horas Trans ${r.kode}: ${r.kotaNaik.nama} – ${r.kotaTurun.nama}, ${formatJam(r.berangkatPada)} WIB`, teks, html };
}

export function whatsappTiket(r: RincianPesanan, tautan: string): string {
  return [
    `*E-tiket Horas Trans*`,
    `${r.kotaNaik.nama} – ${r.kotaTurun.nama}`,
    "",
    `Kode booking: *${r.kode}*`,
    `Berangkat: ${berangkat(r)}`,
    `Titik naik: ${r.titikNaik.nama}`,
    ...barisPenumpang(r),
    "",
    `Tiket dan QR: ${tautan}`,
  ].join("\n");
}

/** Cadangan saat WhatsApp gagal: singkat, berisi tautan tiket (Aturan 8). */
export function smsTiket(r: RincianPesanan, tautan: string): string {
  return `Horas Trans ${r.kode}: ${r.kotaNaik.nama}-${r.kotaTurun.nama} ${formatJam(r.berangkatPada)} WIB. Tiket: ${tautan}`;
}
