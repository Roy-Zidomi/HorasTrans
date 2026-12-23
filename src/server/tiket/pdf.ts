/**
 * E-tiket sebagai PDF satu halaman A4: dilampirkan di email dan WhatsApp, dan bisa diunduh
 * dari halaman pesanan (P-07, P-08). Memuat kode booking, QR, kursi, jam, dan titik naik.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggalPanjang, tanggalWib } from "@/lib/waktu";
import type { RincianPesanan } from "../layanan/rincian";
import { qrPng } from "./qr";

const LEBAR = 595.28;
const TINGGI = 841.89;
const TEPI = 48;
const TINTA = rgb(0.11, 0.11, 0.1);
const REDUP = rgb(0.42, 0.41, 0.39);
const GARIS = rgb(0.84, 0.83, 0.8);
const AKSEN = rgb(0.09, 0.38, 0.29);

/**
 * Huruf bawaan PDF hanya mengenal WinAnsi. Huruf di luar itu (misalnya nama beraksara lain)
 * diganti padanan tanpa tanda baca atau tanda tanya, supaya pembuatan tiket tidak pernah gagal.
 */
export function teksPdf(teks: string): string {
  let hasil = "";
  for (const huruf of teks.normalize("NFC")) {
    const kode = huruf.codePointAt(0) ?? 0;
    if ((kode >= 0x20 && kode <= 0x7e) || (kode >= 0xa0 && kode <= 0xff) || "–—‘’“”•…".includes(huruf)) {
      hasil += huruf;
      continue;
    }
    const polos = huruf.normalize("NFD").replace(/\p{M}/gu, "");
    hasil += polos.length === 1 && polos.charCodeAt(0) >= 0x20 && polos.charCodeAt(0) <= 0x7e ? polos : "?";
  }
  return hasil;
}

function bungkus(teks: string, huruf: PDFFont, ukuran: number, lebarMaks: number): string[] {
  const baris: string[] = [];
  let kini = "";
  for (const kata of teks.split(/\s+/)) {
    const coba = kini ? `${kini} ${kata}` : kata;
    if (kini && huruf.widthOfTextAtSize(coba, ukuran) > lebarMaks) {
      baris.push(kini);
      kini = kata;
    } else {
      kini = coba;
    }
  }
  if (kini) baris.push(kini);
  return baris;
}

type Pena = { halaman: PDFPage; biasa: PDFFont; tebal: PDFFont; mono: PDFFont };

function tulis(p: Pena, teks: string, x: number, y: number, opsi: { ukuran?: number; huruf?: PDFFont; warna?: ReturnType<typeof rgb> } = {}): void {
  p.halaman.drawText(teksPdf(teks), { x, y, size: opsi.ukuran ?? 10, font: opsi.huruf ?? p.biasa, color: opsi.warna ?? TINTA });
}

/** Label kecil di atas, nilai di bawahnya; nilai panjang dibungkus. Mengembalikan y sesudah blok. */
function butir(p: Pena, label: string, nilai: string[], x: number, y: number, lebar: number): number {
  tulis(p, label, x, y, { ukuran: 8, warna: REDUP });
  let bawah = y - 14;
  nilai.forEach((n, i) => {
    for (const baris of bungkus(teksPdf(n), i === 0 ? p.tebal : p.biasa, i === 0 ? 11 : 9, lebar)) {
      tulis(p, baris, x, bawah, i === 0 ? { ukuran: 11, huruf: p.tebal } : { ukuran: 9, warna: REDUP });
      bawah -= i === 0 ? 14 : 12;
    }
  });
  return bawah - 6;
}

