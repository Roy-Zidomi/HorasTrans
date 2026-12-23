/**
 * Pengirim email, WhatsApp, dan SMS tiruan untuk pengembangan dan tes. Tidak ada pesan yang
 * keluar dari mesin ini: semuanya dicatat di tabel `pesan_tiruan` dan bisa dibaca di
 * /tiruan/pesan.
 *
 * Kegagalan bisa ditiru lewat alamat tujuan, seperti kartu uji di gateway pembayaran:
 * - email yang memuat "+gagal" sebelum "@" selalu gagal;
 * - nomor berakhiran 0000 gagal di WhatsApp (pesan beralih ke SMS);
 * - nomor berakhiran 00000 gagal di WhatsApp dan di SMS.
 */
import { db } from "@/db/klien";
import { pesanTiruan, type KanalPengiriman } from "@/db/skema";
import type { HasilKirim, Lampiran, PengirimEmail, PengirimSms, PengirimWhatsApp } from "./pesan";

async function catat(kanal: KanalPengiriman, tujuan: string, subjek: string | null, isi: string, lampiran: Lampiran[], berhasil: boolean): Promise<HasilKirim> {
  const [baris] = await db
    .insert(pesanTiruan)
    .values({
      kanal,
      tujuan,
      subjek,
      isi,
      lampiran: lampiran.length > 0 ? lampiran.map((l) => ({ nama: l.nama, tipe: l.tipe, ukuran: l.isi.length })) : null,
      berhasil,
    })
    .returning({ id: pesanTiruan.id });
  if (!berhasil) return { ok: false, galat: `Tiruan: pengiriman ${kanal} ke ${tujuan} sengaja digagalkan.`, sementara: false };
  return { ok: true, idPesan: `tiruan-${baris!.id}` };
}

export const emailTiruan: PengirimEmail = {
  nama: "tiruan",
  kirim: (p) => catat("email", p.kepada, p.subjek, p.teks, p.lampiran ?? [], !/\+gagal[^@]*@/.test(p.kepada)),
};

export const whatsappTiruan: PengirimWhatsApp = {
  nama: "tiruan",
  kirim: (p) => catat("whatsapp", p.kepada, null, p.teks, p.lampiran ? [p.lampiran] : [], !p.kepada.endsWith("0000")),
};

export const smsTiruan: PengirimSms = {
  nama: "tiruan",
  kirim: (p) => catat("sms", p.kepada, null, p.teks, [], !p.kepada.endsWith("00000")),
};
