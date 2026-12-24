import { Download, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { GarisRute, PasanganKota } from "@/komponen/merek/garis-rute";
import { Bayar, PeriksaTerlambat } from "@/komponen/penumpang/bayar";
import { FormCek } from "@/komponen/penumpang/form-cek";
import { KirimUlang } from "@/komponen/penumpang/kirim-ulang";
import { MatikanTautan } from "@/komponen/penumpang/matikan-tautan";
import { Salin } from "@/komponen/penumpang/salin";
import { SegarBerkala } from "@/komponen/penumpang/segar-berkala";
import { Catatan, Status, type JenisStatus } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { kelasTombol, TautanTombol } from "@/komponen/ui/tombol";
import { alamatCari, alamatMasuk } from "@/lib/alur";
import { GalatAplikasi } from "@/lib/galat";
import { NAMA_PO } from "@/lib/merek";
import { LABEL_METODE, normalKode, tulisTelepon, type StatusPesananTeks } from "@/lib/pesanan";
import { formatRupiah } from "@/lib/uang";
import { formatDurasi, formatJam, formatTanggalJam, formatTanggalPanjang, hariIniWib, tanggalWib } from "@/lib/waktu";
import { akunPenumpang } from "@/server/layanan/akses";
import { aksesHanyaTautan, ambilPesanan } from "@/server/layanan/pesanan";
import type { KirimRinci, RefundRinci, RincianPesanan } from "@/server/layanan/rincian";
import { ambilPemesan } from "@/server/pemesan";
import { qrSvg } from "@/server/tiket/qr";

export const metadata: Metadata = { title: "Pesanan", robots: { index: false, follow: false } };

const KEPALA: Record<StatusPesananTeks, { jenis: JenisStatus; label: string; judul: string }> = {
  menunggu_bayar: { jenis: "waspada", label: "Menunggu pembayaran", judul: "Selesaikan pembayaran" },
  terbit: { jenis: "aktif", label: "Lunas, tiket terbit", judul: "E-tiket Anda" },
  kedaluwarsa: { jenis: "nonaktif", label: "Kedaluwarsa", judul: "Batas bayar sudah lewat" },
  dibatalkan: { jenis: "batal", label: "Dibatalkan", judul: "Pesanan dibatalkan" },
  refund: { jenis: "batal", label: "Dibatalkan, refund diproses", judul: "Pesanan dibatalkan" },
};

function Kepala({ r, lewat }: { r: RincianPesanan; lewat: boolean }) {
  const k = lewat ? KEPALA.kedaluwarsa : KEPALA[r.status];
  return (
    <header className="flex flex-col gap-2">
      <Status jenis={k.jenis}>{k.label}</Status>
      <h1 className="text-judul font-medium text-tinta">{k.judul}</h1>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="text-tinta-kedua">
          Kode booking <span className="ml-1 font-mono text-lg font-medium tracking-wide text-tinta">{r.kode}</span>
        </p>
        <Salin teks={r.kode} label="Salin kode" />
      </div>
    </header>
  );
}

function Blok({ id, judul, children }: { id: string; judul: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-base font-medium text-tinta">
        {judul}
      </h2>
      {children}
    </section>
  );
}

function Baris({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="shrink-0 text-sm text-tinta-kedua">{label}</dt>
      <dd className="min-w-0 text-right text-tinta">{children}</dd>
    </div>
  );
}

function Perjalanan({ r }: { r: RincianPesanan }) {
  return (
    <Blok id="judul-perjalanan" judul="Perjalanan">
      <div className="flex flex-col gap-4 rounded-kartu border border-garis bg-permukaan p-4 md:p-5">
        <div className="flex flex-col gap-1">
          <p className="text-base font-medium text-tinta">
            <PasanganKota asal={r.kotaNaik.nama} tujuan={r.kotaTurun.nama} />
          </p>
          <p className="text-tinta-kedua">{formatTanggalPanjang(tanggalWib(r.berangkatPada))}</p>
        </div>
        <GarisRute
          perhentian={[
            { nama: `Naik di ${r.titikNaik.nama}`, berangkat: formatJam(r.berangkatPada), catatan: r.titikNaik.alamat },
            { nama: `Turun di ${r.titikTurun.nama}`, tiba: formatJam(r.tibaPada), lewatHari: r.lewatHari, catatan: r.titikTurun.alamat },
          ]}
        />
        <p className="border-t border-garis pt-3 text-sm text-tinta-kedua">
          Jam dalam WIB · {formatDurasi(r.menitTempuh)} · {r.kelas} · bus <span className="font-mono text-tinta">{r.nomorPolisi}</span>
        </p>
      </div>
    </Blok>
  );
}

function Penumpang({ r }: { r: RincianPesanan }) {
  return (
    <Blok id="judul-penumpang" judul="Penumpang">
      <dl className="flex flex-col divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4 md:px-5">
        {r.tiket.map((t) => (
          <Baris key={t.id} label={`Kursi ${t.nomorKursi}`}>
            {t.namaPenumpang}
          </Baris>
        ))}
      </dl>
    </Blok>
  );
}

function Harga({ r }: { r: RincianPesanan }) {
  return (
    <Blok id="judul-harga" judul="Rincian harga">
      <dl className="flex flex-col divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4 md:px-5">
        <Baris label={`${r.tiket.length} kursi`}>
          <span className="font-mono">{formatRupiah(r.subtotal)}</span>
        </Baris>
        {r.biayaLayanan > 0 && (
          <Baris label="Biaya layanan">
            <span className="font-mono">{formatRupiah(r.biayaLayanan)}</span>
          </Baris>
        )}
        <div className="flex items-baseline justify-between gap-4 py-3">
          <dt className="text-sm font-medium text-tinta">Total</dt>
          <dd className="font-mono text-lg font-medium text-tinta">{formatRupiah(r.total)}</dd>
        </div>
        {r.dibayarPada && (
          <Baris label="Dibayar">
            {formatTanggalJam(r.dibayarPada)}{r.metodeLunas ? ` · ${LABEL_METODE[r.metodeLunas]}` : ""}
          </Baris>
        )}
      </dl>
    </Blok>
  );
}

const NAMA_KANAL: Record<KirimRinci["kanal"], string> = { email: "Email", whatsapp: "WhatsApp", sms: "SMS" };

function Pengiriman({ r, hanyaTautan }: { r: RincianPesanan; hanyaTautan: boolean }) {
  const terakhir = (["email", "whatsapp", "sms"] as const).map((kanal) => r.pengiriman.findLast((k) => k.kanal === kanal)).filter((k) => k !== undefined);
  const antre = terakhir.some((k) => k.status === "antre");
  const sampai = terakhir.some((k) => k.status === "terkirim");
  return (
    <Blok id="judul-kirim" judul="Pengiriman e-tiket">
      {!antre && !sampai && (
        <Catatan jenis="waspada" judul="E-tiket belum berhasil dikirim">
          Tiket di halaman ini tetap berlaku. Simpan kode booking atau unduh PDF-nya, lalu coba kirim ulang.
        </Catatan>
      )}
      {terakhir.length > 0 && (
        <ul className="flex flex-col divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4 md:px-5">
          {terakhir.map((k) => (
            <li key={k.kanal} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
              <span className="flex min-w-0 flex-col">
                <span className="text-sm text-tinta-kedua">{k.kanal === "sms" ? "SMS berisi tautan tiket" : NAMA_KANAL[k.kanal]}</span>
                <span className="break-all text-tinta">{k.tujuan}</span>
              </span>
              {k.status === "terkirim" ? (
                <Status jenis="aktif">Terkirim{k.terkirimPada ? ` ${formatJam(k.terkirimPada)}` : ""}</Status>
              ) : k.status === "antre" ? (
                <Status jenis="info">Sedang dikirim</Status>
              ) : (
                <Status jenis="batal">Gagal terkirim</Status>
              )}
            </li>
          ))}
        </ul>
      )}
      <KirimUlang kode={r.kode} />
      <p className="text-sm text-tinta-kedua">Email atau nomor salah? Hubungi layanan pelanggan {NAMA_PO} dengan bukti bayar untuk memperbaikinya.</p>
      {!hanyaTautan && <MatikanTautan kode={r.kode} />}
      {antre && <SegarBerkala />}
    </Blok>
  );
}

function Tiket({ r }: { r: RincianPesanan }) {
  const berlaku = r.tiket.filter((t) => t.tokenQr);
  return (
    <Blok id="judul-tiket" judul={berlaku.length > 1 ? `${berlaku.length} tiket` : "Tiket"}>
      <p className="text-sm text-tinta-kedua">Tunjukkan kode QR kepada kru saat naik. Satu kode untuk satu penumpang.</p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {berlaku.map((t) => {
          const qr = qrSvg(t.tokenQr!);
          return (
            <li key={t.id} className="flex items-center gap-4 rounded-kartu border border-garis bg-permukaan p-4">
              <svg
                viewBox={`-2 -2 ${qr.ukuran + 4} ${qr.ukuran + 4}`}
                role="img"
                aria-label={`Kode QR tiket kursi ${t.nomorKursi} atas nama ${t.namaPenumpang}`}
                shapeRendering="crispEdges"
                className="size-36 shrink-0 rounded-kontrol border border-garis bg-white"
              >
                <path d={qr.jalur} fill="#1c1917" />
              </svg>
              <div className="flex min-w-0 flex-col">
                <span className="text-sm text-tinta-kedua">Kursi</span>
                <span className="font-mono text-angka font-medium text-tinta">{t.nomorKursi}</span>
                <span className="mt-1 text-tinta wrap-break-word">{t.namaPenumpang}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </Blok>
  );
}

function Refund({ r }: { r: RincianPesanan }) {
  if (r.refund.length === 0) {
    return r.dibayarPada ? (
      <Catatan jenis="info" judul="Tidak ada dana yang dikembalikan">
        Pesanan dibatalkan pada tingkat refund 0%. Kursinya sudah dilepas.
      </Catatan>
    ) : (
      <Catatan jenis="info" judul="Pesanan dibatalkan sebelum dibayar">
        Tidak ada dana yang ditagih. Kursinya sudah dilepas.
      </Catatan>
    );
  }
  const LABEL_STATUS = { menunggu: "menunggu diproses bagian keuangan", diproses: "sedang diproses", selesai: "sudah dikembalikan", gagal: "gagal diproses, hubungi layanan pelanggan" } as const;
  const LABEL_ALASAN: Record<RefundRinci["alasan"], string> = {
    dibatalkan_penumpang: "Dibatalkan pemesan",
    dibatalkan_po: `Perjalanan dibatalkan ${NAMA_PO}`,
    dana_terlambat: "Dana masuk setelah kursi terjual",
    bayar_ganda: "Pesanan terbayar dua kali",
  };
  return (
    <Blok id="judul-refund" judul="Refund">
      <dl className="flex flex-col divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4 md:px-5">
        {r.refund.map((f, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 py-3">
            <dt className="text-sm text-tinta-kedua">
              {LABEL_ALASAN[f.alasan]} · {f.persen}% dari {formatRupiah(f.dasar)}
            </dt>
            <dd className="font-mono text-lg font-medium text-tinta">{formatRupiah(f.nilai)}</dd>
            <dd className="col-span-2 text-sm text-tinta-kedua">Status: {LABEL_STATUS[f.status]}</dd>
          </div>
        ))}
      </dl>
    </Blok>
  );
}

function PerluBukti({ kode, sudahMasuk }: { kode: string; sudahMasuk: boolean }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-judul font-medium text-tinta">Buka pesanan</h1>
        <p className="text-tinta-kedua">Masukkan email atau nomor telepon pemesan untuk membuka pesanan ini.</p>
      </header>
      <FormCek kodeAwal={kode} />
      {!sudahMasuk && (
        <p className="text-sm text-tinta-kedua">
          Memesan dengan akun?{" "}
          <Link href={alamatMasuk(`/pesanan/${kode}`)} className="font-medium text-tinta underline underline-offset-4">
            Masuk
          </Link>{" "}
          untuk melihat semua pesanan Anda.
        </p>
      )}
    </div>
  );
}

async function Isi({ params }: PageProps<"/pesanan/[kode]">) {
  const kode = normalKode((await params).kode);
  if (!kode) notFound();
  const pemesan = await ambilPemesan();

  let r: RincianPesanan;
  try {
    r = await ambilPesanan(pemesan, kode);
  } catch (e) {
    // Pesanan yang tidak ada dan pesanan milik orang lain dijawab sama: minta bukti kepemilikan (Aturan 9).
    if (e instanceof GalatAplikasi && e.kode === "PERLU_BUKTI") return <PerluBukti kode={kode} sudahMasuk={akunPenumpang(pemesan) !== null} />;
    throw e;
  }

  const hanyaTautan = await aksesHanyaTautan(pemesan, kode);
  const lewat = r.status === "kedaluwarsa" || r.lewatBatas;
  const cariLagi = alamatCari({ asal: r.kotaNaik.id, tujuan: r.kotaTurun.id, tanggal: tanggalWib(r.berangkatPada) >= hariIniWib() ? tanggalWib(r.berangkatPada) : null });
  const batalkan = `/pesanan/${r.kode}/batalkan`;
  const instruksi = r.bayarBerjalan?.instruksi ?? null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <Kepala r={r} lewat={lewat} />

      {r.status === "menunggu_bayar" && !lewat && (
        <>
          <Bayar
            kode={r.kode}
            total={r.total}
            batasBayarPada={r.batasBayarPada}
            berjalan={
              r.bayarBerjalan
                ? {
                    referensi: r.bayarBerjalan.referensi,
                    penyedia: r.bayarBerjalan.penyedia,
                    metode: r.bayarBerjalan.metode,
                    instruksi,
                    qr: instruksi?.jenis === "qris" ? qrSvg(instruksi.teksQr) : null,
                  }
                : null
            }
          />
          <Catatan jenis="info">
            Setelah pembayaran diterima, e-tiket dikirim ke <span className="font-medium break-all text-tinta">{r.email}</span> dan WhatsApp{" "}
            <span className="font-mono font-medium text-tinta">{tulisTelepon(r.telepon)}</span>.
          </Catatan>
        </>
      )}

      {lewat && (
        <div className="flex flex-col gap-4">
          <Catatan jenis="waspada" judul="Pesanan ini tidak dibayar sampai batas waktunya">
            Kursinya sudah dilepas dan bisa dipesan orang lain. Bila Anda sudah membayar, periksa di bawah ini: tiket tetap terbit selama kursinya masih kosong, dan dana dikembalikan 100% bila kursinya sudah terjual.
          </Catatan>
          <PeriksaTerlambat kode={r.kode} />
          <TautanTombol href={cariLagi} className="self-start" ikon={<Search size={16} strokeWidth={1.75} aria-hidden />}>
            Cari jadwal lagi
          </TautanTombol>
        </div>
      )}

      {r.status === "terbit" && (
        <>
          {r.statusPerjalanan === "dibatalkan" && (
            <Catatan jenis="bahaya" peran="alert" judul={`Perjalanan ini dibatalkan ${NAMA_PO}`}>
              <p>Anda berhak atas refund 100%, termasuk biaya layanan.</p>
              <p className="mt-3">
                <TautanTombol varian="kedua" ukuran="kecil" href={batalkan}>
                  Ajukan refund
                </TautanTombol>
              </p>
            </Catatan>
          )}
          {r.statusPerjalanan !== "dibatalkan" && r.jadwalDiubahPada && r.bisaDibatalkan && (
            <Catatan jenis="waspada" judul={`Jam berangkat diubah ${NAMA_PO}`}>
              <p>Jam di halaman ini sudah yang terbaru, dan tiket Anda tetap berlaku. Bila jam baru tidak cocok, Anda boleh membatalkan dengan refund 100%, termasuk biaya layanan, sebelum bus berangkat.</p>
              <p className="mt-3">
                <TautanTombol varian="kedua" ukuran="kecil" href={batalkan}>
                  Lihat nilai refund
                </TautanTombol>
              </p>
            </Catatan>
          )}
          {r.statusPerjalanan !== "dibatalkan" && r.tiket.some((t) => t.status === "terjual" && !t.kursiAda) && (
            <Catatan jenis="waspada" judul="Bus diganti dan kursi Anda belum ditetapkan">
              Kursi{" "}
              <span className="font-mono font-medium">
                {r.tiket
                  .filter((t) => t.status === "terjual" && !t.kursiAda)
                  .map((t) => t.nomorKursi)
                  .join(", ")}
              </span>{" "}
              tidak ada di bus pengganti. Tiket Anda tetap berlaku. {NAMA_PO} akan menetapkan kursi pengganti atau mengembalikan dananya 100%, dan mengabari Anda lewat email dan WhatsApp.
            </Catatan>
          )}
          <Tiket r={r} />
          <a href={`/pesanan/${r.kode}/unduh`} className={kelasTombol("utama", "sedang", "sm:self-start")}>
            <Download size={16} strokeWidth={1.75} aria-hidden />
            Unduh e-tiket (PDF)
          </a>
        </>
      )}

      {(r.status === "dibatalkan" || r.status === "refund") && <Refund r={r} />}

      <Perjalanan r={r} />
      {r.status !== "terbit" && <Penumpang r={r} />}
      <Harga r={r} />
      {/* Pesanan yang terbayar dua kali tetap terbit; pembayaran keduanya dikembalikan penuh. */}
      {r.status === "terbit" && r.refund.length > 0 && <Refund r={r} />}
      {r.status === "terbit" && <Pengiriman r={r} hanyaTautan={hanyaTautan} />}

      {(r.status === "dibatalkan" || r.status === "refund") && (
        <TautanTombol varian="kedua" href={cariLagi} className="self-start" ikon={<Search size={16} strokeWidth={1.75} aria-hidden />}>
          Cari jadwal lagi
        </TautanTombol>
      )}

      {r.bisaDibatalkan && !lewat && r.statusPerjalanan !== "dibatalkan" && (
        <p className="border-t border-garis pt-5 text-sm text-tinta-kedua">
          Tidak jadi berangkat?{" "}
          <Link href={batalkan} className="font-medium text-tinta underline underline-offset-4">
            Batalkan pesanan
          </Link>
          {r.status === "terbit" ? ". Nilai refund ditampilkan sebelum Anda menyetujuinya." : ". Kursi langsung dilepas."}
        </p>
      )}
    </div>
  );
}

export default function HalamanPesanan(props: PageProps<"/pesanan/[kode]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
          <Memuat label="Memuat pesanan" />
          <div aria-hidden className="flex flex-col gap-4">
            <span className="block h-7 w-52 rounded bg-timbul" />
            <span className="block h-4 w-40 rounded bg-timbul" />
            <span className="block h-40 rounded-kartu bg-timbul" />
          </div>
        </div>
      }
    >
      <Isi {...props} />
    </Suspense>
  );
}
