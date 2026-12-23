/**
 * Hal-hal kecil tentang pesanan yang dipakai server dan peramban: bentuk kode booking,
 * label status, dan penyamaran kontak.
 */

/** Tanpa I, L, O, 0, 1 supaya tidak tertukar saat dibacakan atau diketik. */
export const ABJAD_KODE = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const PANJANG_KODE = 7;
const POLA_KODE = /^[A-HJ-KM-NP-Z2-9]{6,10}$/;

/** "k7m 3q9x" menjadi "K7M3Q9X"; null bila bentuknya bukan kode booking. */
export function normalKode(masukan: string | null | undefined): string | null {
  const bersih = (masukan ?? "").toUpperCase().replace(/[\s-]/g, "");
  return POLA_KODE.test(bersih) ? bersih : null;
}

export const STATUS_PESANAN = ["menunggu_bayar", "terbit", "kedaluwarsa", "dibatalkan", "refund"] as const;
export type StatusPesananTeks = (typeof STATUS_PESANAN)[number];

/** Nama status seperti di diagram PRD "Alur pemesanan". */
export const LABEL_STATUS_PESANAN: Record<StatusPesananTeks, string> = {
  menunggu_bayar: "Menunggu bayar",
  terbit: "Tiket terbit",
  kedaluwarsa: "Kedaluwarsa",
  dibatalkan: "Dibatalkan",
  refund: "Refund",
};

export const METODE_BAYAR = ["qris", "va", "ewallet"] as const;
export type MetodeBayar = (typeof METODE_BAYAR)[number];

export const LABEL_METODE: Record<MetodeBayar | "tunai", string> = {
  qris: "QRIS",
  va: "Virtual account",
  ewallet: "E-wallet",
  tunai: "Tunai di loket",
};

/** "budi.santoso@contoh.com" menjadi "bu•••@contoh.com": cukup untuk dikenali pemiliknya. */
export function samarkanEmail(email: string): string {
  const [nama = "", domain = ""] = email.split("@");
  return `${nama.slice(0, Math.min(2, Math.max(1, nama.length - 1)))}•••@${domain}`;
}

/** "+6281234567890" menjadi "+62 812 •••• 7890". */
export function samarkanTelepon(telepon: string): string {
  if (telepon.length < 8) return "••••";
  return `${telepon.slice(0, 3)} ${telepon.slice(3, 6)} •••• ${telepon.slice(-4)}`;
}

/** "+6281234567890" menjadi "0812 3456 7890" untuk ditampilkan ulang ke pemiliknya. */
export function tulisTelepon(telepon: string): string {
  const lokal = telepon.startsWith("+62") ? `0${telepon.slice(3)}` : telepon;
  return lokal.replace(/^(\d{4})(\d{4})(\d+)$/, "$1 $2 $3");
}

/**
 * Nomor telepon Indonesia ke bentuk E.164 ("0812 3456 7890" menjadi "+6281234567890"), atau null
 * bila bukan nomor ponsel Indonesia. Dipakai peramban untuk menampilkan ulang nomor sebelum bayar;
 * server memvalidasi sendiri dengan aturan yang sama (src/server/validasi.ts).
 */
export function normalTelepon(masukan: string): string | null {
  const bersih = masukan.trim().replace(/[\s().-]/g, "");
  const e164 = bersih.startsWith("0") ? `+62${bersih.slice(1)}` : bersih.startsWith("62") ? `+${bersih}` : bersih;
  return /^\+628\d{7,12}$/.test(e164) ? e164 : null;
}
