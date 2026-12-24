# Horas Trans

Aplikasi web pemesanan tiket bus untuk satu perusahaan otobus: Kualanamu, Medan, Sidikalang, dan Dolok Sanggul, kursi dijual per ruas. Dibangun bertahap dari [docs/PRD.docx](docs/PRD.docx) (salinan Markdown: [docs/PRD.md](docs/PRD.md)).

**Tahap 1 (Fondasi), Tahap 2 (Penjualan web), dan Tahap 3 (Operasional) selesai.** Penumpang bisa mencari jadwal, memilih kursi per ruas, memesan sebagai tamu atau dengan akun, membayar, menerima e-tiket, membuka lagi pesanannya, dan membatalkannya dengan nilai refund yang terlihat lebih dulu. Petugas loket dan agen menjual tunai dari stok kursi yang sama dan mencetak tiket. Kru membuka manifes perjalanan yang ditugaskan kepadanya dan memindai QR dengan kamera ponsel. Admin mengelola data master, mengganti bus, dan membatalkan perjalanan. Keuangan mencatat refund dan setoran kas, lalu merekonsiliasi tiap hari. Pembayaran dan pengiriman pesan memakai versi tiruan: tidak ada uang yang berpindah dan tidak ada pesan yang sampai ke orang.

- Rancangan, skema, dan celah PRD: [docs/RANCANGAN.md](docs/RANCANGAN.md)
- Keputusan teknis: [docs/KEPUTUSAN.md](docs/KEPUTUSAN.md)
- Uji beban 500 pengguna dan hasilnya: [docs/UJI-BEBAN.md](docs/UJI-BEBAN.md)
- Simulasi satu hari penuh dan hasilnya: [docs/SIMULASI-HARI.md](docs/SIMULASI-HARI.md)
- Rujukan Midtrans yang dipakai adapter: [docs/rujukan/midtrans.md](docs/rujukan/midtrans.md)

## Menjalankan di komputer sendiri

Perlu Node.js 24 atau lebih baru dan Docker.

```bash
npm install
npm run siapkan      # membuat .env dengan rahasia acak, atau melengkapi .env yang sudah ada
npm run db:up        # PostgreSQL 18 lewat Docker, hanya terbuka di 127.0.0.1:54329
npm run db:migrate   # membuat tabel, exclusion constraint, dan trigger
npm run db:seed      # data contoh + satu akun per peran
npm run dev          # http://localhost:3000
npm run worker       # di terminal kedua: lepas kunci kursi, cek pembayaran, kirim e-tiket
```

`npm run db:seed` menampilkan email dan kata sandi acak tiap akun contoh **satu kali** di terminal. Catat yang Anda perlukan. Untuk mengulang dari awal: `npm run db:seed -- --ulang` (mengosongkan semua tabel lalu mengisi lagi).

Yang sudah menjalankan tahap sebelumnya: cukup `npm install` (Tahap 3 menambah paket `jsqr`), `npm run siapkan` (menambah variabel baru tanpa mengubah yang lama), lalu `npm run db:migrate` (Tahap 3 menambah migrasi 0004 dan 0005). Tahap 3 tidak menambah variabel lingkungan.

### Mencoba penjualan web

1. Buka `http://localhost:3000`. Pilih kota asal, kota tujuan, dan tanggal, lalu tekan "Cari jadwal". Kualanamu ke Medan baru dijual sehari sebelum berangkat; ruas lain 30 hari.
2. Pilih jam berangkat, lalu kursi (paling banyak 4), titik naik, dan titik turun.
3. Lanjut sebagai tamu, atau masuk dulu lewat tautan "Masuk" atau "daftar"; kursi yang dipilih tidak hilang. Akun contohnya `penumpang@horastrans.test`.
4. Isi nama penumpang, periksa ringkasan (email dan nomor telepon ditampilkan ulang), lalu tekan "Lanjut ke pembayaran". Saat itu kursi dikunci 15 menit.
5. Pilih metode pembayaran. Di halaman pesanan ada tautan "Buka simulator pembayaran": tekan "Bayar sekarang" di sana. Halaman pesanan berubah sendiri menjadi e-tiket dengan kode QR per penumpang.
6. E-tiket "dikirim" lewat email dan WhatsApp tiruan. Baca isinya di `http://localhost:3000/tiruan/pesan`.

