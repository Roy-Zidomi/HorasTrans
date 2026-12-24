# Catatan keputusan teknis

Keputusan teknis kecil yang diambil tanpa bertanya, beserta alasannya. Keputusan yang menyentuh aturan bisnis ada di [RANCANGAN.md](RANCANGAN.md) bagian 4 dan menunggu konfirmasi.

Tanggal semua butir: 23 Desember 2026. K-01 sampai K-97 dari Tahap 1; K-100 ke atas dari Tahap 2 (penjualan web).

## Tumpukan teknologi

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-01 | Next.js 16.5.3 dengan Cache Components dan Partial Prefetching aktif | Itu bawaan `create-next-app` versi ini dan akan menjadi satu-satunya mode di versi mayor berikutnya. Akibatnya: setiap halaman adalah kerangka statis, dan semua yang membaca sesi atau basis data berada di komponen `async` di dalam `<Suspense>`. Keadaan memuat tiap halaman datang dari situ. |
| K-02 | TypeScript 6.0.3, bukan 7.x | `eslint-config-next` 16.5.3 hanya mendukung TypeScript di bawah 6.1. `strict`, `noUncheckedIndexedAccess`, dan `noImplicitOverride` aktif. |
| K-03 | Auth.js = `next-auth` 5.0.0-beta.32, dipin persis | Versi 5 adalah yang bernama Auth.js dan masih bertanda beta di npm; tag `latest` (4.x) adalah NextAuth lama. Dipin supaya pembaruan tidak masuk tanpa diperiksa. |
| K-04 | Driver `postgres` (postgres.js) 4.x dengan Drizzle 0.45 | Ringan, tanpa dependensi native. |
| K-05 | PostgreSQL 18 (`postgres:18-alpine`), hanya terbuka di `127.0.0.1:54329` | Port tidak baku supaya tidak bentrok dengan PostgreSQL lain di mesin pengembang. |
| K-06 | Dependensi di luar daftar prompt: `lucide-react` (ikon), `qrcode` (QR pendaftaran TOTP, nanti e-tiket), `tsx` (menjalankan skrip dan worker), `@axe-core/playwright` (pemeriksaan aksesibilitas) | Masing-masing satu kegunaan; tidak ada pustaka komponen UI. |

## Basis data

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-10 | Nama tabel dan kolom berbahasa Indonesia mengikuti istilah PRD | Tim PO bisa membaca data dan log tanpa kamus; kode dan PRD memakai kata yang sama. |
| K-11 | Kunci utama: bilangan bulat untuk data master, UUID untuk `pengguna` dan `tiket` | Id master pendek dan enak dibaca di alamat panel; id pengguna dan tiket tidak bisa ditebak. |
| K-12 | Exclusion constraint memakai `nomor_kursi` (teks), bukan id baris kursi | Tiket lama tetap utuh bila denah diubah setelah perjalanan selesai, dan ganti bus (Tahap 3) cukup memetakan nomor kursi. `CHECK` memaksa nomor huruf besar supaya `5a` dan `5A` tidak dianggap dua kursi. |
| K-13 | `ruas` adalah kolom turunan `int4range(urutan_naik, urutan_turun)` | Aplikasi tidak bisa menulis rentang yang tidak cocok dengan kota naik dan turun. |
| K-14 | Kota naik dan turun tiket dirujuk ke `perjalanan_kota` dengan foreign key gabungan | Basis data menolak tiket ke kota yang tidak ada di perjalanan itu, dan menolak penghapusan jam kota selama masih ada tiket. |
| K-15 | Perjalanan menyimpan salinan jam tiap kota (`perjalanan_kota`) | Perubahan rute tidak mengubah perjalanan yang sudah punya tiket (PRD: "berlaku untuk perjalanan baru yang belum punya tiket"). |
| K-16 | Exclusion constraint kedua: satu bus tidak boleh di dua perjalanan yang waktunya bertabrakan, `DEFERRABLE` | "Tanpa jadwal yang bertabrakan" dijaga basis data, bukan hanya form. `DEFERRABLE` karena satu perubahan jadwal menggeser banyak perjalanan dalam satu transaksi. |
| K-17 | Log audit hanya bisa ditambah, dijaga trigger | Catatan tidak bisa diubah dari aplikasi maupun dari SQL biasa. Nama dan peran pelaku disalin ke baris log supaya tetap terbaca bila akun berubah. |
| K-18 | Admin aktif terakhir dijaga trigger dengan kunci advisory | Pemeriksaan di aplikasi saja bisa ditembus dua perubahan bersamaan. |
| K-19 | Aturan layanan adalah satu baris berkolom tetap, bukan tabel kunci-nilai | Tiap angka punya tipe dan batas di basis data; tidak bisa ditambah atau dihapus (sesuai PRD). |
| K-20 | Jebakan Drizzle: kolom yang disisipkan ke `sql\`...\`` pada kueri satu tabel ditulis tanpa nama tabel | Di dalam subkueri berkorelasi, `"id"` lalu merujuk ke tabel yang salah tanpa galat. Semua subkueri menulis nama tabel secara eksplisit (`"kota"."id"`). Ditemukan saat seed pertama dijalankan. |
| K-21 | PostgreSQL 18 memberi kode `23001` (bukan `23503`) saat baris yang masih dirujuk dihapus | Dicatat di `KODE_PG` supaya tes dan penanganan galat memakai kode yang benar. |

## Jadwal dan perjalanan

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-30 | Jadwal dengan tanggal akhir (paling lama satu tahun) langsung membuat semua perjalanannya | Admin bisa memeriksa sebulan penuh begitu menyimpan. |
| K-31 | Jadwal tanpa tanggal akhir disiapkan 90 hari ke depan, lalu diperpanjang worker tiap jam | Masa jual 30 hari tertutup dengan jarak aman, tanpa membuat perjalanan tak terbatas. |
| K-32 | Satu fungsi menghitung rencana perubahan perjalanan; pratinjau form, penyimpanan, dan worker memakai fungsi yang sama | Angka di pratinjau tidak mungkin berbeda dari yang tersimpan. |
| K-33 | Perjalanan yang sudah berangkat tidak pernah disentuh; yang punya tiket aktif tidak diubah; yang pernah bertiket dibatalkan, bukan dihapus | Riwayat dan penumpang tidak terpengaruh perubahan jadwal. |
| K-34 | Bus bergilir menurut selisih hari dari tanggal mulai berlaku | Dua jadwal berlawanan arah dengan tanggal mulai sama otomatis saling melengkapi. Keterbatasan: menukar urutan bus pada sepasang jadwal harus lewat bus sementara, karena tiap penyimpanan diperiksa bentroknya. |
| K-35 | Waktu WIB dihitung dengan selisih tetap UTC+7 | Asia/Jakarta tidak punya pergantian musim, dan keempat kota berada di WIB. Bila kelak ada kota di zona lain, `src/lib/waktu.ts` satu-satunya berkas yang berubah. |
| K-36 | Tanggal perjalanan adalah tanggal berangkat dari kota pertama (WIB) | Jadwal Malam tiba keesokan harinya; tampilan memberi tanda "+1 hari". |

## Tarif

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-40 | Tarif disimpan per arah; form tambah punya pilihan "buat juga arah sebaliknya" | PRD: tarif bisa dibedakan per arah, sedangkan data contoh sama untuk dua arah. |
| K-41 | Pasangan kota dan kelas tidak bisa diubah pada tarif yang sudah ada; yang bisa diubah harga dan masa berlaku | Mengganti pasangan sama dengan menghapus satu tarif dan membuat yang lain; lebih jelas bila dilakukan terpisah. |
| K-42 | Menghapus atau memendekkan tarif diperiksa terhadap semua jadwal aktif yang melewati pasangan itu dengan bus berkelas sama | PRD: "ditolak bila jadwal aktif jadi tidak bertarif". |
| K-43 | Jadwal boleh disimpan walau ada pasangan kota yang belum bertarif; pratinjau, daftar jadwal, dan ringkasan memberi peringatan | Admin sering membuat jadwal dulu baru melengkapi tarif. Pasangan tanpa tarif tidak akan bisa dijual di Tahap 2. |

## Login dan hak akses

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-50 | Sesi JWT, tetapi peran dan status akun dimuat ulang dari basis data pada setiap permintaan; `versi_sesi` naik saat sandi, peran, status, atau verifikasi dua langkah berubah | Akun yang dinonaktifkan atau diturunkan langsung kehilangan akses, tanpa menunggu sesi habis. |
| K-51 | Verifikasi dua langkah memakai TOTP (RFC 6238) ditulis sendiri di atas `node:crypto`, diuji dengan vektor RFC | Tanpa pihak ketiga dan tanpa dependensi tambahan. Rahasia dienkripsi AES-256-GCM dengan `KUNCI_ENKRIPSI`. Kode yang sama tidak bisa dipakai dua kali. |
| K-52 | Sesi hanya dibuat dengan menukar "tantangan login" yang sudah lulus langkah kedua | Tidak ada jalur yang membuat sesi hanya dengan kata sandi. |
| K-53 | Delapan kode pemulihan sekali pakai; admin bisa mengatur ulang sandi dan verifikasi dua langkah akun lain | Ponsel hilang tidak mengunci akun selamanya. Semua tercatat di log audit. |
| K-54 | Kata sandi di-hash dengan scrypt bawaan Node (N=2^15, r=8, p=3) | Parameter rekomendasi OWASP tanpa dependensi native. Parameter ikut tersimpan di hash, jadi bisa dinaikkan nanti. |
| K-55 | Pembatas laju disimpan di PostgreSQL: 5 sandi salah per email dan 20 percobaan per alamat IP dalam 15 menit | Berlaku untuk semua proses, dan pesan untuk email terdaftar maupun tidak dibuat sama. |
| K-56 | Semua perubahan data lewat Server Action yang memanggil layanan; izin diperiksa di layanan | Layanan adalah satu-satunya pintu ke basis data, jadi pemeriksaan tidak bisa dilewati dari halaman mana pun. Tes mengambil daftar fungsi layanan dari ekspor modul supaya tidak ada yang terlewat. |
| K-57 | `proxy.ts` hanya memeriksa adanya cookie sesi | Pengalihan cepat sebelum halaman dirender. Ini bukan pemeriksaan izin. |
| K-58 | `logging.serverFunctions` dimatikan | Saat pengembangan Next.js mencetak argumen setiap server action ke terminal, termasuk kata sandi dan kode verifikasi. |
| K-59 | Admin tidak bisa menurunkan peran atau menonaktifkan akunnya sendiri | Mencegah admin terkunci dari panel karena salah klik. |
| K-60 | Setelah masuk dan keluar, halaman dimuat penuh | Next.js menyimpan halaman yang ditinggalkan beserta isi formnya; muat penuh memastikan tidak ada sisa dari akun sebelumnya. |
| K-61 | Sepuluh kode verifikasi salah per akun dalam 15 menit, dihitung lintas tantangan login | Tanpa ini, pemilik kata sandi curian bisa memulai login ulang terus-menerus untuk menebak kode enam angka (tiap tantangan memberi lima tebakan). |
| K-62 | Keluar menaikkan `versi_sesi` | Cookie sesi JWT yang masih beredar di perangkat lain atau yang tersalin langsung tidak berlaku, bukan hanya cookie di peramban itu. |
| K-63 | Admin boleh mengatur ulang kata sandi dan verifikasi dua langkah akunnya sendiri dari panel; panel memberi peringatan bahwa sesinya langsung berakhir | Melarangnya tidak menambah keamanan (admin tetap bisa membuat akun admin baru), dan admin tunggal perlu jalan untuk mengganti sandinya. Tindakan sensitif belum meminta kata sandi atau kode ulang; itu usulan untuk tahap berikutnya. |
| K-64 | Batas laju per alamat IP membaca `X-Forwarded-For` | Saat dirilis, proxy di depan aplikasi harus menimpa header itu; kalau tidak, penyerang bisa memalsukannya. Batas per email dan per akun tidak bergantung pada header ini. |

