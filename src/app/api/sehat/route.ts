import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db/klien";

/** Pemeriksaan kesehatan untuk pemantauan dan penyiapan tes: aplikasi hidup dan basis data terjangkau. */
export async function GET() {
  await connection();
  try {
    await db.execute(sql`select 1`);
    return Response.json({ status: "sehat" });
  } catch {
    return Response.json({ status: "basis data tidak terjangkau" }, { status: 503 });
  }
}
