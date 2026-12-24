/**
 * Pemilih adapter. Layanan aplikasi mengambil adapter dari sini dan tidak pernah
 * mengimpor adapter tertentu secara langsung.
 *
 * ADAPTER_PEMBAYARAN = tiruan | midtrans. Di luar produksi bawaannya `tiruan`; di produksi
 * harus diisi dengan sengaja, supaya gateway tiruan tidak terpakai tanpa disadari.
 * ADAPTER_EMAIL, ADAPTER_WHATSAPP, ADAPTER_SMS = tiruan (belum ada adapter lain).
 * ADAPTER_PERINGATAN = tiruan | webhook (dengan URL_WEBHOOK_PERINGATAN). Bawaannya `tiruan`.
 *
 * Midtrans (hanya sandbox) dikonfigurasi dengan:
 * - MIDTRANS_LINGKUNGAN: sandbox (bawaan) atau produksi. Produksi berarti uang sungguhan berpindah;
 * - MIDTRANS_SERVER_KEY: server key lingkungan itu;
 * - MIDTRANS_SIGNATURE_KEY: Signature Secret Key untuk memeriksa notifikasi. Boleh beberapa, dipisah
 *   koma, selama pergantian kunci. Kosong berarti server key yang dipakai (hanya benar di akun lama);
 * - MIDTRANS_URL_NOTIFIKASI: opsional, menimpa alamat webhook di dasbor Midtrans.
 */
import { buatGerbangMidtrans, type LingkunganMidtrans } from "./midtrans";
import type { GerbangPembayaran } from "./pembayaran";
import { buatPenerusWebhook, peringatanTiruan, type PenerusPeringatan } from "./peringatan";
import type { PengirimEmail, PengirimSms, PengirimWhatsApp } from "./pesan";
import { gerbangTiruan } from "./tiruan-pembayaran";
import { emailTiruan, smsTiruan, whatsappTiruan } from "./tiruan-pesan";

