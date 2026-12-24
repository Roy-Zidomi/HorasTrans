import type { Metadata } from "next";
import Link from "next/link";
import { Dokumen, IsianPo, Pasal } from "@/komponen/penumpang/dokumen";
import { NAMA_PO } from "@/lib/merek";

// Selama masih draf, halaman ini tidak ditawarkan ke mesin pencari.
export const metadata: Metadata = { title: "Kebijakan privasi", robots: { index: false, follow: false } };

/**
 * Draf kebijakan privasi untuk ditinjau PO. Isinya mengikuti apa yang benar-benar dilakukan
 * aplikasi ini (lihat docs/RANCANGAN.md); bila perilaku aplikasi berubah, halaman ini ikut diubah.
 */
export default function HalamanKebijakanPrivasi() {
  return (
    <Dokumen
      judul="Kebijakan privasi"
      pengantar={`Halaman ini menjelaskan data pribadi apa yang diminta ${NAMA_PO} saat Anda memesan tiket, untuk apa dipakai, kepada siapa diberikan, dan apa hak Anda.`}
    >
      <Pasal nomor={1} judul="Siapa pengendali data Anda">
        <p>
          Layanan pemesanan tiket ini dikelola oleh <IsianPo>nama badan hukum dan alamat kantor</IsianPo>. Untuk pertanyaan tentang data pribadi, hubungi <IsianPo>nama petugas atau bagian, email, dan nomor telepon</IsianPo>.
        </p>
      </Pasal>

      <Pasal nomor={2} judul="Data yang kami minta">
        <ul>
          <li>Nama, alamat email, dan nomor telepon pemesan</li>
          <li>Nama tiap penumpang yang tertulis di tiket</li>
          <li>Bila Anda membuat akun: alamat email dan kata sandi, yang disimpan dalam bentuk teracak sehingga tidak bisa dibaca siapa pun, termasuk petugas kami</li>
          <li>Bila Anda masuk dengan Google: nama dan alamat email dari akun Google Anda</li>
        </ul>
        <p>Kami tidak meminta NIK, tanggal lahir, alamat rumah, atau foto identitas.</p>
      </Pasal>

      <Pasal nomor={3} judul="Data yang tercatat saat Anda memakai layanan">
        <ul>
          <li>Rincian pesanan: rute, tanggal, jam, kursi, harga, dan statusnya</li>
          <li>Status pembayaran dan nomor rujukannya dari penyedia pembayaran. Nomor kartu, PIN, atau kata sandi dompet digital tidak pernah sampai ke sistem kami</li>
          <li>Catatan pengiriman e-tiket dan pengingat: ke mana dikirim, kapan, dan berhasil atau tidak</li>
          <li>Waktu tiket dipindai saat naik bus</li>
          <li>Alamat IP dan penanda perangkat, untuk membatasi percobaan membuka pesanan orang lain dan pemesanan kursi secara berlebihan</li>
        </ul>
      </Pasal>

      <Pasal nomor={4} judul="Untuk apa data dipakai">
        <ul>
          <li>Menerbitkan tiket dan mengirimkannya lewat email dan WhatsApp, atau SMS bila WhatsApp tidak sampai</li>
          <li>Mengirim pengingat sekitar 24 jam dan 3 jam sebelum bus berangkat</li>
          <li>Mengabari Anda bila bus diganti, kursi Anda diganti, atau perjalanan dibatalkan</li>
          <li>Menyusun daftar penumpang (manifes) untuk kru bus</li>
          <li>Memproses pembatalan dan pengembalian dana</li>
          <li>Pembukuan dan pemeriksaan keuangan</li>
        </ul>
        <p>Kami tidak memakai data Anda untuk iklan dan tidak menjualnya kepada pihak mana pun.</p>
      </Pasal>

      <Pasal nomor={5} judul="Siapa yang bisa melihat data Anda">
        <ul>
          <li>Petugas loket dan admin {NAMA_PO}, sebatas yang diperlukan pekerjaannya. Setiap perubahan data oleh petugas tercatat</li>
          <li>Kru bus melihat nama penumpang, nomor kursi, serta kota naik dan turun. Kru tidak melihat nomor telepon atau email Anda</li>
          <li>
            Penyedia pembayaran <IsianPo>nama penyedia pembayaran</IsianPo>, untuk memproses pembayaran Anda
          </li>
          <li>
            Penyedia pengiriman pesan <IsianPo>nama penyedia email, WhatsApp, dan SMS</IsianPo>, yang menerima alamat email atau nomor telepon Anda beserta isi pesan
          </li>
          <li>
            Penyedia server <IsianPo>nama penyedia dan lokasi pusat data</IsianPo>, tempat data disimpan
          </li>
          <li>Instansi berwenang, bila diwajibkan peraturan perundang-undangan</li>
        </ul>
      </Pasal>

      <Pasal nomor={6} judul="Kode QR di tiket">
        <p>Kode QR di e-tiket hanya berisi kode acak. Nama, nomor telepon, dan data lain tidak tertanam di dalamnya, jadi orang yang memotret tiket Anda tidak mendapat data pribadi dari kode itu. Meski begitu, jangan membagikan foto tiket: siapa pun yang memegang kode QR bisa memakainya untuk naik.</p>
      </Pasal>

      <Pasal nomor={7} judul="Berapa lama data disimpan">
        <p>
          Data pesanan dan pembayaran disimpan selama <IsianPo>masa simpan, sesuai kewajiban pembukuan dan pajak</IsianPo>. Setelah itu data dihapus atau dibuat tidak bisa dikaitkan lagi dengan Anda.
        </p>
        <p>Daftar penumpang yang disimpan di ponsel kru untuk memindai tanpa sinyal terhapus sendiri 12 jam setelah bus tiba di tujuan, atau lebih cepat bila kru keluar dari akunnya.</p>
      </Pasal>

      <Pasal nomor={8} judul="Cara kami menjaga data">
        <ul>
          <li>Sambungan ke situs ini selalu terenkripsi (HTTPS)</li>
          <li>Petugas masuk dengan kata sandi dan kode verifikasi dua langkah, dan hanya melihat data sesuai tugasnya</li>
          <li>Pesanan tamu hanya bisa dibuka dengan kode booking ditambah email atau nomor telepon pemesan, dan jumlah percobaannya dibatasi</li>
          <li>Catatan teknis server tidak memuat nama, email, atau nomor telepon</li>
          <li>Basis data dicadangkan secara berkala</li>
        </ul>
      </Pasal>

      <Pasal nomor={9} judul="Cookie">
        <p>Situs ini hanya memakai cookie yang diperlukan agar layanan berjalan: penanda sesi saat Anda masuk, dan penanda perangkat supaya pesanan yang baru Anda buat bisa dibuka lagi tanpa mengetik ulang kode booking. Tidak ada cookie iklan atau pelacak pihak ketiga.</p>
      </Pasal>

      <Pasal nomor={10} judul="Hak Anda">
        <p>Sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi, Anda berhak:</p>
        <ul>
          <li>Meminta salinan data pribadi Anda yang kami simpan</li>
          <li>Meminta data yang keliru diperbaiki</li>
          <li>Meminta data dihapus, sepanjang tidak wajib kami simpan menurut peraturan</li>
          <li>Menarik persetujuan atau menolak pemrosesan tertentu</li>
        </ul>
        <p>
          Sampaikan permintaan Anda ke <IsianPo>email atau nomor layanan</IsianPo>. Kami menjawab paling lambat <IsianPo>jumlah hari</IsianPo> setelah permintaan diterima.
        </p>
      </Pasal>

      <Pasal nomor={11} judul="Bila terjadi kebocoran data">
        <p>Bila data pribadi Anda bocor atau diakses pihak yang tidak berhak, kami memberi tahu Anda dan lembaga pelindungan data pribadi secara tertulis paling lambat 3 × 24 jam sejak kami mengetahuinya, beserta data apa yang terdampak dan langkah yang kami ambil.</p>
      </Pasal>

      <Pasal nomor={12} judul="Perubahan kebijakan ini">
        <p>
          Bila kebijakan ini berubah, tanggal di bagian atas halaman diperbarui. Lihat juga <Link href="/syarat-layanan">Syarat layanan</Link>.
        </p>
      </Pasal>
    </Dokumen>
  );
}
