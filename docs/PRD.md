> Salinan Markdown dari `PRD.docx` supaya mudah dibaca dan dibandingkan di repo. Bila berbeda, `PRD.docx` yang berlaku.

# PRD Aplikasi Web Pemesanan Tiket Bus

23 Desember 2026 · @royzi
Aplikasi ini memungkinkan penumpang mencari jadwal, memilih kursi, membayar, dan menerima e-tiket dari browser ponsel tanpa datang ke loket. Perusahaan bus mengelola armada, jadwal, penjualan, dan manifes penumpang dari satu sistem, sehingga satu kursi tidak pernah terjual ke dua orang pada ruas yang sama.

## Asumsi dasar

PRD ini disusun untuk satu perusahaan otobus (PO) yang menjual tiketnya sendiri. Model bisnis, penjualan loket, dan penjualan per ruas sudah dikonfirmasi; baris lain masih asumsi. Bila salah satunya berubah, bagian di kolom kanan ikut berubah.

| Asumsi | Nilai yang dipakai | Terdampak bila berubah |
| --- | --- | --- |
| Model bisnis | Satu PO, bukan marketplace banyak PO | Peran, komisi, penyelesaian dana, data |
| Layanan | Bus berjadwal dua arah antara Kualanamu, Medan, Sidikalang, dan Dolok Sanggul; kursi dijual per ruas | Pencarian, denah kursi, tarif, manifes, data |
| Pasar | Indonesia, harga dalam rupiah (IDR) | Pembayaran, regulasi, bahasa |
| Platform | Web responsif, utamanya untuk ponsel | Biaya dan jadwal pengembangan |
| Akun penumpang | Bisa login atau memesan sebagai tamu; tamu wajib mengisi email dan nomor telepon | Alur checkout, riwayat pesanan |
| Penjualan loket | Loket dan agen memakai stok kursi yang sama | Aturan kunci kursi, laporan |

## Masalah dan tujuan

Masalah utamanya adalah stok kursi yang tercatat di banyak tempat: loket, agen, dan pesan WhatsApp. Akibatnya kursi bisa terjual ganda, penumpang harus menunggu konfirmasi, dan laporan penjualan direkap manual. Masalah ini masih hipotesis yang perlu diuji lewat wawancara loket dan penumpang.
Angka di bawah adalah target usulan. Ukur kondisi saat ini sebelum menetapkannya.

| Tujuan | Ukuran | Target usulan, 3 bulan setelah rilis penuh |
| --- | --- | --- |
| Kursi tidak terjual ganda | Kasus kursi ganda per bulan | 0 |
| Penumpang bisa membeli sendiri | Porsi tiket yang terjual lewat web | 40% |
| Pemesanan cepat dan jelas | Pesanan lunas dibanding pesanan yang dibuat | 70% |
| Naik bus tanpa cek manual | Tiket yang dipindai dari total penumpang naik | 95% |
| Keuangan cocok tiap hari | Selisih rekonsiliasi yang belum dijelaskan | Rp0 |

## Pengguna dan peran

Ada lima peran, dan Admin memegang CRUD (tambah, lihat, ubah, hapus) untuk semua data layanan. Peran lain hanya melihat data yang dibutuhkan untuk pekerjaannya.

| Peran | Kebutuhan utama | Hak akses |
| --- | --- | --- |
| Penumpang | Dapat kursi pasti dan tiket tanpa ke loket | Pesanan miliknya sendiri |
| Petugas loket atau agen | Menjual tiket tunai dengan stok kursi terkini | Buat pesanan, lihat penjualannya sendiri |
| Kru bus | Tahu siapa yang naik dan di mana | Manifes dan pindai tiket pada perjalanan yang ditugaskan |
| Admin | Mengatur seluruh layanan sendiri tanpa bantuan developer | CRUD kota, rute, jadwal, tarif, bus, pesanan, dan akun; lihat manifes dan log audit |
| Keuangan | Mencocokkan uang masuk dan refund | Transaksi, refund, laporan |

