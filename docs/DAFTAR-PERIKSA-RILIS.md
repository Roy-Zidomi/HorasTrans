# Daftar periksa rilis percontohan

Percontohan: jadwal **Pagi dari kedua arah** dijual di web, di seluruh jalur Kualanamu, Medan, Sidikalang, Dolok Sanggul. Jadwal Siang dan Malam tetap dijual di loket.

**Keadaan saat ini: belum dirilis, menunggu persetujuan pemilik proyek.** Konfigurasi dan langkahnya sudah disiapkan ([RILIS.md](RILIS.md)); tidak ada server yang disentuh.

Cara membaca: tiap butir punya penanggung jawab. **PO** berarti perusahaan otobus, **Pemilik** berarti pemilik proyek, **Teknis** berarti pengembang atau pengelola server. Butir bertanda **Penghalang** harus selesai sebelum satu tiket pun dijual kepada penumpang sungguhan.

## Ringkasan penghalang

| # | Penghalang | Penanggung jawab |
| --- | --- | --- |
| 1 | Jam, waktu tempuh, dan tarif belum dipastikan sesuai lapangan dan izin trayek (pertanyaan terbuka 1) | PO |
| 2 | Titik naik dan izin beroperasi di Bandara Kualanamu belum dipastikan (pertanyaan terbuka 2) | PO |
| 3 | Belum ada pengirim email, WhatsApp, dan SMS sungguhan. Dengan pengirim tiruan, e-tiket dan pengingat **tidak sampai** ke penumpang | PO memilih penyedia, Teknis memasang |
| 4 | Midtrans belum pernah dijalankan, bahkan di sandbox; kunci produksi dan kontraknya belum ada | PO, Teknis |
| 5 | Kebijakan privasi dan syarat layanan masih draf dengan isian kosong | PO, penasihat hukum |
| 6 | Prosedur insiden data pribadi dan daftar kontaknya belum ada (UU PDP: pemberitahuan 3 × 24 jam) | PO |
| 7 | Server, domain, dan tujuan salinan cadangan di luar server belum ada | Pemilik, Teknis |

## A. Pertanyaan terbuka di PRD

Ketujuh pertanyaan ini berasal dari PRD bagian "Pertanyaan terbuka". Semuanya belum terjawab. PRD menyebut dua yang pertama harus terjawab sebelum tiket dijual.

| # | Pertanyaan untuk PO | Mengapa penting | Yang berubah di sistem bila jawabannya berbeda | Jawaban PO |
| --- | --- | --- | --- | --- |
| 1 | **Penghalang.** Apakah jam berangkat, waktu tempuh, lama singgah, dan tarif di PRD sudah sesuai keadaan lapangan dan izin trayek? | Tiket yang dijual dengan jam atau harga keliru harus direfund | Admin mengubah jadwal dan tarif dari panel; tidak perlu rilis kode | |
| 2 | **Penghalang.** Di mana tepatnya titik naik di tiap kota, dan apakah ada izin mengangkut penumpang dari Bandara Kualanamu? | Alamat titik naik tertulis di tiket dan pengingat | Admin mengisi titik naik dari panel. Tanpa izin bandara, kota Kualanamu dinonaktifkan atau titiknya dipindah | |
| 3 | Berapa penumpang per hari, dan berapa pada hari puncak? | Menentukan ukuran server | Uji beban baru dijalankan di mesin pengembang ([UJI-BEBAN.md](UJI-BEBAN.md)); perlu diulang di server sungguhan dengan angka ini | |
| 4 | Apakah persen refund dan batas waktunya (90%, 75%, 0%; 48 dan 24 jam) sudah disetujui? | Angka ini tampil di syarat layanan dan dipakai menghitung uang kembali | Admin mengubahnya di **Aturan layanan**; halaman syarat layanan mengikuti | |
| 5 | Siapa menanggung biaya gateway pembayaran dan biaya pesan WhatsApp: PO atau penumpang? | Menentukan ada tidaknya biaya layanan | Biaya layanan sekarang Rp0. Kolomnya sudah ada; angka dan cara hitungnya (per pesanan atau per kursi) butuh sedikit pekerjaan kode | |
| 6 | Data apa yang wajib ada di manifes, dan apakah ada pelaporan ke Dinas Perhubungan Sumatera Utara? | Angkutan AKDP diatur PP 74/2014 Pasal 17; PRD meminta ditanyakan ke Dishub | Manifes kini memuat nama, kursi, kota naik dan turun, kode booking; bisa diekspor CSV. NIK tidak diminta. Kolom tambahan butuh pekerjaan kode | |
| 7 | Berapa orang tim operasional, berapa anggarannya, dan kapan target rilis? | Menentukan siapa yang berjaga dan tanggal percontohan | Lihat bagian E | |

