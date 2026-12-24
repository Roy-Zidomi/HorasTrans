import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Dokumen, IsianPo, Pasal } from "@/komponen/penumpang/dokumen";
import { Catatan } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { NAMA_PO } from "@/lib/merek";
import { aturanPublik } from "@/server/layanan/publik";

// Selama masih draf, halaman ini tidak ditawarkan ke mesin pencari.
export const metadata: Metadata = { title: "Syarat layanan", robots: { index: false, follow: false } };

/**
 * Tingkat refund dan batas waktu diambil dari aturan layanan yang sedang berlaku (diatur admin),
 * supaya halaman ini tidak pernah menyebut angka yang berbeda dari yang dihitung sistem.
 */
async function AturanBatal() {
  await connection();
  const a = await aturanPublik().catch(() => null);
  if (!a) {
    return (
      <Catatan jenis="bahaya" judul="Aturan pembatalan belum bisa ditampilkan" peran="alert">
        Muat ulang halaman ini sebentar lagi. Angka yang berlaku juga tampil di halaman pesanan sebelum Anda membatalkan.
      </Catatan>
    );
  }
  const baris = [
    { kapan: `Lebih dari ${a.jamRefundAtas} jam sebelum berangkat`, persen: a.persenRefundAtas },
    { kapan: `${a.jamRefundBawah} sampai ${a.jamRefundAtas} jam sebelum berangkat`, persen: a.persenRefundTengah },
    { kapan: `Kurang dari ${a.jamRefundBawah} jam sebelum berangkat, atau tidak hadir`, persen: a.persenRefundBawah },
    { kapan: `Perjalanan dibatalkan ${NAMA_PO}`, persen: a.persenRefundDibatalkanPo, catatan: "termasuk biaya layanan" },
  ];
  return (
    <div data-uji="tabel-refund" className="overflow-hidden rounded-kartu border border-garis bg-permukaan">
      <table className="w-full text-left">
        <caption className="sr-only">Besar pengembalian dana menurut waktu pembatalan</caption>
        <thead>
          <tr className="border-b border-garis text-sm text-tinta-kedua">
            <th scope="col" className="px-4 py-2.5 font-medium">
              Waktu pembatalan
            </th>
            <th scope="col" className="px-4 py-2.5 text-right font-medium">
              Dana kembali
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-garis">
          {baris.map((b) => (
            <tr key={b.kapan}>
              <td className="px-4 py-3 text-tinta">{b.kapan}</td>
              <td className="px-4 py-3 text-right align-top">
                <span className="font-mono font-medium text-tinta">{b.persen}%</span>
                {b.catatan && <span className="block text-sm text-tinta-kedua">{b.catatan}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function BatasPesan() {
  await connection();
  const a = await aturanPublik().catch(() => null);
  if (!a) return <p>Kursi yang Anda pilih ditahan sementara sampai pembayaran selesai. Batas waktunya tampil di halaman pembayaran.</p>;
  return (
    <ul data-uji="batas-pesan">
      <li>
        Kursi yang Anda pilih ditahan <span className="font-mono text-tinta">{a.menitKunciKursi}</span> menit untuk menunggu pembayaran. Bila belum dibayar sampai waktu itu habis, kursi dilepas dan bisa dipesan orang lain
      </li>
      <li>
        Penjualan lewat situs ditutup <span className="font-mono text-tinta">{a.menitTutupPenjualanWeb}</span> menit sebelum bus berangkat dari kota naik Anda. Setelah itu tiket hanya bisa dibeli di loket selama kursi masih ada
      </li>
      <li>
        Satu pemesan paling banyak punya <span className="font-mono text-tinta">{a.maksPesananBelumBayar}</span> pesanan yang belum dibayar pada waktu yang sama
      </li>
    </ul>
  );
}

export default function HalamanSyaratLayanan() {
  return (
    <Dokumen judul="Syarat layanan" pengantar={`Ketentuan memesan tiket bus ${NAMA_PO} lewat situs ini dan di loket. Dengan memesan, Anda dianggap sudah membaca dan menyetujuinya.`}>
      <Pasal nomor={1} judul="Penyelenggara">
        <p>
          Angkutan diselenggarakan oleh <IsianPo>nama badan hukum, nomor izin penyelenggaraan angkutan, dan alamat</IsianPo>. Tiket berlaku untuk bus {NAMA_PO} pada jalur dan jam yang tertulis di tiket.
        </p>
      </Pasal>

      <Pasal nomor={2} judul="Memesan">
        <p>Anda memilih kota naik, kota turun, tanggal, jam berangkat, dan kursi. Pemesan tanpa akun wajib mengisi nama, email, dan nomor telepon yang aktif, karena tiket dikirim ke sana.</p>
        <Suspense fallback={<Memuat label="Memuat batas waktu" />}>
          <BatasPesan />
        </Suspense>
        <p>Nama penumpang di tiket harus sesuai dengan orang yang naik. Periksa lagi sebelum membayar.</p>
      </Pasal>

      <Pasal nomor={3} judul="Harga dan pembayaran">
        <ul>
          <li>Harga yang berlaku adalah harga yang tampil saat pesanan dibuat. Perubahan tarif sesudahnya tidak mengubah pesanan Anda</li>
          <li>Biaya layanan, bila ada, ditampilkan sebelum Anda membayar</li>
          <li>
            Pembayaran dari situs diproses penyedia pembayaran <IsianPo>nama penyedia dan metode yang dibuka</IsianPo>. Di loket, pembayaran dilakukan tunai kepada petugas
          </li>
          <li>Tiket baru terbit setelah pembayaran dipastikan masuk. Halaman yang menampilkan pembayaran berhasil di aplikasi bank atau dompet digital belum berarti tiket terbit: tunggu e-tiket Anda</li>
          <li>Bila pembayaran masuk setelah waktu penahanan kursi habis, sistem mencoba memesankan lagi kursi yang sama. Bila kursi itu sudah menjadi milik orang lain, seluruh dana Anda dikembalikan</li>
        </ul>
      </Pasal>

      <Pasal nomor={4} judul="E-tiket dan naik bus">
        <ul>
          <li>E-tiket dikirim ke email dan WhatsApp pemesan. Bila WhatsApp tidak sampai, tautan tiket dikirim lewat SMS</li>
          <li>
            Tiket juga bisa dibuka kapan saja di <Link href="/cek-pesanan">Cek pesanan</Link> dengan kode booking dan email atau nomor telepon pemesan
          </li>
          <li>Tunjukkan kode QR di tiket kepada kru saat naik. Tiap kode hanya bisa dipakai satu kali</li>
          <li>
            Datanglah di titik naik paling lambat <IsianPo>berapa menit sebelum jam berangkat</IsianPo>. Bus tidak menunggu penumpang yang terlambat
          </li>
          <li>Penumpang yang tidak naik sampai bus berangkat dari kota naiknya dicatat tidak hadir</li>
        </ul>
      </Pasal>

      <Pasal nomor={5} judul="Pembatalan dan pengembalian dana">
        <p>Tiket yang sudah terbit bisa dibatalkan dari halaman pesanan. Besar dana yang kembali dihitung dari harga tiket menurut jarak waktu ke jam berangkat dari kota naik Anda:</p>
        <Suspense fallback={<Memuat label="Memuat aturan pembatalan" />}>
          <AturanBatal />
        </Suspense>
        <ul>
          <li>Jumlah yang akan kembali ditampilkan sebelum Anda memastikan pembatalan</li>
          <li>
            Dana dikembalikan lewat <IsianPo>cara pengembalian: transfer bank, tunai di loket, atau lewat penyedia pembayaran</IsianPo> paling lambat <IsianPo>jumlah hari kerja</IsianPo> setelah pembatalan
          </li>
          <li>Pesanan yang belum dibayar bisa dibatalkan kapan saja tanpa biaya</li>
        </ul>
      </Pasal>

      <Pasal nomor={6} judul={`Perubahan oleh ${NAMA_PO}`}>
        <ul>
          <li>Bila perjalanan dibatalkan, Anda dikabari lewat WhatsApp atau email dan dana dikembalikan sesuai tabel di atas</li>
          <li>Bus bisa diganti dengan bus lain. Bila kursi Anda tidak ada di bus pengganti, Anda mendapat kursi pengganti atau pengembalian dana penuh untuk tiket itu</li>
          <li>Jam tiba adalah perkiraan dan bisa bergeser karena keadaan jalan dan cuaca</li>
        </ul>
      </Pasal>

      <Pasal nomor={7} judul="Bagasi dan barang bawaan">
        <p>
          <IsianPo>batas berat dan ukuran bagasi, barang yang dilarang, tanggung jawab atas barang hilang atau rusak</IsianPo>
        </p>
      </Pasal>

      <Pasal nomor={8} judul="Keselamatan dan asuransi">
        <p>
          <IsianPo>perlindungan asuransi penumpang dan tata cara klaim</IsianPo>
        </p>
      </Pasal>

      <Pasal nomor={9} judul="Data pribadi">
        <p>
          Data yang Anda isi dipakai untuk menerbitkan dan mengirim tiket, menyusun daftar penumpang, dan memproses pengembalian dana. Rinciannya ada di <Link href="/kebijakan-privasi">Kebijakan privasi</Link>.
        </p>
      </Pasal>

      <Pasal nomor={10} judul="Keluhan">
        <p>
          Sampaikan keluhan atau pertanyaan ke <IsianPo>nomor layanan, email, dan jam layanan</IsianPo> dengan menyebut kode booking Anda.
        </p>
      </Pasal>

      <Pasal nomor={11} judul="Hukum yang berlaku">
        <p>
          Syarat ini tunduk pada hukum Republik Indonesia. <IsianPo>cara penyelesaian sengketa</IsianPo>
        </p>
      </Pasal>
    </Dokumen>
  );
}
