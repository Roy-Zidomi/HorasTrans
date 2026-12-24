import { idDari } from "@/lib/daftar";
import { GalatAplikasi, GalatValidasi } from "@/lib/galat";
import { paketLuring, sinkronLuring } from "@/server/layanan/manifes";
import { log } from "@/server/log";
import { ambilAktor } from "@/server/sesi";

/**
 * Pindai tanpa sinyal (O-06). GET mengunduh manifes ringkas untuk disimpan di ponsel kru;
 * POST menerima pindaian yang dibuat saat tidak tersambung. Izin dan penugasan kru diperiksa
 * di layanan.
 *
 * Route handler, bukan server action: halaman /luring dibuka dari simpanan ponsel yang bisa
 * berumur beberapa hari, dan nomor server action berubah tiap kali aplikasi dibangun ulang.
 */

const KEPALA = { "Cache-Control": "private, no-store" };
/** Seratus pindaian kira-kira 30 KB; badan yang jauh lebih besar pasti bukan dari halaman pindai. */
const MAKS_BYTE = 256 * 1024;

const jawab = (status: number, kode: string, pesan: string) => Response.json({ ok: false, kode, pesan }, { status, headers: KEPALA });

function jawabGalat(e: unknown): Response {
  if (e instanceof GalatValidasi) return jawab(400, "VALIDASI", Object.values(e.kolom).flat()[0] ?? e.message);
  if (e instanceof GalatAplikasi) {
    // Belum masuk: 401. Tidak ditugaskan atau tidak ada: 404, tanpa membedakan keduanya.
    if (e.kode === "BELUM_MASUK") return jawab(401, "BELUM_MASUK", "Sesi berakhir. Masuk lagi untuk mengirim pindaian.");
    if (e.kode === "DILARANG" || e.kode === "TIDAK_DITEMUKAN") return jawab(404, "TIDAK_DITEMUKAN", "Perjalanan tidak ditemukan atau tidak ditugaskan kepada akun ini.");
    return jawab(409, e.kode, e.message);
  }
  log.galat("luring.galat", "galat tak terduga saat melayani pindai tanpa sinyal", {}, e);
  return jawab(500, "GALAT", "Terjadi gangguan di server. Pindaian tetap tersimpan di ponsel; coba kirim lagi.");
}

export async function GET(_permintaan: Request, ctx: RouteContext<"/kru/perjalanan/[id]/luring">): Promise<Response> {
  const id = idDari((await ctx.params).id);
  if (!id) return jawab(404, "TIDAK_DITEMUKAN", "Perjalanan tidak ditemukan.");
  try {
    const paket = await paketLuring(await ambilAktor(), id);
    return Response.json({ ok: true, paket }, { headers: KEPALA });
  } catch (e) {
    return jawabGalat(e);
  }
}

/** Permintaan tulis hanya diterima dari halaman aplikasi ini sendiri. */
function asalSama(permintaan: Request): boolean {
  const asal = permintaan.headers.get("origin");
  const tuan = permintaan.headers.get("x-forwarded-host") ?? permintaan.headers.get("host");
  if (!asal || !tuan) return false;
  try {
    return new URL(asal).host === tuan;
  } catch {
    return false;
  }
}

export async function POST(permintaan: Request, ctx: RouteContext<"/kru/perjalanan/[id]/luring">): Promise<Response> {
  const id = idDari((await ctx.params).id);
  if (!id) return jawab(404, "TIDAK_DITEMUKAN", "Perjalanan tidak ditemukan.");
  if (!asalSama(permintaan) || !(permintaan.headers.get("content-type") ?? "").startsWith("application/json")) {
    return jawab(403, "DILARANG", "Permintaan ini tidak berasal dari halaman pindai.");
  }
  let badan: unknown;
  try {
    const teks = await permintaan.text();
    if (teks.length > MAKS_BYTE) return jawab(413, "TERLALU_BESAR", "Terlalu banyak pindaian dalam satu kiriman.");
    badan = JSON.parse(teks);
  } catch {
    return jawab(400, "VALIDASI", "Isi kiriman tidak terbaca.");
  }
  const pindaian = typeof badan === "object" && badan !== null && "pindaian" in badan ? badan.pindaian : undefined;
  try {
    const hasil = await sinkronLuring(await ambilAktor(), { perjalananId: id, pindaian });
    return Response.json({ ok: true, ...hasil }, { headers: KEPALA });
  } catch (e) {
    return jawabGalat(e);
  }
}
