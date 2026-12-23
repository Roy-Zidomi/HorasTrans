/**
 * Gambar QR tiket. Isinya hanya token acak tiket (Aturan 10): tanpa nama, kontak, atau
 * kode booking. Kru memindainya di Tahap 3.
 */
import QRCode from "qrcode";

export type GambarQr = { ukuran: number; jalur: string };

/**
 * QR sebagai satu jalur SVG pada petak `ukuran` x `ukuran`, supaya tajam di semua layar
 * dan bisa digambar di server tanpa berkas gambar.
 */
export function qrSvg(teks: string): GambarQr {
  const qr = QRCode.create(teks, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  let jalur = "";
  for (let y = 0; y < n; y++) {
    let x = 0;
    while (x < n) {
      if (!qr.modules.get(y, x)) {
        x++;
        continue;
      }
      // Sel gelap yang berderet digabung menjadi satu persegi panjang.
      let lebar = 1;
      while (x + lebar < n && qr.modules.get(y, x + lebar)) lebar++;
      jalur += `M${x} ${y}h${lebar}v1h-${lebar}z`;
      x += lebar;
    }
  }
  return { ukuran: n, jalur };
}

export function qrPng(teks: string, skala = 8): Promise<Buffer> {
  return QRCode.toBuffer(teks, { type: "png", errorCorrectionLevel: "M", margin: 2, scale: skala });
}