Hal lain yang bisa dicoba:

| Yang dicoba | Caranya |
| --- | --- |
| Cek pesanan sebagai tamu | `/cek-pesanan`, isi kode booking dan email atau nomor telepon |
| Unduh atau kirim ulang e-tiket | Tombol di halaman pesanan |
| Batalkan pesanan | Tautan "Batalkan pesanan" di halaman pesanan; nilai refund tampil sebelum disetujui |
| Dua orang berebut kursi | Buka dua jendela (satu jendela samaran), pilih kursi yang sama, tekan "Lanjut ke pembayaran" di keduanya |
| Kunci habis | Biarkan pesanan 15 menit tanpa dibayar dengan worker berjalan; kursinya bisa dipesan lagi |
| Dana terlambat | Setelah batas bayar lewat, tekan "Bayar walau batas waktu lewat" di simulator |
| Webhook dobel | Tekan "Kirim notifikasi dua kali" di simulator; tiket tetap satu |
| Pembayaran ditolak | Tekan "Gagalkan pembayaran" di simulator, lalu pilih metode lagi |
| Email gagal terkirim | Pesan dengan email yang memuat `+gagal`, misalnya `nama+gagal@contoh.com` |
| WhatsApp gagal, beralih ke SMS | Pesan dengan nomor berakhiran `0000`; berakhiran `00000` menggagalkan SMS juga |

### Masuk ke panel admin

1. Buka `http://localhost:3000/staf/masuk`, masuk dengan `admin@horastrans.test` dan kata sandi dari terminal.
2. Pada login pertama, pindai kode QR dengan aplikasi autentikator (Google Authenticator, Microsoft Authenticator, Authy) dan masukkan 6 angkanya.
3. Simpan delapan kode pemulihan yang ditampilkan. Kode itu tidak ditampilkan lagi.

Akun loket, kru, dan keuangan masuk dengan cara yang sama, masing-masing dengan verifikasi dua langkahnya sendiri, lalu langsung dibawa ke layar kerjanya.

### Mencoba layar operasional

Urutan ini mengikuti satu tiket dari loket sampai rekonsiliasi. Tiap akun paling mudah dibuka di jendela peramban yang berbeda (atau jendela samaran), karena satu peramban hanya memegang satu sesi.

