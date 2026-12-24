# Cadangan dan pemulihan basis data

Untuk orang yang memasang dan menjaga server Horas Trans. Sasaran dari PRD: bila basis data hilang, data yang ikut hilang paling banyak **15 menit**, dan layanan kembali berjalan paling lama **4 jam**.

Semua yang ditulis di sini sudah dijalankan dalam latihan pemulihan di mesin pengembang, dengan berkas compose yang sama dengan yang akan dipakai di server. Yang belum bisa diuji tanpa server sungguhan ditulis terpisah di [Yang belum terbukti](#yang-belum-terbukti).

## Cara kerjanya

Dua hal berjalan terus:

| Apa | Seberapa sering | Di mana | Skrip |
| --- | --- | --- | --- |
| **Arsip WAL.** PostgreSQL menyalin catatan perubahannya ke folder arsip | Tiap segmen penuh, dan paling lambat tiap 5 menit (`archive_timeout=300`) | `/arsip/wal` | `deploy/cadangan/arsipkan-wal.sh` |
| **Cadangan dasar.** Salinan utuh basis data | Sekali sehari; 7 terakhir disimpan (`SIMPAN_CADANGAN`) | `/arsip/dasar/<waktu>Z` | `deploy/cadangan/cadangkan.sh` |

Pemulihan memakai satu cadangan dasar, lalu memutar ulang arsip WAL di atasnya. Karena itu basis data bisa dikembalikan ke keadaan terakhir yang terarsip, atau ke **titik waktu mana pun** sejak cadangan dasar tertua yang masih disimpan (7 hari).

Arsip WAL yang lebih tua dari cadangan dasar tertua dibuang otomatis oleh `cadangkan.sh`.

### Dari mana angka 15 menit

Data yang hilang saat bencana adalah perubahan yang belum sampai ke tempat yang selamat.

- **Disk basis data rusak, arsip selamat.** Yang hilang paling banyak isi segmen WAL yang sedang berjalan: 5 menit, ditambah beberapa detik penyalinan. Ini yang diukur latihan pemulihan.
- **Seluruh server hilang.** Arsip di server ikut hilang. Yang selamat hanya salinan di luar server, jadi batas 15 menit hanya terpenuhi bila salinan itu berjalan paling lambat tiap 5 menit (5 menit arsip + 5 menit salinan + waktu kirim). Lihat [Salinan di luar server](#salinan-di-luar-server). **Ini belum disiapkan** karena tempat tujuannya belum dipilih.

### Dari mana angka 4 jam

Empat jam mencakup semuanya, bukan hanya perintah pemulihan: menyadari ada masalah, menyiapkan server pengganti bila perlu, mengambil arsip, memulihkan, memeriksa, lalu membuka layanan. Perintah pemulihannya sendiri singkat (lihat hasil latihan). Yang memakan waktu di server sungguhan adalah menyiapkan mesin dan menyalin arsip dari luar, dan keduanya belum diukur.

## Memeriksa bahwa cadangan berjalan

| Cara | Yang terlihat |
| --- | --- |
| Panel admin, **Pemantauan** | Petak "Arsip cadangan" dan baris `cadangan-dasar` di daftar tugas. Arsip yang gagal atau terlambat menjadi peringatan tingkat tinggi |
| Saluran peringatan (`ADAPTER_PERINGATAN=webhook`) | Peringatan yang sama dikirim ke orang yang berjaga |
| `$C exec db sh /skrip/periksa.sh` | `BAIK` atau `GAGAL` untuk cadangan dasar (paling tua 26 jam) dan arsip WAL (paling tua 15 menit); keluar dengan kode 1 bila ada yang gagal, jadi bisa dipasang di cron atau pemantau luar |
| `$C logs cadangan` | Baris `cadangkan: selesai` tiap hari |

`$C` di dokumen ini berarti `docker compose -f deploy/docker-compose.produksi.yml --env-file deploy/.env.produksi`, dijalankan dari folder repo di server.

Arsip yang macet tidak menghentikan penjualan, tetapi PostgreSQL menumpuk WAL yang belum terarsip di disk data sampai arsip pulih. Jangan biarkan peringatannya lebih dari beberapa jam.

## Memulihkan sampai keadaan terakhir

Dipakai bila disk atau volume basis data rusak. Arsip (`/arsip`) harus masih ada, di server ini atau sudah disalin kembali dari luar.

```sh
C="docker compose -f deploy/docker-compose.produksi.yml --env-file deploy/.env.produksi"

# 1. Hentikan semua yang menulis ke basis data.
$C stop web worker cadangan db

# 2. Singkirkan folder data yang rusak. Pemulihan menolak menimpa folder yang berisi.
#    Bila isinya masih mungkin berguna, salin dulu volumenya ke tempat lain.
$C rm -f -v db
docker volume rm horastrans-produksi_pgdata

# 3. Bangun ulang folder data dari cadangan dasar terbaru.
$C run --rm --no-deps -u root --entrypoint sh db /skrip/pulihkan.sh

# 4. Nyalakan PostgreSQL. Ia memutar ulang WAL dari arsip, lalu membuka diri.
$C up -d db
$C logs -f db        # tunggu "archive recovery complete"

# 5. Periksa, lalu nyalakan sisanya.
$C exec db psql -U horastrans -d horastrans -c "SELECT max(dibuat_pada) FROM pesanan"
$C up -d
```

Sesudah pemulihan:

1. Catat jam bencana dan jam pesanan terakhir yang kembali. Selisihnya adalah rentang yang hilang.
2. Jalankan cadangan dasar baru saat itu juga: `$C exec -u postgres cadangan sh /skrip/cadangkan.sh`. Sesudah pemulihan PostgreSQL pindah ke garis waktu baru, dan cadangan dasar baru membuat pemulihan berikutnya tidak bergantung pada riwayat sebelum bencana.
3. Cocokkan pembayaran pada rentang yang hilang. Uang yang sudah masuk di gateway tetapi pesanannya hilang dari basis data tampil di laporan settlement gateway, bukan di aplikasi. Worker mengecek ulang pesanan yang masih tercatat menunggu bayar; pesanan yang sama sekali tidak tercatat harus dicari dari laporan gateway dan dikembalikan dananya atau dibuatkan tiket di loket.
4. Tiket yang terbit pada rentang yang hilang tidak dikenal sistem dan akan ditolak saat dipindai. Kru perlu diberi tahu, dan penumpangnya dilayani dengan bukti bayar.

## Pulih ke titik waktu

Dipakai bila datanya rusak karena kesalahan (salah hapus, rilis yang merusak data), bukan karena disk. Basis data dikembalikan ke keadaan sesaat sebelum kesalahan; **semua transaksi sesudah titik itu hilang**, termasuk penjualan yang sah.

Langkahnya sama dengan di atas, kecuali langkah 3 diberi waktu sasaran dalam UTC (WIB dikurangi 7 jam):

```sh
# 09.30 WIB tanggal 15 Januari 2027 = 02.30 UTC
$C run --rm --no-deps -u root --entrypoint sh db /skrip/pulihkan.sh 2027-01-15T02:30:00Z
```

Skrip memilih sendiri cadangan dasar terbaru yang selesai sebelum waktu itu. Waktu sasaran harus lebih baru dari cadangan dasar tertua (7 hari).

Bila ragu waktu mana yang benar, pulihkan dulu ke server atau proyek Docker lain, periksa isinya, baru putuskan. Latihan pemulihan melakukan persis itu.

## Salinan di luar server

Volume `arsip` berada di server yang sama dengan basis data. Itu melindungi dari volume data yang rusak atau terhapus, tetapi tidak dari server yang hilang, disk yang sama rusak, atau akun server yang dibobol.

Yang harus diputuskan PO dan pemasang (butir D di daftar periksa rilis):

1. **Disk terpisah untuk arsip.** Di `deploy/docker-compose.produksi.yml`, arahkan volume `arsip` ke disk lain di server.
2. **Tempat tujuan di luar server**: penyimpanan objek (S3 dan sejenisnya) atau server kedua, di lokasi berbeda.
3. **Penyalinan tiap 5 menit atau lebih sering** dari `/arsip` ke tempat itu, dengan alat yang hanya menambah dan tidak menghapus (misalnya `rclone copy` atau `aws s3 sync` tanpa `--delete`), memakai kunci yang hanya boleh menulis. Segmen WAL ditulis dengan nama sementara lalu diganti nama, jadi segmen setengah jadi hanya pernah ada sebagai berkas berawalan titik; atur penyalinan supaya melewati berkas seperti itu.
4. **Masa simpan** di tempat tujuan, paling sedikit sama dengan di server (7 hari).

Sampai butir ini ada, sasaran 15 menit dan 4 jam hanya berlaku untuk kerusakan volume data, bukan untuk kehilangan server.

Arsip memuat seluruh isi basis data, termasuk nama, email, dan nomor telepon penumpang. Tempat tujuannya harus terenkripsi dan aksesnya dibatasi sama ketatnya dengan server.

## Latihan pemulihan

```sh
npm run uji:pemulihan              # sekitar 12 menit
npm run uji:pemulihan -- --menit=20   # penanda ditulis lebih lama
npm run uji:pemulihan -- --simpan     # kontainer dan volume latihan tidak dihapus di akhir
npm run uji:pemulihan -- --catat      # hasil ditulis ke docs/hasil/ (bawaan: test-results/, tidak dilacak git)
```

Latihan ini memakai `deploy/docker-compose.produksi.yml` apa adanya, di proyek Docker tersendiri bernama `horastrans-uji-pulih` (port 54339). Basis data kerja dan kontainer lain tidak disentuh. Jangan menjalankannya di server yang melayani penumpang.

Urutannya:

1. PostgreSQL menyala dengan pengaturan arsip produksi; skema dan data awal dipasang.
2. Arsip sengaja dirusak sebentar: worker harus mencatat peringatan `arsip_wal_gagal`, dan arsip harus melanjutkan sendiri setelah diperbaiki.
3. Cadangan dasar dibuat dengan `cadangkan.sh`; `periksa.sh` harus menyatakannya segar.
4. Satu baris penanda ditulis tiap 5 detik selama 8 menit, tanpa pernah memaksa pergantian segmen WAL. Yang mengirim WAL ke arsip hanya `archive_timeout`, seperti di produksi.
5. **Bencana**: kontainer basis data dimatikan paksa dan volume datanya dihapus.
6. Pemulihan dengan `pulihkan.sh`, lalu diperiksa: selisih waktu penanda terakhir yang kembali, urutan penanda tanpa lubang, sidik isi semua tabel aplikasi, jumlah batasan, indeks, dan pemicu, batasan eksklusi kursi, `pg_amcheck`, migrasi dan satu putaran worker di atas hasilnya, serta arsip yang berlanjut.
7. Pemulihan sekali lagi ke titik waktu di tengah, dan pemeriksaan bahwa ia berhenti tepat di sana.

Hasil terakhir disimpan di `docs/hasil/uji-pemulihan.json`.

### Hasil 24 Desember 2026

Mesin pengembang, Docker 29.6.1, PostgreSQL 18.7. 17 pemeriksaan, semuanya lulus.

| Ukuran | Hasil | Batas |
| --- | --- | --- |
| Data yang hilang (penanda terakhir yang kembali dibanding saat bencana) | **201 detik** | 900 detik (15 menit) |
| Penanda yang kembali | 52 dari 88, berurutan tanpa lubang | |
| Arsip WAL terakhir sebelum bencana | 03:57:42 UTC; bencana 04:01:02 UTC | |
| Lama pemulihan sampai basis data menerima tulisan lagi | **3,5 detik** | 4 jam untuk seluruh pemulihan layanan |
| Lama pemulihan ke titik waktu (03:56:11 UTC) | 5,2 detik; berhenti tepat di penanda nomor 36 | |
| Lama cadangan dasar | 1,7 detik | |

Data yang hilang 201 detik sesuai rancangan: arsip terakhir terjadi 201 detik sebelum bencana, dan yang ditulis sesudahnya belum sempat diarsipkan. Angka terburuknya 5 menit ditambah waktu salin.

Lama pemulihan beberapa detik itu berlaku untuk basis data berisi data awal saja; jangan dibaca sebagai angka untuk data sungguhan (lihat [Yang belum terbukti](#yang-belum-terbukti)).

| Pemeriksaan | Hasil |
| --- | --- |
| PostgreSQL latihan memakai pengaturan arsip produksi | Lulus |
| migrasi dan seed terpasang | Lulus |
| arsip sehat: worker tidak mencatat peringatan | Lulus |
| arsip gagal: worker mencatat peringatan tingkat tinggi | Lulus |
| arsip melanjutkan sendiri setelah gangguan, tanpa segmen hilang | Lulus |
| cadangan dasar selesai dan tercatat untuk /admin/pemantauan | Lulus |
| periksa.sh menyatakan cadangan segar | Lulus |
| pemulihan selesai dan basis data terbuka untuk baca-tulis | Lulus |
| kehilangan data paling banyak 15 menit | Lulus |
| penanda yang kembali berurutan tanpa lubang | Lulus |
| isi semua tabel aplikasi sama dengan sebelum bencana | Lulus |
| batasan, indeks, pemicu, dan btree_gist utuh | Lulus |
| batasan eksklusi kursi per ruas ada di basis data hasil pemulihan | Lulus |
| pg_amcheck: tabel dan indeks tidak rusak | Lulus |
| aplikasi berjalan di atas basis data hasil pemulihan (migrasi utuh, worker satu putaran) | Lulus |
| arsip WAL berlanjut di garis waktu baru setelah pemulihan | Lulus |
| pemulihan ke titik waktu berhenti tepat di titik yang diminta | Lulus |

Latihan ini dijalankan tiga kali hari itu. Yang pertama menemukan satu kesalahan: `pulihkan.sh` menulis titik waktu berakhiran "Z", yang ditolak PostgreSQL 18, sehingga pemulihan ke titik waktu tidak pernah menyala. Skripnya diperbaiki (K-367) dan latihan kedua lulus. Pada latihan kedua itu pemeriksaan "batasan eksklusi kursi per ruas" ternyata membaca batasan bentrok bus, bukan batasan kursi; pemeriksaannya dibetulkan supaya menunjuk `tiket_kursi_ruas_tidak_tumpang_tindih`, lalu latihan ketiga lulus seluruhnya. Angka di atas dari latihan ketiga.

## Yang belum terbukti

- **Ukuran data sungguhan.** Basis data latihan hanya berisi data awal. Lama pemulihan tumbuh bersama ukuran basis data dan banyaknya WAL sejak cadangan dasar terakhir (paling banyak sehari). Ulangi latihan di server sungguhan sebelum penjualan dibuka, dan sekali lagi setelah sebulan berjalan.
- **Kehilangan server.** Belum ada salinan di luar server, jadi belum ada yang bisa diuji untuk keadaan itu.
- **Perangkat keras.** Latihan berjalan di Docker Desktop pada laptop pengembang, dengan data dan arsip di disk yang sama.
- **Empat jam dari ujung ke ujung.** Yang diukur hanya langkah basis data. Waktu menyiapkan server pengganti, menarik arsip dari luar, dan mengarahkan domain belum diukur.

## Jadwal yang disarankan

| Kapan | Apa |
| --- | --- |
| Tiap hari | Orang yang berjaga melihat halaman **Pemantauan**; tidak ada peringatan arsip yang terbuka |
| Tiap bulan | `periksa.sh` di server dan di tempat salinan luar; ukuran arsip dibanding sisa disk |
| Tiap tiga bulan, dan sebelum musim ramai (Lebaran, Natal, tahun baru) | Latihan pemulihan penuh dari salinan luar ke mesin lain, dengan lamanya dicatat |
| Sebelum tiap rilis yang membawa migrasi | Catat jam (UTC) tepat sebelum rilis, sebagai titik pulih bila harus mundur |
