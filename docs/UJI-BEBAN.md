# Uji beban: 500 pengguna berebut kursi

Gerbang Tahap 2: uji beban 500 pengguna bersamaan yang berebut kursi pada perjalanan yang sama menghasilkan nol kursi ganda. PRD menulis target yang sama di kebutuhan nonfungsional: "500 pengguna bersamaan tanpa kursi ganda".

**Hasil: lolos.** Pada jalan resmi 23 Desember 2026, tiga gelombang 500 pengguna (1.500 permintaan pesanan lewat HTTP) menghasilkan nol kursi ganda, dan 33 dari 33 pemeriksaan lolos. Hasilnya sama ketika aplikasi dijalankan sebagai dua proses pada satu basis data.

| | Satu proses aplikasi | Dua proses aplikasi |
| --- | --- | --- |
| Pemeriksaan lolos | 33 dari 33 | 33 dari 33 |
| Kursi ganda | 0 | 0 |
| Rebutan acak, 500 pengguna | 38 pesanan, 462 ditolak | 42 pesanan, 458 ditolak |
| Semua meminta kursi 1A dan 1B, 500 pengguna | 1 pesanan, 499 ditolak | 1 pesanan, 499 ditolak |
| Pembayaran bersamaan, tiap webhook tiga kali | 19 dibayar, 57 notifikasi, 19 terbit | 21 dibayar, 63 notifikasi, 21 terbit |
| Setelah kunci habis, 500 pengguna baru | 24 pesanan, 476 ditolak | 23 pesanan, 477 ditolak |
| Jawaban selain "berhasil" atau "kursi diambil orang lain" | 0 | 0 |
| Lama sampai 500 permintaan terjawab | 4,6 sampai 7,3 detik | 3,0 sampai 5,1 detik |

- Skrip: [`scripts/uji-beban.ts`](../scripts/uji-beban.ts), dijalankan dengan `npm run uji:beban`.
- Keluaran asli kedua jalan: [`hasil/uji-beban-1-proses.txt`](hasil/uji-beban-1-proses.txt) dan [`hasil/uji-beban-2-proses.txt`](hasil/uji-beban-2-proses.txt), beserta laporan JSON di folder yang sama.

Pada hari itu skrip ini dijalankan enam kali dengan 500 pengguna: dua percobaan, dua jalan pada kode sebelum perbaikan terakhir (K-169 dan K-172 di [KEPUTUSAN.md](KEPUTUSAN.md)), lalu dua jalan resmi pada kode akhir. Keenamnya lolos dengan nol kursi ganda. Yang disimpan di repo adalah dua jalan resmi.

## Apa yang dijalankan

Skrip menyerbu aplikasi hasil `next build` yang dijalankan dengan `next start`, lewat HTTP, dengan server action yang sama dengan yang dipanggil peramban saat penumpang menekan "Lanjut ke pembayaran". Tidak ada jalan pintas ke lapisan layanan: validasi, hitungan harga, batas pesanan belum dibayar, kunci kursi, dan pengalihan ke halaman pesanan semuanya ikut bekerja.

Tiap pengguna virtual adalah peramban baru tanpa cookie, dengan email dan nomor telepon sendiri. Lima ratus permintaan dilepas pada saat yang sama dari satu proses, lalu skrip menunggu semuanya terjawab. Ini lebih keras daripada 500 orang sungguhan, yang tidak menekan tombol pada milidetik yang sama.

| Tahap | Yang terjadi | Yang dibuktikan |
| --- | --- | --- |
| 0. Uji diri | Di dalam transaksi yang dibatalkan: tiket kedua di kursi dan ruas yang sama dimasukkan; lalu constraint dilepas dan tiket itu dimasukkan lagi | PostgreSQL menolak kursi ganda (galat `23P01`), dan kedua pemeriksa skrip memang menemukan kursi ganda bila ada |
| 1. Rebutan acak | 500 pengguna, masing-masing satu ruas acak dari enam ruas dan 1 sampai 4 kursi acak, pada satu perjalanan 28 kursi | Kursi per ruas (Aturan 1) di bawah rebutan yang saling bersinggungan |
| 2. Satu pasang kursi | 500 pengguna meminta kursi 1A dan 1B untuk seluruh rute pada perjalanan lain | Tepat satu pemenang |
| 3. Bayar bersamaan | Separuh pemenang tahap 1 memilih metode dan membayar lewat simulator pada saat yang sama; tiap notifikasi webhook datang tiga kali | Tiket terbit hanya sekali per pesanan (Aturan 3 dan 4) |
| 4. Kunci habis | Batas bayar pesanan yang tidak dibayar dimundurkan 16 menit, lalu 500 pengguna baru berebut lagi | Kunci yang habis dilepas di transaksi yang sama (Aturan 2); kursi terjual tidak tersentuh |

