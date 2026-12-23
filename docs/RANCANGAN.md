# Rancangan

> **Catatan untuk pemilik proyek.** Pesan "Rancangan disetujui" tiba tanpa rancangannya terlihat di sesi kerja Tahap 1. Dokumen ini adalah rancangan yang ditulis ulang dari `docs/PRD.docx` dan prompt proyek, lalu dipakai untuk membangun Tahap 1. Mohon dicocokkan dengan rancangan yang Anda setujui; bila ada yang berbeda, beri tahu bagian mana.

Isi: (1) skema basis data, (2) struktur folder, (3) halaman dan endpoint, (4) pertentangan dan celah di PRD.

Keputusan teknis kecil beserta alasannya ada di [KEPUTUSAN.md](KEPUTUSAN.md). Dokumen ini mencakup Tahap 1 (fondasi) dan Tahap 2 (penjualan web); butir bagian 4 yang lahir di Tahap 2 bernomor 17 ke atas.

## 1. Skema basis data

PostgreSQL 18, Drizzle ORM. Sumber kebenaran: `src/db/skema.ts` dan migrasi di `drizzle/`. Batasan yang tidak bisa dinyatakan Drizzle ditulis tangan di `drizzle/0001_batasan_khusus.sql`.

Aturan umum: uang `integer` rupiah; waktu `timestamptz` (UTC); tanggal tanpa jam berarti tanggal WIB; nama tabel dan kolom memakai istilah PRD.

### Sudah dibuat di Tahap 1

| Tabel | Isi utama | Batasan penting |
| --- | --- | --- |
| `pengguna` | nama, email (huruf kecil, unik), telepon, hash sandi, peran (`penumpang`, `loket`, `kru`, `admin`, `keuangan`), kota tugas, aktif, rahasia TOTP terenkripsi, `versi_sesi` | Trigger `pengguna_admin_terakhir`: admin aktif terakhir tidak bisa dihapus, dinonaktifkan, atau diturunkan |
| `kode_pemulihan` | hash kode pemulihan verifikasi dua langkah, kapan dipakai | Hanya hash yang disimpan |
| `tantangan_masuk` | jembatan langkah 1 dan 2 login: hash token, tahap, percobaan, lulus, dipakai, kedaluwarsa | Token unik; sekali pakai |
| `batas_laju` | penghitung percobaan per kunci: login staf, login dan pendaftaran penumpang, cek pesanan, kirim ulang tiket | Kunci berisi hash, bukan email atau kode booking mentah |
| `kota` | nama, aktif | Nama unik tanpa membedakan huruf besar kecil |
| `titik_naik` | kota, nama, alamat, lintang, bujur, aktif | Unik per kota; koordinat keduanya diisi atau keduanya kosong |
| `rute` | nama, aktif | Nama unik |
| `rute_kota` | rute, urutan (0, 1, 2, ...), kota, menit tempuh dari kota sebelumnya, menit singgah | Urutan unik per rute; satu kota sekali per rute; kota pertama tanpa waktu tempuh |
| `kelas` | nama, aktif | Nama unik |
| `denah_kursi` | nama, jumlah baris, jumlah kolom, aktif | Dipakai ulang banyak bus |
| `kursi` | denah, nomor (mis. `5A`), baris, kolom | Nomor unik per denah; posisi unik per denah; nomor huruf besar |
| `bus` | nomor polisi, kelas, denah, aktif | Nomor polisi unik |
| `jadwal` | rute, nama, jam berangkat (WIB), hari operasi (1 = Senin ... 7 = Minggu), berlaku dari, berlaku sampai (boleh kosong), aktif | Hari operasi 1 sampai 7; akhir tidak sebelum awal |
| `jadwal_bus` | jadwal, urutan, bus | Bus bergilir tiap hari menurut urutan |
| `perjalanan` | jadwal, rute, bus, tanggal, berangkat, tiba, status (`terjadwal`, `dibatalkan`) | Satu perjalanan per jadwal per tanggal. **Exclusion constraint** `perjalanan_bus_tidak_bentrok`: satu bus tidak di dua perjalanan yang waktunya bertabrakan |
| `perjalanan_kota` | perjalanan, urutan, kota, tiba, berangkat | Salinan jam tiap kota saat perjalanan dibuat |
| `tiket` | perjalanan, nomor kursi, urutan naik, urutan turun, `ruas int4range` (kolom turunan), status (`terkunci`, `terjual`, `kedaluwarsa`, `dibatalkan`), batas kunci | **Exclusion constraint** `tiket_kursi_ruas_tidak_tumpang_tindih` (lihat bawah); kota naik dan turun harus ada di perjalanan itu (foreign key gabungan) |
| `tarif` | kota asal, kota tujuan, kelas, harga, berlaku dari, berlaku sampai | Harga lebih dari nol; asal berbeda dari tujuan; unik per pasangan, kelas, dan tanggal mulai |
| `aturan_layanan` | satu baris: menit kunci kursi, hari masa jual, menit tutup penjualan web, dua batas jam refund, empat persen refund, batas pesanan belum dibayar per pemesan (ditambah di Tahap 2) | Hanya boleh `id = 1`; tiap angka dibatasi rentangnya |
| `masa_jual_khusus` | kota asal, kota tujuan, hari | Unik per pasangan berarah |
| `log_audit` | waktu, pelaku (id, nama, peran), aksi, entitas, id entitas, ringkasan, sebelum, sesudah, alamat IP | Trigger `log_audit_hanya_tambah`: tidak bisa diubah atau dihapus |

