#!/bin/sh
# Memulihkan PostgreSQL dari cadangan dasar + arsip WAL ke folder data yang KOSONG.
#
# Pemakaian (di dalam kontainer postgres, sebagai root, PostgreSQL belum berjalan):
#   sh /skrip/pulihkan.sh                      pulih sampai WAL terakhir di arsip
#   sh /skrip/pulihkan.sh 2027-01-15T09:30:00Z pulih ke titik waktu itu (UTC)
#   CADANGAN=20270115T020000Z sh /skrip/pulihkan.sh   memakai cadangan dasar tertentu
#
# Skrip ini menolak menimpa folder data yang sudah berisi. Setelah selesai, jalankan PostgreSQL
# seperti biasa: ia membaca WAL dari arsip, lalu membuka diri untuk baca-tulis.
set -eu

arsip="${FOLDER_ARSIP:-/arsip}"
data="${PGDATA:-/var/lib/postgresql/18/docker}"
sasaran="${1:-}"

case "$sasaran" in
  "" | [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]Z) ;;
  *)
    echo "pulihkan: titik waktu harus UTC berbentuk 2027-01-15T09:30:00Z" >&2
    exit 1
    ;;
esac

if [ -d "$data" ] && [ -n "$(ls -A "$data" 2>/dev/null)" ]; then
  echo "pulihkan: $data tidak kosong. Pemulihan hanya ke folder data kosong, supaya data yang ada tidak tertimpa." >&2
  exit 1
fi

if [ -n "${CADANGAN:-}" ]; then
  sumber="$arsip/dasar/$CADANGAN"
elif [ -n "$sasaran" ]; then
  # Untuk pulih ke titik waktu, pakai cadangan dasar terbaru yang selesai SEBELUM titik itu.
  batas="$(echo "$sasaran" | tr -d ':-' | cut -c1-15)Z"
  sumber=""
  for folder in $(ls -1d "$arsip"/dasar/*Z 2>/dev/null | sort -r); do
    [ -f "$folder/SELESAI" ] || continue
    selesai="$(tr -d ':-' < "$folder/SELESAI" | cut -c1-15)Z"
    if [ "$selesai" \< "$batas" ] || [ "$selesai" = "$batas" ]; then
      sumber="$folder"
      break
    fi
  done
else
  sumber=""
  for folder in $(ls -1d "$arsip"/dasar/*Z 2>/dev/null | sort -r); do
    if [ -f "$folder/SELESAI" ]; then
      sumber="$folder"
      break
    fi
  done
fi

if [ -z "$sumber" ] || [ ! -f "$sumber/SELESAI" ] || [ ! -f "$sumber/base.tar.gz" ]; then
  echo "pulihkan: tidak ada cadangan dasar yang utuh untuk dipakai (dicari di $arsip/dasar)." >&2
  exit 1
fi

echo "pulihkan: memakai cadangan dasar $sumber"
mkdir -p "$data"
tar -xzf "$sumber/base.tar.gz" -C "$data"
mkdir -p "$data/pg_wal"
[ -f "$sumber/pg_wal.tar.gz" ] && tar -xzf "$sumber/pg_wal.tar.gz" -C "$data/pg_wal"

# Selama pemulihan PostgreSQL mengambil segmen WAL dari arsip.
{
  echo ""
  echo "# Ditulis deploy/cadangan/pulihkan.sh"
  echo "restore_command = 'cp $arsip/wal/%f %p'"
  if [ -n "$sasaran" ]; then
    # PostgreSQL membaca pengaturan ini sebelum daftar singkatan zona waktu dimuat, jadi "Z"
    # ditolak ("invalid value for parameter recovery_target_time"). Selisih angka selalu diterima.
    echo "recovery_target_time = '$(echo "$sasaran" | sed 's/T/ /; s/Z$/+00/')'"
    echo "recovery_target_action = 'promote'"
  fi
} >> "$data/postgresql.auto.conf"
touch "$data/recovery.signal"

chown -R postgres:postgres "$data"
chmod 700 "$data"
echo "pulihkan: folder data siap${sasaran:+, sasaran $sasaran}. Jalankan PostgreSQL untuk menyelesaikan pemulihan."