## B. Yang belum ada atau belum diuji

| # | Butir | Keadaan sekarang | Penanggung jawab | Selesai |
| --- | --- | --- | --- | --- |
| B1 | **Penghalang.** Pengirim email | Hanya pengirim tiruan. Antarmukanya siap (`src/server/adapter`); penyedia belum dipilih | PO memilih, Teknis memasang | ☐ |
| B2 | **Penghalang.** Pengirim WhatsApp | Hanya tiruan. Butuh akun WhatsApp Business dan templat pesan yang disetujui Meta untuk e-tiket, pengingat, dan kabar perubahan | PO, Teknis | ☐ |
| B3 | **Penghalang.** Pengirim SMS (cadangan bila WhatsApp gagal) | Hanya tiruan | PO, Teknis | ☐ |
| B4 | **Penghalang.** Midtrans sandbox | Adapter ditulis dari dokumentasi resmi dan diuji dengan jawaban tiruan; belum pernah menyentuh sandbox karena belum ada kunci | Teknis, setelah PO memberi akun | ☐ |
| B5 | **Penghalang.** Midtrans produksi | Sudah ada di kode, di balik `MIDTRANS_LINGKUNGAN=produksi` dan kunci yang bukan kunci sandbox (K-382); belum pernah dijalankan. Dinyalakan setelah uji sandbox lulus dan Pemilik mengizinkan. Selama `ADAPTER_PEMBAYARAN=tiruan`, tiket web terbit tanpa uang: halaman penumpang dan pemantauan menampilkan penanda uji coba | Pemilik, Teknis | ☐ |
| B6 | Metode bayar yang dibuka (QRIS, virtual account bank mana, e-wallet mana) | Belum diputuskan | PO | ☐ |
| B7 | Login Google untuk penumpang | Dibuat, belum pernah dicoba dengan kredensial Google sungguhan. Bisa dimatikan dengan mengosongkan kuncinya | Teknis | ☐ |
| B8 | **Penghalang.** Kebijakan privasi dan syarat layanan | Draf di `/kebijakan-privasi` dan `/syarat-layanan`, dengan isian bertanda "[diisi PO: …]" | PO, penasihat hukum | ☐ |
| B9 | **Penghalang.** Prosedur insiden data pribadi | Belum ada. Minimal: siapa yang memutuskan, siapa yang menghubungi penumpang dan lembaga PDP, templat pemberitahuan, daftar nomor yang bisa dihubungi di luar jam kerja | PO | ☐ |
| B10 | Nomor layanan pelanggan | Belum ada di PRD; halaman tiket dan dokumen kebijakan menunggu nomor ini | PO | ☐ |
| B11 | Alat staf untuk memperbaiki nama penumpang atau kontak pemesan | Sudah ada: Admin › Pesanan (ubah kontak, ubah nama, pindah jadwal, batalkan dengan alasan). Hanya admin; lihat C butir 53 | Pemilik mengonfirmasi siapa yang boleh | ☐ |
| B12 | Pembatalan tiket loket | Layar loket tetap tidak punya tombol batal. Admin bisa membatalkan dari Admin › Pesanan, atau pembeli dari halaman pesanan di web. Alur uang tunainya perlu disepakati | PO | ☐ |
| B13 | Atur ulang kata sandi penumpang | Belum ada. Penumpang yang lupa sandi tetap bisa membuka pesanan lewat Cek pesanan | Pemilik | ☐ |
| B14 | Pindai tanpa sinyal di ponsel kru sungguhan | Lulus di Chromium dalam tes otomatis. Belum dicoba di ponsel Android dan iPhone yang akan dipakai kru, dan belum di jalur tanpa sinyal sungguhan | Teknis bersama kru | ☐ |