| Langkah | Akun | Caranya |
| --- | --- | --- |
| Jual tunai | `loket@horastrans.test` | `/loket`: pilih asal, tujuan, dan tanggal hari ini, lalu "Pilih kursi". Pilih kursi, isi nama pembeli, nomor WhatsApp, nama penumpang, dan uang diterima, lalu "Terima uang dan terbitkan tiket". Kembalian tampil di panel hasil |
| Cetak tiket | loket | "Cetak tiket" di panel hasil; satu lembar per penumpang dengan QR. Penjualan hari itu ada di tab "Penjualan saya" |
| Kursi tertutup di web | tanpa akun | Cari ruas dan tanggal yang sama di `/`; kursi tadi tampil terisi |
| Tugaskan kru | `admin@horastrans.test` | Menu Perjalanan, buka perjalanan tadi, centang "Kru Bus Contoh", "Simpan kru" |
| Manifes | `kru@horastrans.test` | `/kru` menampilkan perjalanan yang ditugaskan. Manifesnya memuat penumpang naik dan turun di tiap kota, "Unduh CSV", dan "Cetak" |
| Pindai QR | kru | "Pindai tiket", lalu "Nyalakan kamera" dan arahkan ke QR pada lembar tiket atau e-tiket. Memindai QR yang sama lagi ditolak dengan alasan "sudah dipakai". Pemindaian dibuka 6 jam sebelum berangkat |
| Ganti bus | admin | Di halaman perjalanan: pilih "Bus pengganti", isi alasan, "Ganti bus". Untuk melihat penumpang yang belum mendapat kursi, buat dulu bus dengan denah yang lebih kecil di menu Armada dan jual kursi di baris yang tidak ada di denah itu |
| Batalkan perjalanan | admin | Di halaman perjalanan: isi "Alasan pembatalan", "Batalkan perjalanan". Semua pesanan lunasnya masuk daftar refund |
| Ubah atau batalkan pesanan | admin | Menu Pesanan: cari kode booking, nama, email, atau telepon. Di rinciannya: "Simpan kontak", "Simpan nama", "Pindah jadwal" (keberangkatan bertarif sama), dan "Batalkan pesanan" dengan alasan. Setiap perubahan dikabarkan ke pemesan dan masuk log audit |
| Ubah jam berangkat | admin | Di halaman perjalanan yang sudah bertiket: isi "Jam berangkat baru" dan "Alasan ubah jam". Pemesannya diberi tahu dan boleh membatalkan dengan refund penuh |
| Refund | `keuangan@horastrans.test` | Tab "Refund": "Catat terkirim" (saluran dan nomor bukti) atau "Gagal" |
| Setoran dan rekonsiliasi | keuangan | Tab "Rekonsiliasi": pilih petugas, "Isi kekurangan", "Catat setoran". Selisih menjadi Rp0 bila gateway, kas loket, dan sistem cocok. Hari yang sudah lewat bisa ditutup |

Pemberitahuan ke penumpang (ganti bus, kursi pengganti, pembatalan, refund terkirim) bisa dibaca di `/tiruan/pesan`.

Kamera hanya menyala di alamat HTTPS atau `localhost`. Untuk mencoba pemindai dari ponsel ke komputer pengembang diperlukan tunnel HTTPS; tanpa itu, pakai kamera komputer di `localhost`, isian "Isi kode QR", atau tombol "Naik" di manifes.

### Worker

Pekerjaan berkala berjalan sebagai proses terpisah. Tanpa worker aplikasi tetap benar (kunci yang habis dianggap kosong, dan e-tiket dikirim begitu pembayaran masuk), tetapi pesanan yang ditinggalkan tidak berubah status dan kiriman yang gagal tidak diulang.

```bash
npm run worker               # berjalan terus
npm run worker -- --sekali   # menjalankan semua tugas satu kali lalu keluar
```

| Tugas | Selang | Kegunaan |
| --- | --- | --- |
| lepas-kunci | 30 detik | Melepas kursi pesanan yang batas bayarnya lewat, setelah bertanya sekali lagi ke gateway |
| cek-pembayaran | 60 detik | Menanyakan status pembayaran yang notifikasinya mungkin tidak sampai, termasuk dana terlambat |
| kirim-tiket | 20 detik | Mengirim dan mengulang kiriman e-tiket; WhatsApp yang gagal diganti SMS |
| perpanjang-perjalanan | 1 jam | Menyiapkan perjalanan 90 hari ke depan |
| pengingat | 5 menit | P-10: mengantrekan pengingat 24 jam dan 3 jam sebelum berangkat; dikirim tugas kirim-tiket |
| teruskan-peringatan | 60 detik | Mengirim peringatan sistem yang baru ke saluran jaga (`ADAPTER_PERINGATAN`) |
| periksa-arsip | 5 menit | Mencatat peringatan bila arsip cadangan basis data macet; diam bila arsip tidak diaktifkan |
| bersihkan-login | 30 menit | Membuang sisa tantangan login dan penghitung percobaan |

Tiap tugas mencatat kapan terakhir selesai. `GET /api/sehat/worker` menjawab 503 bila ada tugas yang terlambat, dan halaman **Pemantauan** di panel admin menampilkannya.

### Pemantauan dan log

