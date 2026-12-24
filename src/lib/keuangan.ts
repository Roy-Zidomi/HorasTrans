/** Label yang dipakai layar keuangan. Nilainya mengikuti enum di skema basis data. */
export const LABEL_ALASAN_REFUND = {
  dibatalkan_penumpang: "Dibatalkan pemesan",
  dibatalkan_po: "Dibatalkan PO",
  dana_terlambat: "Dana masuk setelah kursi terjual",
  bayar_ganda: "Terbayar dua kali",
} as const;

export const LABEL_STATUS_REFUND = {
  menunggu: "Menunggu dikirim",
  diproses: "Sedang diproses",
  selesai: "Sudah dikirim",
  gagal: "Pengiriman gagal",
} as const;

export const LABEL_SALURAN_REFUND = {
  transfer_bank: "Transfer bank",
  tunai: "Uang tunai",
  gateway: "Gateway pembayaran",
} as const;

export const LABEL_CARA_GATEWAY = {
  laporan: "Dari laporan transaksi gateway",
  cek_status: "Ditanyakan ke gateway per transaksi",
  tidak_tersedia: "Gateway tidak bisa ditanya",
} as const;
