# Catatan keputusan teknis

Keputusan teknis kecil yang diambil tanpa bertanya, beserta alasannya. Keputusan yang menyentuh aturan bisnis ada di [RANCANGAN.md](RANCANGAN.md) bagian 4 dan menunggu konfirmasi.

Tanggal semua butir: 23 Desember 2026 (Tahap 1), kecuali disebut lain.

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
| K-90 | Tes integrasi memakai PostgreSQL sungguhan pada basis data `horastrans_tes` yang dibuat ulang dari migrasi setiap kali jalan | Exclusion constraint dan trigger hanya bisa dibuktikan oleh PostgreSQL. Penyiapan menolak nama basis data yang tidak berakhiran `_tes` atau `_e2e`. |
| K-91 | Tes end-to-end memakai hasil `next build` dan basis data `horastrans_e2e` | Yang diuji sama dengan yang akan dirilis, termasuk kerangka statis Cache Components. |
| K-92 | Tes e2e masuk lewat antarmuka dengan kode TOTP sungguhan, sekali per peran | Verifikasi dua langkah ikut teruji di setiap kali jalan. |
| K-93 | "Memanggil endpoint langsung" diuji dengan merekam permintaan server action milik admin lalu mengirim ulang dengan cookie peran lain | Itulah yang akan dilakukan penyerang yang mengetahui alamat dan isi permintaan. |
| K-94 | Tes dua pembeli bersamaan menerima kode `23P01` atau `40P01` | Keduanya penolakan oleh PostgreSQL; lihat RANCANGAN.md bagian 4. Ada tes deterministik terpisah untuk "yang pertama tersimpan menang". |
| K-95 | Di tes e2e, pencari berbasis label dan teks disaring ke elemen yang tampak (`isian`, `tampak` di `tests/e2e/bantuan.ts`) | Halaman yang baru ditinggalkan tetap ada di DOM dalam keadaan tersembunyi, jadi "Nomor polisi" bisa cocok dengan kotak "Cari nomor polisi" di halaman sebelumnya. Pencari berbasis peran sudah mengabaikan elemen tersembunyi. |
| K-96 | Tes struktur membaca kode sumber: tiap halaman panel punya penjaga izin, tiap server action lewat `jalankanAksi`, tiap fungsi layanan yang menerima aktor diawali `wajibIzin`, dan tidak ada halaman yang menyentuh basis data | Halaman atau layanan baru yang lupa dijaga langsung menggagalkan tes, sebelum ada yang sempat memakainya. |
| K-97 | Aksesibilitas diperiksa axe-core (aturan WCAG 2.0 sampai 2.2 tingkat A dan AA) pada setiap halaman, form ubah, dan dialog | Menangkap kontras, label, peran ARIA, dan struktur. Tidak menggantikan uji manual dengan pembaca layar, yang belum dilakukan. |