**Kursi per ruas (Aturan 1).**

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE tiket ADD CONSTRAINT tiket_kursi_ruas_tidak_tumpang_tindih
  EXCLUDE USING gist (perjalanan_id WITH =, nomor_kursi WITH =, ruas WITH &&)
  WHERE (status IN ('terkunci', 'terjual'));
```

`ruas` dihitung PostgreSQL dari `int4range(urutan_naik, urutan_turun)`, jadi berbentuk `[kota_naik, kota_turun)`. Kursi 5A Medan ke Sidikalang `[1,2)` dan 5A Sidikalang ke Dolok Sanggul `[2,3)` tidak bersinggungan. Kursi 5A Medan ke Dolok Sanggul `[1,3)` bertabrakan dengan keduanya.

Tabel `tiket` di Tahap 1 hanya memuat kolom persediaan kursi; kolom penjualan ditambahkan di Tahap 2 (lihat di bawah). Yang dianggap menempati kursi adalah tiket `terjual`, atau `terkunci` yang batas kuncinya belum lewat. Constraint tidak bisa membaca jam, jadi kunci yang sudah habis dilepas di dalam transaksi yang sama sebelum kursi dikunci lagi (Aturan 2), dan sekali lagi oleh worker.

### Sudah dibuat di Tahap 2

Migrasi `drizzle/0002_penjualan_web.sql` (dari skema) dan `drizzle/0003_batasan_penjualan.sql` (ditulis tangan).

| Tabel | Isi utama | Batasan penting |
| --- | --- | --- |
| `pesanan` | kode booking, kanal (`web`; `loket` untuk Tahap 3), pengguna (kosong bila tamu), nama pemesan, email, telepon, perjalanan, urutan kota naik dan turun, titik naik, titik turun, subtotal, biaya layanan, total, status (`menunggu_bayar`, `terbit`, `kedaluwarsa`, `dibatalkan`, `refund`), batas bayar, hash perangkat, kunci idempoten, versi akses | Kode booking unik dan tanpa karakter yang mudah tertukar; kunci idempoten unik; `total = subtotal + biaya_layanan`; kota naik dan turun harus ada di perjalanan itu; titik naik yang dirujuk tidak bisa dihapus. Harga disalin ke sini (Aturan 6) |
| `tiket` (ditambah kolom) | pesanan, nama penumpang, harga ruas, token QR acak, waktu terbit | Foreign key gabungan ke pesanan: tiket selalu berada di perjalanan dan ruas pesanannya. Token QR unik. Kunci wajib punya batas waktu. **Trigger** `tiket_terbit_setelah_lunas`: status hanya bisa menjadi `terjual` bila pesanannya punya pembayaran `lunas` yang belum ditandai refund (Aturan 3) |
| `pembayaran` | satu baris per percobaan bayar: penyedia (`tiruan`, `midtrans`), metode (`qris`, `va`, `ewallet`; `tunai` untuk Tahap 3), nilai, referensi, id transaksi gateway, status (`menunggu`, `lunas`, `gagal`, `kedaluwarsa`, `dibatalkan`), petunjuk bayar, batas waktu, waktu lunas, sumber konfirmasi (`webhook` atau `cek_status`), catatan cek status | Referensi unik; satu pesanan hanya punya satu percobaan yang masih menunggu; `lunas` wajib punya waktu dan sumber konfirmasi |
| `notifikasi_pembayaran` | tiap notifikasi yang sampai ke webhook, termasuk yang ditolak: penyedia, sidik SHA-256 isi, referensi, tanda tangan sah atau tidak, status menurut gateway, hasil, jumlah diterima | Unik per penyedia dan sidik: notifikasi kembar hanya menaikkan hitungan. Isi mentah tidak disimpan |
| `refund` | pesanan, pembayaran, alasan (`dibatalkan_penumpang`, `dana_terlambat`, `bayar_ganda`, `dibatalkan_po`), dasar, persen, nilai, status (`menunggu`, `diproses`, `selesai`, `gagal`) | Satu pembayaran paling banyak satu refund; nilai tidak melebihi dasar. Tahap 2 hanya menandai; pengembalian dana dikerjakan Keuangan di Tahap 3 |
| `pengiriman` | antrean kiriman e-tiket: pesanan, kanal (`email`, `whatsapp`, `sms`), pemicu (`otomatis`, `kirim_ulang`, `cadangan`), tujuan, status (`antre`, `terkirim`, `gagal`), percobaan, coba berikutnya, galat terakhir | Tiap kanal berdiri sendiri; SMS dibuat sebagai cadangan ketika WhatsApp menyerah (Aturan 8) |
| `peristiwa_pesanan` | riwayat tiap pesanan: jenis (dibuat, pembayaran dimulai, lunas, terbit, kedaluwarsa, dibatalkan, refund, kirim ulang, nilai dari gateway tidak cocok, dana dikembalikan gateway), keterangan, data, waktu | **Trigger** `peristiwa_pesanan_hanya_tambah`: baris tidak bisa diubah |
| `akun_oauth` | penyedia (Google), id pengguna di penyedia, pengguna | Unik per penyedia dan id |
| `gateway_tiruan` | buku besar gateway tiruan: referensi, nilai, metode, status, batas waktu | Hanya dipakai adapter tiruan |
| `pesan_tiruan` | kotak keluar pengirim tiruan: kanal, tujuan, subjek, isi, nama dan ukuran lampiran, berhasil atau gagal | Hanya dipakai adapter tiruan |

**Status pesanan.** Dari delapan status di diagram PRD, lima disimpan di `pesanan.status`. "Pilih kursi" terjadi sebelum pesanan ada (lihat K-100), jadi tidak disimpan. "Naik bus" dan "Tidak hadir" adalah keadaan tiap tiket dan dibuat bersama pindai QR di Tahap 3.

| Dari | Ke | Pemicu |
| --- | --- | --- |
| (belum ada) | `menunggu_bayar` | Penumpang menekan "Lanjut ke pembayaran"; kursi `terkunci` 15 menit |
| `menunggu_bayar` | `terbit` | Pembayaran terkonfirmasi lewat webhook bertanda tangan sah atau cek status ke gateway; tiket menjadi `terjual` |
| `menunggu_bayar` | `kedaluwarsa` | Batas bayar lewat tanpa pembayaran; tiket menjadi `kedaluwarsa` dan kursi kembali dijual |
| `menunggu_bayar` | `dibatalkan` | Dibatalkan penumpang sebelum membayar |
| `kedaluwarsa` | `terbit` | Dana masuk terlambat dan kursi yang sama masih kosong (Aturan 5) |
| `kedaluwarsa` | `refund` | Dana masuk terlambat dan kursinya sudah terjual, busnya sudah berangkat dari kota naik, atau perjalanannya batal: refund 100% |
| `terbit` | `refund` | Dibatalkan penumpang dengan nilai refund lebih dari nol |
| `terbit` | `dibatalkan` | Dibatalkan penumpang dengan nilai refund nol |

Pesanan yang dibatalkan sebelum dibayar tetapi ternyata menerima dana diperlakukan sama dengan pesanan kedaluwarsa. Pembayaran kedua untuk pesanan yang sudah terbit tidak mengubah statusnya; dana kedua dicatat sebagai refund 100% (`bayar_ganda`). Setelah bus berangkat dari kota naik, pesanan tidak bisa dibatalkan lagi.

### Rencana Tahap 3 (belum dibuat)

| Tabel | Isi utama | Catatan |
| --- | --- | --- |
| `tiket` (ditambah kolom) | status naik, waktu pindai | "Naik bus" dan "Tidak hadir" |
| `pindai` | tiket, kru, waktu, hasil, alasan tolak | Manifes dan pindai QR |
| `pesanan`, `pembayaran` (dipakai loket) | kanal `loket`, metode `tunai`, petugas pencatat | Konfirmasi dari petugas yang mencatat uang tunai (Aturan 3) |

## 2. Struktur folder

```
docs/                 PRD, rancangan, keputusan, hasil uji beban
  rujukan/midtrans.md   ringkasan dokumentasi resmi yang dipakai adapter
