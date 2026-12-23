/**
 * Pemilih adapter. Layanan aplikasi mengambil adapter dari sini dan tidak pernah
 * mengimpor adapter tertentu secara langsung.
 *
 * ADAPTER_PEMBAYARAN = tiruan | midtrans. Di luar produksi bawaannya `tiruan`; di produksi
 * harus diisi dengan sengaja, supaya gateway tiruan tidak terpakai tanpa disadari.
 * ADAPTER_EMAIL, ADAPTER_WHATSAPP, ADAPTER_SMS = tiruan (belum ada adapter lain).
 */
import type { GerbangPembayaran } from "./pembayaran";
import type { PengirimEmail, PengirimSms, PengirimWhatsApp } from "./pesan";
import { gerbangTiruan } from "./tiruan-pembayaran";
import { emailTiruan, smsTiruan, whatsappTiruan } from "./tiruan-pesan";

export type Adapter = {
  pembayaran: GerbangPembayaran;
  email: PengirimEmail;
  whatsapp: PengirimWhatsApp;
  sms: PengirimSms;
};

/** Pengganti yang dipasang tes; kosong di luar tes. */
let pengganti: Partial<Adapter> = {};

/** Hanya untuk tes: mengganti satu atau beberapa adapter. Mengembalikan fungsi pemulih. */
export function pasangAdapter(baru: Partial<Adapter>): () => void {
  const lama = pengganti;
  pengganti = { ...pengganti, ...baru };
  return () => {
    pengganti = lama;
  };
}

function namaPembayaran(): string {
  const nilai = process.env.ADAPTER_PEMBAYARAN?.trim().toLowerCase();
  if (nilai) return nilai;
  if (process.env.NODE_ENV === "production") {
    throw new Error("ADAPTER_PEMBAYARAN belum diisi. Di produksi isi dengan sengaja: midtrans, atau tiruan untuk uji coba tertutup.");
  }
  return "tiruan";
}

const gerbangTersimpan = new Map<string, GerbangPembayaran>();

/** Gateway menurut namanya. Null bila nama tidak dikenal atau belum dikonfigurasi. */
export function gerbangBernama(nama: string): GerbangPembayaran | null {
  if (pengganti.pembayaran && pengganti.pembayaran.nama === nama) return pengganti.pembayaran;
  if (nama === "tiruan") return gerbangTiruan;
  return gerbangTersimpan.get(nama) ?? null;
}

/** Gateway yang dipakai untuk pembayaran baru. */
export function gerbangPembayaran(): GerbangPembayaran {
  if (pengganti.pembayaran) return pengganti.pembayaran;
  const nama = namaPembayaran();
  const gerbang = gerbangBernama(nama);
  if (!gerbang) throw new Error(`ADAPTER_PEMBAYARAN="${nama}" tidak dikenal atau belum dikonfigurasi.`);
  return gerbang;
}

/** Benar bila gateway tiruan aktif: simulator pembayaran hanya dibuka pada keadaan ini. */
export function pembayaranTiruanAktif(): boolean {
  try {
    return gerbangPembayaran().nama === "tiruan";
  } catch {
    return false;
  }
}

function pastikanTiruan(variabel: string): void {
  const nilai = process.env[variabel]?.trim().toLowerCase();
  if (nilai && nilai !== "tiruan") throw new Error(`${variabel}="${nilai}" belum didukung. Adapter yang ada: tiruan.`);
}

export function pengirimEmail(): PengirimEmail {
  if (pengganti.email) return pengganti.email;
  pastikanTiruan("ADAPTER_EMAIL");
  return emailTiruan;
}

export function pengirimWhatsApp(): PengirimWhatsApp {
  if (pengganti.whatsapp) return pengganti.whatsapp;
  pastikanTiruan("ADAPTER_WHATSAPP");
  return whatsappTiruan;
}

export function pengirimSms(): PengirimSms {
  if (pengganti.sms) return pengganti.sms;
  pastikanTiruan("ADAPTER_SMS");
  return smsTiruan;
}

/** Benar bila pesan hanya dicatat, tidak sungguh dikirim: kotak keluar tiruan hanya dibuka pada keadaan ini. */
export function pesanTiruanAktif(): boolean {
  return pengirimEmail().nama === "tiruan" || pengirimWhatsApp().nama === "tiruan" || pengirimSms().nama === "tiruan";
}