## Panel admin

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-70 | Sebelum menghapus, panel bertanya ke server apa yang akan terjadi: dihapus permanen, dinonaktifkan, atau ditolak, beserta alasannya | Admin tahu akibatnya sebelum menyetujui (PRD: admin melihat dampak sebelum menyimpan). |
| K-71 | Pencarian, saringan, dan nomor halaman disimpan di alamat halaman | Bisa dimuat ulang, dibagikan, dan tombol kembali peramban tetap bekerja. |
| K-72 | Titik peta diisi sebagai "lintang, bujur" dan dibuka lewat tautan OpenStreetMap | Bentuk itu yang disalin dari aplikasi peta; widget peta memerlukan layanan pihak ketiga. |
| K-73 | Form tambah dan ubah dipasang ulang seutuhnya (isian, baris tambahan, pesan galat, pratinjau) setiap kali halamannya disembunyikan | Next.js menyimpan halaman yang ditinggalkan beserta state-nya. Pembungkus `SegarSaatKembali` harus berada di luar komponen yang memegang state; `tests/e2e/form-bersih.spec.ts` menjaganya. |
| K-77 | Alamat daftar dengan nomor halaman di luar jangkauan dialihkan ke halaman terakhir yang berisi | Setelah baris terakhir di halaman terakhir dihapus, admin tidak melihat tabel kosong. |
| K-74 | Bus yang masih dipakai jadwal aktif atau perjalanan mendatang belum bisa dinonaktifkan | Kalau tidak, perjalanan mendatang akan berjalan dengan bus nonaktif. |
| K-75 | Rute dengan jadwal aktif belum bisa dinonaktifkan; jadwalnya harus dinonaktifkan dulu | Alasan yang sama. |
| K-76 | Kota di rute aktif harus punya minimal satu titik naik yang dipakai | Tanpa itu penumpang tidak bisa memilih tempat naik. |

## Tampilan

Arah desain ditetapkan dengan skill unslop sebelum komponen pertama ditulis.

| Baris | Isi |
| --- | --- |
| Produk | Horas Trans menjual kursi bus antarkota Kualanamu, Medan, Sidikalang, dan Dolok Sanggul per ruas; panel ini tempat staf PO mengatur layanan sendiri. |
| Watak | Teliti, tenang, lugas, seperti papan keberangkatan di loket. |
| Dunia | Loket dan papan jadwal terminal: jam berangkat, garis rute dengan titik pemberhentian, karcis. |
| Momen | Garis rute dengan jam tiap kota (form rute, pratinjau jadwal, halaman masuk), papan keberangkatan di ringkasan, dan denah kursi berbentuk bus. |
| Ciri khas | Garis rute bertitik: kota ujung terisi, kota singgah berlubang. Dipakai juga sebagai penghubung asal dan tujuan pengganti panah, dan sebagai tanda merek. |

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-80 | Netral abu yang sedikit hangat untuk semua permukaan; satu aksen hijau pinus `#17614a` hanya untuk pilihan aktif dan garis rute | Aksen diambil dari dataran tinggi yang dilalui rute. Merah sengaja tidak dipakai sebagai aksen supaya tidak tertukar dengan galat. |
| K-81 | Aksi utama berwarna tinta (hampir hitam), bukan aksen | Aksen tetap jarang, sehingga pilihan aktif mudah terlihat. |
| K-82 | IBM Plex Sans untuk antarmuka, IBM Plex Mono untuk jam, harga, nomor polisi, nomor kursi | Angka sejajar seperti di papan jadwal dan karcis. |
| K-83 | Status selalu ikon dan teks; batas isian minimal 3:1; fokus terlihat; gerak mengikuti `prefers-reduced-motion` | Target WCAG 2.2 AA. |
| K-84 | Tanpa pustaka komponen; dialog memakai `<dialog>` bawaan dan pilihan memakai `<select>` bawaan | Paling mudah dipakai di ponsel dan pembaca layar, dan tampilan tidak mirip templat. |
| K-85 | Aksi hapus di baris daftar berwarna netral dan baru merah saat disentuh | Warna bahaya tidak memenuhi tabel; penjelasan akibatnya ada di dialog konfirmasi. |
| K-86 | Hanya tema terang | PRD tidak meminta tema gelap. Token warna sudah terpusat di `globals.css` bila kelak dibutuhkan. |
| K-87 | Di ponsel, kolom pelengkap tabel diringkas di sel pertama dan aksi baris menjadi ikon | Tidak ada geser ke samping pada layar 360 px. |
| K-88 | Di ponsel, bila saringan daftar lebih dari satu, saringan dilipat di balik tombol "Saringan" | Lima saringan bertumpuk mendorong daftar ratusan piksel ke bawah. |
| K-89 | Tombol aksi di baris daftar menyebut nama datanya bagi pembaca layar ("Hapus Medan") | Tanpa itu semua tombol di tabel bernama sama. |

## Tes

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-90 | Tes integrasi memakai PostgreSQL sungguhan pada basis data `horastrans_tes` yang dibuat ulang dari migrasi setiap kali jalan | Exclusion constraint dan trigger hanya bisa dibuktikan oleh PostgreSQL. Penyiapan menolak nama basis data yang tidak berakhiran `_tes`, `_e2e`, atau `_beban`. |
| K-91 | Tes end-to-end memakai hasil `next build` dan basis data `horastrans_e2e` | Yang diuji sama dengan yang akan dirilis, termasuk kerangka statis Cache Components. |
| K-92 | Tes e2e masuk lewat antarmuka dengan kode TOTP sungguhan, sekali per peran | Verifikasi dua langkah ikut teruji di setiap kali jalan. |
| K-93 | "Memanggil endpoint langsung" diuji dengan merekam permintaan server action milik admin lalu mengirim ulang dengan cookie peran lain | Itulah yang akan dilakukan penyerang yang mengetahui alamat dan isi permintaan. |
| K-94 | Tes dua pembeli bersamaan menerima kode `23P01` atau `40P01` | Keduanya penolakan oleh PostgreSQL; lihat RANCANGAN.md bagian 4. Ada tes deterministik terpisah untuk "yang pertama tersimpan menang". |
| K-95 | Di tes e2e, pencari berbasis label dan teks disaring ke elemen yang tampak (`isian`, `tampak` di `tests/e2e/bantuan.ts`) | Halaman yang baru ditinggalkan tetap ada di DOM dalam keadaan tersembunyi, jadi "Nomor polisi" bisa cocok dengan kotak "Cari nomor polisi" di halaman sebelumnya. Pencari berbasis peran sudah mengabaikan elemen tersembunyi. |
| K-96 | Tes struktur membaca kode sumber: tiap halaman panel punya penjaga izin, tiap server action lewat `jalankanAksi`, tiap fungsi layanan yang menerima aktor diawali `wajibIzin`, dan tidak ada halaman yang menyentuh basis data | Halaman atau layanan baru yang lupa dijaga langsung menggagalkan tes, sebelum ada yang sempat memakainya. |
| K-97 | Aksesibilitas diperiksa axe-core (aturan WCAG 2.0 sampai 2.2 tingkat A dan AA) pada setiap halaman, form ubah, dan dialog | Menangkap kontras, label, peran ARIA, dan struktur. Tidak menggantikan uji manual dengan pembaca layar, yang belum dilakukan. |

## Penjualan web: alur dan alamat halaman (Tahap 2)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-100 | Pesanan dan kunci kursi 15 menit dibuat saat penumpang menekan "Lanjut ke pembayaran" di ringkasan, bukan saat kursi diklik di denah | Kursi tidak tertahan oleh orang yang baru melihat-lihat, dan batas pesanan belum dibayar bisa dihitung per pesanan. Akibatnya: dua orang bisa sama-sama memilih kursi yang sama di denah; yang kalah diberi tahu saat menekan tombol itu dan diminta memilih ulang, dengan isian yang sudah diketik tetap ada. |
| K-101 | Ruas, kursi, serta titik naik dan turun dibawa di alamat halaman (`/pesan/<id>?naik=&turun=&kursi=&tn=&tt=`); nama penumpang dan kontak tamu yang sedang diketik disimpan di `sessionStorage` peramban | P-04: pilihan kursi tidak hilang saat masuk akun, mendaftar, atau memuat ulang. Data pribadi tidak pernah masuk alamat halaman. Isi alamat tidak dipercaya: semuanya divalidasi ulang di server. |
| K-102 | Metode pembayaran dipilih di halaman pesanan (`/pesanan/<kode>`), setelah kursi terkunci; halaman yang sama berubah menjadi e-tiket | Ganti metode tidak mengulang pesanan, dan "halaman sukses" tidak bergantung pada pengalihan dari gateway. Halaman itu bertanya ke server tiap beberapa detik; server yang bertanya ke gateway (Aturan 3). |
| K-103 | Semua form yang ditangani JavaScript, termasuk form panel dari Tahap 1, diberi `method="post"` | Bila form terkirim sebelum halaman selesai hidup, peramban mengirimnya secara bawaan. Dengan GET, kata sandi atau kontak akan masuk ke alamat halaman dan riwayat peramban. Dengan POST, Next.js hanya menampilkan halaman itu lagi. |
| K-104 | Setelah pesanan dibuat atau dibuka, pengalihan ke halaman pesanan dilakukan server dan menggantikan halaman form di riwayat | Tombol kembali tidak membuka form yang sudah terkirim. Kode di peramban yang menangkap galat di sekitar server action memanggil `unstable_rethrow` supaya pengalihan tidak tertelan. |
| K-105 | Akun staf diperlakukan sebagai tamu di alur penjualan web | Staf menjual lewat layar loket (Tahap 3). Pesanan web atas nama akun staf akan mengaburkan laporan per kanal. |
| K-106 | Login Google hanya muncul bila `AUTH_GOOGLE_ID` dan `AUTH_GOOGLE_SECRET` diisi | Aplikasi tetap berjalan tanpa akun pihak ketiga. Login Google belum pernah dicoba dengan kredensial sungguhan. |
| K-107 | Halaman tidak ditemukan dan halaman gagal di alur penumpang tetap memakai kepala halaman, dengan jalan keluar ke pencarian dan cek pesanan | Penumpang yang membuka tautan lama tidak tersesat di halaman kosong. |