drizzle/              migrasi SQL (0000 dan 0002 dari skema, 0001 dan 0003 ditulis tangan)
scripts/
  siapkan.mjs           membuat atau melengkapi .env dengan rahasia acak
  uji-beban.ts          uji beban 500 pengguna lewat HTTP (gerbang Tahap 2)
src/
  app/                halaman dan endpoint (App Router)
    (penumpang)/        alur penjualan web: satu kerangka, satu kepala halaman
      page.tsx            beranda: form pencarian
      cari/               hasil pencarian (P-01, P-02)
      pesan/[perjalananId]/       pilih kursi dan titik naik (P-03)
      pesan/[perjalananId]/data/  data penumpang dan ringkasan (P-04, P-05)
      masuk/, daftar/     akun penumpang (P-04)
      pesanan/[kode]/     pembayaran, lalu e-tiket (P-06, P-07); batalkan/ (P-09); unduh/ (PDF)
      cek-pesanan/        buka pesanan sebagai tamu (P-08)
      pesanan-saya/       daftar pesanan akun
      tiruan/             simulator gateway dan kotak keluar pesan (hanya adapter tiruan)
    t/[token]/          tautan tiket dari pesan
    staf/               masuk staf, verifikasi dua langkah, area staf, tanpa akses
    admin/              panel admin: satu folder per data
      <data>/page.tsx     daftar (pencarian, saringan, halaman)
      <data>/baru/        form tambah
      <data>/[id]/        form ubah
      <data>/aksi.ts      server action: pembungkus tipis ke layanan
    api/auth/           Auth.js
    api/sehat/          pemeriksaan kesehatan
    api/webhook/pembayaran/[penyedia]/   notifikasi gateway
  auth.ts             konfigurasi Auth.js
  proxy.ts            pengalihan awal area staf tanpa sesi
  db/                 skema, klien, migrasi, seed, skrip CLI
  server/             semua logika server
    izin.ts             peta izin per peran (satu tempat)
    sesi.ts             aktor dari sesi + basis data, penjaga halaman
    aksi.ts             pembungkus server action
    audit.ts            pencatat log audit
    validasi.ts         pembantu Zod berbahasa Indonesia
    auth/               sandi, TOTP, enkripsi, pembatas laju, alur login staf dan penumpang
    adapter/            antarmuka pembayaran dan pesan; versi tiruan; Midtrans sandbox
    tiket/              QR, PDF, isi pesan, tautan bertanda tangan
    layanan/            satu berkas per data: baca, tulis, aturan PRD
      pencarian.ts, ruas.ts       jadwal, sisa kursi, dan denah per ruas
      pesanan.ts, akses.ts        buat, buka, dan batalkan pesanan; penjaga akses pesanan
      pembayaran.ts               mulai bayar, webhook, cek status, penerbitan tiket
      pengiriman.ts               antrean e-tiket dan cadangan SMS
  komponen/
    ui/                 tombol, isian, tabel, dialog, saringan, pemberitahuan
    merek/              logo, garis rute
    admin/              navigasi, penjaga, keluar
    penumpang/          form pencarian, denah kursi, form pesanan, pembayaran, hitung mundur
  lib/                waktu WIB, rupiah, rentang tanggal, galat, daftar; aturan jual, refund, alamat alur
  worker/             proses worker pekerjaan berkala