## C. Aturan bisnis yang menunggu konfirmasi

Selama pembangunan, setiap celah di PRD diisi dengan pilihan yang paling aman dan paling mudah diubah. Semuanya tercatat bernomor di [RANCANGAN.md](RANCANGAN.md) bagian 4. Belum ada yang dikonfirmasi. Yang paling berpengaruh pada percontohan:

| Butir di RANCANGAN | Pilihan yang sekarang berlaku | Setuju? |
| --- | --- | --- |
| 1 | Satu jadwal dilayani beberapa bus bergiliran tiap hari, karena satu bus tidak bisa pulang pergi dalam sehari | ☐ |
| 3 | Tarif dan masa jual dihitung dari tanggal berangkat di kota naik penumpang, bukan tanggal bus berangkat dari kota pertama | ☐ |
| 17 | Biaya layanan Rp0 | ☐ |
| 18 | Paling banyak 2 pesanan belum dibayar per kontak dan per perangkat | ☐ |
| 19 | Tepat 48 jam dan tepat 24 jam sebelum berangkat sama-sama mendapat 75% | ☐ |
| 20 | Pembatalan oleh penumpang selalu seluruh pesanan, tidak bisa sebagian kursi | ☐ |
| 21 | Setelah bus berangkat dari kota naik, pesanan tidak bisa dibatalkan | ☐ |
| 22, 23 | Dana yang masuk terlambat: kursi dicoba lagi, kalau tidak bisa refund 100%; untuk bus yang sudah berangkat selalu refund 100% | ☐ |
| 33 | Loket menjual sampai jam berangkat di kota naik, paling banyak 4 kursi per penjualan | ☐ |
| 34 | Di loket, nama dan nomor WhatsApp pembeli wajib; email boleh kosong | ☐ |
| 35 | Bus pengganti harus sekelas | ☐ |
| 38 | Perjalanan yang dibatalkan di tengah jalan merefund 100% semua penumpang, termasuk yang sudah turun | ☐ |
| 39 | "Tidak hadir" ditandai kru dengan tangan dan tidak mendapat refund | ☐ |
| 40 | Pemindaian dibuka 6 jam sebelum berangkat sampai 12 jam setelah tiba | ☐ |
| 41 | Kru melihat nama, kursi, kode booking, dan kota; tidak melihat nomor telepon atau email | ☐ |
| 42, 45 | Dana refund dikirim Keuangan di luar aplikasi, lalu dicatat; refund tunai tidak diambil dari setoran loket | ☐ |
| 44 | Tutup hari hanya untuk hari yang sudah lewat; Keuangan bisa membukanya lagi tanpa persetujuan orang kedua | ☐ |
| 47 | Jadwal yang tidak dijual di web disembunyikan dari pencarian web, dengan keterangan bahwa ada keberangkatan lain di loket; pesanan web yang sudah ada tetap bisa dibayar | ☐ |
| 48 | Pengingat dihitung dari jam berangkat di kota naik penumpang; dikirim lewat email dan WhatsApp; tidak bisa dimatikan penumpang | ☐ |
| 49 | Pengingat yang terlambat masih dikirim sampai 12 jam (untuk pengingat 24 jam) dan 1 jam (untuk pengingat 3 jam) sebelum berangkat; sesudah itu dilewati | ☐ |
| 50 | Tanpa sinyal, ponsel kru yang memutuskan boleh naik; server memeriksa ulang saat tersambung dan melaporkan selisihnya kepada kru. Dua ponsel tanpa sinyal bisa sama-sama mengizinkan tiket yang sama | ☐ |
| 51 | Di ponsel kru tersimpan nama, kursi, dan kota naik turun, sampai 12 jam setelah bus tiba atau sampai kru keluar dari akunnya | ☐ |