## Penjualan web: kursi, kunci, dan harga

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-110 | Urutan kerja satu transaksi pembuatan pesanan: kunci advisory per pemesan (email, telepon, perangkat, akun), periksa kunci idempoten, pemeriksaan awal kursi tanpa antre, kunci advisory per perjalanan, validasi dan harga, batas pesanan belum dibayar, lepas kunci yang habis (Aturan 2), periksa bentrok, simpan | Kursi yang jelas terisi ditolak tanpa menunggu giliran. Yang benar-benar berebut diurutkan per perjalanan, jadi "yang pertama tersimpan menang" tanpa kebuntuan. Exclusion constraint tetap penjaga terakhir; pelanggaran `23P01` dan kebuntuan `40P01` diterjemahkan menjadi "kursi baru saja diambil orang lain". |
| K-111 | Kunci yang sudah habis dianggap kosong di denah, di pemeriksaan awal, dan di hitungan "tiket aktif" panel admin, walaupun worker belum melepasnya | Aturan 2. Penumpang dan admin tidak menunggu worker, dan aplikasi tetap benar bila worker mati. |
| K-112 | Sisa kursi dan denah dihitung untuk ruas yang dicari: kursi terisi bila ada tiket terjual, atau terkunci dan belum habis, pada ruas mana pun yang bersinggungan | Kursi yang terjual Medan ke Sidikalang tetap bisa dibeli Sidikalang ke Dolok Sanggul. |
| K-113 | Batas pesanan belum dibayar dihitung terpisah per email, per nomor telepon, per akun, dan per perangkat; bawaan 2, bisa diubah admin (1 sampai 20) di Aturan layanan. Perangkat dikenali dari cookie acak `ht_perangkat`; yang disimpan hanya hash-nya | PRD "Risiko": kursi dikunci massal tanpa dibayar. Angka bawaan 2 adalah usulan; lihat RANCANGAN.md bagian 4. |
| K-114 | Form mengirim kunci idempoten (UUID); permintaan yang terulang mengembalikan pesanan yang sama | Tombol yang tertekan dua kali atau permintaan yang diulang jaringan tidak membuat dua pesanan. |
| K-115 | Total yang dilihat penumpang di ringkasan ikut dikirim dan dibandingkan dengan hitungan server; bila berbeda, pesanan ditolak dengan kode `HARGA_BERUBAH` dan halaman memuat harga baru | Aturan 6: harga dihitung server. Penumpang tidak pernah membayar angka yang berbeda dari yang dilihatnya. Harga per kursi disalin ke tiket dan pesanan. |
| K-116 | Kode booking 7 karakter dari 31 huruf dan angka tanpa I, L, O, 0, 1 | Mudah dibacakan lewat telepon dan diketik di ponsel. Sekitar 27 miliar kemungkinan; percobaan menebak dibatasi (K-134). |

## Penjualan web: pembayaran

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-120 | `prosesKabar` di layanan pembayaran adalah satu-satunya tempat tiket menjadi terjual. Pemanggilnya hanya webhook yang tanda tangannya sudah diverifikasi adapter dan cek status ke gateway | Aturan 3. Dijaga tiga lapis: tes struktur (tidak ada halaman yang bisa memanggilnya), trigger `tiket_terbit_setelah_lunas` (basis data menolak tiket terjual tanpa pembayaran lunas), dan tes e2e (memuat ulang halaman tidak menerbitkan tiket). |
| K-121 | Jawaban webhook: 200 diterima (termasuk notifikasi kembar), 401 tanda tangan salah, 404 gateway tidak dikenal atau belum dikonfigurasi, 413 isi terlalu besar, 503 gagal diproses | Gateway mengirim ulang pada 503, tidak pada 200. Notifikasi palsu dicatat tanpa isi mentahnya. |
| K-122 | Webhook idempoten karena status pembayaran hanya berubah dari keadaan yang diharapkan, di dalam transaksi yang memegang kunci perjalanan dan baris pesanan; tiap notifikasi juga dicatat dengan sidik SHA-256 isinya | Aturan 4. Notifikasi yang sama, bersamaan atau berurutan, hanya sekali menghasilkan pembayaran lunas, satu peristiwa terbit, dan satu pasang kiriman e-tiket. |
| K-123 | Dana masuk setelah kunci habis: kursi yang sama dikunci ulang di transaksi itu juga. Berhasil berarti tiket terbit; gagal berarti refund 100% beralasan `dana_terlambat`. Pembayaran kedua untuk pesanan yang sudah lunas menjadi refund 100% beralasan `bayar_ganda` | Aturan 5. Refund baru dicatat; pengembalian dananya dikerjakan keuangan di Tahap 3 (O-07). |
| K-124 | Worker menanyakan status pembayaran yang masih menunggu tiap 60 detik. Sebelum melepas kunci pesanan yang pembayarannya sedang berjalan, gateway ditanya sekali lagi; bila gateway tidak menjawab, pelepasan ditunda paling lama 5 menit. Percobaan bayar yang sudah ditutup tetap dipantau 90 menit | PRD "Risiko": konfirmasi terlambat. Webhook yang hilang tidak membuat penumpang kehilangan tiket. |
| K-125 | Empat antarmuka adapter: pembayaran, email, WhatsApp, SMS. Bawaan semuanya tiruan. Adapter Midtrans dipilih lewat `ADAPTER_PEMBAYARAN=midtrans`, hanya mengenal alamat sandbox, dan menolak server key yang tidak berawalan `SB-Mid-server-` | Aplikasi berjalan tanpa akun pihak ketiga, dan kunci produksi tidak bisa terpakai tanpa sengaja. Nama field diambil dari dokumentasi resmi; ringkasannya di `docs/rujukan/midtrans.md`. Adapter ini belum pernah dijalankan terhadap sandbox sungguhan. |
| K-126 | Gateway tiruan menyimpan transaksinya di tabel `gateway_tiruan`, punya simulator di `/tiruan/bayar/<referensi>`, dan mengirim webhook bertanda tangan HMAC ke aplikasi | Seluruh jalur pembayaran, termasuk verifikasi tanda tangan, teruji tanpa gateway sungguhan. Simulator hanya ada selama gateway tiruan aktif; siapa pun yang tahu referensinya bisa "membayar", jadi gateway tiruan tidak boleh dipakai saat rilis. |
| K-127 | Biaya layanan disimpan di pesanan tetapi nilainya 0 | PRD menyebut biaya layanan hanya di aturan refund dan tidak memberi angkanya. Lihat RANCANGAN.md bagian 4. |

## Penjualan web: e-tiket, akses pesanan, dan pembatalan

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-130 | Kiriman email dan WhatsApp masuk antrean `pengiriman` di transaksi penerbitan tiket, dikirim segera setelah jawaban terkirim, dan diulang worker tiap 20 detik dengan jeda 20 detik, 1 menit, 5 menit, 15 menit. Email dicoba 5 kali, WhatsApp 2 kali, SMS 3 kali | Aturan 8 dan P-07 (paling lama 2 menit). WhatsApp cepat menyerah supaya SMS berisi tautan tiket segera menyusul. Proses yang terputus tidak menghilangkan kiriman. |
| K-131 | Halaman pesanan selalu menampilkan tiket dan status tiap kiriman, walaupun semua kiriman gagal; PDF dibuat di server saat diminta | P-07. Tiket tidak bergantung pada email atau WhatsApp. |
| K-132 | Isi QR adalah `token_qr`: 128 bit acak per tiket, tanpa kode booking dan tanpa data pribadi | Aturan 10. QR hanya ditampilkan untuk tiket terjual pada pesanan terbit. |
| K-133 | Tautan tiket di pesan berbentuk `/t/<kode>-<tanda>`, bertanda tangan HMAC | Tautan dari WhatsApp atau SMS langsung membuka pesanan tanpa mengetik kode, dan tidak bisa dikarang dari kode booking saja. |
| K-134 | Tamu membuka pesanan dengan kode booking ditambah email atau nomor telepon; buktinya disimpan 24 jam di cookie bertanda tangan `ht_akses`. Percobaan dibatasi 5 per kode booking dan 10 per alamat IP dalam 15 menit; jawaban untuk kode yang tidak ada dan kontak yang salah dibuat sama | Aturan 9. Kode booking saja tidak cukup untuk melihat nama dan kontak orang. Angka 24 jam adalah usulan. |
| K-135 | Pengirim tiruan bisa digagalkan dengan sengaja: email memuat `+gagal`, nomor berakhiran `0000` (WhatsApp gagal), berakhiran `00000` (WhatsApp dan SMS gagal). Pesan yang "terkirim" bisa dibaca di `/tiruan/pesan` | Jalur gagal dan jalur cadangan SMS bisa dicoba tanpa penyedia sungguhan. Di build produksi, kotak keluar itu hanya untuk admin. |
| K-136 | Pembatalan hanya untuk seluruh pesanan. Refund dihitung per tiket lalu dibulatkan ke bawah; nilai yang dilihat penumpang ikut dikirim, dan pembatalan ditolak (`REFUND_BERUBAH`) bila hitungan server sudah berbeda. Refund 0 menghasilkan status dibatalkan tanpa baris refund | P-09: nilai refund terlihat sebelum disetujui, dan yang disetujui adalah angka itu. Pembatalan sebagian kursi tidak ada di PRD. |
| K-137 | Tingkat refund: lebih dari 48 jam 90%; dari tepat 24 jam sampai tepat 48 jam 75%; kurang dari 24 jam 0%. Dihitung dari jam berangkat di kota naik | Tepat 48 jam bukan "lebih dari 48 jam", dan tepat 24 jam masih "24 sampai 48 jam". Tes memeriksa tiap batas sampai satu milidetik. |
| K-138 | Salah email atau nomor diperbaiki lewat layanan pelanggan, bukan oleh tamu sendiri | Mengikuti PRD. Halaman e-tiket menyebut jalannya, tetapi PRD belum punya kontak layanan pelanggan untuk ditampilkan. |

