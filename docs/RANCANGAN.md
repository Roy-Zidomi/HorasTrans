# Rancangan

> **Catatan untuk pemilik proyek.** Pesan "Rancangan disetujui" tiba tanpa rancangannya terlihat di sesi kerja Tahap 1. Dokumen ini adalah rancangan yang ditulis ulang dari `docs/PRD.docx` dan prompt proyek, lalu dipakai untuk membangun Tahap 1. Mohon dicocokkan dengan rancangan yang Anda setujui; bila ada yang berbeda, beri tahu bagian mana.

Isi: (1) skema basis data, (2) struktur folder, (3) halaman dan endpoint, (4) pertentangan dan celah di PRD.

Keputusan teknis kecil beserta alasannya ada di [KEPUTUSAN.md](KEPUTUSAN.md).

## 1. Skema basis data

PostgreSQL 18, Drizzle ORM. Sumber kebenaran: `src/db/skema.ts` dan migrasi di `drizzle/`. Batasan yang tidak bisa dinyatakan Drizzle ditulis tangan di `drizzle/0001_batasan_khusus.sql`.

Aturan umum: uang `integer` rupiah; waktu `timestamptz` (UTC); tanggal tanpa jam berarti tanggal WIB; nama tabel dan kolom memakai istilah PRD.

### Sudah dibuat di Tahap 1

| Tabel | Isi utama | Batasan penting |
| --- | --- | --- |
| `pengguna` | nama, email (huruf kecil, unik), telepon, hash sandi, peran (`penumpang`, `loket`, `kru`, `admin`, `keuangan`), kota tugas, aktif, rahasia TOTP terenkripsi, `versi_sesi` | Trigger `pengguna_admin_terakhir`: admin aktif terakhir tidak bisa dihapus, dinonaktifkan, atau diturunkan |
| `kode_pemulihan` | hash kode pemulihan verifikasi dua langkah, kapan dipakai | Hanya hash yang disimpan |
| `tantangan_masuk` | jembatan langkah 1 dan 2 login: hash token, tahap, percobaan, lulus, dipakai, kedaluwarsa | Token unik; sekali pakai |
| `batas_laju` | penghitung percobaan per kunci (login; cek pesanan di Tahap 2) | |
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
| `aturan_layanan` | satu baris: menit kunci kursi, hari masa jual, menit tutup penjualan web, dua batas jam refund, empat persen refund | Hanya boleh `id = 1`; tiap angka dibatasi rentangnya |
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

Tabel `tiket` di Tahap 1 hanya memuat kolom persediaan kursi. Batasan ini sudah bisa diuji dan sudah dipakai penjaga panel admin ("jumlah tiket yang terkena").

### Rencana Tahap 2 dan 3 (belum dibuat)

| Tabel | Isi utama | Catatan |
| --- | --- | --- |
| `pesanan` | kode booking, pengguna (kosong bila tamu), email, telepon, total, batas bayar, status, kanal (web atau loket), petugas | Harga disalin ke pesanan (Aturan 6) |
| `tiket` (ditambah kolom) | pesanan, nama penumpang, harga, titik naik, titik turun, token QR acak, status naik, waktu terbit | Tiket terbit hanya setelah pembayaran terkonfirmasi (Aturan 3) |
| `pembayaran` | pesanan, metode, nilai, referensi gateway, status, waktu konfirmasi | Unik per referensi gateway supaya webhook idempoten (Aturan 4) |
| `notifikasi_webhook` | id notifikasi gateway, isi mentah, tanda tangan sah, waktu diproses | Notifikasi yang sama tidak diproses dua kali |
| `refund` | pembayaran, nilai, persen, alasan, status | |
| `pengiriman` | tiket, kanal (email, WhatsApp, SMS), status, percobaan | Kegagalan satu kanal tidak menghentikan kanal lain (Aturan 8) |
| `akun_oauth` | pengguna, penyedia (Google), id penyedia | Login Google untuk penumpang |
| `pindai` (Tahap 3) | tiket, kru, waktu, hasil, alasan tolak | Manifes dan pindai QR |

## 2. Struktur folder

