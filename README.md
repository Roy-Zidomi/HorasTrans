# Horas Trans

Aplikasi web pemesanan tiket bus untuk satu perusahaan otobus: Kualanamu, Medan, Sidikalang, dan Dolok Sanggul, kursi dijual per ruas. Dibangun bertahap dari [docs/PRD.docx](docs/PRD.docx) (salinan Markdown: [docs/PRD.md](docs/PRD.md)).

**Tahap 1 (Fondasi) selesai:** login staf dua langkah, peran dan hak akses di server, panel admin untuk semua data master, jadwal berulang yang menghasilkan perjalanan harian, exclusion constraint kursi per ruas, dan log audit. Penumpang belum bisa memesan; itu Tahap 2.

- Rancangan, skema, dan celah PRD: [docs/RANCANGAN.md](docs/RANCANGAN.md)
- Keputusan teknis: [docs/KEPUTUSAN.md](docs/KEPUTUSAN.md)

## Menjalankan di komputer sendiri

Perlu Node.js 24 atau lebih baru dan Docker.

```bash
npm install
npm run siapkan      # membuat .env dengan rahasia acak (tidak ikut git)
npm run db:up        # PostgreSQL 18 lewat Docker, hanya terbuka di 127.0.0.1:54329
npm run db:migrate   # membuat tabel, exclusion constraint, dan trigger
npm run db:seed      # data contoh + satu akun per peran
npm run dev          # http://localhost:3000
```

`npm run db:seed` menampilkan email dan kata sandi acak tiap akun contoh **satu kali** di terminal. Catat yang Anda perlukan. Untuk mengulang dari awal: `npm run db:seed -- --ulang` (mengosongkan semua tabel lalu mengisi lagi).

### Masuk ke panel admin

1. Buka `http://localhost:3000/staf/masuk`, masuk dengan `admin@horastrans.test` dan kata sandi dari terminal.
2. Pada login pertama, pindai kode QR dengan aplikasi autentikator (Google Authenticator, Microsoft Authenticator, Authy) dan masukkan 6 angkanya.
3. Simpan delapan kode pemulihan yang ditampilkan. Kode itu tidak ditampilkan lagi.

Akun loket, kru, dan keuangan bisa masuk dengan cara yang sama, tetapi layar kerjanya baru ada di tahap berikutnya; di Tahap 1 mereka ditolak dari panel admin.

### Worker

Pekerjaan berkala berjalan sebagai proses terpisah:

```bash
npm run worker               # berjalan terus: memperpanjang perjalanan, membersihkan sisa login
npm run worker -- --sekali   # menjalankan semua tugas satu kali lalu keluar
```

## Tes

```bash
npm run test:unit        # fungsi murni: waktu WIB, rupiah, TOTP, rentang tanggal
npm run test:integrasi   # layanan + PostgreSQL sungguhan (basis data horastrans_tes)
npm test                 # keduanya
npm run test:e2e         # Playwright pada hasil build (basis data horastrans_e2e)
npm run typecheck
npm run lint
```

Tes integrasi dan end-to-end memerlukan `npm run db:up`. Keduanya membuat ulang basis datanya sendiri dan tidak menyentuh basis data kerja. Sebelum `test:e2e` pertama kali: `npx playwright install chromium`.

Nama tes memuat ID kebutuhan PRD (misalnya `P-03`, `O-02`, `O-08`).

## Perintah lain

| Perintah | Kegunaan |
| --- | --- |
| `npm run db:generate` | Membuat migrasi baru dari perubahan `src/db/skema.ts` |
| `npm run db:down` | Menghentikan PostgreSQL lokal (data tetap ada di volume Docker) |
| `npm run build` lalu `npm run start` | Menjalankan hasil build produksi |

## Variabel lingkungan

Lihat [.env.example](.env.example). Yang wajib: `DATABASE_URL`, `AUTH_SECRET`, `KUNCI_ENKRIPSI`. Jangan menaruh kunci asli di repo.

`KUNCI_ENKRIPSI` mengenkripsi rahasia verifikasi dua langkah di basis data. Bila kunci ini diganti, semua staf harus mendaftar ulang verifikasi dua langkah (admin bisa mengatur ulang lewat menu Akun staf).

## Yang sengaja belum ada

- Pembayaran, e-tiket, email, WhatsApp, dan SMS (Tahap 2). Tidak ada pesan yang dikirim ke siapa pun dan tidak ada pembayaran nyata.
- Layar loket, manifes, pindai QR, refund, rekonsiliasi (Tahap 3).
- Semua yang ada di kolom "Ditunda" pada PRD.