## Worker (Tahap 2)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-150 | Lima pekerjaan berkala dalam satu proses worker: lepas kunci (30 detik), cek pembayaran (60 detik), kirim e-tiket (20 detik), perpanjang perjalanan (1 jam), bersihkan catatan login (30 menit). Pekerjaan yang belum selesai tidak dijalankan dobel, dan putaran tanpa hasil tidak dicatat | Selang pendek supaya kursi cepat kembali dan tiket cepat sampai, tanpa memenuhi log. `npm run worker -- --sekali` menjalankan semuanya satu kali untuk pemeriksaan. |
| K-151 | Semua pekerjaan worker aman dijalankan beberapa proses sekaligus dan aman diulang | Baris diambil dengan `FOR UPDATE SKIP LOCKED` atau di bawah kunci perjalanan, jadi worker ganda atau worker yang mati di tengah jalan tidak membuat kiriman atau refund ganda. |

## Tes (Tahap 2)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-160 | Proyek Playwright `penjualan` berjalan lebih dulu dan tidak bergantung pada sesi staf; proyek `panel` berjalan sesudahnya | Tes penjualan memakai data contoh yang belum diubah tes panel (jadwal tambahan, tarif yang diganti). |
| K-161 | Tes e2e menunggu halaman hidup sebelum mengisi form, dan memeriksa axe serta lebar 360 px di tiap layar alur | Tes bergerak lebih cepat daripada orang; isian yang diketik sebelum hidrasi tertimpa keadaan awal komponen. |
| K-162 | Uji beban dua lapis. `tests/integrasi/beban.test.ts` memanggil layanan langsung (ikut `npm test`). `scripts/uji-beban.ts` menyerbu aplikasi hasil build lewat HTTP dengan server action yang sama dengan peramban, pada basis data `horastrans_beban` | Lapis pertama cepat dan menjaga regresi tiap hari; lapis kedua membuktikan seluruh tumpukan. Rincian dan hasil di [UJI-BEBAN.md](UJI-BEBAN.md). |
| K-163 | Sebelum menyerbu, skrip uji beban membuktikan pemeriksanya sendiri: di dalam transaksi yang dibatalkan, constraint dilepas, kursi ganda buatan dimasukkan, dan kedua pemeriksa harus menemukannya | "Nol kursi ganda" tidak berarti apa-apa bila pemeriksanya tidak bisa melihat kursi ganda. |
| K-164 | Skrip uji beban bisa menjalankan beberapa proses aplikasi pada satu basis data (`--server 2`) | Penjaga kursi ada di PostgreSQL, bukan di memori satu proses; ini membuktikannya. |
| K-165 | Target kecepatan PRD diuji di Playwright dengan jaringan 4G lambat tiruan (latensi 150 ms, unduh 1,6 Mbps, unggah 750 kbps) lewat protokol DevTools | Ukuran yang bisa diulang di mesin mana pun. Belum diukur di jaringan seluler sungguhan dan belum dengan server di luar mesin pengembang. |
| K-166 | Tes struktur diperluas: tiap server action pesanan lewat `jalankanAksiPemesan`, tiap layanan yang menerima kode booking diawali `wajibAksesPesanan`, dan hanya layanan pembayaran yang menulis status terjual | Aturan 3, 9, dan 11 tetap terjaga saat halaman atau layanan baru ditambahkan. |
| K-167 | Harapan judul beranda di `tests/e2e/tampilan.spec.ts` (tes Tahap 1) diubah menjadi "Pesan tiket bus Horas Trans" | Beranda sementara Tahap 1 diganti form pencarian. Ini satu-satunya harapan tes lama yang diubah; tidak ada tes yang dihapus atau dilonggarkan. Dua data uji lama juga dilengkapi kolom baru `maksPesananBelumBayar`. |
| K-168 | Tes e2e "kota yang dipakai rute dinonaktifkan" mengosongkan data penjualan lebih dulu (`kosongkanPenjualan` di `tests/e2e/bantuan.ts`) | Tes penjualan berjalan lebih dulu pada basis data yang sama dan meninggalkan tiket aktif di Sidikalang, dan kota bertiket aktif memang ditolak. Harapan tes tidak diubah; yang ditambah hanya prasyaratnya, supaya hasilnya sama saat dijalankan sendiri maupun bersama. Jalur "ditolak karena bertiket aktif" diuji di `tests/integrasi/panel-admin.test.ts`. |
| K-169 | Komponen halaman yang membaca jam sebelum kueri pertamanya memanggil `await io()` (dari `next/cache`) lebih dulu: hasil pencarian, pilih kursi, dan data penumpang | Dengan Partial Prefetching, Next.js juga membuat prerender saat aplikasi berjalan, dan di sana data permintaan (`params`, `searchParams`, cookie) sudah terisi. Jam yang dibaca sesudahnya, sebelum ada kueri, ditolak ("encountered the unstable value `new Date()` while prerendering"). Saat build hal ini tidak terlihat, karena prerender build berhenti di data permintaan. Halaman tetap tampil, jadi tes di peramban tidak melihatnya; galatnya hanya ada di log server dan di lapisan galat `next dev`. Rujukan: `node_modules/next/dist/docs/app/api-reference/functions/io.md`. Tempat lama yang memakai `await connection()` berperilaku sama. |
| K-170 | Server tes e2e dijalankan lewat `tests/e2e/server.mjs`, yang menyalin keluarannya ke `tests/e2e/.server.log`; proyek Playwright `penutup` berjalan paling akhir dan gagal bila log itu memuat galat Next.js atau galat tak terduga dari kode aplikasi | Galat K-169 muncul 41 kali per putaran tes tanpa menggagalkan satu tes pun, dan baru ketahuan saat `next dev` dicoba. Penjaga ini dibuktikan dengan menjalankannya pada kode sebelum perbaikan (harus gagal) dan sesudahnya (harus lolos). |
| K-171 | Semua tes peramban memakai `test` dari `tests/e2e/uji.ts`: tes gagal bila halaman melempar galat yang tidak ditangkap atau menulis galat ke konsol. Jawaban 401, 403, dan 404 untuk alamat halaman dikecualikan; untuk berkas aset tidak | Pasangan K-170 di sisi peramban: galat hidrasi atau skrip yang gagal dimuat sering tidak mengubah apa yang terlihat. Konteks peramban yang dibuat tes sendiri ikut dipantau. `tests/e2e/penjaga-peramban.spec.ts` menguji penjaganya dengan galat buatan, dan `tests/unit/struktur.test.ts` menolak berkas tes peramban yang memakai `test` asli Playwright. |
| K-172 | Setelah server menolak isian, fokus dipindahkan ke isian pertama yang salah di dalam `useLayoutEffect` (`src/komponen/ui/kirim.tsx`, `src/komponen/penumpang/form-pesan.tsx`), tidak lagi lewat `requestAnimationFrame` | Bingkai animasi bisa datang sebelum React merender galatnya; saat itu belum ada isian bertanda `aria-invalid`, sehingga fokus sesekali tidak berpindah. Ketahuan dari satu kegagalan tes e2e kota (O-02) yang biasanya lolos. Tes cek pesanan (P-08) yang gagal pada putaran yang sama punya sebab lain: tes mengetik lagi sebelum jawaban kedua tiba, karena pesan galat percobaan pertama masih tampil. Tes itu sekarang menunggu fokus kembali ke isian; harapannya bertambah, tidak ada yang dilonggarkan. |
| K-173 | Pemeriksaan axe di tes e2e dijalankan pada tampilan akhir halaman (`padaTampilanAkhir` di `tests/e2e/bantuan.ts`, memakai `prefers-reduced-motion`); tes layar 360 px untuk halaman masuk memakai konteks pengunjung yang dikosongkan dengan sengaja | Dua tes yang hasilnya bergantung pada waktu, ketahuan saat seluruh tes dijalankan sekali pada `next dev`. Pertama, axe bisa menilai kontras di tengah animasi masuk 320 md, saat teks masih setengah tembus pandang. Kedua, konteks yang dibuat dengan `browser.newContext()` ikut mewarisi sesi admin dari `test.use`, sehingga halaman masuk sebenarnya sedang mengalihkan ke panel saat diukur. Warna dan tata letak akhir yang dinilai tidak berubah. Putaran `next dev` itu tidak dijadikan tes tetap: lima tes panel gagal di sana, tampaknya karena tombol ditekan sebelum halaman selesai dikompilasi dan dihidrasi (log server menunjukkan form terkirim sebagai POST biasa), hal yang tidak terjadi pada hasil build. |

## Loket dan agen (Tahap 3)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-200 | Lima izin baru di `src/server/izin.ts`: `loket:jual` (loket, admin), `manifes:lihat` (kru, admin), `tiket:pindai` (kru), `perjalanan:kelola` (admin), `keuangan:kelola` (keuangan) | Mengikuti tabel "Pengguna dan peran" di PRD. Admin boleh menjual di loket karena PRD menulis pesanan ditambah "lewat layar loket"; admin boleh melihat manifes tetapi tidak memindai. |
| K-201 | Penjualan loket memakai jalur kursi yang sama dengan web: kunci advisory per perjalanan, pelepasan kunci kedaluwarsa di transaksi yang sama, lalu exclusion constraint. Pesanan, pembayaran tunai berstatus lunas, dan tiket terjual ditulis dalam satu transaksi lewat `terbitkanTunai` di layanan pembayaran | Aturan 1, 2, dan 3. Trigger `tiket_terbit_setelah_lunas` tetap berlaku, jadi tidak ada tiket loket tanpa catatan uang. Tes struktur menolak pemanggilan `terbitkanTunai` dari tempat lain. |
| K-202 | Form jual membawa kunci idempoten, dan total yang dilihat petugas ikut dikirim. Server menghitung ulang harga; bila berbeda, penjualan ditolak (`HARGA_BERUBAH`). Uang diterima harus cukup, dan kembaliannya dihitung server | Tombol yang tertekan dua kali tidak menjual dua kali, dan petugas tidak menagih harga lama (Aturan 6). |
| K-203 | Satu penjualan loket maksimal 4 kursi, sama dengan web. Biaya layanan loket 0 | Batas yang sama memudahkan petugas dan tes; rombongan ada di kolom "Ditunda". |
| K-204 | Cetak tiket memakai halaman biasa dengan gaya cetak peramban (`print:hidden`), satu lembar per penumpang dengan QR | Berjalan di printer apa pun yang dikenal peramban, tanpa driver atau aplikasi tambahan. |
| K-205 | Petugas melihat penjualannya sendiri per hari; admin melihat semua petugas. Layar loket tidak punya tombol batal | PRD: "lihat penjualannya sendiri". Pembatalan tiket loket belum diatur PRD (lihat RANCANGAN butir 34). |
| K-206 | Loket, kru, dan keuangan memakai satu kerangka staf bertab (`src/komponen/staf/`), dan `/staf` mengalihkan tiap peran ke layarnya | Satu tempat untuk kepala halaman, tombol keluar, dan keadaan galat; penjaga izin tetap di tiap halaman, bukan di kerangka (dijaga tes struktur). |

