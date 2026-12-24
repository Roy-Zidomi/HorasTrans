import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { NAMA_PO } from "@/lib/merek";
import "./globals.css";

/**
 * IBM Plex disimpan di repo (src/app/huruf, lisensi SIL OFL 1.1), bukan diambil dari Google Fonts
 * saat build. Build dan image Docker jadi bisa dibuat tanpa akses ke server luar, dan peramban
 * pengunjung tidak menghubungi pihak ketiga.
 */
const plexSans = localFont({
  src: [
    { path: "./huruf/ibm-plex-sans-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./huruf/ibm-plex-sans-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./huruf/ibm-plex-sans-latin-600-normal.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-plex-sans",
  display: "swap",
});

const plexMono = localFont({
  src: [
    { path: "./huruf/ibm-plex-mono-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./huruf/ibm-plex-mono-latin-500-normal.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: NAMA_PO, template: `%s · ${NAMA_PO}` },
  description: `Pemesanan tiket bus ${NAMA_PO}.`,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#fafaf9",
};

export default function TataLetakAkar({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={`${plexSans.variable} ${plexMono.variable}`}>
      <body className="min-h-dvh">
        <a
          href="#isi"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-kontrol focus:bg-tinta focus:px-4 focus:py-2 focus:text-white"
        >
          Lompat ke isi
        </a>
        {children}
      </body>
    </html>
  );
}
