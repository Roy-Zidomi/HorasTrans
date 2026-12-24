# Langkah rilis ke server

Untuk orang yang akan memasang Horas Trans di server. **Belum ada yang dirilis.** Dokumen ini dan berkas di `deploy/` adalah persiapan; rilis baru dijalankan setelah pemilik proyek menyetujui [daftar periksa rilis](DAFTAR-PERIKSA-RILIS.md).

Yang sudah diuji dan yang belum:

| Bagian | Keadaan |
| --- | --- |
| Basis data dengan arsip WAL, cadangan dasar, pemulihan | Diuji di mesin pengembang dengan berkas compose ini ([CADANGAN.md](CADANGAN.md)) |
| Image aplikasi (`Dockerfile`), layanan web, worker, migrasi di dalam compose | Diuji di mesin pengembang tanpa Caddy; lihat [Yang sudah dicoba dari image](#yang-sudah-dicoba-dari-image) |
| Caddy dan sertifikat HTTPS | Belum diuji: butuh domain dan server sungguhan |
| Midtrans, pengirim email, WhatsApp, dan SMS sungguhan | Belum ada atau belum diuji; lihat daftar periksa |

## Susunan

Satu server, enam layanan dalam satu berkas compose (`deploy/docker-compose.produksi.yml`):

| Layanan | Tugas | Terbuka ke internet |
| --- | --- | --- |
| `caddy` | HTTPS, meneruskan ke `web` | Ya, port 80 dan 443 |
| `web` | Aplikasi Next.js | Tidak |
| `worker` | Melepas kunci kursi, cek ulang pembayaran, kirim tiket dan pengingat, meneruskan peringatan | Tidak |
| `migrasi` | Memasang perubahan skema, sekali tiap rilis | Tidak |
| `db` | PostgreSQL 18 dengan arsip WAL | Tidak |
| `cadangan` | Cadangan dasar harian | Tidak |

## Yang harus tersedia lebih dulu

1. Server Linux dengan Docker Engine dan plugin Compose. Usulan awal 2 vCPU, 4 GB RAM, 40 GB disk; angka ini belum diukur di server sungguhan (uji beban dijalankan di mesin pengembang, lihat [UJI-BEBAN.md](UJI-BEBAN.md)).
2. Disk atau penyimpanan terpisah untuk arsip cadangan, dan tujuan salinan di luar server ([CADANGAN.md](CADANGAN.md), bagian "Salinan di luar server").
3. Nama domain yang sudah diarahkan ke alamat server. Port 80 dan 443 terbuka; port lain tertutup dari luar.
4. Jam server tersinkron (NTP). Kunci kursi, batas bayar, dan kode verifikasi dua langkah bergantung pada jam.
5. Kunci dan akun pihak ketiga yang disebut di daftar periksa.

## Memasang pertama kali

Semua perintah dijalankan dari folder repo di server.

```sh
# 1. Ambil kode pada versi yang disetujui
git clone <alamat repo> horastrans && cd horastrans
git checkout <tag rilis>

# 2. Isi rahasia. Berkas ini tidak ikut repo.
cp deploy/env.produksi.contoh deploy/.env.produksi
chmod 600 deploy/.env.produksi
#    Isi tiap baris; cara membuat nilai acak tertulis di dalam berkasnya.

# 3. Bangun image
C="docker compose -f deploy/docker-compose.produksi.yml --env-file deploy/.env.produksi"
$C build

# 4. Nyalakan basis data, lalu pasang skema
$C up -d db
$C run --rm migrasi

# 5. Nyalakan semuanya
$C up -d
```

Sesudah itu:

1. `$C ps` menampilkan `db`, `web`, dan `caddy` sehat, `migrasi` selesai dengan kode 0.
2. `https://<domain>/api/sehat` menjawab `{"status":"sehat"}`.
3. `https://<domain>/api/sehat/worker` menjawab `sehat` setelah worker berjalan sekitar dua menit.
4. `$C logs cadangan` memuat baris `cadangkan: selesai`.

### Data awal

Basis data baru masih kosong. Ada dua jalan, dan pilihannya menunggu jawaban PO atas pertanyaan terbuka nomor 1 dan 2 (jam, tarif, dan titik naik sesuai lapangan):

- **Data contoh dari seed**, bila jam dan tarif di PRD sudah dipastikan benar:
  `$C run --rm migrasi npx tsx src/db/skrip/seed.ts`
  Perintah ini mengisi 4 kota, 2 rute, 6 bus, tarif, jadwal, dan satu akun per peran. Kata sandi acak tiap akun tampil **sekali** di terminal; catat dan berikan kepada orangnya. Seed menolak berjalan bila basis data sudah berisi.
- **Diisi tangan** lewat panel admin, dimulai dari satu akun admin hasil seed.

Setelah data ada, kerjakan pengaturan percontohan di daftar periksa (hanya jadwal Pagi yang dijual di web, akun staf sungguhan, akun contoh yang tidak dipakai dinonaktifkan).

## Memperbarui ke versi baru

```sh
git fetch && git checkout <tag baru>
# Ubah VERSI_APLIKASI di deploy/.env.produksi menjadi tag baru
$C build
$C up -d
```

`migrasi` berjalan lebih dulu; `web` dan `worker` baru menyala setelah migrasi selesai. Ada jeda layanan beberapa detik sampai beberapa puluh detik saat `web` berganti. Lakukan di luar jam ramai.

Halaman pindai tanpa sinyal di ponsel kru memperbarui dirinya sendiri saat ponsel tersambung berikutnya; pindaian yang belum terkirim tidak terpengaruh.

## Mundur ke versi sebelumnya

1. Hentikan penjualan web lebih dulu bila kesalahannya menyangkut uang atau kursi: panel admin, **Jadwal**, **Hentikan jual web** untuk tiap jadwal. Loket tetap bisa menjual.
2. Kembalikan kode dan image: `git checkout <tag lama>`, kembalikan `VERSI_APLIKASI`, `$C up -d web worker`. Image lama masih ada di server selama belum dihapus.
3. Migrasi hanya berjalan maju. Bila versi baru membawa migrasi yang tidak cocok dengan kode lama, mundur berarti memulihkan basis data ke titik sebelum rilis ([CADANGAN.md](CADANGAN.md), "Pulih ke titik waktu"), dan transaksi setelah titik itu hilang. Karena itu: catat jam tepat sebelum tiap rilis, dan rilis yang membawa migrasi dilakukan saat tidak ada penjualan.

## Pemantauan dari luar

Halaman `/admin/pemantauan` hanya berguna selama aplikasinya hidup. Pasang pemantau luar (layanan uptime apa pun) untuk:

| Alamat | Arti jawaban selain 200 |
| --- | --- |
| `https://<domain>/api/sehat` | Aplikasi mati atau basis data tidak terjangkau |
| `https://<domain>/api/sehat/worker` | Worker berhenti atau ada tugasnya yang terlambat |

Isi `ADAPTER_PERINGATAN=webhook` dan `URL_WEBHOOK_PERINGATAN` supaya peringatan sistem (webhook pembayaran gagal, tiket tidak terkirim, arsip cadangan macet) sampai ke orang yang berjaga, bukan hanya tampil di panel.

Log tiap layanan berupa satu baris JSON per kejadian dan tidak memuat nama, email, nomor telepon, atau token: `$C logs -f web worker`. Atur rotasi log Docker di server supaya disk tidak penuh.

## Menghentikan

`$C stop` menghentikan layanan tanpa menghapus data. Jangan menjalankan `down -v`: itu menghapus volume basis data dan arsip cadangan.

Nama proyek Docker-nya `horastrans-produksi` (volume `horastrans-produksi_pgdata`, `horastrans-produksi_arsip`). Nama itu sengaja berbeda dari proyek pengembangan, supaya berkas compose ini tidak pernah memakai volume basis data pengembangan bila dicoba di mesin pengembang.

## Yang sudah dicoba dari image

Dijalankan 24 Desember 2026 di mesin pengembang (Docker 29.6, Windows), di proyek Docker sementara yang sesudahnya dihapus. Tidak ada yang dikirim ke server atau registry mana pun.

| Langkah | Hasil |
| --- | --- |
| `docker build` dari `Dockerfile` | Selesai; `next build` berjalan di dalam image |
| `up -d db`, `run --rm migrasi`, seed lewat `run --rm migrasi npx tsx src/db/skrip/seed.ts` | Skema dan data awal terpasang |
| `up -d web worker` (pengirim dan gateway tiruan) | `web` sehat; `/api/sehat` menjawab `sehat`; `/api/sehat/worker` menjawab `sehat` dengan delapan tugas; proses berjalan sebagai pengguna `node` |
| Halaman dari dalam kontainer | `/` dan `/luring` terbuka; `/admin` mengalihkan ke halaman masuk; `/sw-luring.js` dikirim dengan `Cache-Control: no-cache, no-store, must-revalidate` |
| Layanan `cadangan` | Cadangan dasar selesai, `periksa.sh` menyatakan segar, hasilnya tercatat sebagai `cadangan-dasar` |

Yang ditemukan dan diperbaiki dari percobaan ini: cadangan dasar pertama berjalan sebelum skema terpasang sehingga tidak tercatat di pemantauan. Layanan `cadangan` kini menunggu skema (paling lama 5 menit) sebelum cadangan pertamanya.

Yang **tidak** tercakup: Caddy dan sertifikat, lalu lintas dari luar kontainer, penyedia pihak ketiga sungguhan, dan ukuran server. Semuanya butuh server dan domain.