| 53 | Hanya admin yang bisa mengubah atau membatalkan pesanan; loket tidak. Refund pembatalan oleh admin memakai persen yang sama dengan penumpang | ☐ |
| 54 | Pindah jadwal hanya ke keberangkatan bertarif sama, tanpa biaya; beda tarif berarti batal lalu jual lagi | ☐ |
| 55 | Jam berangkat yang diubah PO, sekecil apa pun, memberi hak refund 100% sampai bus berangkat; pesanan tidak dibatalkan otomatis | ☐ |
| 56 | Pesanan yang penumpangnya sudah naik tidak bisa dibatalkan | ☐ |
| 57 | Dana yang ditarik lewat gateway (chargeback) tidak membatalkan tiket; admin yang memutuskan | ☐ |
| 58 | Pindaian tanpa sinyal yang baru terkirim lebih dari 48 jam setelah jam pemindaian ditutup tidak dicatat | ☐ |

Butir lain (2, 4 sampai 16, 24 sampai 32, 36, 37, 43, 46, 52, 59, 60) juga belum dikonfirmasi, tetapi tidak menghalangi percontohan.

## D. Kesiapan teknis

| # | Butir | Keadaan | Selesai |
| --- | --- | --- | --- |
| D1 | Server dan Docker sesuai [RILIS.md](RILIS.md) | Belum ada server. Image dan berkas compose sudah dicoba di mesin pengembang tanpa Caddy ([RILIS.md](RILIS.md), "Yang sudah dicoba dari image") | ☐ |
| D2 | Domain dan HTTPS | Konfigurasi Caddy disiapkan, belum diuji | ☐ |
| D3 | `deploy/.env.produksi` terisi; rahasia dibuat baru, bukan dari mesin pengembang | Belum | ☐ |
| D4 | Salinan `KUNCI_ENKRIPSI` dan `AUTH_SECRET` di tempat aman selain server | Belum | ☐ |
| D5 | Cadangan: arsip WAL dan cadangan dasar harian berjalan | Dibuktikan dengan latihan pemulihan di mesin pengembang: data hilang 201 detik, basis data pulih dalam hitungan detik pada data awal ([CADANGAN.md](CADANGAN.md)) | ☐ di server |
| D6 | **Salinan cadangan di luar server** | Belum ada tujuan. Tanpa ini, server yang hilang membawa cadangannya, dan batas kehilangan data 15 menit hanya berlaku untuk kerusakan basis data, bukan kehilangan server | ☐ |
| D7 | Latihan pemulihan diulang di server sungguhan sebelum penjualan dibuka | Belum | ☐ |
| D8 | Pemantau luar untuk `/api/sehat` dan `/api/sehat/worker` | Belum dipasang | ☐ |
| D9 | Saluran peringatan (`URL_WEBHOOK_PERINGATAN`) dan orang yang berjaga | Belum ditentukan | ☐ |
| D10 | Webhook Midtrans diarahkan ke `https://<domain>/api/webhook/pembayaran/midtrans` | Belum | ☐ |
| D11 | Jam server tersinkron (NTP) | Belum | ☐ |
| D12 | Uji beban diulang di server sungguhan | Baru di mesin pengembang | ☐ |
| D13 | Verifikasi dua langkah terpasang untuk semua akun staf | Dipaksa sistem pada login pertama | ☐ |
| D14 | Akun contoh dari seed yang tidak dipakai dinonaktifkan | Belum | ☐ |
| D15 | Aplikasi melihat alamat pengunjung yang sebenarnya di belakang Caddy. Cara periksa: buka Cek pesanan dari dua jaringan berbeda, salah isi 10 kali dari jaringan pertama sampai ditolak, lalu pastikan jaringan kedua belum ditolak. Bila ada CDN di depan Caddy, `JUMLAH_PROXY_TEPERCAYA=2` dan Caddy diberi `trusted_proxies` | Belum bisa diuji tanpa server. Bila salah, semua pengunjung terhitung sebagai satu alamat: batas percobaan dan batas pesanan belum dibayar per alamat (3) menolak pengunjung sah | ☐ |
| D16 | Arsip cadangan terenkripsi: disk server terenkripsi, dan salinan di luar server dienkripsi sebelum dikirim. Kuncinya disimpan terpisah dari server | Skrip cadangan tidak mengenkripsi (K-395). Arsip memuat nama, email, telepon, dan token QR semua penumpang | ☐ |
| D17 | Log akses Caddy tidak memuat token tautan tiket, teks pencarian, atau alamat pengunjung utuh. Cara periksa: `npm run uji:log-caddy` di mesin yang punya Docker, lalu lihat `docker compose logs caddy` di server setelah membuka satu tautan tiket | Lulus di mesin pengembang dengan Caddy 2 | ☐ |
| D18 | Kepala `Content-Security-Policy` dan `Strict-Transport-Security` sampai ke peramban lewat domain sungguhan. Cara periksa: `curl -sI https://<domain>/`; konsol peramban tidak menampilkan pelanggaran CSP saat memesan sampai tiket terbit dengan Midtrans | Lulus di tes e2e dengan gateway tiruan; belum dicoba dengan halaman bayar Midtrans | ☐ |

