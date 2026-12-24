#!/bin/sh
# Cadangan dasar (base backup) PostgreSQL ke folder arsip, lalu merapikan cadangan lama.
# Dijalankan layanan "cadangan" di deploy/docker-compose.produksi.yml, sekali sehari.
#
# Bersama arsip WAL (arsipkan-wal.sh), cadangan dasar memungkinkan pemulihan ke titik waktu
# mana pun sejak cadangan dasar tertua yang masih disimpan.
#
# Sambungan lewat soket lokal PostgreSQL (PGHOST=/var/run/postgresql), jadi tidak ada kata
# sandi di sini dan tidak ada pintu replikasi yang dibuka ke jaringan.
set -eu

arsip="${FOLDER_ARSIP:-/arsip}"
simpan="${SIMPAN_CADANGAN:-7}"
: "${PGUSER:=horastrans}"
: "${PGHOST:=/var/run/postgresql}"
export PGUSER PGHOST

# Hasil tiap cadangan dicatat di tabel detak_worker, jadi cadangan yang macet atau gagal tampil
# di /admin/pemantauan bersama tugas worker. Pencatatan yang gagal tidak menggagalkan cadangan.
catat() {
  psql -qAt -v ON_ERROR_STOP=1 -d "${PGDATABASE:-horastrans}" -c "$1" >/dev/null 2>&1 || echo "cadangkan: hasil tidak tercatat di detak_worker" >&2
}
jeda="${JEDA_CADANGAN_DETIK:-86400}"
mulai="$(date +%s)"
gagal() {
  catat "INSERT INTO detak_worker (tugas, tiap_detik, terakhir_gagal_pada, galat_terakhir, diubah_pada) VALUES ('cadangan-dasar', $jeda, now(), 'pg_basebackup gagal; lihat log layanan cadangan', now()) ON CONFLICT (tugas) DO UPDATE SET tiap_detik = EXCLUDED.tiap_detik, terakhir_gagal_pada = now(), galat_terakhir = EXCLUDED.galat_terakhir, diubah_pada = now()"
}

cap="$(date -u +%Y%m%dT%H%M%SZ)"
tujuan="$arsip/dasar/$cap"
mkdir -p "$arsip/dasar" "$arsip/wal"

echo "cadangkan: mulai cadangan dasar $cap"
# -Ft -z: satu berkas tar terkompresi per tablespace. -Xs: WAL selama pencadangan ikut disertakan,
# jadi cadangan ini bisa dipulihkan sendiri walau arsip WAL belum lengkap. -c fast: tidak menunggu
# checkpoint berikutnya.
if ! pg_basebackup -D "$tujuan.sedang" -Ft -z -Xs -c fast -l "horastrans $cap"; then
  rm -rf "$tujuan.sedang"
  gagal
  echo "cadangkan: GAGAL membuat cadangan dasar $cap" >&2
  exit 1
fi
# Berkas penanda ditulis paling akhir: cadangan tanpa SELESAI dianggap gagal dan tidak dipakai.
date -u +%Y-%m-%dT%H:%M:%SZ > "$tujuan.sedang/SELESAI"
sync
mv "$tujuan.sedang" "$tujuan"
echo "cadangkan: selesai $(du -sh "$tujuan" | cut -f1) di $tujuan"
lama_ms=$(( ($(date +%s) - mulai) * 1000 ))
catat "INSERT INTO detak_worker (tugas, tiap_detik, terakhir_selesai_pada, lama_ms, diubah_pada) VALUES ('cadangan-dasar', $jeda, now(), $lama_ms, now()) ON CONFLICT (tugas) DO UPDATE SET tiap_detik = EXCLUDED.tiap_detik, terakhir_selesai_pada = now(), lama_ms = EXCLUDED.lama_ms, galat_terakhir = NULL, diubah_pada = now()"

# Cadangan yang gagal di tengah jalan (lebih dari sehari) dibuang.
find "$arsip/dasar" -maxdepth 1 -name '*.sedang' -mmin +1440 -exec rm -rf {} + 2>/dev/null || true

# Simpan $simpan cadangan dasar terbaru; yang lebih lama dihapus.
jumlah=0
for folder in $(ls -1d "$arsip"/dasar/*Z 2>/dev/null | sort -r); do
  [ -f "$folder/SELESAI" ] || continue
  jumlah=$((jumlah + 1))
  if [ "$jumlah" -gt "$simpan" ]; then
    echo "cadangkan: menghapus cadangan lama $folder"
    rm -rf "$folder"
  fi
done

# WAL yang lebih tua dari cadangan dasar tertua tidak lagi diperlukan untuk pemulihan apa pun.
tertua="$(ls -1d "$arsip"/dasar/*Z 2>/dev/null | sort | head -n 1 || true)"
if [ -n "$tertua" ] && [ -f "$tertua/SELESAI" ]; then
  # Berkas *.backup di arsip WAL menandai segmen pertama yang dibutuhkan tiap cadangan dasar.
  awal="$(basename "$tertua")"
  penanda="$(grep -l "horastrans $awal" "$arsip"/wal/*.backup 2>/dev/null | head -n 1 || true)"
  if [ -n "$penanda" ]; then
    pg_archivecleanup "$arsip/wal" "$(basename "$penanda")"
    echo "cadangkan: arsip WAL sebelum $(basename "$penanda") dirapikan"
  fi
fi
