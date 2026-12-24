"use client";

import { WifiOff } from "lucide-react";
import { useCallback, useRef, useState, useTransition } from "react";
import { aksiPindaiTiket } from "@/app/kru/aksi";
import { BingkaiKamera, PanelHasil, useKameraQr, type HasilPindai, type PemuatQr } from "@/komponen/kru/kamera-qr";
import { Isian } from "@/komponen/ui/isian";
import { Catatan } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { kelasTombol, Tombol } from "@/komponen/ui/tombol";

type Hasil = HasilPindai & ({ diterima: true; sudahNaik: number; total: number } | { diterima: false; alasan: string });
type Tampil = { jenis: "hasil"; hasil: Hasil; urut: number } | { jenis: "gagal"; pesan: string; urut: number };

/** jsQR baru dimuat saat dibutuhkan: Chrome di Android memakai pendeteksi bawaan dan tidak memerlukannya. */
const muatQr: PemuatQr = async () => (await import("jsqr")).default;

/**
 * O-04: memindai QR tiket dengan kamera ponsel kru. Server yang memutuskan diterima atau
 * ditolak beserta alasannya; layar ini hanya membaca QR dan menampilkan jawabannya.
 * Bila server tidak terjangkau, kru diarahkan ke pindai tanpa sinyal (O-06).
 */
export function Pemindai({ perjalananId, awal }: { perjalananId: number; awal: { sudahNaik: number; total: number } }) {
  const urut = useRef(0);
  const [tampil, setTampil] = useState<Tampil | null>(null);
  const [hitung, setHitung] = useState(awal);
  const [kode, setKode] = useState("");
  const [mengirim, mulaiKirim] = useTransition();

  const kirim = useCallback(
    async (token: string) => {
      const jawab = await aksiPindaiTiket({ perjalananId, token }).catch(() => null);
      const n = ++urut.current;
      if (!jawab) return setTampil({ jenis: "gagal", pesan: "Tidak tersambung ke server. Tiket belum tercatat naik.", urut: n });
      if (!jawab.ok) return setTampil({ jenis: "gagal", pesan: jawab.pesan, urut: n });
      const hasil = jawab.data as Hasil;
      setTampil({ jenis: "hasil", hasil, urut: n });
      if (hasil.diterima) setHitung({ sudahNaik: hasil.sudahNaik, total: hasil.total });
      // Getar pendek untuk diterima, dua kali untuk ditolak: kru tidak perlu selalu melihat layar.
      navigator.vibrate?.(hasil.diterima ? 80 : [140, 80, 140]);
    },
    [perjalananId],
  );
  const { refVideo, kamera, nyalakan, matikan } = useKameraQr(muatQr, kirim);

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start">
      <div className="flex flex-col gap-3">
        <BingkaiKamera refVideo={refVideo} kamera={kamera} nyalakan={nyalakan} />
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-tinta-kedua">
            Sudah naik{" "}
            <span data-uji="hitung-pindai" className="font-mono text-base font-medium text-tinta">
              {hitung.sudahNaik}
            </span>{" "}
            dari <span className="font-mono text-tinta">{hitung.total}</span>
          </p>
          {kamera === "hidup" && (
            <Tombol varian="halus" ukuran="kecil" onClick={matikan}>
              Matikan kamera
            </Tombol>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-5">
        {/* Jawaban server diumumkan segera: kru sering tidak melihat layar saat memindai. */}
        <div aria-live="assertive" aria-atomic="true" className="min-h-24">
          {!tampil ? (
            <p className="rounded-panel border border-dashed border-garis-kuat p-5 text-sm text-tinta-kedua">Hasil pemindaian tampil di sini: boleh naik, atau ditolak beserta alasannya.</p>
          ) : tampil.jenis === "hasil" ? (
            <PanelHasil key={tampil.urut} hasil={tampil.hasil} />
          ) : (
            <Catatan key={tampil.urut} jenis="bahaya" judul="Pemindaian tidak terkirim">
              {tampil.pesan}
            </Catatan>
          )}
        </div>

        <form
          method="post"
          className="flex flex-col gap-3 border-t border-garis pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            const token = kode.trim();
            if (!token) return;
            mulaiKirim(async () => {
              await kirim(token);
              setKode("");
            });
          }}
        >
          <Isian
            label="Isi kode QR"
            name="token"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={300}
            className="font-mono"
            value={kode}
            onChange={(e) => setKode(e.target.value)}
            petunjuk="Untuk alat pemindai genggam yang mengetikkan isi QR. Penumpang yang QR-nya tidak terbaca ditandai dari manifes."
          />
          <div className="flex items-center gap-3">
            <Tombol type="submit" varian="kedua" tunda={mengirim} disabled={kode.trim() === ""}>
              Periksa kode
            </Tombol>
            {mengirim && <Memuat label="Memeriksa" />}
          </div>
        </form>

        {/* Tautan biasa, bukan navigasi di dalam aplikasi: halaman tanpa sinyal dibuka utuh dari simpanan ponsel. */}
        <div className="flex flex-col items-start gap-2 border-t border-garis pt-5">
          <p className="text-sm text-tinta-kedua">Sinyal di jalan sering hilang. Simpan manifes di ponsel selagi tersambung, lalu pindai dari sana.</p>
          <a href={`/luring?perjalanan=${perjalananId}`} data-uji="ke-luring" className={kelasTombol("kedua", "kecil")}>
            <WifiOff size={16} strokeWidth={1.75} aria-hidden />
            Pindai tanpa sinyal
          </a>
        </div>
      </div>
    </div>
  );
}
