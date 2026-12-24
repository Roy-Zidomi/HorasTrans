# Panduan admin

Untuk admin Horas Trans. Semua yang Anda tambah, ubah, atau hapus tercatat di **Log audit** atas nama akun Anda, jadi jangan meminjamkan akun.

## Masuk

1. Buka alamat situs lalu pilih **Masuk staf** di bagian bawah halaman, atau langsung `/staf/masuk`.
2. Isi email dan kata sandi, lalu kode 6 angka dari aplikasi autentikator di ponsel Anda.
3. Pertama kali masuk, Anda diminta mengganti kata sandi sementara dan memasang aplikasi autentikator (Google Authenticator, Microsoft Authenticator, atau sejenisnya).

Ponsel autentikator hilang? Admin lain mengatur ulang verifikasi dua langkah Anda dari **Akun staf**.

## Pekerjaan harian

| Kapan | Yang dilakukan | Di menu |
| --- | --- | --- |
| Pagi | Lihat **Ringkasan**. Bagian "Perlu perhatian" menyebut hal yang harus dikerjakan hari ini | Ringkasan |
| Pagi | Pastikan tiap perjalanan hari ini punya bus dan kru | Perjalanan |
| Kapan saja | Buka **Pemantauan** bila ada peringatan sistem | Pemantauan |
| Sore | Pastikan tidak ada penumpang yang menunggu kursi pengganti | Perjalanan |

## Jadwal dan penjualan di web

Jadwal adalah keberangkatan yang berulang tiap hari (misalnya "Pagi dari Kualanamu"). Perjalanan adalah satu keberangkatan pada satu tanggal. Sistem membuat perjalanan sendiri dari jadwal yang aktif.

**Memilih jadwal yang dijual di web.** Buka **Jadwal**. Tiap jadwal bertanda "Dijual di web" atau "Hanya loket".

- **Hentikan jual web**: jadwal itu hilang dari pencarian di situs. Loket tetap bisa menjualnya. Pesanan web yang sudah ada tetap berlaku dan tetap bisa dibayar.
- **Jual di web**: jadwal itu muncul lagi di situs.

Selama percontohan, hanya jadwal Pagi dari kedua arah yang dijual di web. Jadwal Siang dan Malam dibiarkan "Hanya loket".

**Menonaktifkan jadwal** berbeda dari menghentikan jual web: jadwal nonaktif tidak membuat perjalanan baru sama sekali, termasuk untuk loket.

## Tarif dan aturan layanan

- **Tarif**: harga per pasangan kota. Perubahan tarif hanya berlaku untuk pesanan baru; pesanan lama tetap dengan harga saat dipesan.
- **Aturan layanan**: lama kursi ditahan, masa jual, jam tutup penjualan web, dan persen refund. Angka di halaman Syarat layanan mengikuti yang Anda isi di sini.

## Hari keberangkatan

Buka **Perjalanan**, pilih perjalanannya.

- **Kru**: pilih kru yang bertugas. Kru hanya bisa membuka manifes dan memindai tiket perjalanan yang ditugaskan kepadanya.
- **Ganti bus**: pilih bus pengganti. Bila bus pengganti lebih kecil, penumpang yang kursinya tidak ada muncul sebagai "belum mendapat kursi". Beri kursi pengganti atau refund satu per satu; tiketnya tidak hilang.
- **Batalkan perjalanan**: isi alasannya. Semua penumpang dikabari dan dananya masuk daftar refund 100%. Pembatalan tidak bisa diurungkan.

## Akun staf

Buka **Akun staf** lalu **Tambah akun**. Pilih perannya:

| Peran | Bisa apa |
| --- | --- |
| Admin | Semua data dan pengaturan |
| Loket | Menjual tunai di loket, mencetak tiket |
| Kru | Manifes dan pindai tiket perjalanan yang ditugaskan |
| Keuangan | Setoran kas, refund, rekonsiliasi |

Kata sandi sementara hanya tampil sekali; berikan langsung kepada orangnya. Staf yang berhenti: **nonaktifkan** akunnya hari itu juga. Akun tidak dihapus supaya riwayatnya tetap ada.

## Pemantauan

Halaman **Pemantauan** menampilkan empat hal:

| Kotak | Artinya bila bermasalah | Yang dilakukan |
| --- | --- | --- |
| Worker | Pekerjaan berkala berhenti: kursi tidak dilepas, tiket dan pengingat tidak terkirim | Hubungi pengelola server |
| Pesan ke penumpang | Ada e-tiket atau pengingat yang gagal dikirim | Buka peringatannya; bila "belum ada kanal yang sampai", hubungi penumpang lewat telepon |
| Webhook pembayaran | Kabar dari penyedia pembayaran ditolak atau gagal diproses | Hubungi pengelola server; pembayaran tetap dicek ulang tiap beberapa menit |
| Arsip cadangan | Cadangan basis data tidak berjalan | Hubungi pengelola server hari itu juga |

Tiap peringatan punya tombol **Tandai ditangani**. Tekan setelah masalahnya benar-benar selesai, bukan sekadar sudah dibaca.

## Bila terjadi masalah

| Kejadian | Langkah |
| --- | --- |
| Penumpang sudah bayar tetapi tiket belum terbit | Tunggu 5 menit; sistem mengecek ulang ke penyedia pembayaran. Bila tetap belum, catat kode booking dan hubungi pengelola server |
| Penumpang tidak menerima e-tiket | Minta penumpang membuka **Cek pesanan** di situs dengan kode booking dan nomor teleponnya. Petugas loket juga bisa mencetak tiketnya |
| Situs tidak bisa dibuka | Loket menjual dengan karcis manual dan mencatat nama, kursi, dan ruas. Hubungi pengelola server |
| Menduga data bocor atau akun dipakai orang lain | Nonaktifkan akunnya, lalu segera hubungi penanggung jawab data pribadi. Pemberitahuan kepada penumpang wajib paling lambat 3 × 24 jam |