## E. Pengaturan percontohan

| # | Butir | Selesai |
| --- | --- | --- |
| E1 | Tanggal mulai dipilih. PRD meminta menghindari mudik Lebaran; Idulfitri 2027 jatuh sekitar 10 Maret 2027, jadi jangan mulai dalam beberapa minggu sebelum dan sesudahnya | ☐ |
| E2 | Di **Jadwal**: "Pagi dari Kualanamu" dan "Pagi dari Dolok Sanggul" bertanda **Dijual di web**; empat jadwal lain **Hanya loket** | ☐ |
| E3 | Jadwal, tarif, dan titik naik dicocokkan dengan jawaban pertanyaan terbuka 1 dan 2 | ☐ |
| E4 | **Aturan layanan** dicocokkan dengan jawaban pertanyaan terbuka 4 | ☐ |
| E5 | Akun staf sungguhan dibuat: admin, petugas loket tiap kota, kru, keuangan | ☐ |
| E6 | Staf membaca panduannya: [admin](panduan/admin.md), [loket](panduan/loket.md), [kru](panduan/kru.md) | ☐ |
| E7 | Kru mencoba pindai dan pindai tanpa sinyal di ponselnya sendiri, dengan tiket uji | ☐ |
| E8 | Satu pembelian uji dari awal sampai akhir dengan uang sungguhan bernilai kecil, lalu direfund (setelah B4 dan B5) | ☐ |
| E9 | Cara kerja cadangan bila sistem mati disepakati: karcis manual di loket, manifes cetak untuk kru | ☐ |
| E10 | Siapa yang berjaga pada hari pertama dan bagaimana menghubunginya | ☐ |

## F. Hari rilis

1. Pemilik proyek memberi persetujuan tertulis. Tanpa itu tidak ada langkah di bawah yang dijalankan.
2. Teknis menjalankan [RILIS.md](RILIS.md), bagian "Memasang pertama kali".
3. Admin mengerjakan bagian E2 sampai E5.
4. Pembelian uji (E8).
5. Penjualan dibuka: tautan situs diumumkan.
6. Selama minggu pertama: admin membuka **Pemantauan** tiap pagi dan sore; Keuangan menutup hari tiap pagi untuk hari sebelumnya.

Bila ada yang salah: hentikan penjualan web dari **Jadwal** (loket tetap berjalan), lalu ikuti "Mundur ke versi sebelumnya" di [RILIS.md](RILIS.md).

## Persetujuan

| | Nama | Tanggal | Tanda tangan |
| --- | --- | --- | --- |
| Pemilik proyek | | | |
| PO | | | |
