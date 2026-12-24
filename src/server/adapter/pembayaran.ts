/**
 * Antarmuka gateway pembayaran. Layanan aplikasi hanya mengenal bentuk di berkas ini;
 * nama field milik gateway tertentu tidak boleh bocor keluar dari adapternya.
 *
 * Adapter yang ada: `tiruan` (pengembangan dan tes, tanpa akun pihak ketiga) dan
 * `midtrans` (mode sandbox).
 */
import type { InstruksiBayar } from "@/db/skema";

/** Metode yang bisa dipilih penumpang di web (PRD: QRIS, virtual account, e-wallet). */
export type MetodeWeb = "qris" | "va" | "ewallet";
export const METODE_WEB: readonly MetodeWeb[] = ["qris", "va", "ewallet"];

/** Keadaan transaksi menurut gateway, sudah diseragamkan. */
export type StatusGateway =
  /** Sudah dibuat, belum dibayar. */
  | "menunggu"
  /** Dana sudah diterima gateway. Satu-satunya status yang boleh menerbitkan tiket. */
  | "lunas"
  /** Ditolak gateway atau gagal diproses. */
  | "gagal"
  /** Lewat batas waktu tanpa dibayar. */
  | "kedaluwarsa"
  /** Ditutup sebelum dibayar. */
  | "dibatalkan"
  /** Dana sudah dikembalikan lewat gateway (refund atau chargeback). */
  | "dikembalikan";

/** Isi notifikasi webhook atau jawaban cek status, dalam bentuk yang sama. */
export type KabarPembayaran = {
  /** Nomor yang kita kirim saat membuat transaksi (`pembayaran.referensi`). */
  referensi: string;
  status: StatusGateway;
  /** Nilai transaksi menurut gateway dalam rupiah bulat; null bila tidak dikirim. */
  nilai: number | null;
  idTransaksiGateway: string | null;
  /** Status dan jenis pembayaran apa adanya dari gateway, hanya untuk catatan. */
  statusMentah: string;
  jenisMentah: string | null;
};

export type PermintaanTransaksi = {
  referensi: string;
  /** Rupiah bulat. */
  nilai: number;
  metode: MetodeWeb;
  /** Sama dengan batas kunci kursi: gateway diminta menolak pembayaran setelah saat ini. */
  kedaluwarsaPada: Date;
  sekarang: Date;
  pemesan: { nama: string; email: string; telepon: string };
  butir: { id: string; nama: string; harga: number; jumlah: number }[];
  /** Halaman pesanan, tempat penumpang kembali setelah membayar. */
  urlSelesai: string;
};

export type TransaksiDibuat = { idTransaksiGateway: string | null; instruksi: InstruksiBayar };

/** Tanda tangan notifikasi tidak cocok, atau isinya tidak bisa dibaca. */
export class GalatTandaTangan extends Error {
  constructor(pesan = "Tanda tangan notifikasi tidak sah.") {
    super(pesan);
    this.name = "GalatTandaTangan";
  }
}

/** Gateway tidak bisa dihubungi atau menolak permintaan. `sementara` berarti layak dicoba lagi. */
export class GalatGateway extends Error {
  readonly sementara: boolean;
  constructor(pesan: string, sementara: boolean) {
    super(pesan);
    this.name = "GalatGateway";
    this.sementara = sementara;
  }
}

/** Satu transaksi yang dananya sudah diterima gateway, menurut catatan gateway sendiri. */
export type TransaksiLunasGateway = { referensi: string; nilai: number; dibayarPada: Date };

export interface GerbangPembayaran {
  readonly nama: string;
  buatTransaksi(permintaan: PermintaanTransaksi): Promise<TransaksiDibuat>;
  /** Keadaan transaksi di gateway. Null bila gateway tidak mengenal referensi itu. */
  cekStatus(referensi: string): Promise<KabarPembayaran | null>;
  /**
   * Menutup transaksi yang belum dibayar supaya tidak bisa dibayar lagi.
   * Tidak melempar bila transaksi sudah tertutup, sudah dibayar, atau tidak dikenal.
   */
  tutup(referensi: string): Promise<void>;
  /**
   * Memeriksa tanda tangan lalu mengurai notifikasi webhook.
   * Melempar GalatTandaTangan bila tanda tangan tidak cocok atau isi tidak terbaca.
   */
  uraiNotifikasi(badanMentah: string, header: Headers): KabarPembayaran;
  /**
   * Opsional (O-07): transaksi yang dananya diterima gateway pada selang waktu [awal, akhir),
   * menurut catatan gateway. Dipakai rekonsiliasi harian. Adapter yang tidak menyediakannya
   * dibandingkan per transaksi lewat `cekStatus`.
   */
  laporanLunas?(awal: Date, akhir: Date): Promise<TransaksiLunasGateway[]>;
}
