import { NextResponse, type NextRequest } from "next/server";

const COOKIE_SESI = ["authjs.session-token", "__Secure-authjs.session-token"];

/**
 * Pemeriksaan awal yang murah: tanpa cookie sesi, area staf langsung dialihkan ke login
 * sebelum halaman dirender. Ini bukan pemeriksaan hak akses. Hak akses diperiksa di
 * server pada setiap halaman dan setiap aksi (src/server/sesi.ts, src/server/izin.ts).
 */
export function proxy(permintaan: NextRequest) {
  const { pathname, search } = permintaan.nextUrl;
  if (pathname.startsWith("/staf/masuk") || pathname === "/staf/tanpa-akses") return NextResponse.next();
  const adaSesi = COOKIE_SESI.some((nama) => permintaan.cookies.has(nama));
  if (adaSesi) return NextResponse.next();

  const tujuan = new URL("/staf/masuk", permintaan.url);
  tujuan.searchParams.set("kembali", pathname + search);
  return NextResponse.redirect(tujuan);
}

export const config = {
  matcher: ["/admin/:path*", "/staf/:path*", "/loket/:path*", "/kru/:path*", "/keuangan/:path*"],
};
