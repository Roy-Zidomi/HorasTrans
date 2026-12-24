"use server";

import { redirect, RedirectType } from "next/navigation";
import { after } from "next/server";
import type { StatusPesanan } from "@/db/skema";
import type { HasilAksi } from "@/lib/hasil";
import { jalankanAksiPemesan } from "@/server/aksi";
import { periksaPembayaran, mulaiPembayaran } from "@/server/layanan/pembayaran";
import { kirimUlangTiket, prosesAntrean, type HasilKirimUlang } from "@/server/layanan/pengiriman";
import { batalkanPesanan, buatPesanan, bukaPesananTamu, matikanTautan, type HasilBatal } from "@/server/layanan/pesanan";
import { beriAkses } from "@/server/pemesan";
import { log } from "@/server/log";

/**
 * Server action alur penumpang. Semuanya lewat `jalankanAksiPemesan`, yang memuat pemesan dari
 * sesi dan cookie; layanan yang dipanggil memeriksa sendiri kepemilikan pesanannya (Aturan 11).
 */

/** E-tiket dikirim setelah jawaban terkirim ke peramban; worker mengulang bila proses ini terputus. */
function kirimTiketSetelahIni(pesananId: string): void {
  after(() => prosesAntrean({ pesananId }).catch((e: unknown) => log.galat("pengiriman.gagal_diproses", "gagal mengirim e-tiket setelah pembayaran", { pesananId }, e)));
}

/**
 * P-03 sampai P-05: membuat pesanan dan mengunci kursinya. Peramban ini lalu boleh membuka pesanan
 * itu dan langsung dialihkan ke halamannya, jadi aksi ini hanya "kembali" bila gagal. Pengalihan
 * menggantikan halaman form di riwayat peramban: tombol kembali tidak membuka form yang sudah terkirim.
 */
export async function aksiBuatPesanan(masukan: unknown): Promise<HasilAksi<never>> {
  return jalankanAksiPemesan(async (pemesan) => {
    const dibuat = await buatPesanan(pemesan, masukan);
    await beriAkses({ kode: dibuat.kode, versi: dibuat.versiAkses });
    redirect(`/pesanan/${dibuat.kode}`, RedirectType.replace);
  });
}

/** P-06: memilih metode dan membuat transaksi di gateway. */
export async function aksiMulaiBayar(kode: string, masukan: unknown): Promise<HasilAksi<{ referensi: string }>> {
  return jalankanAksiPemesan((pemesan) => mulaiPembayaran(pemesan, kode, masukan));
}

/**
 * P-06: halaman pesanan bertanya apakah pembayarannya sudah masuk. Peramban tidak mengonfirmasi
 * apa pun; server yang bertanya ke gateway (Aturan 3).
 */
export async function aksiPeriksaBayar(kode: string): Promise<HasilAksi<{ status: StatusPesanan }>> {
  return jalankanAksiPemesan(async (pemesan) => {
    const hasil = await periksaPembayaran(pemesan, kode);
    if (hasil.pesananTerbit) kirimTiketSetelahIni(hasil.pesananTerbit);
    return { status: hasil.status };
  });
}

/** P-08: kirim ulang e-tiket ke email atau WhatsApp yang tercatat di pesanan. */
export async function aksiKirimUlang(kode: string, masukan: unknown): Promise<HasilAksi<HasilKirimUlang>> {
  return jalankanAksiPemesan((pemesan) => kirimUlangTiket(pemesan, kode, masukan));
}

/** P-09: membatalkan pesanan dengan nilai refund yang sudah dilihat penumpang. */
export async function aksiBatalkan(kode: string, masukan: unknown): Promise<HasilAksi<HasilBatal>> {
  return jalankanAksiPemesan((pemesan) => batalkanPesanan(pemesan, kode, masukan));
}

/** P-08: tamu membuka pesanan dengan kode booking + email atau nomor telepon, lalu dialihkan ke halamannya. */
export async function aksiBukaPesanan(masukan: unknown): Promise<HasilAksi<never>> {
  return jalankanAksiPemesan(async (pemesan) => {
    const bukti = await bukaPesananTamu(masukan, { ip: pemesan.ip });
    await beriAkses(bukti);
    redirect(`/pesanan/${bukti.kode}`);
  });
}

/**
 * Mematikan tautan tiket yang sudah beredar. Peramban ini langsung menerima bukti akses yang baru,
 * supaya pemesan tidak ikut terkunci dari pesanannya sendiri.
 */
export async function aksiMatikanTautan(kode: string): Promise<HasilAksi<null>> {
  return jalankanAksiPemesan(async (pemesan) => {
    await beriAkses(await matikanTautan(pemesan, kode));
    return null;
  });
}
