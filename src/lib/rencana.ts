/**
 * Jawaban server atas "apa yang terjadi bila data ini dihapus?".
 * Mengikuti tabel "Panel admin" di PRD: data yang sudah dipakai tidak dihapus permanen.
 */
export type RencanaHapus = {
  /** hapus: dihapus permanen. nonaktifkan: disimpan tetapi tidak dipakai lagi. tolak: tidak boleh. */
  cara: "hapus" | "nonaktifkan" | "tolak";
  judul: string;
  penjelasan: string;
  /** Peringatan tentang akibatnya, misalnya jumlah tiket yang terkena. */
  dampak?: string;
};