## Manifes dan pindai QR (Tahap 3)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-210 | Kru ditugaskan admin per perjalanan (paling banyak 6), dari halaman operasional perjalanan | PRD: kru bekerja "pada perjalanan yang ditugaskan". Penjadwalan kru otomatis ada di kolom "Ditunda". |
| K-211 | Untuk kru yang tidak ditugaskan, layanan melempar `DILARANG`; halaman, pemindai, dan unduhan CSV menjawab seperti perjalanan itu tidak ada (404) | Kru tidak bisa menebak perjalanan mana yang ada, dan tidak ada data penumpang yang ikut terkirim. |
| K-212 | Manifes hanya memuat tiket terjual. Kru tidak melihat nomor telepon; admin melihatnya; email tidak ditampilkan kepada siapa pun | Data pribadi sekecil mungkin di ponsel kru. |
| K-213 | CSV manifes: UTF-8 dengan BOM, baris CRLF, semua kolom dikutip, dan sel yang diawali `=`, `+`, `-`, atau `@` diberi tanda petik tunggal | Terbuka rapi di Excel, dan nama penumpang tidak bisa menjadi rumus. |
| K-214 | Pemindai memakai kamera belakang lewat `getUserMedia`. `BarcodeDetector` dipakai bila peramban mendukung QR; bila tidak, `jsqr` 1.4.0 dimuat saat dibutuhkan. Ada isian kode manual, dan token yang sama diabaikan selama 6 detik | Berjalan di Chrome Android maupun Safari iOS tanpa aplikasi. QR yang masih di depan kamera tidak dicatat berkali-kali. |
| K-215 | Pemindaian dibuka 6 jam sebelum berangkat sampai 12 jam setelah tiba | Cukup untuk bus yang terlambat, tetapi tiket besok tidak bisa "dipakai" hari ini. |
| K-216 | Tiap pindaian dicatat di tabel `pindai` yang hanya bisa ditambah, termasuk yang ditolak dengan alasannya: tidak dikenal, salah perjalanan, sudah dipakai, tiket dibatalkan, belum dibayar, perjalanan dibatalkan. Untuk QR salah perjalanan, nama penumpangnya tidak ditampilkan | O-04, dan jejak bila ada sengketa. |
| K-217 | Kru bisa menandai dengan tangan: naik, tidak hadir, atau mengembalikannya ke belum | QR yang rusak atau ponsel penumpang yang mati tidak menahan bus. Tidak hadir tidak memicu refund (PRD: 0%). |

## Ganti bus dan batalkan perjalanan (Tahap 3)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-220 | Bus pengganti harus aktif, sekelas, dan tidak dipakai perjalanan lain pada waktu yang sama. Perjalanan yang busnya diganti ditandai `bus_manual` | Harga yang sudah dibayar tetap sesuai kelasnya, dan rotasi jadwal tidak menimpa pilihan admin. |
| K-221 | Kursi dipertahankan menurut nomornya. "Belum mendapat kursi" dihitung saat dibaca (nomor kursi tiket tidak ada di denah bus sekarang), bukan status tersimpan; baris tiket tidak diubah dan tidak dihapus | Tes wajib Tahap 3. Bila bus semula kembali dipasang, semua penumpang otomatis punya kursi lagi. |
| K-222 | Pesanan yang belum dibayar pada kursi yang hilang dibatalkan saat bus diganti | Penumpangnya belum membayar, dan kursi itu tidak bisa lagi dijanjikan. |
| K-223 | Tiap penumpang tanpa kursi diberi kursi pengganti (QR tidak berubah) atau direfund 100% untuk tiket itu saja; biaya layanan ikut pada tiket terakhir pesanan. Tiket yang sudah naik tidak bisa direfund dari sini | O-05: "kursi pengganti atau refund". E-tiket yang sudah dipegang penumpang tetap berlaku. |
| K-224 | Perjalanan bisa dibatalkan selama masih terjadwal dan belum tiba di kota terakhir. Semua pesanan lunas direfund 100% termasuk biaya layanan, pesanan belum dibayar dibatalkan, busnya bebas, dan perjalanan itu tidak bisa dijalankan lagi | PRD "Refund": dibatalkan PO 100%. |
| K-225 | Pemberitahuan ganti bus, kursi pengganti, pembatalan, dan refund terkirim lewat antrean pengiriman yang sama dengan e-tiket (WhatsApp, cadangan SMS, dan email bila ada) | Pengulangan dan jalur cadangan yang sudah teruji di Tahap 2 ikut berlaku. |

## Refund dan rekonsiliasi (Tahap 3)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-230 | Keuangan mengirim dana di luar aplikasi lalu mencatatnya: saluran (transfer bank, tunai, gateway), nomor bukti (wajib kecuali tunai), dan catatan. Aplikasi tidak memanggil API refund gateway dan tidak menyimpan nomor rekening | Tidak ada pembayaran nyata tanpa izin, dan penyedia gateway belum dipilih. Refund yang gagal dikirim bisa dicoba lagi; yang sudah selesai dikunci basis data (`refund_selesai_tetap`). |
| K-231 | Rekonsiliasi per hari WIB dari tiga sisi. Gateway: tiap transaksi lunas di sistem dibandingkan dengan catatan gateway. Kas: uang tunai tiap petugas dibandingkan dengan setoran yang diterima Keuangan. Sistem: uang masuk harus terurai habis menjadi tiket yang masih berlaku, potongan pembatalan, refund terkirim, dan refund belum terkirim | O-07 dan tujuan PRD "selisih yang belum dijelaskan Rp0". |
| K-232 | Adapter pembayaran boleh menyediakan `laporanLunas(tanggal)`. Bila tidak ada, sistem bertanya status tiap transaksi hari itu (paling banyak 400) dan menandai barisnya sebagai hasil "cek status" | Gateway tiruan punya laporan; untuk Midtrans laporan penyelesaian belum ditulis karena belum ada kunci sandbox. |
| K-233 | Selisih total adalah jumlah nilai mutlak tiap selisih | Setoran berlebih pada satu petugas tidak menutupi kekurangan petugas lain. |
| K-234 | Hari hanya bisa ditutup setelah lewat. Bila masih ada selisih, penjelasan minimal 10 karakter wajib diisi dan tersimpan. Angka pokoknya disalin saat ditutup, setoran hari itu terkunci, dan hari bisa dibuka lagi oleh Keuangan (tercatat di log audit) | Laporan lama tidak berubah diam-diam, tetapi salah tutup masih bisa diperbaiki. |

## Tes (Tahap 3)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-240 | Proyek Playwright `operasional` berjalan setelah `penjualan` dan sebelum `panel`. Satu perjalanan seed digeser lewat SQL supaya berangkat dua jam lagi (dengan bus khusus tes), lalu dikembalikan di akhir berkas | Loket masih menjual dan pemindaian sudah dibuka, jam berapa pun tes dijalankan. |
| K-241 | Tes pindai memakai kamera tiruan Chromium: berkas video Y4M berisi QR tiket yang baru dijual (`tests/e2e/kamera-tiruan.ts`), diputar lewat `--use-file-for-fake-video-capture` | Yang diuji benar-benar jalur kamera sampai server, bukan hanya isian kode manual. |
| K-242 | Sebelum axe dijalankan, pemberitahuan yang melayang ditutup dan halaman digulir ke atas | axe menilai ukuran target sentuh dari letak elemen saat itu; bilah atas yang menempel menutupi sebagian tombol di bawahnya ketika halaman sedang digulir, lalu tombol 40 px dinilai terlalu kecil. Aturan axe tidak dimatikan. |
| K-243 | Gerbang Tahap 3 adalah tes integrasi `tests/integrasi/simulasi-hari.test.ts`, ikut `npm test`; `npm run simulasi:hari` menjalankannya dengan laporan. Simulasi menyimpan buku kasnya sendiri dari tabel harga PRD dan membandingkannya dengan hitungan sistem | Selisih nol baru berarti bila angka pembandingnya tidak berasal dari sistem yang diuji. Rincian di [SIMULASI-HARI.md](SIMULASI-HARI.md). |
| K-244 | Tes struktur diperluas ke loket, kru, dan keuangan: tiap halaman memanggil penjaga izinnya, tiap server action lewat `jalankanAksi`, tiap route handler mengambil aktor dari sesi, tiap layanan staf diuji di `tests/integrasi/hak-akses*.test.ts`, dan `terbitkanTunai` hanya dipanggil layanan loket | Aturan 3 dan 11 tetap terjaga saat layar baru ditambahkan. `hak-akses-operasional.test.ts` memanggil tiap fungsi dengan tiap peran. |
| K-245 | Tes lama yang disesuaikan, tanpa ada yang dihapus atau dilonggarkan. `pembayaran.test.ts`: nama batasan refund mengikuti skema baru (`refund_otomatis_unik`, `refund_tidak_melebihi_pembayaran`, `refund_nilai_sah`). `batal.test.ts`: tes pembatalan oleh PO ikut mengisi nilai pembayaran, karena refund kini tidak boleh melebihi pembayaran. Pembantu `isiPesanan` memakai metode `qris`, karena `tunai` kini wajib punya petugas. `masuk.setup.ts` dan `masuk-pertama.spec.ts`: harapan "Layar kerja peran ini belum dibuka" diganti layar kerja tiap peran yang sekarang ada | Skema Tahap 3 menambah batasan pada refund dan pembayaran tunai, dan layar sementara Tahap 1 sudah diganti layar sungguhan. |
| K-246 | Hasil `useKirim` selalu dipecah saat dipakai (`const { kirim, tunda, galat } = useKirim(...)`); `npm run typecheck` menjalankan `next typegen` lebih dulu | Objeknya memuat `refForm`, dan aturan lint `react-hooks/refs` menolak pembacaan properti objek itu saat render. Tipe `PageProps<"/alamat">` untuk halaman baru baru ada setelah typegen. |