- `/admin/pemantauan`: keadaan worker, pesan ke penumpang, webhook pembayaran, arsip cadangan, dan peringatan yang belum ditangani. Untuk memunculkan peringatan saat mencoba: pesan dengan email yang memuat `+gagal` dan nomor telepon berakhiran `00000` (pengirim tiruan menggagalkannya), bayar, lalu jalankan worker sampai kirimannya menyerah.
- Log server satu baris JSON per kejadian dan tidak memuat nama, email, nomor telepon, atau token.

### Jadwal yang dijual di web

Di **Jadwal**, tiap jadwal bisa dijadikan "Hanya loket". Jadwal itu hilang dari pencarian web tetapi tetap dijual di `/loket`. Percontohan menjual jadwal Pagi dari kedua arah saja.

### Pindai tanpa sinyal (O-06)

Halaman `/luring` menyimpan dirinya dan manifes ke ponsel, lalu memindai tanpa server. Penyimpanan halaman hanya aktif pada hasil build, jadi untuk mencobanya:

```bash
npm run build && npm run start
```

1. Masuk sebagai kru, buka perjalanan yang ditugaskan, pilih **Simpan untuk tanpa sinyal**, tunggu "Halaman ini bisa dibuka tanpa sinyal".
2. Di alat pengembang peramban pilih Network, Offline, lalu muat ulang. Halaman tetap terbuka.
3. Pindai atau isi kode QR; pindaian menumpuk di ponsel.
4. Kembalikan sambungan: pindaian terkirim sendiri dan server memeriksa ulang.

Dengan `npm run dev` halaman tetap bekerja selama tabnya terbuka, tetapi tidak bisa dimuat ulang tanpa sambungan.

### Midtrans sandbox (opsional)

Bawaan aplikasi adalah gateway tiruan. Adapter Midtrans hanya mengenal alamat sandbox dan menolak kunci produksi. Adapter ini ditulis dari dokumentasi resmi (lihat [docs/rujukan/midtrans.md](docs/rujukan/midtrans.md)) dan diuji dengan jawaban tiruan, tetapi **belum pernah dijalankan terhadap sandbox sungguhan**.

1. Isi di `.env`: `ADAPTER_PEMBAYARAN=midtrans`, `MIDTRANS_SERVER_KEY` (berawalan `SB-Mid-server-`), dan `MIDTRANS_SIGNATURE_KEY` bila akun Anda memilikinya.
2. Midtrans harus bisa menjangkau webhook `<alamat publik>/api/webhook/pembayaran/midtrans`. Di komputer sendiri itu berarti memakai tunnel dan mengisi `MIDTRANS_URL_NOTIFIKASI`.

## Tes

```bash
npm run test:unit        # fungsi murni: waktu WIB, rupiah, refund, alamat alur, adapter, struktur kode
npm run test:integrasi   # layanan + PostgreSQL sungguhan (basis data horastrans_tes)
npm test                 # keduanya
npm run simulasi:hari    # gerbang Tahap 3: satu hari penuh sampai rekonsiliasi, dengan laporan
npm run test:e2e         # Playwright pada hasil build (basis data horastrans_e2e)
npm run uji:beban        # 500 pengguna bersamaan lewat HTTP (basis data horastrans_beban)
npm run uji:pemulihan    # latihan pemulihan basis data dari cadangan, sekitar 12 menit (Docker)
npm run uji:log-caddy    # log akses Caddy tanpa token tautan, kueri, dan alamat pengunjung utuh (Docker)
npm run typecheck
npm run lint
```

Tes integrasi, end-to-end, dan uji beban memerlukan `npm run db:up`. Semuanya membuat ulang basis datanya sendiri dan tidak menyentuh basis data kerja. Sebelum `test:e2e` pertama kali: `npx playwright install chromium`. `test:e2e` dan `uji:beban` sama-sama menjalankan `next build`, jadi jangan dijalankan bersamaan, dan hentikan dulu `npm run start` yang sedang berjalan.

Tes end-to-end ditutup dengan pemeriksaan log server (`tests/e2e/.server.log`): galat yang tidak terlihat dari peramban, misalnya galat prerender Next.js, ikut menggagalkan tes. Galat di konsol peramban dan galat halaman yang tidak ditangkap juga menggagalkan tes (`tests/e2e/uji.ts`).

