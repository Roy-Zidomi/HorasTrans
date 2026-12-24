import { idDari } from "@/lib/daftar";
import { GalatAplikasi } from "@/lib/galat";
import { csvManifes } from "@/server/layanan/manifes";
import { ambilAktor } from "@/server/sesi";

const TEKS = { "Content-Type": "text/plain; charset=utf-8" };

/** O-04: manifes sebagai CSV. Izin dan penugasan kru diperiksa di layanan. */
export async function GET(_permintaan: Request, ctx: RouteContext<"/kru/perjalanan/[id]/unduh">): Promise<Response> {
  const id = idDari((await ctx.params).id);
  if (!id) return new Response("Perjalanan tidak ditemukan.", { status: 404, headers: TEKS });
  let berkas;
  try {
    berkas = await csvManifes(await ambilAktor(), id);
  } catch (e) {
    if (e instanceof GalatAplikasi) {
      // Belum masuk: 401. Tidak ditugaskan atau tidak ada: 404, tanpa membedakan keduanya.
      return e.kode === "BELUM_MASUK" ? new Response("Masuk dulu untuk mengunduh manifes.", { status: 401, headers: TEKS }) : new Response("Perjalanan tidak ditemukan.", { status: 404, headers: TEKS });
    }
    throw e;
  }
  return new Response(berkas.isi, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${berkas.nama}"`,
      // Manifes berisi nama penumpang: tidak boleh tersimpan di cache bersama.
      "Cache-Control": "private, no-store",
    },
  });
}