## Jadwal yang dijual di web (Tahap 4)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-300 | Pilihan "dijual di web" ada di jadwal (`jadwal.dijual_di_web`, bawaan ya), bukan di tiap perjalanan | Percontohan memilih per jadwal (Pagi dua arah). Satu saklar per jadwal bisa dibalik tanpa menyentuh ratusan perjalanan, dan perjalanan yang dibuat worker langsung mengikutinya |
| K-301 | Pemeriksaannya di layanan (`siapkanPenjualan` untuk kanal web, dan pencarian di `layanan/pencarian.ts`), bukan hanya di halaman | Alamat halaman pesan bisa diketik langsung; penolakan harus terjadi di server (Aturan 11) |
| K-302 | Pesanan web yang sudah dibuat tetap bisa dibayar dan dibuka setelah jadwalnya dijadikan hanya loket | Saklar ini menghentikan penjualan baru; pemesan yang sedang membayar tidak boleh kehilangan kursinya |

## Log dan pemantauan (Tahap 4)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-310 | Log server satu baris JSON per kejadian (`src/server/log.ts`), tanpa pustaka log | Cukup untuk dibaca `docker logs` dan pengumpul log apa pun; satu dependensi lebih sedikit |
| K-311 | Data pribadi disaring dua lapis: menurut nama kunci (nama, email, telepon, token, sandi, dan sejenisnya menjadi `[disaring]`) dan menurut bentuk teks (alamat email, nomor telepon, parameter kueri Drizzle) | Galat basis data dan pustaka sering memuat nilai kolom di pesannya; menyaring kunci saja tidak menangkapnya |
| K-312 | Dari galat PostgreSQL yang dicatat hanya kode, nama batasan, dan tabel; `detail` tidak | `detail` memuat nilai baris yang melanggar, misalnya nomor telepon |
| K-313 | Pesan log untuk kegagalan sungguhan tetap memuat frasa yang dijaga tes penutup (`gagal memproses notifikasi`, `galat tak terduga`); kejadian yang wajar (webhook bertanda tangan salah) tidak | Penjaga log di tes peramban dan uji beban tetap menangkap kegagalan tanpa salah tangkap |
| K-314 | Peringatan sistem disimpan di tabel `peringatan`, satu baris terbuka per jenis dan kunci, dengan hitungan kejadian | Seribu webhook gagal tidak boleh menjadi seribu baris atau seribu pesan ke orang yang berjaga |
| K-315 | `laporkan()` tidak pernah melempar galat dan berjalan di luar transaksi pemanggil | Pemantauan yang rusak tidak boleh menggagalkan pembayaran atau pengiriman tiket |
| K-316 | Peringatan diteruskan worker ke saluran jaga lewat adapter (`ADAPTER_PERINGATAN`: tiruan atau webhook berisi `{"text": …}`); diteruskan ulang paling cepat tiap 60 menit bila kejadiannya bertambah | Bentuk webhook itu diterima Slack, Google Chat, dan banyak layanan lain tanpa memilih penyedia sekarang. Teks yang diteruskan sudah disaring dari data pribadi |
| K-317 | Tiap tugas worker mencatat detak (`detak_worker`); tugas dianggap terlambat setelah tiga kali jedanya (minimal 2 menit). `GET /api/sehat/worker` menjawab 503 bila ada yang terlambat | Worker yang mati diam-diam adalah kegagalan paling mahal: kursi tidak dilepas dan tiket tidak terkirim. Alamat itu untuk pemantau luar |
| K-318 | Galat yang tidak tertangkap saat melayani permintaan dicatat lewat `onRequestError` (`src/instrumentation.ts`) dengan pola rute, bukan alamat lengkap | Alamat lengkap memuat kode booking dan token tiket |
| K-319 | Tidak memakai layanan pemantauan galat pihak ketiga | Memilihnya berarti mengirim data ke penyedia baru; itu keputusan PO. Log terstruktur dan tabel peringatan bisa disambungkan ke layanan mana pun nanti |
| K-320 | Tes lama yang disesuaikan: `pembayaran.test.ts` "webhook dengan tanda tangan salah ditolak dan tidak mengubah apa pun" kini mengecualikan tabel `peringatan` dari perbandingan dan menegaskan ada tepat satu peringatan `webhook_ditolak` berhitungan 3 | Webhook yang ditolak sekarang sengaja meninggalkan jejak peringatan. Semua tabel lain tetap dibandingkan utuh, jadi jaminannya tidak berkurang |

## Pengingat keberangkatan P-10 (Tahap 4)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-330 | Pengingat masuk antrean pengiriman yang sama dengan e-tiket (`pengiriman`, jenis `pengingat_24` dan `pengingat_3`), diantrekan worker tiap 5 menit | Percobaan ulang, cadangan SMS, dan pencatatan sudah ada di antrean itu |
| K-331 | Satu pengingat per pesanan, jenis, dan kanal, dijaga indeks unik sebagian di basis data | Worker yang berjalan dua kali atau dua worker sekaligus tidak mengirim pengingat ganda |
| K-332 | Pengingat yang baru bisa dikirim setelah batas terlambatnya lewat ditandai gagal tanpa cadangan SMS dan tanpa peringatan | Pengingat "3 jam lagi" yang tiba setelah bus berangkat lebih buruk daripada tidak ada |
| K-333 | Tiket yang terbit setelah waktu pengingatnya lewat tidak mendapat pengingat itu | Orang yang membeli dua jam sebelum berangkat baru saja menerima e-tiketnya |

## Pindai tanpa sinyal O-06 (Tahap 4)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-340 | Halaman `/luring` statis dan berada di luar area `/kru` yang dijaga sesi; manifes diberikan route handler `/kru/perjalanan/[id]/luring` hanya kepada kru yang ditugaskan | Halaman harus terbuka dari simpanan ponsel tanpa server. Halamannya sendiri tidak memuat data; yang dijaga adalah datanya |
| K-341 | Halaman disimpan service worker (`public/sw-luring.js`, cakupan `/luring`); manifes dan antrean pindaian di IndexedDB | Service worker untuk berkas, IndexedDB untuk data yang berubah. Service worker tidak pernah menyimpan manifes atau jawaban server |
| K-342 | Halaman baru menggantikan yang tersimpan hanya setelah semua berkasnya ikut tersimpan | Rilis baru yang terunduh setengah di sinyal lemah tidak boleh membuat halaman tidak bisa dibuka di jalan |
| K-343 | Service worker hanya didaftarkan pada build produksi | Saat pengembangan berkas berubah terus; menyimpannya menampilkan kode basi |
| K-344 | `/luring` memakai route handler dan `fetch`, bukan server action, tanpa `import()` dan tanpa navigasi aplikasi; dijaga tes struktur | Nomor server action berubah tiap build, sedangkan halaman di ponsel bisa berumur berhari-hari. Semua kode harus sudah termuat sebelum sinyal hilang |
| K-345 | Ponsel tidak menyimpan token QR, hanya sidiknya: SHA-256 dari garam acak per unduhan ditambah token | Ponsel yang hilang atau dipinjam tidak bisa dipakai membuat QR tiket. Garam per unduhan membuat sidik dari dua ponsel tidak bisa dicocokkan |
| K-346 | Sinkron idempoten lewat nomor pindaian buatan ponsel (`pindai.id_klien`, unik); kiriman ulang mengembalikan hasil yang sudah tercatat | Jawaban server bisa hilang di sinyal lemah dan ponsel akan mengirim lagi |
| K-347 | Server memeriksa ulang tiap pindaian dengan aturan pindai tersambung dan mencatat alasannya sendiri; jam ponsel dipakai sebagai jam naik tetapi dipotong ke jam server dan harus berada di jendela pindai | Server tetap sumber kebenaran. Jam ponsel bisa salah atau diubah |
| K-348 | QR yang tidak ada di manifes ponsel dikirim tokennya saat sinkron; bila ternyata tiket sah, server mencatatnya ditolak (`tidak_di_manifes`) dan menandainya "perlu ditinjau", tidak pernah menaikkannya sendiri | Saat itu penumpang sudah ditolak atau diurus kru; menaikkannya diam-diam membuat catatan berbeda dari kenyataan |
| K-349 | Nomor pindaian milik perjalanan lain dijawab "tidak dikenal" | Kru tidak boleh bisa membaca hasil pindai perjalanan yang bukan tugasnya dengan menebak nomor |
| K-350 | Sinkron menolak permintaan yang asalnya (`Origin`) bukan aplikasi ini dan yang bukan JSON | Route handler tidak mendapat pengaman lintas situs bawaan server action |
| K-351 | Manifes di ponsel terhapus sendiri 24 jam setelah jendela pindai berakhir, kecuali masih ada pindaian belum terkirim; kru bisa menghapusnya lebih dulu | Data penumpang tidak tinggal di ponsel lebih lama dari perlunya, tetapi pindaian tidak boleh hilang |
| K-352 | Kamera pemindai dipisah menjadi `komponen/kru/kamera-qr.tsx` dan dipakai layar tersambung dan tanpa sinyal; layar tanpa sinyal membawa jsQR sejak awal | Satu jalur kamera untuk diuji; tanpa sinyal tidak ada yang bisa dimuat belakangan |
| K-353 | Tujuan setelah login (`tujuanAman`) kini menerima `/kru`, `/loket`, `/keuangan`, dan `/luring` | Kru yang sesinya habis di jalan harus kembali ke halaman pindainya, bukan ke beranda. Tetap hanya jalur lokal |
| K-354 | Tes peramban O-06 memutus jaringan dengan `context.setOffline(true)`, memuat ulang halaman, memindai lewat isian kode, lalu menyambung lagi; pindaian ganda dari "ponsel lain" ditiru dengan mengubah status tiket lewat SQL | Yang diuji service worker, IndexedDB, dan sinkron sungguhan. Kamera sudah diuji di tes O-04 lewat komponen yang sama |

