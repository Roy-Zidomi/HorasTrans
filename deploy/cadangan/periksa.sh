#!/bin/sh
# Memeriksa kesegaran cadangan. Keluar 1 bila ada yang melewati batas, supaya bisa dipasang di
# pemantau luar atau cron. Aplikasi memeriksa hal yang sama dari sisi PostgreSQL
# (tugas worker "periksa-arsip", tampil di /admin/pemantauan).
set -eu

arsip="${FOLDER_ARSIP:-/arsip}"
batas_wal_menit="${BATAS_WAL_MENIT:-15}"
batas_dasar_jam="${BATAS_DASAR_JAM:-26}"
gagal=0

terbaru=""
for folder in $(ls -1d "$arsip"/dasar/*Z 2>/dev/null | sort -r); do
  if [ -f "$folder/SELESAI" ]; then
    terbaru="$folder"
    break
  fi
done
if [ -z "$terbaru" ]; then
  echo "GAGAL  belum ada cadangan dasar yang selesai di $arsip/dasar"
  gagal=1
elif [ -n "$(find "$terbaru/SELESAI" -mmin +$((batas_dasar_jam * 60)))" ]; then
  echo "GAGAL  cadangan dasar terbaru $(basename "$terbaru") lebih tua dari $batas_dasar_jam jam"
  gagal=1
else
  echo "BAIK   cadangan dasar terbaru $(basename "$terbaru")"
fi

wal="$(find "$arsip/wal" -maxdepth 1 -type f ! -name '.*' -mmin -"$batas_wal_menit" 2>/dev/null | head -n 1 || true)"
if [ -n "$wal" ]; then
  echo "BAIK   ada segmen WAL yang diarsipkan dalam $batas_wal_menit menit terakhir"
else
  # Tanpa transaksi sama sekali PostgreSQL tidak membuat segmen baru; pada sistem yang hidup
  # worker menulis tiap menit, jadi arsip yang diam berarti pengarsipan macet.
  echo "GAGAL  tidak ada segmen WAL baru dalam $batas_wal_menit menit terakhir"
  gagal=1
fi

exit "$gagal"
