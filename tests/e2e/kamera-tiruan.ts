/**
 * Kamera tiruan untuk tes pindai: berkas video Y4M berisi satu kode QR, yang diputar Chromium
 * sebagai kamera (`--use-file-for-fake-video-capture`). Dengan begitu yang diuji adalah jalur
 * sungguhan: getUserMedia, pembacaan bingkai, dan pengenalan QR di peramban.
 */
import { writeFileSync } from "node:fs";
import QRCode from "qrcode";

const LEBAR = 640;
const TINGGI = 480;
const JUMLAH_BINGKAI = 6;

/** Menulis video Y4M (YUV 4:2:0) berisi QR `teks` hitam di atas latar putih. */
export function tulisVideoQr(teks: string, jalur: string): void {
  const qr = QRCode.create(teks, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const sel = Math.floor(Math.min(LEBAR, TINGGI) / (n + 8));
  const kiri = Math.floor((LEBAR - n * sel) / 2);
  const atas = Math.floor((TINGGI - n * sel) / 2);

  const terang = Buffer.alloc(LEBAR * TINGGI, 235);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!qr.modules.get(y, x)) continue;
      for (let dy = 0; dy < sel; dy++) terang.fill(16, (atas + y * sel + dy) * LEBAR + kiri + x * sel, (atas + y * sel + dy) * LEBAR + kiri + (x + 1) * sel);
    }
  }
  const warna = Buffer.alloc((LEBAR * TINGGI) / 2, 128);
  const bingkai = Buffer.concat([Buffer.from("FRAME\n"), terang, warna]);
  writeFileSync(jalur, Buffer.concat([Buffer.from(`YUV4MPEG2 W${LEBAR} H${TINGGI} F10:1 Ip A1:1 C420jpeg\n`), ...Array.from({ length: JUMLAH_BINGKAI }, () => bingkai)]));
}