## Ruang lingkup

MVP mencakup satu siklus lengkap: jadwal dibuat, tiket terjual, penumpang naik, dan uang dicocokkan.

| Area | Masuk MVP | Ditunda |
| --- | --- | --- |
| Pemesanan | Sekali jalan per ruas, pilih kursi, hingga 4 penumpang | Pulang-pergi, transit, rombongan |
| Pembayaran | QRIS, virtual account, e-wallet, tunai di loket | Cicilan, saldo dalam aplikasi |
| Perubahan pesanan | Pembatalan mandiri; ubah jadwal lewat admin | Ubah jadwal mandiri, pindah nama |
| Tarif | Tarif per kelas, ruas, dan tanggal | Harga dinamis, promo, poin loyalitas |
| Operasional | Manifes, pindai QR, ganti bus | Pelacakan GPS, kargo, penjadwalan kru |
| Kanal | Web responsif, satu loket per kota, agen | Aplikasi Android dan iOS, koneksi ke agen perjalanan daring, komisi agen otomatis |

## Rute awal

![Rute awal: empat kota, enam pasangan](gambar/prd-rute-awal.png)
rute awal · 4 kota, 6 pasangan, tidak berskala jarak
Satu bus melayani seluruh jalur, jadi penumpang bisa naik dan turun di kota mana pun sesuai arah bus. Dua belas pilihan asal dan tujuan memakai stok kursi yang sama.
- **Masa jual.** Usulan awal: semua pasangan dijual mulai 30 hari sebelum berangkat, kecuali Kualanamu–Medan yang dibuka 1 hari sebelumnya. Ruas terpendek itu bisa menghabiskan kursi yang masih bisa dijual sampai Sidikalang atau Dolok Sanggul.
- **Tarif.** Setiap pasangan punya tarif sendiri dan bisa dibedakan per arah.
- **Loket.** Ada satu loket di tiap kota. Agen memakai layar penjualan yang sama, sedangkan komisinya dihitung di luar sistem pada MVP.
- **Kota baru.** Admin bisa menambah kota pemberhentian tanpa bantuan developer.

### Jadwal contoh

Jam, waktu tempuh, dan tarif di bagian ini adalah data contoh untuk mengisi sistem, bukan hasil survei jalan. Admin menggantinya sebelum tiket dijual. Tiga keberangkatan tersedia setiap hari untuk tiap arah.
Arah Kualanamu ke Dolok Sanggul:

| Jadwal | Berangkat Kualanamu | Berangkat Medan | Berangkat Sidikalang | Tiba Dolok Sanggul |
| --- | --- | --- | --- | --- |
| Pagi | 07.00 | 08.30 | 13.45 | 15.45 |
| Siang | 12.00 | 13.30 | 18.45 | 20.45 |
| Malam | 20.30 | 22.00 | 03.15 (+1 hari) | 05.15 (+1 hari) |

Arah Dolok Sanggul ke Kualanamu:

| Jadwal | Berangkat Dolok Sanggul | Berangkat Sidikalang | Berangkat Medan | Tiba Kualanamu |
| --- | --- | --- | --- | --- |
| Pagi | 07.00 | 09.15 | 14.45 | 15.45 |
| Siang | 12.00 | 14.15 | 19.45 | 20.45 |
| Malam | 20.00 | 22.15 | 03.45 (+1 hari) | 04.45 (+1 hari) |

Waktu tempuh yang dipakai: Kualanamu–Medan 1 jam, Medan–Sidikalang 5 jam, dan Sidikalang–Dolok Sanggul 2 jam. Bus singgah 30 menit di Medan dan 15 menit di Sidikalang.

### Tarif contoh