## Cadangan dan rilis (Tahap 4)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-360 | Cadangan berkelanjutan dengan arsip WAL bawaan PostgreSQL (`archive_timeout` 5 menit) ditambah cadangan dasar harian (`pg_basebackup`), tanpa alat pihak ketiga | Batas kehilangan data 15 menit tidak bisa dicapai dengan `pg_dump` berkala. Tiga skrip pendek di `deploy/cadangan` bisa dibaca dan diuji; pgBackRest atau layanan terkelola tetap bisa menggantikannya nanti |
| K-361 | Cadangan dasar tersambung lewat soket lokal yang dibagi antar kontainer | Tidak ada kata sandi di skrip dan tidak ada pintu replikasi ke jaringan |
| K-362 | Hasil cadangan dasar dicatat di `detak_worker` (tugas `cadangan-dasar`); arsip WAL diperiksa worker lewat `pg_stat_archiver` | Cadangan yang macet tampil di `/admin/pemantauan` dan menjadi peringatan, tanpa alat pemantau tambahan |
| K-363 | Latihan pemulihan (`npm run uji:pemulihan`) memakai berkas compose produksi apa adanya di proyek Docker tersendiri `horastrans-uji-pulih` | Yang diuji adalah konfigurasi yang akan dipakai, bukan tiruannya. Basis data kerja tidak tersentuh |
| K-364 | Satu image untuk web, worker, dan migrasi; worker dan migrasi dijalankan dengan `tsx` dari sumber | Sama dengan cara ketiganya dijalankan dan diuji selama pengembangan. Image lebih besar, tetapi tidak ada jalur build kedua yang belum teruji |
| K-365 | Caddy di depan aplikasi untuk HTTPS | Sertifikat otomatis tanpa skrip pembaruan; konfigurasinya belasan baris |
| K-366 | Halaman kebijakan privasi dan syarat layanan berupa draf bertanda jelas, tidak diindeks mesin pencari, dengan isian PO yang ditandai; angka refund dan batas waktu dibaca dari aturan layanan yang berlaku | Dokumen hukum bukan keputusan teknis. Angka yang dibaca langsung tidak bisa berbeda dari yang dihitung sistem |
| K-367 | `pulihkan.sh` menerima titik waktu berbentuk `2027-01-15T02:30:00Z` dan menuliskannya ke PostgreSQL sebagai `2027-01-15 02:30:00+00` | PostgreSQL 18 menolak akhiran "Z" di `recovery_target_time` karena pengaturan itu dibaca sebelum daftar singkatan zona waktu dimuat. Ditemukan oleh latihan pemulihan: kontainer menyala ulang terus dengan "invalid value for parameter". Latihan kini berhenti dengan log PostgreSQL bila kontainer gagal menyala tiga kali |
| K-368 | Cadangan dasar yang gagal dicoba lagi 15 menit kemudian, bukan pada putaran harian berikutnya | Satu kegagalan sesaat tidak boleh membuat cadangan dasar berumur dua hari |
| K-369 | Tes peramban Tahap 4 memeriksa dokumen yang tampak saja (`filter({ visible: true })`) | Dengan Cache Components, Next menyimpan halaman sebelumnya secara tersembunyi; dua dokumen draf ada di DOM sesudah berpindah lewat tautan kaki halaman |
| K-370 | Berkas compose produksi memakai nama proyek `horastrans-produksi`, bukan `horastrans` | Proyek pengembangan bernama `horastrans` dengan volume `horastrans_pgdata`. Nama yang sama membuat berkas produksi memakai volume basis data pengembangan bila dicoba di mesin pengembang |
| K-371 | Layanan `cadangan` menunggu tabel `detak_worker` ada (paling lama 5 menit) sebelum cadangan dasar pertamanya | Ditemukan saat mencoba image: cadangan pertama berjalan sebelum migrasi, sehingga hasilnya tidak tercatat dan pemantauan baru menampilkannya sehari kemudian. Batas 5 menit menjaga cadangan tetap berjalan walau skema tidak pernah terpasang |
| K-372 | `NPM_CONFIG_UPDATE_NOTIFIER=false` di image | `npx` menghubungi registry tiap kontainer menyala hanya untuk menawarkan versi npm baru |
| K-373 | Putaran diagnostik pada `next dev` di akhir Tahap 4 dicatat apa adanya: log server tanpa galat prerender atau galat tak terduga; 7 tes gagal karena tombol ditekan sebelum halaman selesai dikompilasi, dan 12 tes sesudahnya tidak jalan | Mode dev bukan yang dirilis; hasil build lulus 108 dari 108. Satu yang perlu diingat: pada tes rebutan kursi loket lawan web, mode dev memuat ulang halaman data penumpang sehingga penolakannya tampil sebagai "Kursi 2A sudah tidak tersedia" dari halaman, bukan "baru saja diambil orang lain" dari formulir. Keduanya menolak, dan halaman itu tidak diubah di Tahap 4 |
| K-374 | Koreksi K-373: kegagalan tes rebutan kursi loket lawan web bukan khusus mode dev. Pada audit sesudah Tahap 4, 1 dari 2 jalan penuh `npm run test:e2e` terhadap hasil build gagal di tes yang sama. Tes itu kini memeriksa keadaan akhir halaman (peringatan "Kursi 2A sudah tidak tersedia", tombol lanjut hilang), sama seperti tes rebutan di `penjualan.spec.ts` | Pesan penolakan dari formulir hanya tampil sekejap: aksi pertama sebuah peramban menulis cookie perangkat, Next memuat ulang halaman, halaman melihat kursinya terisi dan mengganti formulir dengan peringatan. Menunggu pesan yang sekejap itu membuat tes kadang lulus dan kadang gagal. Perilaku aplikasi tidak diubah |
| K-375 | Alamat pengunjung diambil dari butir ke-N dari kanan pada `X-Forwarded-For`, dengan N = `JUMLAH_PROXY_TEPERCAYA` (bawaan 1). `x-real-ip` tidak lagi dibaca. Caddy menimpa kepala itu dengan alamat yang benar-benar tersambung (`header_up X-Forwarded-For {remote_host}`) | Audit: dengan mengambil butir paling kiri, memutar isi kepala meloloskan 16 dari 16 tebakan dari batas per alamat. Butir kiri diisi pengunjung; hanya butir yang ditambahkan proxy sendiri yang bisa dipercaya. Bila kelak ada CDN di depan Caddy, nilainya 2 dan Caddy perlu `trusted_proxies`; tanpa itu semua pengunjung terlihat sebagai alamat CDN |
| K-376 | Hitungan gagal dipegang per email dan per alamat (masuk staf, masuk penumpang) dan per kode booking dan per alamat (cek pesanan), tetap 5 kali per 15 menit. Untuk penumpang dan cek pesanan ada batas kedua dari semua alamat: 50 kali per 15 menit. Staf tidak diberi batas kedua | Audit: lima sandi salah dari orang luar mengunci email staf 15 menit, dan lima tebakan pada satu kode booking mengunci pemilik sahnya. Batas kedua menghentikan tebakan dari banyak alamat tanpa bisa dipicu satu orang iseng (butuh sedikitnya 10 alamat). Staf dilindungi langkah kedua (kode verifikasi) dan tiap kegagalan tercatat di log audit, jadi admin tidak boleh bisa dikunci dari luar sama sekali. Ini tetap memenuhi Aturan 9 (jumlah percobaan dibatasi) |
| K-377 | Pesanan web yang belum dibayar dibatasi per alamat internet: paling banyak satu lebih banyak daripada batas per kontak (bawaan 2, jadi 3). Yang disimpan di `pesanan.alamat_hash` adalah HMAC alamat, bukan alamatnya. Permintaan yang ditolak memunculkan peringatan `kursi_dikunci_massal` di halaman pemantauan. Alamat yang tidak diketahui tidak dibatasi | Audit: satu skrip tanpa akun mengunci 28 dari 28 kursi satu bus dalam 0,9 detik dengan mengarang kontak dan membuang cookie. Alamat tidak bisa dikarang (K-375). Satu lebih banyak dari batas per kontak supaya dua orang di satu jaringan rumah tidak saling menghalangi. Sisa risiko: satu alamat masih bisa menahan sampai 12 kursi selama 15 menit, dan penyerang dengan banyak alamat bisa lebih; penutup sepenuhnya butuh CAPTCHA atau pembayaran di muka, yang merupakan keputusan produk |
| K-378 | Keluar akun penumpang menaikkan `versi_sesi`, sama seperti staf | Audit: cookie sesi yang disalin sebelum keluar masih membuka "Pesanan saya" sampai 12 jam, karena sesi berupa JWT. Akibatnya keluar di satu perangkat mengeluarkan semua perangkat akun itu; itu harga yang wajar untuk sesi tanpa penyimpanan di server |
| K-379 | Tautan tiket berbentuk `/t/<KODE>-<batas>-<tanda>`: berlaku sampai 24 jam sesudah bus tiba dan paling singkat 72 jam sejak pesan dikirim; batasnya ikut ditandatangani. Pemesan bisa mematikan semua tautan yang beredar ("Matikan tautan lama", menaikkan `versi_akses`); kirim ulang tiket memberi tautan baru | Audit: tautan tidak pernah habis dan `versi_akses` tidak pernah ditulis, jadi pesan yang diteruskan atau tercatat di log menjadi kunci seumur hidup. 72 jam menjaga kabar refund yang dikirim sesudah perjalanan tetap bisa dibuka. Belum ada yang dirilis, jadi tautan bentuk lama tidak perlu didukung |
| K-380 | Akses yang hanya berasal dari tautan tiket cukup untuk melihat pesanan, mengunduh tiket, kirim ulang, dan membayar, tetapi tidak untuk membatalkan pesanan atau mematikan tautan; untuk itu diminta kode booking + email atau nomor telepon (atau akun pemilik). Bukti yang lebih kuat di peramban yang sama tidak diturunkan oleh tautan | Pembatalan tidak bisa diurungkan, dan pesan berisi tautan mudah diteruskan. PRD Aturan 9 memang menyebut kode booking + kontak sebagai cara tamu membuka pesanan; tautan adalah kemudahan tambahan. Pemesan yang membuka dari tautannya sendiri perlu satu langkah tambahan sebelum membatalkan |
| K-381 | Huruf IBM Plex Sans dan Mono (subset latin, lima berkas woff2, lisensi SIL OFL 1.1) disimpan di `src/app/huruf` dan dimuat dengan `next/font/local` | Audit: satu build gagal karena `next/font/google` tidak bisa mengambil huruf dari Google Fonts. Build dan image Docker kini tidak butuh server luar. `tests/unit/struktur.test.ts` menjaga supaya `next/font/google` tidak kembali |

## Perbaikan hasil audit, bagian kedua (temuan 1, 3, 8, 11 sampai 16)