export async function pdfTiket(r: RincianPesanan): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`E-tiket ${r.kode}`);
  pdf.setProducer("Horas Trans");
  pdf.setCreator("Horas Trans");
  const p: Pena = {
    halaman: pdf.addPage([LEBAR, TINGGI]),
    biasa: await pdf.embedFont(StandardFonts.Helvetica),
    tebal: await pdf.embedFont(StandardFonts.HelveticaBold),
    mono: await pdf.embedFont(StandardFonts.CourierBold),
  };
  const lebarIsi = LEBAR - TEPI * 2;
  let y = TINGGI - TEPI;

  tulis(p, "Horas Trans", TEPI, y - 12, { ukuran: 14, huruf: p.tebal });
  const judul = "E-tiket";
  tulis(p, judul, LEBAR - TEPI - p.biasa.widthOfTextAtSize(judul, 11), y - 11, { ukuran: 11, warna: REDUP });
  y -= 30;
  p.halaman.drawLine({ start: { x: TEPI, y }, end: { x: LEBAR - TEPI, y }, thickness: 0.75, color: GARIS });
  y -= 26;

  tulis(p, "Kode booking", TEPI, y, { ukuran: 8, warna: REDUP });
  tulis(p, r.kode, TEPI, y - 28, { ukuran: 26, huruf: p.mono });
  const rute = `${r.kotaNaik.nama} – ${r.kotaTurun.nama}`;
  tulis(p, rute, LEBAR - TEPI - p.tebal.widthOfTextAtSize(teksPdf(rute), 15), y - 12, { ukuran: 15, huruf: p.tebal });
  const kelas = `${r.kelas} · ${r.nomorPolisi}`;
  tulis(p, kelas, LEBAR - TEPI - p.biasa.widthOfTextAtSize(teksPdf(kelas), 9), y - 27, { ukuran: 9, warna: REDUP });
  y -= 58;

  const kolom = (lebarIsi - 24) / 2;
  const kanan = TEPI + kolom + 24;
  const tibaLain = r.lewatHari > 0 ? ` (+${r.lewatHari} hari)` : "";
  const kiri1 = butir(p, "Berangkat", [`${formatJam(r.berangkatPada)} WIB`, formatTanggalPanjang(tanggalWib(r.berangkatPada))], TEPI, y, kolom);
  const kanan1 = butir(p, "Tiba (perkiraan)", [`${formatJam(r.tibaPada)} WIB${tibaLain}`, formatTanggalPanjang(tanggalWib(r.tibaPada))], kanan, y, kolom);
  y = Math.min(kiri1, kanan1) - 4;
  const kiri2 = butir(p, `Titik naik di ${r.kotaNaik.nama}`, [r.titikNaik.nama, r.titikNaik.alamat], TEPI, y, kolom);
  const kanan2 = butir(p, `Titik turun di ${r.kotaTurun.nama}`, [r.titikTurun.nama, r.titikTurun.alamat], kanan, y, kolom);
  y = Math.min(kiri2, kanan2) - 6;
  p.halaman.drawLine({ start: { x: TEPI, y }, end: { x: LEBAR - TEPI, y }, thickness: 0.75, color: GARIS });
  y -= 20;

  // Satu kotak per penumpang, dua kotak per baris.
  const tinggiKotak = 132;
  const lebarKotak = (lebarIsi - 16) / 2;
  const terjual = r.tiket.filter((t) => t.tokenQr);
  for (const [i, t] of terjual.entries()) {
    const x = TEPI + (i % 2) * (lebarKotak + 16);
    const atas = y - Math.floor(i / 2) * (tinggiKotak + 16);
    p.halaman.drawRectangle({ x, y: atas - tinggiKotak, width: lebarKotak, height: tinggiKotak, borderColor: GARIS, borderWidth: 0.75 });
    const gambar = await pdf.embedPng(await qrPng(t.tokenQr!));
    p.halaman.drawImage(gambar, { x: x + 10, y: atas - tinggiKotak + 10, width: 112, height: 112 });
    const xTeks = x + 134;
    tulis(p, "Kursi", xTeks, atas - 22, { ukuran: 8, warna: REDUP });
    tulis(p, t.nomorKursi, xTeks, atas - 48, { ukuran: 24, huruf: p.mono, warna: AKSEN });
    tulis(p, "Penumpang", xTeks, atas - 68, { ukuran: 8, warna: REDUP });
    bungkus(teksPdf(t.namaPenumpang), p.tebal, 10, lebarKotak - 144)
      .slice(0, 3)
      .forEach((baris, n) => tulis(p, baris, xTeks, atas - 82 - n * 12, { ukuran: 10, huruf: p.tebal }));
  }
  y -= Math.ceil(terjual.length / 2) * (tinggiKotak + 16) + 4;

  p.halaman.drawLine({ start: { x: TEPI, y }, end: { x: LEBAR - TEPI, y }, thickness: 0.75, color: GARIS });
  y -= 18;
  tulis(p, `Pemesan: ${r.namaPemesan}`, TEPI, y, { ukuran: 9 });
  const total = `Total dibayar ${formatRupiah(r.total)}`;
  tulis(p, total, LEBAR - TEPI - p.tebal.widthOfTextAtSize(total, 9), y, { ukuran: 9, huruf: p.tebal });
  y -= 22;
  tulis(p, "Tunjukkan QR tiap penumpang kepada kru saat naik bus. Satu QR berlaku untuk satu kursi.", TEPI, y, { ukuran: 9, warna: REDUP });

  return pdf.save();
}