| Pasangan kota, tarif sama untuk dua arah | Tarif per kursi |
| --- | --- |
| Kualanamu–Medan | Rp50.000 |
| Sidikalang–Dolok Sanggul | Rp60.000 |
| Medan–Sidikalang | Rp150.000 |
| Kualanamu–Sidikalang | Rp190.000 |
| Medan–Dolok Sanggul | Rp200.000 |
| Kualanamu–Dolok Sanggul | Rp240.000 |

## Alur pemesanan

![Status pesanan: delapan status](gambar/prd-status-pesanan.png)
status pesanan · 8 status
Setiap status hanya berubah lewat sistem, bukan diketik manual. Langkah yang dilihat penumpang di layar adalah sebagai berikut.
- Pilih kota asal, kota tujuan, tanggal berangkat, dan jumlah penumpang.
- Pilih jam keberangkatan dari daftar bus, lengkap dengan kelas, harga, dan sisa kursi untuk ruas itu.
- Pilih titik naik, titik turun, dan nomor kursi.
- Lanjut dengan login atau sebagai tamu.
  - Login: email dan nomor telepon terisi dari profil.
  - Tamu: isi email dan nomor telepon; keduanya wajib.
- Isi nama setiap penumpang, lalu periksa ringkasan dan total harga.
- Pilih metode pembayaran dan bayar sebelum hitung mundur 15 menit habis.
- Terima e-tiket di email dan WhatsApp setelah pembayaran terkonfirmasi. Pengguna yang login juga melihatnya di menu Pesanan Saya.

## Kebutuhan fungsional

Fitur berprioritas Wajib harus selesai sebelum percontohan dibuka. Fitur Penting boleh menyusul sebelum rilis penuh.

### Penumpang

| ID | Fitur | Diterima bila | Prioritas |
| --- | --- | --- | --- |
| P-01 | Cari perjalanan | Hasil sesuai asal, tujuan, tanggal, dan jumlah penumpang; bus yang hanya melewati kedua kota itu juga muncul; jadwal yang sudah lewat tidak muncul | Wajib |
| P-02 | Pilih jam keberangkatan | Daftar bisa diurutkan menurut jam atau harga dan disaring menurut waktu serta kelas | Wajib |
| P-03 | Pilih kursi | Denah sesuai tipe bus; kursi yang terisi atau terkunci di sebagian ruas yang dipilih tidak bisa dipilih | Wajib |
| P-04 | Login atau daftar | Bisa memakai email dan kata sandi atau akun Google; pilihan kursi tidak hilang setelah login | Wajib |
| P-05 | Pesan sebagai tamu | Email dan nomor telepon wajib dengan format valid, dan ditampilkan ulang untuk dicek sebelum bayar | Wajib |
| P-06 | Bayar | Total akhir terlihat sebelum bayar; status berubah otomatis dari konfirmasi gateway | Wajib |
| P-07 | Terima e-tiket | Terkirim ke email dan WhatsApp maksimal 2 menit setelah lunas; memuat kode booking, QR, kursi, jam, dan titik naik | Wajib |
| P-08 | Cek pesanan | Tamu membuka pesanan dengan kode booking dan email atau nomor telepon, lalu bisa mengunduh atau mengirim ulang tiket | Wajib |
| P-09 | Batalkan pesanan | Nilai refund terlihat sebelum penumpang menyetujui | Wajib |
| P-10 | Pengingat perjalanan | Terkirim 24 jam dan 3 jam sebelum berangkat | Penting |

### Operasional PO

