# Simulasi satu hari penuh

Gerbang Tahap 3: simulasi satu hari penuh, dengan penjualan web dan loket, pembatalan, dan satu perjalanan batal, berakhir dengan uang cocok tanpa selisih. PRD menulis target yang sama di bagian "Tujuan": selisih rekonsiliasi yang belum dijelaskan Rp0.

**Hasil: lolos.** Pada jalan 24 Desember 2026 pukul 09.17 WIB, 30 pembayaran senilai Rp6.130.000 masuk lewat gateway tiruan dan dua petugas loket, 8 refund senilai Rp1.518.500 dikirim, dan hari ditutup dengan selisih gateway Rp0, selisih kas loket Rp0, dan selisih sistem Rp0.

| | Jumlah |
| --- | --- |
| Uang masuk | Rp6.130.000 |
| lewat gateway | Rp2.900.000 dalam 13 transaksi |
| tunai di loket dan agen | Rp3.230.000 dalam 17 transaksi |
| Tiket yang masih berlaku di akhir hari | Rp4.490.000 |
| Potongan pembatalan oleh penumpang | Rp121.500 |
| Refund terkirim | Rp1.518.500 dalam 8 refund |
| Refund belum terkirim | Rp0 |
| Selisih gateway, kas loket, sistem | Rp0, Rp0, Rp0 |

Rp4.490.000 + Rp121.500 + Rp1.518.500 = Rp6.130.000: uang masuk terurai habis.

- Simulasi: [`tests/integrasi/simulasi-hari.test.ts`](../tests/integrasi/simulasi-hari.test.ts). Ikut berjalan pada setiap `npm test`.
- Dengan laporan: `npm run simulasi:hari` (perlu `npm run db:up`), sekitar 10 detik. Laporannya ditulis ke `test-results/simulasi-hari/`, yang tidak dilacak git. Untuk mengganti salinan di `docs/hasil/`: `npm run simulasi:hari -- --catat`.
- Keluaran jalan di atas: [`hasil/simulasi-hari.txt`](hasil/simulasi-hari.txt) dan [`hasil/simulasi-hari.json`](hasil/simulasi-hari.json).

Jumlah per jalur berubah sedikit dari jalan ke jalan, karena pemenang rebutan kursi tidak ditentukan lebih dulu: kursi yang dimenangkan web berharga Rp190.000 lewat gateway, yang dimenangkan loket Rp200.000 tunai. Pada jalan di atas loket memenangkan kedelapan kursi; pada jalan sebelumnya web menang satu dan uang masuknya Rp6.120.000. Selisihnya nol pada semua jalan.

## Apa yang dijalankan

Simulasi memanggil layanan yang sama dengan layar aplikasi, pada PostgreSQL sungguhan, dengan gateway tiruan yang mengirim notifikasi bertanda tangan. Tidak ada baris uang yang ditulis langsung ke tabel.

Selama berjalan, simulasi menyimpan buku kasnya sendiri: tiap penjualan, pembatalan, dan refund dicatat dari tabel harga PRD yang ditulis ulang di berkas tes, bukan dari jawaban sistem. Di akhir hari hitungan sistem dibandingkan dengan buku itu, lalu dengan jumlah yang dibaca langsung dari tabel. Selisih nol baru berarti bila angka pembandingnya tidak berasal dari sistem yang diuji.

Pemerannya: dua petugas (Sari di loket, Togar sebagai agen), dua kru (Binsar ditugaskan, Jontor tidak), admin, Keuangan, dan tamu web. Ada lima perjalanan: berangkat 40 menit lagi, 3 jam lagi, 36 jam lagi, empat hari lagi, dan lima hari lagi.

