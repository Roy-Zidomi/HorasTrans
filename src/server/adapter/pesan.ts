/**
 * Antarmuka pengirim pesan: email, WhatsApp, dan SMS. Tiap kanal berdiri sendiri supaya
 * kegagalan satu kanal tidak menghentikan kanal lain (PRD "Pengiriman tiket").
 *
 * Saat ini hanya ada adapter `tiruan`. Adapter sungguhan ditulis setelah PO memilih
 * penyedianya (PRD "Pertanyaan terbuka": siapa yang menanggung biaya pesan).
 */

export type Lampiran = {
  nama: string;
  tipe: string;
  isi: Buffer;
  /** Content-ID bila lampiran ditampilkan di dalam badan email, misalnya gambar QR. */
  cid?: string;
};

export type HasilKirim =
  | { ok: true; idPesan: string | null }
  /** `sementara`: gangguan yang layak dicoba lagi, misalnya penyedia sedang sibuk. */
  | { ok: false; galat: string; sementara: boolean };

export type IsiEmail = { kepada: string; subjek: string; teks: string; html: string; lampiran?: Lampiran[] };
export type IsiWhatsApp = { kepada: string; teks: string; lampiran?: Lampiran };
export type IsiSms = { kepada: string; teks: string };

export interface PengirimEmail {
  readonly nama: string;
  kirim(isi: IsiEmail): Promise<HasilKirim>;
}

export interface PengirimWhatsApp {
  readonly nama: string;
  kirim(isi: IsiWhatsApp): Promise<HasilKirim>;
}

export interface PengirimSms {
  readonly nama: string;
  kirim(isi: IsiSms): Promise<HasilKirim>;
}