| ID | Fitur | Diterima bila | Prioritas |
| --- | --- | --- | --- |
| O-01 | Kelola armada dan denah kursi | Denah bisa dipakai ulang untuk bus bertipe sama | Wajib |
| O-02 | Kelola rute, jadwal, dan tarif | Jadwal berulang dibuat sekaligus; jam singgah diatur per kota; tarif bisa berbeda per ruas dan tanggal | Wajib |
| O-03 | Jual tiket di loket | Kursi langsung tertutup di web untuk ruas yang terjual; tiket bisa dicetak | Wajib |
| O-04 | Manifes dan pindai QR | QR yang sudah dipakai, dibatalkan, atau salah perjalanan ditolak dengan alasan; manifes menampilkan penumpang naik dan turun di tiap kota | Wajib |
| O-05 | Ganti bus atau batalkan perjalanan | Penumpang terdampak mendapat pemberitahuan dan kursi pengganti atau refund | Wajib |
| O-06 | Pindai tanpa sinyal | Manifes tersimpan di ponsel kru dan disinkronkan saat tersambung | Penting |
| O-07 | Refund dan rekonsiliasi | Uang di gateway, loket, dan sistem bisa dibandingkan per hari | Wajib |
| O-08 | Peran dan log audit | Perubahan tarif, jadwal, dan refund mencatat pelaku serta waktunya | Wajib |

### Panel admin

Semua CRUD di bawah ini berprioritas Wajib. Data yang sudah dipakai tiket tidak dihapus permanen, tetapi dinonaktifkan agar riwayat dan laporan tetap utuh.

| Data | Tambah | Ubah | Hapus |
| --- | --- | --- | --- |
| Kota dan titik naik | Nama kota, alamat titik naik, titik peta | Bebas; penumpang diberi tahu bila titik naiknya pindah | Dinonaktifkan bila sudah dipakai rute |
| Rute | Urutan kota, waktu tempuh, lama singgah | Berlaku untuk perjalanan baru yang belum punya tiket | Dinonaktifkan bila sudah punya perjalanan |
| Jadwal | Jam, hari operasi, masa berlaku, bus | Bila sudah ada tiket, penumpang diberi tahu dan boleh refund penuh | Bila sudah ada tiket, perjalanan harus dibatalkan lebih dulu |
| Tarif | Per pasangan kota, kelas, dan tanggal | Hanya berlaku untuk pesanan baru | Ditolak bila jadwal aktif jadi tidak bertarif |
| Bus dan denah kursi | Nomor polisi, kelas, denah | Denah terkunci bila ada tiket aktif; memakai fitur ganti bus | Dinonaktifkan bila sudah pernah jalan |
| Pesanan | Lewat layar loket | Kontak, nama penumpang, jadwal | Tidak ada; pesanan dibatalkan dengan alasan |
| Akun staf dan peran | Nama, email, peran, kota tugas | Peran dan status aktif | Dinonaktifkan; admin terakhir tidak bisa dihapus |
| Aturan layanan | Tidak ada | Kunci kursi, masa jual, batas penjualan, refund | Tidak ada |

- Setiap daftar punya pencarian, filter, dan halaman.
- Isian yang salah ditolak dengan pesan di kolomnya, misalnya jam tiba lebih awal dari jam berangkat.
- Sebelum menyimpan perubahan yang berdampak ke penumpang, admin melihat jumlah tiket yang terkena.
- Setiap tambah, ubah, dan hapus tercatat di log audit.

## Aturan bisnis

Semua angka di bagian ini adalah usulan awal dan harus bisa diubah admin tanpa rilis kode.
- **Penjualan per ruas.** Satu kursi boleh dijual lebih dari sekali selama ruasnya tidak tumpang tindih. Contoh: kursi 5A bisa dijual Medan–Sidikalang ke satu penumpang dan Sidikalang–Dolok Sanggul ke penumpang lain. Bila 5A sudah terjual Medan–Dolok Sanggul, kedua ruas itu tertutup.
- **Kunci kursi.** Kursi terkunci 15 menit sejak pesanan dibuat. Bila dua orang memilih kursi yang sama pada ruas yang tumpang tindih, pesanan pertama yang tersimpan menang dan yang lain diminta memilih ulang.
- **Batas penjualan.** Penjualan web tutup 60 menit sebelum bus berangkat dari kota naik. Loket tetap bisa menjual sampai bus meninggalkan kota itu.
- **Pembayaran terlambat.** Bila dana masuk setelah kunci habis dan kursi masih kosong di ruas itu, tiket tetap terbit. Bila kursi sudah terjual, dana dikembalikan 100%.
- **Pengiriman tiket.** E-tiket hanya dikirim setelah lunas. Kegagalan di satu kanal tidak menghentikan kanal lain, dan halaman sukses selalu menampilkan tiket.
- **Salah email atau nomor.** Tamu memperbaiki kontak lewat layanan pelanggan setelah menunjukkan bukti bayar.