Tes pindai QR di Playwright memakai kamera tiruan Chromium: video berisi QR tiket yang baru dijual diputar sebagai kamera (`tests/e2e/kamera-tiruan.ts`).

Nama tes memuat ID kebutuhan PRD (misalnya `P-03`, `O-03`, `O-07`) atau nomor aturan (`Aturan 1` sampai `Aturan 12`).

## Cadangan dan rilis

Belum ada yang dirilis. Persiapannya:

- [docs/CADANGAN.md](docs/CADANGAN.md): cara cadangan bekerja, cara memulihkan, dan hasil latihan pemulihan.
- [docs/RILIS.md](docs/RILIS.md): langkah memasang di server dengan `deploy/docker-compose.produksi.yml`.
- [docs/DAFTAR-PERIKSA-RILIS.md](docs/DAFTAR-PERIKSA-RILIS.md): yang harus selesai dan dijawab PO sebelum penjualan dibuka.
- [docs/panduan/](docs/panduan/): panduan singkat untuk admin, petugas loket, dan kru.

Memperbarui salinan lama: `npm install`, lalu `npm run db:migrate` (migrasi `0006_kesiapan_rilis`). Variabel baru di `.env`: `ADAPTER_PERINGATAN` dan `URL_WEBHOOK_PERINGATAN`, keduanya boleh kosong.

## Perintah lain

| Perintah | Kegunaan |
| --- | --- |
| `npm run db:generate` | Membuat migrasi baru dari perubahan `src/db/skema.ts` |
| `npm run db:down` | Menghentikan PostgreSQL lokal (data tetap ada di volume Docker) |
| `npm run build` lalu `npm run start` | Menjalankan hasil build produksi |

## Variabel lingkungan

Lihat [.env.example](.env.example). Yang wajib: `DATABASE_URL`, `AUTH_SECRET`, `KUNCI_ENKRIPSI`, `URL_APLIKASI`. Jangan menaruh kunci asli di repo.

- `KUNCI_ENKRIPSI` mengenkripsi rahasia verifikasi dua langkah di basis data. Bila kunci ini diganti, semua staf harus mendaftar ulang verifikasi dua langkah (admin bisa mengatur ulang lewat menu Akun staf).
- `AUTH_SECRET` juga menandatangani cookie akses pesanan tamu dan tautan tiket. Bila diganti, tautan tiket di pesan lama tidak berlaku; tamu tetap bisa membuka pesanannya lewat halaman cek pesanan.
- `URL_APLIKASI` dipakai untuk tautan tiket di pesan dan alamat webhook gateway tiruan.
- `JUMLAH_PROXY_TEPERCAYA` menentukan butir `X-Forwarded-For` mana yang dipercaya sebagai alamat pengunjung untuk batas percobaan dan batas pesanan belum dibayar: 1 untuk Caddy saja (bawaan), 2 bila ada CDN di depannya, 0 tanpa proxy. Nilai yang salah membuat semua pengunjung terhitung sebagai satu alamat atau membuat alamat bisa dikarang.

## Yang sengaja belum ada

- Pembayaran nyata dan pesan sungguhan. Pengirim email, WhatsApp, dan SMS yang sebenarnya menunggu pilihan penyedia; sampai itu ada, e-tiket dan pengingat tidak sampai ke penumpang.
- Rilis ke server. Konfigurasinya disiapkan di `deploy/`, belum dijalankan.
- Pengiriman dana refund oleh aplikasi. Keuangan mengirim dananya sendiri lalu mencatat saluran dan nomor buktinya; aplikasi tidak memanggil API refund gateway dan tidak menyimpan nomor rekening.
- Atur ulang kata sandi penumpang.
- Pembatalan tiket dari layar loket, penggantian kontak pesanan oleh staf, dan laporan penyelesaian Midtrans untuk rekonsiliasi.
- Semua yang ada di kolom "Ditunda" pada PRD.
