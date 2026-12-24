#!/bin/sh
# archive_command PostgreSQL: menyalin satu segmen WAL ke folder arsip.
# Dipanggil PostgreSQL sebagai: sh /skrip/arsipkan-wal.sh %p %f
#
# Aturan archive_command: keluar 0 hanya bila segmen benar-benar tersimpan, dan jangan pernah
# menimpa segmen lain yang sudah ada. Bila skrip ini gagal, PostgreSQL menyimpan segmennya dan
# mencoba lagi; kegagalan beruntun terlihat di pg_stat_archiver dan di /admin/pemantauan.
set -eu

sumber="$1"
nama="$2"
tujuan="${FOLDER_ARSIP:-/arsip}/wal"

mkdir -p "$tujuan"

if [ -f "$tujuan/$nama" ]; then
  # Segmen yang sama dikirim ulang (misalnya setelah server mati di tengah jalan): terima bila isinya sama.
  if cmp -s "$sumber" "$tujuan/$nama"; then
    exit 0
  fi
  echo "arsipkan-wal: $nama sudah ada di arsip dengan isi berbeda; tidak ditimpa" >&2
  exit 1
fi

# Salin ke nama sementara lalu ganti nama: pemulihan tidak pernah melihat segmen setengah jadi.
sementara="$tujuan/.$nama.$$"
trap 'rm -f "$sementara"' EXIT
cp "$sumber" "$sementara"
sync "$sementara" 2>/dev/null || sync
mv "$sementara" "$tujuan/$nama"
trap - EXIT