### Refund

Batas waktu dihitung dari jam berangkat di kota naik penumpang, dan persentasenya dari harga ruas yang dibeli.

| Kondisi | Dana kembali dari harga tiket |
| --- | --- |
| Dibatalkan lebih dari 48 jam sebelum berangkat | 90% |
| Dibatalkan 24 sampai 48 jam sebelum berangkat | 75% |
| Dibatalkan kurang dari 24 jam, atau tidak hadir | 0% |
| Perjalanan dibatalkan PO | 100%, termasuk biaya layanan |

## Data dan integrasi

Inti datanya adalah kursi per ruas pada setiap perjalanan. Basis data relasional harus menolak dua tiket aktif untuk kursi yang sama bila ruasnya tumpang tindih, misalnya dengan exclusion constraint di PostgreSQL. Dengan begitu aturan ini tidak bergantung pada kode aplikasi saja.

| Entitas | Isi utama | Terhubung ke |
| --- | --- | --- |
| Rute | Urutan kota pemberhentian, titik naik dan turun, durasi tiap ruas | Perjalanan |
| Bus | Nomor polisi, kelas, denah kursi | Perjalanan |
| Perjalanan | Tanggal, jam berangkat di tiap kota, bus, tarif per ruas, status | Rute, Bus, Tiket |
| Pesanan | Kode booking, email, nomor telepon, total, batas bayar, status | Tiket, Pembayaran, Pengguna (kosong bila tamu) |
| Tiket | Nama penumpang, nomor kursi, kota naik, kota turun, token QR, status naik | Pesanan, Perjalanan |
| Pembayaran | Metode, nilai, referensi gateway, status, refund | Pesanan |
| Pengguna | Nama, email, nomor telepon, peran | Pesanan |

| Integrasi | Kegunaan | Bila gagal |
| --- | --- | --- |
| Gateway pembayaran | QRIS, virtual account, e-wallet, refund | Status dicek ulang berkala; notifikasi ganda tidak membuat tiket ganda |
| Layanan email | E-tiket, reset kata sandi | Dicoba ulang; tiket tetap bisa diunduh |
| WhatsApp Business API | E-tiket dan pengingat ke nomor telepon | Beralih ke SMS berisi tautan tiket |
| Login Google | Login tanpa kata sandi baru | Login email tetap tersedia |

Keempat kota berada di Sumatera Utara, jadi layanan ini termasuk angkutan antarkota dalam provinsi (AKDP). Perizinannya diselenggarakan pemerintah provinsi menurut Pasal 17 PP 74/2014. Siapkan ekspor manifes sejak awal; format dan kewajiban pelaporannya perlu ditanyakan ke Dinas Perhubungan Sumatera Utara.

## Kebutuhan nonfungsional

Beban tertinggi terjadi saat tiket mudik dibuka, jadi pengujian memakai lonjakan itu dan bukan hari biasa. Angka kapasitas perlu disesuaikan dengan jumlah penumpang PO.