| Babak | Yang terjadi | Yang dibuktikan |
| --- | --- | --- |
| Pagi: web | Tamu membeli 2 kursi dan membayar; notifikasi yang sama datang tiga kali lagi; satu pembayaran lain notifikasinya tidak pernah sampai | Tiket terbit dari notifikasi gateway, tetap dua tiket (Aturan 4), dan worker menerbitkan tiket dengan bertanya ke gateway (Aturan 3) |
| Pagi: loket | Sari dan Togar menjual tunai; satu pembeli membayar lebih dan menerima kembalian; kursi loket dicoba dibeli di web; bus yang berangkat 40 menit lagi dijual di loket | O-03: stok kursi yang sama, kursi langsung tertutup di web untuk ruas yang tumpang tindih, ruas yang tidak tumpang tindih tetap dijual, dan loket menjual setelah web tutup |
| Pagi: rebutan | 8 kursi diminta pada saat yang sama oleh satu pembeli web dan satu petugas, dengan ruas yang tumpang tindih sebagian | Tes wajib: tiap kursi tepat satu pemenang, yang kalah menerima "kursi baru saja diambil orang lain", nol kursi ganda |
| Siang: kunci dan dana terlambat | Tiga pesanan tidak dibayar dalam 15 menit; dua di antaranya dananya masuk terlambat, satu kursinya masih kosong dan satu sudah dijual loket; satu pesanan terbayar dua kali | Aturan 2 dan 5: kunci dilepas, tiket terbit bila kursinya masih ada, refund 100% bila tidak; pembayaran kedua direfund (P-06) |
| Siang: pembatalan | Tiga pesanan web dibatalkan penumpangnya: lebih dari 48 jam, 24 sampai 48 jam, dan kurang dari 24 jam sebelum berangkat | P-09: refund 90%, 75%, dan 0%, dengan potongan Rp24.000, Rp37.500, dan Rp60.000; kursinya langsung dijual lagi |
| Siang: ganti bus | Bus 28 kursi diganti bus 20 kursi saat ada 4 tiket terjual dan 1 pesanan belum dibayar | Tes wajib: 3 penumpang tampil belum mendapat kursi, baris tiket dan QR mereka sama persis dengan sebelumnya; dua diberi kursi pengganti, satu direfund 100%; pesanan belum dibayar dibatalkan; pemesan diberi tahu (O-05) |
| Siang: perjalanan batal | Satu perjalanan dengan 3 pesanan lunas (web dan loket) dan 1 belum dibayar dibatalkan PO | O-05: refund 100% senilai Rp640.000, semua pemesan diberi tahu, penjualan untuk perjalanan itu ditutup di web dan loket |
| Sore: kru | Kru yang tidak ditugaskan mencoba membuka manifes, CSV, pindai, dan tanda; kru yang ditugaskan memindai dua penumpang, lalu empat QR yang salah; satu penumpang tidak datang | Tes wajib: kru hanya membuka perjalanannya sendiri. O-04: manifes per kota, empat alasan penolakan (sudah dipakai, salah perjalanan, tiket dibatalkan, tidak dikenal), tidak hadir tanpa refund |
| Malam: Keuangan | Semua refund dikirim (satu sempat gagal); Sari menyetor dua kali, Togar sekali | O-07: sebelum setoran, selisih persis sebesar tunai yang belum disetor; setelahnya nol |
| Malam: tutup hari | Rekonsiliasi dibandingkan dengan buku kas simulasi dan dengan tabel; hari ditutup keesokan harinya | Gerbang: selisih total Rp0. Hari yang belum berakhir tidak bisa ditutup; setelah ditutup, setorannya terkunci |

## Yang tidak dibuktikan simulasi ini

- **Layar.** Simulasi memanggil layanan, bukan peramban. Layar loket, kru (termasuk kamera), admin, dan keuangan diuji terpisah di `tests/e2e/operasional.spec.ts`.
- **Gateway sungguhan.** Sisi gateway dibandingkan dengan catatan gateway tiruan. Biaya gateway, tanggal dana cair ke rekening PO, dan laporan penyelesaian Midtrans belum ada (RANCANGAN butir 43 dan 46).
- **Uang fisik.** "Kas loket cocok" berarti setoran yang dicatat Keuangan sama dengan penjualan tunai yang dicatat sistem. Uang di laci tidak bisa diperiksa aplikasi.
- **Pengiriman dana refund.** Yang dicatat adalah pernyataan Keuangan bahwa dana sudah dikirim, beserta nomor buktinya. Aplikasi tidak mengirim uang.
- **Jam.** Uang dicatat pada jam sungguhan supaya semuanya jatuh pada satu hari WIB; yang digeser hanya jam pembuatan pesanan yang kuncinya harus sudah habis dan jam penutupan hari. Bila simulasi dijalankan tepat melewati tengah malam WIB, langkah terakhirnya gagal dengan pesan untuk menjalankan ulang.
