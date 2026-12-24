import { connection } from "next/server";
import { kesehatanWorker } from "@/server/pemantauan";

/**
 * Pemeriksaan worker untuk pemantau luar (Tahap 4). Worker yang mati tidak bisa melaporkan
 * dirinya sendiri, jadi alamat ini perlu diperiksa dari luar tiap beberapa menit.
 *
 * 200: semua tugas berdetak dalam tenggangnya. 503: worker belum pernah jalan, mati, atau ada
 * tugas yang terlambat. Jawaban hanya memuat nama tugas dan jam, tanpa data penumpang.
 */
export async function GET(): Promise<Response> {
  await connection();
  const kepala = { "Cache-Control": "no-store" };
  try {
    const k = await kesehatanWorker();
    return Response.json(
      {
        status: k.sehat ? "sehat" : "terganggu",
        diperiksaPada: k.diperiksaPada.toISOString(),
        tugas: k.tugas.map((t) => ({ tugas: t.tugas, terakhirSelesaiPada: t.terakhirSelesaiPada?.toISOString() ?? null, terlambat: t.terlambat })),
      },
      { status: k.sehat ? 200 : 503, headers: kepala },
    );
  } catch {
    return Response.json({ status: "terganggu", sebab: "basis data tidak terjangkau" }, { status: 503, headers: kepala });
  }
}
