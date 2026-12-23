import { NextResponse } from "next/server";
import { bukaDenganTautan } from "@/server/layanan/pesanan";
import { beriAkses } from "@/server/pemesan";
import { urlAplikasi } from "@/server/konfig";

/**
 * Tautan tiket dari email, WhatsApp, dan SMS (Aturan 8). Tautan yang sah memberi peramban ini
 * akses ke pesanannya, lalu mengalihkan ke halaman pesanan. Tautan rusak atau palsu diarahkan
 * ke halaman cek pesanan tanpa membocorkan apakah kodenya ada.
 */
export async function GET(_permintaan: Request, ctx: RouteContext<"/t/[token]">): Promise<Response> {
  const { token } = await ctx.params;
  const bukti = await bukaDenganTautan(token);
  if (!bukti) return NextResponse.redirect(new URL("/cek-pesanan?tautan=tidak-berlaku", urlAplikasi()), 303);
  await beriAkses(bukti);
  return NextResponse.redirect(new URL(`/pesanan/${bukti.kode}`, urlAplikasi()), 303);
}