| No | Keputusan | Alasan |
| --- | --- | --- |
| K-382 | Midtrans produksi hanya menyala bila `MIDTRANS_LINGKUNGAN=produksi` diisi dengan sengaja dan kuncinya bukan kunci sandbox; nilai bawaan tetap `sandbox`. Simulator gateway tiruan hanya terbuka untuk pemegang pesanan atau admin. Selama adapter tiruan dipakai, halaman penumpang, pemantauan, dan daftar refund menampilkan penanda uji coba, dan refund atas pembayaran tiruan ditandai "tidak ada uang yang masuk" | Audit temuan 1: tidak ada konfigurasi yang membuat tiket web berharga uang sungguhan, siapa pun bisa "melunasi" pesanan orang lain di simulator, dan refund atas pembayaran tiruan terlihat seperti uang yang harus dikirim. Mode produksi belum pernah dijalankan; menyalakannya tetap menunggu izin Pemilik (daftar periksa B5) |
| K-383 | Panel admin › Pesanan hanya untuk peran admin (izin baru `pesanan:kelola`). Yang bisa diubah: nama, email, dan telepon pemesan, nama penumpang, dan jadwal; menghapus tidak ada, pesanan dibatalkan dengan alasan dan memakai aturan refund yang sama dengan penumpang. Setiap perubahan wajib beralasan, masuk riwayat pesanan (tanpa nilai kontaknya) dan log audit (dengan nilai sebelum dan sesudah). Mengubah email atau telepon mematikan tautan tiket lama, mengalihkan pesan yang masih antre ke kontak baru, dan mengirim e-tiket ke kanal yang berubah | Audit temuan 3: baris "Pesanan" di tabel Panel admin PRD belum ada. PRD memberi petugas loket hanya "buat pesanan, lihat penjualannya sendiri", jadi loket tidak diberi hak ini; lihat RANCANGAN bagian 4 butir 53 |
| K-384 | Pindah jadwal hanya ke keberangkatan dengan kota naik dan turun yang sama dan tarif per kursi yang sama, selama pesanan berstatus terbit, bus belum berangkat, dan belum ada penumpangnya yang naik. Keberangkatan tujuan diperiksa dengan pemeriksaan yang sama dengan menjual di loket. Penulisan tiketnya berada di layanan pembayaran (`pindahkanTiketTerjual`), yang hanya menyentuh tiket berstatus terjual | Aturan 6: harga di pesanan tidak diubah, jadi pindah ke tarif lain berarti selisih uang yang belum punya aturan (butir 54). Aturan 1: kursi tujuan tetap dijaga exclusion constraint. Aturan 3: tes struktur menjaga agar status terjual hanya ditulis layanan pembayaran; pintu pindah diberi penjaga sendiri, bukan pengecualian di tesnya |
| K-385 | "Jadwal diubah" untuk perjalanan yang sudah bertiket dikerjakan sebagai "Ubah jam berangkat" di halaman perjalanan: tanggal tetap, semua jam singgah ikut bergeser, wajib beralasan. Setiap pesanan aktif diberi tahu dan mendapat hak refund 100% termasuk biaya layanan (alasan refund `dibatalkan_po`) sampai bus berangkat; pesanannya tidak dibatalkan otomatis. Mengubah templat jadwal tetap tidak menyentuh perjalanan yang sudah bertiket. Alamat titik naik atau turun yang berubah dikabarkan ke pemegang tiket terbit yang memakainya. Pesanan yang penumpangnya sudah naik tidak bisa dibatalkan | PRD Panel admin: "bila sudah ada tiket, penumpang diberi tahu dan boleh refund penuh" dan "penumpang diberi tahu bila titik naiknya pindah". Yang belum diatur PRD dicatat di RANCANGAN bagian 4 butir 55 dan 56. Audit temuan 11 menemukan penumpang yang sudah naik masih bisa membatalkan dan meminta refund |
| K-386 | Pindai tanpa sinyal: pindaian yang diterima ponsel dikirim bersama isi QR-nya dan server mencocokkannya dengan tiketnya (isi QR dibuang dari ponsel begitu terkirim); kiriman yang tiba lebih dari 48 jam setelah jam pemindaian ditutup ditolak (`terlambat_sinkron`) tetapi tetap tercatat; pindaian yang diterima ponsel lalu ditolak server (tiket sudah dipakai, dibatalkan, belum dibayar, perjalanan batal, QR tidak cocok) memunculkan peringatan `pindai_luring_bentrok` tanpa nama penumpang. Manifes di ponsel dihapus saat jam pemindaian berakhir atau kru menekan Keluar, menggantikan K-351 (24 jam sesudahnya) | Audit temuan 11 dan 15. Dua ponsel tanpa sinyal memang tidak bisa saling tahu, jadi yang bisa diperbaiki adalah bukti dan pemberitahuannya: sebelumnya "pindai" bisa dikirim hanya dengan nomor tiket, jam ponsel dipercaya tanpa batas, dan hanya kru yang melihat selisihnya. Batas 48 jam adalah nilai teknis (butir 58) |
| K-387 | Di produksi `console` dialihkan ke log terstruktur (`pasangPenjagaKonsol`, dipasang di `instrumentation.ts` dan worker); galat Auth.js lewat pencatat sendiri. Penyaring ditambah: nilai yang dikutip PostgreSQL di pesan galatnya, nomor `62812…` tanpa plus, dan kolom seperti `kontak`, `penerima`, `penumpang`, `detail`, `kueri`. Tes penutup e2e memeriksa log server dari nama, email, nomor telepon, dan parameter kueri | Audit temuan 8: Next.js mencetak galat mentah dengan `console.error` sebelum `onRequestError`, lengkap dengan teks SQL, parameter, dan `detail` baris. Batasnya: nama orang di dalam kalimat bebas tidak bisa dikenali mesin; nama dijaga di sumbernya (nama kolom dan parameter kueri yang tidak pernah dicatat). Saat pengembangan penjaga tidak dipasang supaya keluaran `next dev` tetap terbaca |
| K-388 | Log akses Caddy disaring: token pada `/t/<token>` dan seluruh teks kueri dibuang, `Referer` dan `X-Forwarded-For` tidak dicatat, alamat pengunjung dipotong ke /24 (IPv4) dan /48 (IPv6). Log tiap kontainer dibatasi 5 berkas x 20 MB. `npm run uji:log-caddy` memeriksa penyaringnya dengan Caddy sungguhan di kontainer sementara | Audit temuan 8. Sintaks `format filter` diambil dari dokumentasi Caddy (caddyserver.com/docs/caddyfile/directives/log) dan dibuktikan dengan menjalankannya. Kode booking di jalur tetap tercatat, sama seperti di log aplikasi: kode saja tidak membuka pesanan. Yang tersisa: log PostgreSQL sendiri masih memuat `DETAIL` pelanggaran batasan; kini ukurannya ikut dibatasi |
| K-389 | Kabar "dana dikembalikan" dari gateway (refund atau chargeback) dicatat sekali di `pembayaran.dikembalikan_gateway_pada`; status pembayaran tetap lunas dan tiket tidak dibatalkan otomatis. Bila pesanannya tidak punya refund, muncul peringatan tingkat tinggi `dana_ditarik_gateway`. Di rekonsiliasi hari itu nilainya menjadi selisih gateway sampai ada refund yang dicatat selesai lewat gateway untuk pembayaran itu, dan refund yang belum dikirim diberi peringatan supaya dana tidak keluar dua kali | Audit temuan 12: kabar itu hanya menambah satu baris riwayat tiap kali datang, tiketnya tetap berlaku, dan rekonsiliasi menghitung uangnya masih ada. Membatalkan tiket karena chargeback adalah keputusan bisnis (butir 57) |
| K-390 | Aplikasi mengirim sendiri `Content-Security-Policy` (tanpa nonce) dan `Strict-Transport-Security` lewat `headers()` di `next.config.ts`. Skrip sebaris masih diizinkan; skrip, gaya, huruf, bingkai, dan sambungan ke asal lain ditolak; `form-action` hanya ke asal sendiri, halaman bayar Midtrans, dan halaman masuk Google | Audit temuan 13. Nonce mengharuskan semua halaman dirender dinamis dan tidak bisa dipakai bersama Cache Components (panduan CSP Next.js 16.5). Kebijakan ini tidak menghentikan skrip sebaris hasil XSS, tetapi menutup pemuatan skrip dari luar, pengiriman data ke luar lewat `fetch`, pembingkaian, dan pembajakan formulir. Semua tes e2e berjalan di bawah kebijakan ini dan gagal bila ada pelanggaran |
| K-391 | Notifikasi webhook bertanda tangan salah dicatat paling banyak 10 kali per menit per gateway per proses; sisanya tetap dijawab 401 tanpa menulis ke basis data, peringatan, atau log. POST server action dari asal lain (galat "Invalid Server Actions request." dari Next.js) dicatat sebagai `permintaan.asal_ditolak` dan tidak lagi membuat peringatan `galat_server` | Audit temuan 14: orang luar bisa membanjiri log dan membunyikan peringatan tingkat tinggi kapan saja. Hitungan di peringatan menjadi batas bawah, bukan jumlah persis |
| K-392 | Kode pemulihan staf disimpan sebagai HMAC-SHA256 berkunci `KUNCI_ENKRIPSI`, digarami id akun (awalan `h2:`). Kode yang terbit sebelumnya (SHA-256 polos) masih diterima sekali dan hilang saat kode diterbitkan ulang | Audit temuan 15: kodenya hanya 50 bit, jadi SHA-256 polos bisa ditebak-coba dari salinan basis data. Akibatnya: `KUNCI_ENKRIPSI` yang hilang membuat kode pemulihan tidak bisa dipakai, sama seperti rahasia TOTP |
| K-393 | Image Docker tidak lagi membawa `tests/`, `scripts/`, `deploy/`, dan konfigurasi tes | Audit temuan 15: image produksi memuat data uji, kunci khusus tes, dan skrip yang mengosongkan basis data. Web, worker, dan migrasi tidak memakainya; build image dicoba ulang setelah perubahan ini |
| K-394 | `npm run simulasi:hari` dan `npm run uji:pemulihan` menulis hasil ke `test-results/`; `docs/hasil/` hanya ditimpa dengan `--catat` | Audit temuan 16: setiap kali dicoba, dua berkas yang dilacak git berubah |
| K-395 | Tidak dikerjakan dan dicatat sebagai butir terbuka: token QR tetap tersimpan apa adanya di `tiket.token_qr`; arsip cadangan tidak dienkripsi oleh skrip; belum ada penghapusan atau penyamaran data penumpang lama | Token QR harus bisa ditampilkan ulang di e-tiket dan dicari saat dipindai, jadi menyimpannya terenkripsi berarti menambah kolom sidik dan mengubah lima layanan; nilainya kecil selama salinan basis data sendiri sudah memuat seluruh data penumpang. Enkripsi cadangan dan masa simpan data adalah keputusan operasional dan hukum (RANCANGAN bagian 4 butir 59 dan 60, daftar periksa D6 dan D16) |
| K-396 | Riwayat git: alamat email pribadi di semua commit dibiarkan | Menggantinya berarti menulis ulang seluruh riwayat dan memaksa dorong ke GitHub, yang hanya dikerjakan atas perintah Pemilik |