Pilihan acak memakai benih tetap (bawaan 20261223), jadi tiap pengguna meminta ruas dan kursi yang sama di tiap jalan. Siapa yang menang tetap bergantung pada urutan kedatangan permintaan, sehingga jumlah pesanan berbeda sedikit antar jalan (36 sampai 38). Yang tidak boleh berubah adalah pemeriksaannya.

## Yang diperiksa

Kecepatan tidak dinilai. Yang dinilai adalah isi basis data setelah tiap gelombang:

1. **Nol kursi ganda.** Tidak ada dua tiket aktif (terkunci atau terjual) di kursi yang sama pada ruas yang bersinggungan. Dihitung dua kali dengan cara yang tidak memakai exclusion constraint: kueri SQL yang membandingkan urutan kota naik dan turun, dan hitung ulang di skrip.
2. **Isi tiap potongan jalan tidak melebihi jumlah kursi bus.**
3. **Tiap jawaban "berhasil" punya tepat satu pesanan** berstatus menunggu bayar, yang memegang persis kursi yang diminta, dengan harga dari server.
4. **Tidak ada pesanan yang tersimpan tanpa jawaban berhasil** ke pemesannya.
5. **Tiap penolakan menyebut kursi yang memang dipegang orang lain.** Tidak ada penolakan keliru.
6. **Tidak ada jawaban lain**: tidak ada galat 500, waktu habis, atau koneksi putus.
7. **Log server tanpa galat tak terduga.**

Tahap 3 menambah: tiap pesanan yang dibayar terbit dengan semua kursinya terjual; tiga notifikasi tetap satu pembayaran lunas, satu peristiwa terbit, dan satu pasang kiriman e-tiket; pesanan yang tidak dibayar tetap menunggu. Tahap 4 menambah: pesanan yang tidak dibayar menjadi kedaluwarsa, dan daftar tiket terjual sama persis dengan sebelum gelombang.

## Mengapa tidak ada kursi ganda

Tiga lapis, dari luar ke dalam:

1. Kursi yang jelas masih dipegang orang lain ditolak lebih dulu tanpa antre.
2. Pembuatan pesanan pada satu perjalanan diurutkan dengan kunci advisory PostgreSQL per perjalanan. Di dalam giliran itu, kunci yang sudah habis dilepas, kursi diperiksa lagi, lalu pesanan dan tiket disimpan.
3. Exclusion constraint `tiket_kursi_ruas_tidak_tumpang_tindih` menolak tiket yang bertabrakan, apa pun yang dilakukan kode aplikasi.

Semuanya ada di PostgreSQL, bukan di memori proses aplikasi. Itu sebabnya hasilnya sama dengan dua proses: pada jalan dua proses, pengguna dibagi rata ke kedua proses, dan tiap pesanan dibayar lewat proses yang berbeda dari proses pembuatnya.

## Pengaman

- Skrip menolak PostgreSQL yang bukan di mesin ini, dan menolak basis data yang namanya tidak berakhiran `_beban`. Basis data itu dibuat ulang tiap kali jalan; basis data kerja tidak disentuh.
- Server aplikasinya dinyalakan skrip sendiri di `127.0.0.1` dan dimatikan lagi di akhir, juga bila skrip gagal.
- Semua adapter dipaksa ke versi tiruan, apa pun isi `.env`: tidak ada pembayaran nyata dan tidak ada pesan yang keluar.
- Satu-satunya campur tangan langsung ke data adalah memundurkan jam batas bayar di tahap 4, pengganti menunggu 15 menit.

## Cara menjalankan

Perlu `npm run db:up`. Hentikan dulu `npm run start` atau tes e2e yang sedang berjalan, karena semuanya memakai folder `.next` yang sama.

```bash
npm run uji:beban                                # 500 pengguna, satu proses, dengan build
npm run uji:beban -- --server 2 --tanpa-build    # dua proses, memakai build yang sudah ada
```

| Pilihan | Bawaan | Kegunaan |
| --- | --- | --- |
| `--pengguna <n>` | 500 | Jumlah pengguna per gelombang (2 sampai 5.000) |
| `--benih <n>` | 20261223 | Benih pilihan acak |
| `--server <n>` | 1 | Jumlah proses aplikasi pada satu basis data (1 sampai 8) |
| `--port <n>` | 3200 | Port proses pertama; proses berikutnya di port sesudahnya |
| `--tanpa-build` | | Memakai hasil build yang sudah ada |
| `--laporan <berkas>` | | Menyimpan hasil sebagai JSON |