```
docs/                 PRD, rancangan, keputusan
drizzle/              migrasi SQL (0000 dari skema, 0001 ditulis tangan) dan catatannya
scripts/siapkan.mjs   membuat .env dengan rahasia acak
src/
  app/                halaman dan endpoint (App Router)
    page.tsx            beranda sementara
    staf/               masuk staf, verifikasi dua langkah, area staf, tanpa akses
    admin/              panel admin: satu folder per data
      <data>/page.tsx     daftar (pencarian, saringan, halaman)
      <data>/baru/        form tambah
      <data>/[id]/        form ubah
      <data>/aksi.ts      server action: pembungkus tipis ke layanan
    api/auth/           Auth.js
    api/sehat/          pemeriksaan kesehatan
  auth.ts             konfigurasi Auth.js
  proxy.ts            pengalihan awal area staf tanpa sesi
  db/                 skema, klien, migrasi, seed, skrip CLI
  server/             semua logika server
    izin.ts             peta izin per peran (satu tempat)
    sesi.ts             aktor dari sesi + basis data, penjaga halaman
    aksi.ts             pembungkus server action
    audit.ts            pencatat log audit
    validasi.ts         pembantu Zod berbahasa Indonesia
    auth/               sandi, TOTP, enkripsi, pembatas laju, alur login
    layanan/            satu berkas per data: baca, tulis, aturan PRD
  komponen/
    ui/                 tombol, isian, tabel, dialog, saringan, pemberitahuan
    merek/              logo, garis rute
    admin/              navigasi, penjaga, keluar
  lib/                waktu WIB, rupiah, rentang tanggal, galat, daftar
  worker/             proses worker pekerjaan berkala
tests/
  unit/               fungsi murni
  integrasi/          layanan + PostgreSQL sungguhan (basis data *_tes)
  e2e/                Playwright pada hasil build (basis data *_e2e)
  penunjang/          membuat ulang basis data tes
```

Aturan lapisan: halaman dan server action tidak pernah menyentuh basis data atau memeriksa izin sendiri. Keduanya memanggil fungsi di `src/server/layanan/`, yang selalu dimulai dengan `wajibIzin(aktor, ...)`, memvalidasi dengan Zod, bekerja dalam satu transaksi, dan menulis log audit di transaksi yang sama.

## 3. Halaman dan endpoint

### Tahap 1 (sudah dibuat)

| Alamat | Isi | Izin |
| --- | --- | --- |
| `/` | Beranda sementara: jalur dan jam berangkat | Publik |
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

### Rencana tahap berikutnya

| Tahap | Halaman | Endpoint |
| --- | --- | --- |
| 2 Penjualan web | Cari perjalanan, pilih jam, pilih kursi, masuk atau tamu, data penumpang, bayar, sukses dan e-tiket, cek pesanan, pesanan saya, batalkan | `POST /api/webhook/pembayaran` (tanda tangan diverifikasi, idempoten), unduh tiket |
| 3 Operasional | Layar loket, manifes, pindai QR, ganti bus dan batalkan perjalanan, refund, rekonsiliasi, ekspor manifes | Sinkron pindai tanpa sinyal |

## 4. Pertentangan dan celah di PRD

### Pertentangan PRD dengan prompt

Tidak ditemukan pertentangan langsung. Jam, waktu tempuh, singgah, tarif, peran, dan nilai aturan di prompt cocok dengan PRD. Di beberapa tempat PRD lebih rinci daripada prompt, dan yang diikuti adalah PRD:

- Prompt: "data yang sudah dipakai tiket dinonaktifkan". Tabel "Panel admin" memicunya lebih awal: kota bila sudah dipakai rute, rute bila sudah punya perjalanan, bus bila sudah pernah jalan.

### Celah yang perlu keputusan Anda

Butir bertanda **(aturan bisnis)** menyentuh aturan bisnis. Untuk Tahap 1 dipilih jalan yang paling aman dan paling mudah diubah; mohon dikonfirmasi sebelum Tahap 2.