| Aspek | Target usulan |
| --- | --- |
| Kecepatan | Hasil pencarian tampil di bawah 2 detik pada jaringan 4G |
| Kapasitas | 500 pengguna bersamaan tanpa kursi ganda |
| Ketersediaan | 99,5% per bulan |
| Pemulihan | Data hilang maksimal 15 menit; layanan pulih maksimal 4 jam |
| Keamanan | HTTPS, verifikasi dua langkah untuk staf, data kartu tidak pernah disimpan sendiri |
| Akses pesanan tamu | Percobaan kode booking dibatasi; QR berisi token acak, bukan data pribadi |
| Aksesibilitas | WCAG 2.2 tingkat AA; status kursi tidak dibedakan hanya dengan warna |
| Bahasa | Indonesia, dengan teks yang siap diterjemahkan |

### Privasi

Sistem hanya meminta data yang dipakai: nama, email, dan nomor telepon. NIK tidak diminta kecuali regulasi atau manifes mengharuskannya.
Bila data pribadi bocor, Pasal 46 UU PDP memberi batas 3 x 24 jam untuk pemberitahuan tertulis. Karena itu PO perlu prosedur insiden dan daftar kontak sebelum rilis.

## Rencana rilis

![Rencana rilis: empat tahap, empat gerbang](gambar/prd-rencana-rilis.png)
rencana rilis · 4 tahap, 4 gerbang, tidak berskala waktu
Durasi tiap tahap belum ditetapkan karena bergantung pada ukuran tim. Percontohan memakai jadwal Pagi saja di seluruh jalur, karena semua kursi dalam satu bus harus dijual dari satu sistem. Hindari membukanya menjelang mudik Lebaran, yang pada 2027 jatuh sekitar 10 Maret, karena gangguan pada masa puncak paling mahal akibatnya.

## Risiko dan mitigasi

Risiko terbesar ada di loket, bukan di web: satu loket yang masih mencatat manual sudah cukup untuk membuat kursi ganda.

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Loket atau agen tetap mencatat manual | Kursi ganda | Pelatihan sebelum percontohan; jatah kursi di luar sistem dihapus |
| Tiket ruas pendek menutup penjualan jarak jauh | Kursi kosong di sisa rute dan pendapatan turun | Kualanamu–Medan baru dibuka 1 hari sebelum berangkat; admin bisa membatasi jatah kursi ruas lain |
| Penerbangan ke Kualanamu terlambat | Penumpang ketinggalan bus dan meminta refund | Usulan: loket memindahkan ke bus berikutnya satu kali tanpa biaya bila ada kursi dan bukti keterlambatan |
| Tamu salah mengetik email atau nomor | Tiket tidak sampai | Kontak ditampilkan ulang sebelum bayar; tiket bisa diunduh di halaman sukses |
| Konfirmasi pembayaran terlambat | Penumpang membayar tetapi kursi lepas | Status dicek ulang sebelum kunci dilepas; refund penuh otomatis |
| Sinyal lemah di titik naik | Antrean dan salah catat | Pindai tanpa sinyal; manifes cetak sebagai cadangan |
| Kursi dikunci massal tanpa dibayar | Kursi terlihat habis | Batas pesanan belum dibayar per kontak dan per perangkat |

## Pertanyaan terbuka

Desain dan pengembangan bisa dimulai dengan data contoh. Dua pertanyaan pertama harus terjawab sebelum tiket dijual ke penumpang.
- ☐ Apakah jam, waktu tempuh, dan tarif contoh sudah sesuai kondisi lapangan dan izin trayek?
- ☐ Di mana titik naik di tiap kota, dan apakah PO sudah punya izin menaikkan penumpang di Bandara Kualanamu?
- ☐ Berapa penumpang per hari biasa dan pada puncak mudik?
- ☐ Berapa persen refund dan batas waktu yang disetujui PO?
- ☐ Siapa yang menanggung biaya gateway dan biaya pesan WhatsApp?
- ☐ Data penumpang apa yang wajib ada di manifes, dan apakah Dinas Perhubungan Sumatera Utara mewajibkan pelaporan atau koneksi sistem?
- ☐ Berapa ukuran tim, anggaran, dan target tanggal rilis?