export type Adapter = {
  pembayaran: GerbangPembayaran;
  email: PengirimEmail;
  whatsapp: PengirimWhatsApp;
  sms: PengirimSms;
  peringatan: PenerusPeringatan;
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

/** Gateway yang dibangun dari environment, disimpan bersama nilai konfigurasinya supaya perubahan env langsung berlaku. */
const gerbangTersimpan = new Map<string, { sidik: string; gerbang: GerbangPembayaran }>();

/** Salah ketik tidak boleh diam-diam menjadi sandbox atau produksi: nilai selain dua itu ditolak. */
export function lingkunganMidtrans(nilai: string | undefined = process.env.MIDTRANS_LINGKUNGAN): LingkunganMidtrans {
  const n = nilai?.trim().toLowerCase();
  if (!n || n === "sandbox") return "sandbox";
  if (n === "produksi") return "produksi";
  throw new Error(`MIDTRANS_LINGKUNGAN="${n}" tidak dikenal. Pilihan: sandbox, produksi.`);
}

/**
 * Midtrans dibangun saat pertama dipakai. Null bila server key belum diisi: webhook Midtrans lalu
 * dijawab 404, dan memilih ADAPTER_PEMBAYARAN=midtrans tanpa kunci gagal dengan pesan yang jelas.
 * Kunci yang bentuknya salah melempar galat dari adapter (tanpa memuat kuncinya).
 */
function gerbangMidtrans(): GerbangPembayaran | null {
  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim();
  if (!serverKey) return null;
  const kunciTandaTangan = (process.env.MIDTRANS_SIGNATURE_KEY ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  const urlNotifikasi = process.env.MIDTRANS_URL_NOTIFIKASI?.trim() || null;
  const lingkungan = lingkunganMidtrans();
  const sidik = JSON.stringify([serverKey, kunciTandaTangan, urlNotifikasi, lingkungan]);
  const tersimpan = gerbangTersimpan.get("midtrans");
  if (tersimpan?.sidik === sidik) return tersimpan.gerbang;
  const gerbang = buatGerbangMidtrans({ serverKey, kunciTandaTangan, urlNotifikasi, lingkungan });
  gerbangTersimpan.set("midtrans", { sidik, gerbang });
  return gerbang;
}

/** Gateway menurut namanya. Null bila nama tidak dikenal atau belum dikonfigurasi. */
export function gerbangBernama(nama: string): GerbangPembayaran | null {
  if (pengganti.pembayaran && pengganti.pembayaran.nama === nama) return pengganti.pembayaran;
  if (nama === "tiruan") return gerbangTiruan;
  if (nama === "midtrans") return gerbangMidtrans();
  return null;
}

/** Gateway yang dipakai untuk pembayaran baru. */
export function gerbangPembayaran(): GerbangPembayaran {
  if (pengganti.pembayaran) return pengganti.pembayaran;
  const nama = namaPembayaran();
  const gerbang = gerbangBernama(nama);
  if (!gerbang) {
    throw new Error(nama === "midtrans" ? "ADAPTER_PEMBAYARAN=midtrans, tetapi MIDTRANS_SERVER_KEY belum diisi." : `ADAPTER_PEMBAYARAN="${nama}" tidak dikenal. Pilihan: tiruan, midtrans.`);
  }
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

let penerusTersimpan: { url: string; penerus: PenerusPeringatan } | null = null;

/** Saluran peringatan untuk orang yang berjaga. Salah konfigurasi melempar galat dengan pesan yang jelas. */
export function penerusPeringatan(): PenerusPeringatan {
  if (pengganti.peringatan) return pengganti.peringatan;
  const nama = process.env.ADAPTER_PERINGATAN?.trim().toLowerCase() || "tiruan";
  if (nama === "tiruan") return peringatanTiruan;
  if (nama !== "webhook") throw new Error(`ADAPTER_PERINGATAN="${nama}" tidak dikenal. Pilihan: tiruan, webhook.`);
  const url = process.env.URL_WEBHOOK_PERINGATAN?.trim();
  if (!url) throw new Error("ADAPTER_PERINGATAN=webhook, tetapi URL_WEBHOOK_PERINGATAN belum diisi.");
  if (penerusTersimpan?.url !== url) penerusTersimpan = { url, penerus: buatPenerusWebhook(url) };
  return penerusTersimpan.penerus;
}

export type RingkasAdapter = { pembayaran: string; lingkunganPembayaran: LingkunganMidtrans | null; email: string; whatsapp: string; sms: string; tiruan: string[] };

/**
 * Adapter mana yang sedang dipakai, untuk halaman pemantauan dan pita "mode uji coba".
 * `tiruan` berisi nama bagian yang masih tiruan: selama daftar itu tidak kosong, tiket tidak
 * dibayar dengan uang atau pesan tidak sampai ke penumpang.
 */
export function ringkasAdapter(): RingkasAdapter {
  let pembayaran = "belum diatur";
  try {
    pembayaran = gerbangPembayaran().nama;
  } catch {
    // Konfigurasi salah atau kosong: dilaporkan apa adanya, tanpa menggagalkan halaman.
  }
  let lingkunganPembayaran: LingkunganMidtrans | null = null;
  if (pembayaran === "midtrans") {
    try {
      lingkunganPembayaran = lingkunganMidtrans();
    } catch {
      lingkunganPembayaran = null;
    }
  }
  const email = pengirimEmail().nama;
  const whatsapp = pengirimWhatsApp().nama;
  const sms = pengirimSms().nama;
  const tiruan = [
    ...(pembayaran === "tiruan" ? ["pembayaran"] : []),
    ...(pembayaran === "midtrans" && lingkunganPembayaran !== "produksi" ? ["pembayaran (Midtrans sandbox)"] : []),
    ...(email === "tiruan" ? ["email"] : []),
    ...(whatsapp === "tiruan" ? ["WhatsApp"] : []),
    ...(sms === "tiruan" ? ["SMS"] : []),
  ];
  return { pembayaran, lingkunganPembayaran, email, whatsapp, sms, tiruan };
}