1. **(aturan bisnis) Rotasi bus.** PRD menulis satu "bus" per jadwal. Dengan lama perjalanan 8 jam 45 menit, bus yang berangkat dari Kualanamu hari ini berada di Dolok Sanggul besok. Satu bus per jadwal berarti bus harus berpindah tempat sendiri. Jadwal karena itu menerima beberapa bus yang bergilir tiap hari, dan seed membagi enam bus menjadi tiga pasang yang bertukar arah tiap hari. Pola rotasi PO yang sebenarnya perlu dikonfirmasi.
2. **(aturan bisnis) Tarif bertanggal yang tumpang tindih.** PRD menyebut tarif "per tanggal" tetapi tidak menyebut mana yang berlaku bila dua tarif mencakup tanggal yang sama. Dipilih: tarif dengan tanggal mulai paling baru yang berlaku (tarif khusus menimpa tarif dasar).
3. **(aturan bisnis) Tanggal acuan tarif dan masa jual.** Pada jadwal Malam, bus berangkat dari Sidikalang pukul 03.15 hari berikutnya. Tarif dan masa jual dihitung dari tanggal perjalanan (kota pertama) atau dari tanggal berangkat di kota naik? Belum dipakai di Tahap 1; harus diputuskan sebelum harga dihitung di Tahap 2.
4. **(aturan bisnis) Masa jual khusus Kualanamu ke Medan.** PRD menyebut pasangannya tanpa arah. Seed mengisinya untuk kedua arah (1 hari).
5. **(aturan bisnis) Jatah kursi per ruas.** Bagian Risiko menyebut "admin bisa membatasi jatah kursi ruas lain", tetapi tidak ada di kebutuhan fungsional, aturan layanan, atau panel admin. Belum dibuat.
6. **Mengubah jadwal yang sudah bertiket.** PRD: penumpang diberi tahu dan boleh refund penuh. Pemberitahuan dan refund baru ada di Tahap 2 dan 3. Sampai itu ada, perjalanan yang sudah punya tiket aktif tidak diubah oleh perubahan jadwal atau rute; admin melihat jumlahnya sebelum dan sesudah menyimpan.
7. **Menghapus jadwal yang sudah bertiket.** PRD: perjalanan harus dibatalkan lebih dulu. Pembatalan perjalanan (O-05) ada di Tahap 3, jadi di Tahap 1 jadwal bertiket hanya bisa ditolak dengan penjelasan.
8. **Titik naik pindah.** PRD: penumpang diberi tahu. Tahap 1 mencatat perpindahan di log audit; pemberitahuan menyusul bersama adapter pesan.
9. **(aturan bisnis) Menonaktifkan kota di rute aktif.** PRD tidak mengaturnya. Dipilih: boleh bila tidak ada tiket aktif yang naik atau turun di kota itu; bus tetap lewat, tetapi kota tidak bisa dipilih penumpang.
10. **(aturan bisnis) Nama dan email akun staf.** PRD: yang bisa diubah hanya peran dan status aktif. Diikuti apa adanya, sehingga salah ketik nama berarti membuat akun baru. Mudah dibuka bila diinginkan.
11. **Metode verifikasi dua langkah.** PRD tidak menyebut metodenya. Dipilih kode dari aplikasi autentikator (TOTP) ditambah kode pemulihan, karena tidak bergantung pada pihak ketiga.
12. **Petugas loket dan agen.** PRD menggabungkannya menjadi satu peran. Apakah agen dari luar PO mendapat akses yang sama, dan kota tugas apa yang dipakai agen, perlu dijawab sebelum layar loket dibuat (Tahap 3).
13. **Kelas bus.** Tarif "per kelas" dan bus "punya kelas", tetapi kelas tidak punya baris sendiri di tabel "Panel admin". Dibuat sebagai data kecil di menu Armada.
14. **Status pesanan.** Diagram memuat delapan status, termasuk "Pilih kursi" yang terjadi sebelum pesanan dibuat. Apakah itu status tersimpan, diputuskan di Tahap 2.
15. **Batas penjualan loket.** "Sampai bus meninggalkan kota itu": menurut jam jadwal atau jam berangkat sebenarnya yang dicatat kru? Tahap 3.
16. **Pertanyaan terbuka PRD** (jam dan tarif lapangan, titik naik dan izin bandara, jumlah penumpang, persen refund, biaya gateway, isi manifes, ukuran tim) belum terjawab. Semua nilainya bisa diubah admin tanpa rilis kode.

### Temuan teknis yang memengaruhi tahap berikutnya

- **Dua pembeli bersamaan.** Bila dua transaksi menulis ruas yang tumpang tindih pada saat yang benar-benar sama, PostgreSQL menolak salah satunya dengan pelanggaran exclusion constraint (`23P01`) atau, bila keduanya saling menunggu, sebagai kebuntuan (`40P01`) setelah sekitar satu detik. Hasilnya sama: hanya satu tiket tersimpan. Kode penguncian kursi di Tahap 2 harus memperlakukan keduanya sebagai "kursi sudah diambil orang lain".
- **Ruas terbalik.** Kota turun sebelum kota naik sudah ditolak saat PostgreSQL menghitung kolom `ruas` (galat `22000`), sebelum `CHECK` diperiksa.