Kode keluar 0 berarti semua pemeriksaan lolos. Alamat basis data bisa diganti dengan variabel lingkungan `DATABASE_URL_BEBAN`; pengamannya tetap berlaku.

## Keluaran jalan resmi, satu proses

```text
Uji beban HTTP Horas Trans: 500 pengguna virtual per gelombang, benih acak 20261223
Dijalankan 23 Des 2026, 18.24 WIB
Mesin: 13th Gen Intel(R) Core(TM) i5-13450HX (16 inti logis), RAM 28 GB, Windows_NT 10.0.26300

Menyiapkan basis data horastrans_beban: dibuat ulang, migrasi, data contoh
Membangun aplikasi (next build)
Server: 1 proses next start 16.5.3 (build produksi) di http://127.0.0.1:3200, Node v24.18.0, PostgreSQL 18.7, adapter tiruan

Tahap 0. Uji diri pemeriksa kursi ganda
  [lolos] PostgreSQL menolak tiket kedua di kursi dan ruas yang sama (exclusion constraint): kode galat 23P01
  [lolos] tanpa constraint, pemeriksa menemukan kursi ganda buatan: kueri SQL 1, hitung ulang di skrip 1
  [lolos] transaksi uji dibatalkan: constraint utuh dan tidak ada baris tersisa: constraint 1, pesanan 0, tiket 0

Tahap 1. Rebutan acak pada perjalanan 181, Kualanamu ke Dolok Sanggul, berangkat 24 Des 2026, 12.00 WIB, 28 kursi
  permintaan bersamaan               500
  pesanan dibuat                     38
  ditolak, kursi diambil orang lain  462
  galat lain                         0
  kursi yang terkunci                58
  lama sampai semua terjawab         7,27 dtk (median 6,84 dtk, persentil 95 7,20 dtk, terlama 7,23 dtk)
  [lolos] ada pesanan yang berhasil: 38
  [lolos] nol kursi ganda: kueri SQL 0, hitung ulang di skrip 0
  [lolos] isi tiap potongan jalan tidak melebihi 28 kursi: 27, 25, 25
  [lolos] tiap pesanan memegang persis kursi yang diminta, dengan harga dari server: 38 dari 38
  [lolos] tidak ada pesanan tersimpan tanpa jawaban berhasil: 38 pesanan baru di basis data, 38 jawaban berhasil
  [lolos] tiap penolakan menyebut kursi yang memang dipegang orang lain: 462 dari 462
  [lolos] tidak ada galat selain kursi diambil orang lain: 0

Tahap 2. Semua pengguna meminta kursi 1A dan 1B untuk Kualanamu ke Dolok Sanggul pada perjalanan 362, Kualanamu ke Dolok Sanggul, berangkat 24 Des 2026, 20.30 WIB, 28 kursi
  permintaan bersamaan               500
  pesanan dibuat                     1
  ditolak, kursi diambil orang lain  499
  galat lain                         0
  kursi yang terkunci                2
  lama sampai semua terjawab         4,58 dtk (median 4,25 dtk, persentil 95 4,52 dtk, terlama 4,55 dtk)
  [lolos] tepat satu pengguna yang mendapat kursinya: 1
  [lolos] nol kursi ganda: kueri SQL 0, hitung ulang di skrip 0
  [lolos] isi tiap potongan jalan tidak melebihi 28 kursi: 2, 2, 2
  [lolos] tiap pesanan memegang persis kursi yang diminta, dengan harga dari server: 1 dari 1
  [lolos] tidak ada pesanan tersimpan tanpa jawaban berhasil: 1 pesanan baru di basis data, 1 jawaban berhasil
  [lolos] tiap penolakan menyebut kursi yang memang dipegang orang lain: 499 dari 499
  [lolos] tidak ada galat selain kursi diambil orang lain: 0

Tahap 3. Separuh pemenang tahap 1 membayar bersamaan; notifikasi webhook tiap pembayaran datang tiga kali
  pesanan yang dibayar         19
  pesanan yang dibiarkan       19
  notifikasi webhook terkirim  57
  lama sampai semua selesai    2,52 dtk
  [lolos] semua langkah pembayaran terjawab: 19 dari 19
  [lolos] webhook menjawab 200 untuk tiap notifikasi, termasuk yang berulang: 57 dari 57
  [lolos] tiap pesanan yang dibayar terbit dengan semua kursinya terjual: 19 dari 19
  [lolos] tiga notifikasi tetap satu pembayaran lunas, satu penerbitan, satu pasang kiriman e-tiket: 19 dari 19
  [lolos] pesanan yang tidak dibayar tetap menunggu pembayaran: 19 dari 19
  [lolos] nol kursi ganda: kueri SQL 0

Tahap 4. Kunci yang tidak dibayar habis, lalu 500 pengguna baru berebut lagi pada perjalanan 181
  permintaan bersamaan               500
  pesanan dibuat                     24
  ditolak, kursi diambil orang lain  476
  galat lain                         0
  kursi yang terkunci                31
  lama sampai semua terjawab         5,30 dtk (median 4,96 dtk, persentil 95 5,27 dtk, terlama 5,29 dtk)
  [lolos] kursi yang kuncinya habis bisa dipesan lagi: 24 pesanan baru
  [lolos] pesanan yang tidak dibayar menjadi kedaluwarsa dan kursinya lepas: 19 dari 19
  [lolos] kursi yang sudah terjual tetap milik pembelinya: 29 tiket terjual, sama seperti sebelum gelombang ini
  [lolos] nol kursi ganda: kueri SQL 0, hitung ulang di skrip 0
  [lolos] isi tiap potongan jalan tidak melebihi 28 kursi: 25, 25, 27
  [lolos] tiap pesanan memegang persis kursi yang diminta, dengan harga dari server: 24 dari 24
  [lolos] tidak ada pesanan tersimpan tanpa jawaban berhasil: 24 pesanan baru di basis data, 24 jawaban berhasil
  [lolos] tiap penolakan menyebut kursi yang memang dipegang orang lain: 476 dari 476
  [lolos] tidak ada galat selain kursi diambil orang lain: 0

Penutup
  permintaan pesanan lewat HTTP  1.500
  [lolos] log server tanpa galat tak terduga: 0 baris

HASIL: LOLOS. 33 pemeriksaan lolos, nol kursi ganda.
```