tests/
  unit/               fungsi murni dan struktur kode
  integrasi/          layanan + PostgreSQL sungguhan (basis data *_tes)
  e2e/                Playwright pada hasil build (basis data *_e2e)
  penunjang/          membuat ulang basis data tes
```

Aturan lapisan: halaman dan server action tidak pernah menyentuh basis data atau memeriksa izin sendiri. Keduanya memanggil fungsi di `src/server/layanan/`, yang memvalidasi dengan Zod dan bekerja dalam satu transaksi. Layanan staf selalu dimulai dengan `wajibIzin(aktor, ...)` dan menulis log audit di transaksi yang sama. Layanan yang menerima kode booking selalu dimulai dengan `wajibAksesPesanan(pemesan, kode)`: pemilik akun, atau tamu yang sudah membuktikan kode booking ditambah email atau nomor telepon. Halaman tidak pernah mengimpor adapter. Semua ini dijaga `tests/unit/struktur.test.ts`.

## 3. Halaman dan endpoint

### Tahap 1 (sudah dibuat)

| Alamat | Isi | Izin |
| --- | --- | --- |
| `/staf/masuk` | Langkah 1: email dan kata sandi | Publik |
| `/staf/masuk/verifikasi` | Ganti sandi sementara, daftar TOTP, kode verifikasi, kode pemulihan | Pemegang tantangan login |
| `/staf` | Tujuan setelah masuk; admin diteruskan ke panel | Staf |
| `/staf/tanpa-akses` | Penjelasan bila peran tidak punya izin | Publik |
| `/admin` | Ringkasan: keberangkatan berikutnya, perlu perhatian, perubahan terakhir | Admin |
| `/admin/kota`, `/baru`, `/[id]` | Kota dan titik naik | Admin |
| `/admin/rute`, `/baru`, `/[id]` | Rute: urutan kota, waktu tempuh, singgah | Admin |
| `/admin/jadwal`, `/baru`, `/[id]` | Jadwal berulang dengan pratinjau | Admin |
| `/admin/perjalanan` | Perjalanan harian hasil jadwal | Admin |
| `/admin/tarif`, `/baru`, `/[id]` | Tarif per pasangan kota, kelas, tanggal | Admin |
| `/admin/bus`, `/baru`, `/[id]` | Bus | Admin |
| `/admin/denah`, `/baru`, `/[id]` | Denah kursi | Admin |
| `/admin/kelas` | Kelas bus | Admin |
| `/admin/akun`, `/baru`, `/[id]` | Akun staf dan peran | Admin |
| `/admin/aturan` | Aturan layanan | Admin |
| `/admin/audit`, `/[id]` | Log audit | Admin |

| Endpoint | Kegunaan |
| --- | --- |
| `GET, POST /api/auth/*` | Auth.js (sesi, keluar) |
| `GET /api/sehat` | Aplikasi hidup dan basis data terjangkau |
| Server action (POST ke alamat halaman, header `next-action`) | Semua perubahan data panel. Setiap aksi memuat ulang aktor dari basis data dan memeriksa izin di layanan |

### Tahap 2 (sudah dibuat)

"Pemegang akses" berarti pemilik akun yang memesan, atau tamu yang sudah membuktikan kode booking ditambah email atau nomor telepon (lewat halaman cek pesanan atau tautan tiket). Tanpa itu, halaman pesanan hanya menampilkan form cek pesanan, dengan jawaban yang sama untuk pesanan yang tidak ada dan pesanan milik orang lain.

| Alamat | Isi | Izin |
| --- | --- | --- |
| `/` | Beranda: form pencarian (asal, tujuan, tanggal, jumlah penumpang) dan jalur dengan jam berangkat | Publik |
| `/cari` | P-01, P-02: keberangkatan untuk ruas dan tanggal itu; urut jam atau harga; saring waktu dan kelas; sisa kursi untuk ruas yang dicari | Publik |
| `/pesan/[perjalananId]` | P-03: denah kursi untuk ruas itu, titik naik, titik turun | Publik |
| `/pesan/[perjalananId]/data` | P-04, P-05: lanjut sebagai tamu atau masuk; nama tiap penumpang; ringkasan dengan email dan nomor telepon ditampilkan ulang; "Lanjut ke pembayaran" | Publik |
| `/masuk`, `/daftar` | P-04: akun penumpang dengan email dan kata sandi, atau Google bila dikonfigurasi; kembali ke langkah yang ditinggalkan | Publik |
| `/pesanan/[kode]` | P-06: hitung mundur, pilih metode, petunjuk bayar. P-07: setelah lunas menjadi e-tiket dengan QR per penumpang, status kiriman, unduh, kirim ulang | Pemegang akses |
| `/pesanan/[kode]/batalkan` | P-09: nilai refund dan potongannya sebelum disetujui | Pemegang akses |
| `/pesanan/[kode]/unduh` | P-08: e-tiket PDF | Pemegang akses |
| `/cek-pesanan` | P-08: buka pesanan dengan kode booking dan email atau nomor telepon; percobaan dibatasi | Publik |
| `/pesanan-saya` | Daftar pesanan akun | Penumpang yang masuk |
| `/t/[token]` | Tautan tiket dari email, WhatsApp, atau SMS: memeriksa tanda tangan, memberi akses, lalu membuka halaman pesanan | Pemegang tautan |
| `/tiruan/bayar/[referensi]` | Simulator gateway tiruan: bayar, bayar terlambat, gagalkan, kirim notifikasi dua kali | Hanya ada selama gateway tiruan aktif |
| `/tiruan/pesan` | Kotak keluar email, WhatsApp, dan SMS tiruan | Terbuka saat pengembangan; di build produksi hanya admin |

| Endpoint | Kegunaan |
| --- | --- |
| `POST /api/webhook/pembayaran/[penyedia]` | Notifikasi gateway. Isi mentah dan header diserahkan ke adapter untuk verifikasi tanda tangan; tanpa cookie dan tanpa sesi. Jawaban: 200, 401, 404, 413, 503 (K-121) |
| `GET /pesanan/[kode]/unduh` | E-tiket PDF, dibuat saat diminta |
| `GET /t/[token]` | Tautan tiket |
| Server action | Buat pesanan, mulai bayar, periksa pembayaran, kirim ulang, batalkan, buka pesanan tamu, masuk, daftar, masuk dengan Google, keluar, dan tindakan simulator. Semuanya memvalidasi ulang di server. Tidak satu pun menerima "sudah dibayar" dari peramban: "periksa pembayaran" membuat server bertanya ke gateway. Pencarian bukan server action; isinya ada di alamat halaman |

### Rencana tahap berikutnya

| Tahap | Halaman | Endpoint |
| --- | --- | --- |
| 3 Operasional | Layar loket, manifes, pindai QR, ganti bus dan batalkan perjalanan, refund, rekonsiliasi, ekspor manifes | Sinkron pindai tanpa sinyal |

## 4. Pertentangan dan celah di PRD

### Pertentangan PRD dengan prompt

Tidak ditemukan pertentangan langsung. Jam, waktu tempuh, singgah, tarif, peran, dan nilai aturan di prompt cocok dengan PRD. Di beberapa tempat PRD lebih rinci daripada prompt, dan yang diikuti adalah PRD:

- Prompt: "data yang sudah dipakai tiket dinonaktifkan". Tabel "Panel admin" memicunya lebih awal: kota bila sudah dipakai rute, rute bila sudah punya perjalanan, bus bila sudah pernah jalan.

### Celah yang perlu keputusan Anda

Butir bertanda **(aturan bisnis)** menyentuh aturan bisnis. Dipilih jalan yang paling aman dan paling mudah diubah; mohon dikonfirmasi. Butir 1 sampai 16 dari Tahap 1, butir 17 ke atas dari Tahap 2. Belum ada satu pun yang dikonfirmasi pemilik proyek.

1. **(aturan bisnis) Rotasi bus.** PRD menulis satu "bus" per jadwal. Dengan lama perjalanan 8 jam 45 menit, bus yang berangkat dari Kualanamu hari ini berada di Dolok Sanggul besok. Satu bus per jadwal berarti bus harus berpindah tempat sendiri. Jadwal karena itu menerima beberapa bus yang bergilir tiap hari, dan seed membagi enam bus menjadi tiga pasang yang bertukar arah tiap hari. Pola rotasi PO yang sebenarnya perlu dikonfirmasi.
2. **(aturan bisnis) Tarif bertanggal yang tumpang tindih.** PRD menyebut tarif "per tanggal" tetapi tidak menyebut mana yang berlaku bila dua tarif mencakup tanggal yang sama. Dipilih: tarif dengan tanggal mulai paling baru yang berlaku (tarif khusus menimpa tarif dasar).
3. **(aturan bisnis) Tanggal acuan tarif dan masa jual.** Pada jadwal Malam, bus berangkat dari Sidikalang pukul 03.15 hari berikutnya. Tarif dan masa jual dihitung dari tanggal perjalanan (kota pertama) atau dari tanggal berangkat di kota naik? **Dipilih di Tahap 2: tanggal berangkat di kota naik penumpang (WIB)**, untuk pencarian, tarif, masa jual, dan tutup penjualan. Alasannya: itu tanggal yang dicari dan dialami penumpang, dan PRD memakai acuan yang sama untuk tutup penjualan dan refund. Akibatnya, penumpang yang mencari Sidikalang ke Dolok Sanggul untuk tanggal 5 menemukan bus Malam yang meninggalkan Kualanamu tanggal 4.
4. **(aturan bisnis) Masa jual khusus Kualanamu ke Medan.** PRD menyebut pasangannya tanpa arah. Seed mengisinya untuk kedua arah (1 hari).
5. **(aturan bisnis) Jatah kursi per ruas.** Bagian Risiko menyebut "admin bisa membatasi jatah kursi ruas lain", tetapi tidak ada di kebutuhan fungsional, aturan layanan, atau panel admin. Belum dibuat.
6. **Mengubah jadwal yang sudah bertiket.** PRD: penumpang diberi tahu dan boleh refund penuh. Pengirim pesan sudah ada sejak Tahap 2, tetapi pemberitahuan perubahan jadwal dan refund penuhnya belum dibuat (bagian dari ganti bus dan pembatalan perjalanan, O-05, Tahap 3). Sampai itu ada, perjalanan yang sudah punya tiket aktif tidak diubah oleh perubahan jadwal atau rute; admin melihat jumlahnya sebelum dan sesudah menyimpan.
7. **Menghapus jadwal yang sudah bertiket.** PRD: perjalanan harus dibatalkan lebih dulu. Pembatalan perjalanan (O-05) ada di Tahap 3, jadi di Tahap 1 jadwal bertiket hanya bisa ditolak dengan penjelasan.
8. **Titik naik pindah.** PRD: penumpang diberi tahu. Perpindahan dicatat di log audit; pemberitahuan ke penumpang belum dibuat. Sejak Tahap 2, titik naik yang sudah tercatat di pesanan dinonaktifkan, bukan dihapus (Aturan 12). **(aturan bisnis)** Menonaktifkannya diizinkan walaupun masih ada pesanan mendatang yang memakainya: admin diperingatkan jumlahnya sebelum menyetujui, dan e-tiket lama tetap menampilkan titik itu.
9. **(aturan bisnis) Menonaktifkan kota di rute aktif.** PRD tidak mengaturnya. Dipilih: boleh bila tidak ada tiket aktif yang naik atau turun di kota itu; bus tetap lewat, tetapi kota tidak bisa dipilih penumpang.
10. **(aturan bisnis) Nama dan email akun staf.** PRD: yang bisa diubah hanya peran dan status aktif. Diikuti apa adanya, sehingga salah ketik nama berarti membuat akun baru. Mudah dibuka bila diinginkan.
11. **Metode verifikasi dua langkah.** PRD tidak menyebut metodenya. Dipilih kode dari aplikasi autentikator (TOTP) ditambah kode pemulihan, karena tidak bergantung pada pihak ketiga.
12. **Petugas loket dan agen.** PRD menggabungkannya menjadi satu peran. Apakah agen dari luar PO mendapat akses yang sama, dan kota tugas apa yang dipakai agen, perlu dijawab sebelum layar loket dibuat (Tahap 3).
13. **Kelas bus.** Tarif "per kelas" dan bus "punya kelas", tetapi kelas tidak punya baris sendiri di tabel "Panel admin". Dibuat sebagai data kecil di menu Armada.
14. **Status pesanan.** Diagram memuat delapan status, termasuk "Pilih kursi" yang terjadi sebelum pesanan dibuat. **Dipilih di Tahap 2:** "Pilih kursi" bukan status tersimpan; pesanan baru ada saat kursi dikunci. Lima status disimpan di pesanan, dan "Naik bus" serta "Tidak hadir" menjadi keadaan tiap tiket di Tahap 3. Lihat tabel perpindahan status di bagian 1.
15. **Batas penjualan loket.** "Sampai bus meninggalkan kota itu": menurut jam jadwal atau jam berangkat sebenarnya yang dicatat kru? Tahap 3.
16. **Pertanyaan terbuka PRD** (jam dan tarif lapangan, titik naik dan izin bandara, jumlah penumpang, persen refund, biaya gateway, isi manifes, ukuran tim) belum terjawab. Semua nilainya bisa diubah admin tanpa rilis kode.

Dari Tahap 2:

17. **(aturan bisnis) Biaya layanan.** PRD menyebutnya hanya di aturan refund ("100%, termasuk biaya layanan") tanpa angka. Kolomnya ada di pesanan dan ikut dihitung di total serta refund, tetapi nilainya 0. Perlu angka, dan apakah per pesanan atau per kursi.
18. **(aturan bisnis) Batas pesanan belum dibayar.** PRD meminta batas per kontak dan per perangkat tanpa angka. Dipilih 2 pesanan, dihitung terpisah per email, nomor telepon, akun, dan perangkat; admin bisa mengubahnya (1 sampai 20).
19. **(aturan bisnis) Refund tepat di batas.** "Lebih dari 48 jam" 90% dan "24 sampai 48 jam" 75% dibaca apa adanya: tepat 48 jam dan tepat 24 jam sama-sama 75%; satu milidetik di bawah 24 jam 0%.
20. **(aturan bisnis) Pembatalan sebagian.** Tidak ada di PRD, jadi yang bisa dibatalkan hanya seluruh pesanan. Refund dihitung per tiket dan dibulatkan ke bawah ke rupiah penuh.
21. **(aturan bisnis) Batal setelah bus berangkat.** PRD menyamakan "kurang dari 24 jam" dengan "tidak hadir" (0%). Dipilih: setelah bus berangkat dari kota naik, pesanan tidak bisa dibatalkan lagi; penandaan tidak hadir menyusul di Tahap 3.
22. **(aturan bisnis) Pesanan belum dibayar yang dibatalkan, lalu dananya masuk.** Diperlakukan seperti dana terlambat (Aturan 5): kursi dicoba dikunci lagi, tiket terbit bila berhasil, refund 100% bila tidak. Pilihan lain adalah selalu refund.
23. **(aturan bisnis) Dana terlambat untuk bus yang sudah berangkat atau dibatalkan.** Tiket tidak diterbitkan walaupun kursinya kosong; dananya ditandai refund 100%.
24. **Kontak layanan pelanggan.** PRD: tamu memperbaiki salah email atau nomor lewat layanan pelanggan. Nomor atau alamatnya tidak ada di PRD, jadi halaman e-tiket baru menyebut jalannya tanpa kontak. Alat staf untuk mengganti kontak pesanan belum ada (Tahap 3).
25. **Atur ulang kata sandi penumpang.** Tidak ada di PRD dan belum dibuat. Penumpang yang lupa sandi masih bisa membuka pesanannya sebagai tamu lewat cek pesanan. Email pendaftar juga belum diverifikasi.
26. **Pesanan tamu dan akun.** Pesanan yang dibuat sebagai tamu tidak otomatis masuk ke "Pesanan saya" bila orang itu kemudian mendaftar dengan email yang sama, karena email pendaftar belum diverifikasi.
27. **Pemberitahuan selain e-tiket.** Yang dikirim baru e-tiket (otomatis dan kirim ulang). Pesan untuk pembatalan, refund, dan kunci yang habis belum ada; PRD hanya mewajibkan e-tiket (P-07) dan pengingat (P-10, di luar Tahap 2).
28. **Penyedia email, WhatsApp, dan SMS.** PRD tidak menyebut penyedianya. Yang ada baru antarmuka dan pengirim tiruan; pengirim sungguhan menunggu pilihan penyedia dan templat WhatsApp yang disetujui.
29. **Midtrans.** Adapter sandbox ditulis dari dokumentasi resmi dan diuji dengan jawaban tiruan, tetapi belum pernah dijalankan terhadap sandbox sungguhan karena belum ada kunci. Metode yang diaktifkan (QRIS, bank virtual account, e-wallet yang mana), biaya gateway, dan pengembalian dana lewat gateway perlu keputusan sebelum percontohan.
30. **Lama akses tamu.** Setelah membuktikan kode booking dan kontak, tamu bisa membuka pesanan itu 24 jam di peramban yang sama. Percobaan cek pesanan dibatasi 5 per kode booking dan 10 per alamat IP tiap 15 menit; kirim ulang tiket 3 kali per 15 menit. Semua angka ini usulan.
31. **Target kecepatan dan kapasitas.** Pencarian di bawah 2 detik diukur dengan jaringan 4G tiruan di mesin pengembang, belum di jaringan seluler dan server sungguhan. Uji 500 pengguna membuktikan nol kursi ganda; waktu jawab saat serbuan serentak pada satu proses aplikasi 4,6 sampai 7,3 detik (lihat [UJI-BEBAN.md](UJI-BEBAN.md)). PRD tidak memberi target waktu jawab untuk keadaan itu.

### Temuan teknis yang memengaruhi tahap berikutnya

- **Dua pembeli bersamaan.** Bila dua transaksi menulis ruas yang tumpang tindih pada saat yang benar-benar sama, PostgreSQL menolak salah satunya dengan pelanggaran exclusion constraint (`23P01`) atau, bila keduanya saling menunggu, sebagai kebuntuan (`40P01`) setelah sekitar satu detik. Hasilnya sama: hanya satu tiket tersimpan. Sejak Tahap 2 pembuatan pesanan diurutkan dengan kunci advisory per perjalanan, sehingga kedua galat itu hampir tidak pernah muncul; bila muncul, keduanya diterjemahkan menjadi "kursi baru saja diambil orang lain". Penjualan loket di Tahap 3 harus lewat jalur yang sama.
- **Ruas terbalik.** Kota turun sebelum kota naik sudah ditolak saat PostgreSQL menghitung kolom `ruas` (galat `22000`), sebelum `CHECK` diperiksa.
- **Tiket terjual tanpa pembayaran lunas ditolak basis data.** Trigger `tiket_terbit_setelah_lunas` berlaku untuk semua jalur, jadi penjualan tunai di loket (Tahap 3) harus mencatat baris pembayaran `tunai` berstatus lunas lebih dulu, lewat pintu yang sama dengan pembayaran web.
- **Refund baru berupa catatan.** Baris `refund` berstatus `menunggu` belum punya layar pengerjaan; itu O-07 di Tahap 3. Status `dikembalikan` dari gateway baru dicatat di riwayat pesanan.
- **Tanpa worker, pesanan yang ditinggalkan tidak berubah status.** Kursinya tetap bisa dibeli orang lain (kunci yang habis dianggap kosong), tetapi status `kedaluwarsa` dan pengulangan kiriman e-tiket bergantung pada worker. Worker harus ikut dipantau saat rilis.
