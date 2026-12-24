import { after } from "next/server";
import { terimaNotifikasi } from "@/server/layanan/pembayaran";
import { prosesAntrean } from "@/server/layanan/pengiriman";
import { log } from "@/server/log";
import { laporkan } from "@/server/pemantauan";

/** Notifikasi gateway hanya beberapa ratus byte; badan yang lebih besar dari ini pasti bukan notifikasi. */
const MAKS_BYTE = 64 * 1024;

/** Membaca badan permintaan dengan batas ukuran. Null bila melewati batas. */
async function bacaBadan(permintaan: Request): Promise<string | null> {
  const terang = Number(permintaan.headers.get("content-length") ?? "0");
  if (Number.isFinite(terang) && terang > MAKS_BYTE) return null;
  if (!permintaan.body) return "";
  const pembaca = permintaan.body.getReader();
  const potongan: Uint8Array[] = [];
  let jumlah = 0;
  for (;;) {
    const { done, value } = await pembaca.read();
    if (done) break;
    jumlah += value.byteLength;
    if (jumlah > MAKS_BYTE) {
      await pembaca.cancel();
      return null;
    }
    potongan.push(value);
  }
  return Buffer.concat(potongan).toString("utf8");
}

/**
 * Webhook gateway pembayaran (P-06, Aturan 3 dan 4). Tanda tangan diperiksa adapter gateway
 * terhadap badan mentah sebelum isinya dipercaya; tanpa sesi, tanpa cookie.
 *
 * Jawaban: 200 diterima (termasuk notifikasi kembar), 401 tanda tangan salah, 404 gateway tidak
 * dikenal atau belum dikonfigurasi, 413 badan terlalu besar, 503 gagal diproses (gateway diminta mengirim ulang).
 */
export async function POST(permintaan: Request, ctx: RouteContext<"/api/webhook/pembayaran/[penyedia]">): Promise<Response> {
  const { penyedia } = await ctx.params;
  const badan = await bacaBadan(permintaan);
  if (badan === null) return Response.json({ hasil: "terlalu_besar" }, { status: 413 });

  let jawab;
  try {
    jawab = await terimaNotifikasi(penyedia, badan, permintaan.headers);
  } catch (e) {
    const nama = penyedia.slice(0, 30);
    log.galat("webhook.galat", "galat tak terduga saat menerima notifikasi pembayaran", { penyedia: nama }, e);
    await laporkan({ jenis: "webhook_gagal", kunci: nama, ringkasan: `Notifikasi pembayaran dari ${nama} tidak bisa diterima karena galat server. Gateway diminta mengirim ulang.`, data: { penyedia: nama } });
    return Response.json({ hasil: "galat" }, { status: 503 });
  }
  // E-tiket dikirim setelah gateway menerima jawaban; worker mengulang bila proses ini terputus.
  const terbit = jawab.pesananTerbit;
  if (terbit) after(() => prosesAntrean({ pesananId: terbit }).catch((e: unknown) => log.galat("pengiriman.gagal_diproses", "gagal mengirim e-tiket setelah webhook", { pesananId: terbit }, e)));
  return Response.json({ hasil: jawab.hasil }, { status: jawab.kode, headers: { "Cache-Control": "no-store" } });
}
