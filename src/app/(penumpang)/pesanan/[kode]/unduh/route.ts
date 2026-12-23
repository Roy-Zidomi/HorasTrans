import { GalatAplikasi } from "@/lib/galat";
import { ambilPesanan } from "@/server/layanan/pesanan";
import { ambilPemesan } from "@/server/pemesan";
import { pdfTiket } from "@/server/tiket/pdf";

/** P-08: unduh e-tiket sebagai PDF. Hanya untuk pemilik pesanan, dan hanya selama tiketnya terbit. */
export async function GET(_permintaan: Request, ctx: RouteContext<"/pesanan/[kode]/unduh">): Promise<Response> {
  const { kode } = await ctx.params;
  let rincian;
  try {
    rincian = await ambilPesanan(await ambilPemesan(), kode);
  } catch (e) {
    if (e instanceof GalatAplikasi) return new Response("Pesanan tidak ditemukan. Buka lewat halaman cek pesanan.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    throw e;
  }
  if (rincian.status !== "terbit") {
    return new Response("Tiket belum terbit atau sudah tidak berlaku.", { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const pdf = await pdfTiket(rincian);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="e-tiket-${rincian.kode}.pdf"`,
      "Content-Length": String(pdf.byteLength),
      // Tiket berisi nama penumpang: tidak boleh tersimpan di cache bersama.
      "Cache-Control": "private, no-store",
    },
  });
}