Isi terpadat pada jalan ini 27 dari 28 kursi: potongan Kualanamu ke Medan di tahap 1 dan potongan Sidikalang ke Dolok Sanggul di tahap 4. Tidak ada potongan jalan yang melebihi 28.

## Uji beban di dalam proses

`tests/integrasi/beban.test.ts` menjalankan skenario yang sama tanpa HTTP, langsung ke lapisan layanan, dan ikut `npm test` supaya regresi tertangkap tiap hari. Pada 23 Desember 2026:

| Gelombang | Permintaan | Pesanan dibuat | Ditolak | Lama |
| --- | --- | --- | --- | --- |
| 1. Rebutan acak | 500 | 42 | 458 | 1,6 detik |
| 2. Setelah kunci habis | 500 | 27 | 473 | 0,9 detik |

Nol kursi ganda pada keduanya, dan tiap webhook yang dikirim tiga kali hanya menerbitkan satu tiket.

## Yang tidak dibuktikan uji ini

- **Bukan ukuran kapasitas server.** Pengguna virtual, aplikasi, dan PostgreSQL berjalan di satu laptop, tanpa jaringan di antaranya.
- **Waktu jawab saat serbuan serentak belum cepat.** Dengan satu proses aplikasi, 500 permintaan yang datang pada saat yang sama baru terjawab semua setelah 4,6 sampai 7,3 detik (median 4,3 sampai 6,8 detik). Lapisan layanan dan PostgreSQL menyelesaikan beban yang sama dalam 1,6 detik, jadi waktunya habis di satu utas Node yang melayani HTTP dan merender jawaban; dengan dua proses menjadi 3,0 sampai 5,1 detik. PRD tidak memberi target waktu untuk keadaan ini. Target kecepatan PRD ("hasil pencarian di bawah 2 detik pada jaringan 4G") diukur terpisah di tes Playwright: 0,4 sampai 1,1 detik pada jaringan 4G lambat tiruan, di mesin yang sama.
- **Hanya langkah beli.** Yang diserbu adalah pembuatan pesanan dan pembayaran. Lima ratus orang yang sekaligus membuka pencarian dan denah kursi belum diuji.
- **Gateway dan pengirim pesan sungguhan tidak ikut.** Semua adapter tiruan.
- **Bukan uji ketahanan.** Tiap gelombang berlangsung beberapa detik, bukan berjam-jam.
