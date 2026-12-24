"use client";

import { Camera, CameraOff, Check, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { aksiPindaiTiket } from "@/app/kru/aksi";
import { Isian } from "@/komponen/ui/isian";
import { Catatan } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { Tombol } from "@/komponen/ui/tombol";
import { gabung } from "@/lib/kelas";

type Orang = { nama: string; nomorKursi: string; kotaNaik: string; kotaTurun: string };
type Hasil =
  | { diterima: true; penumpang: Orang; peringatan: string | null; sudahNaik: number; total: number }
  | { diterima: false; alasan: string; pesan: string; penumpang: Orang | null };
type Tampil = { jenis: "hasil"; hasil: Hasil; urut: number } | { jenis: "gagal"; pesan: string; urut: number };

type Kamera = "mati" | "meminta" | "hidup" | "ditolak" | "tidak_ada" | "tidak_aman";

/** QR yang sama tidak dikirim ulang selama ini, supaya tiket yang masih di depan kamera tidak dipindai dua kali. */
const JEDA_SAMA_MS = 6000;
const JEDA_BACA_MS = 180;
const SISI_BACA = 640;

type Pembaca = (video: HTMLVideoElement) => Promise<string | null>;

type DetektorBawaan = { detect: (sumber: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type KelasDetektor = { new (opsi: { formats: string[] }): DetektorBawaan; getSupportedFormats?: () => Promise<string[]> };

/**
 * Pembaca QR: pendeteksi bawaan peramban bila ada (Chrome di Android), selain itu pustaka jsQR
 * yang baru dimuat saat dibutuhkan. Keduanya bekerja di perangkat, tanpa mengirim gambar ke server.
 */
async function buatPembaca(): Promise<Pembaca> {
  const Detektor = (globalThis as { BarcodeDetector?: KelasDetektor }).BarcodeDetector;
  if (Detektor) {
    try {
      const format = (await Detektor.getSupportedFormats?.()) ?? [];
      if (format.includes("qr_code")) {
        const detektor = new Detektor({ formats: ["qr_code"] });
        return async (video) => (await detektor.detect(video))[0]?.rawValue ?? null;
      }
    } catch {
      // Pendeteksi bawaan tidak bisa dipakai di perangkat ini: pakai jsQR.
    }
  }
  const { default: jsQR } = await import("jsqr");
  const kanvas = document.createElement("canvas");
  const ctx = kanvas.getContext("2d", { willReadFrequently: true });
  return async (video) => {
    if (!ctx || video.videoWidth === 0) return null;
    const skala = Math.min(1, SISI_BACA / Math.max(video.videoWidth, video.videoHeight));
    kanvas.width = Math.round(video.videoWidth * skala);
    kanvas.height = Math.round(video.videoHeight * skala);
    ctx.drawImage(video, 0, 0, kanvas.width, kanvas.height);
    const gambar = ctx.getImageData(0, 0, kanvas.width, kanvas.height);
    return jsQR(gambar.data, gambar.width, gambar.height, { inversionAttempts: "dontInvert" })?.data || null;
  };
}

function PanelHasil({ tampil }: { tampil: Tampil }) {
  if (tampil.jenis === "gagal") {
    return (
      <Catatan jenis="bahaya" judul="Pemindaian tidak terkirim">
        {tampil.pesan}
      </Catatan>
    );
  }
  const h = tampil.hasil;
  const orang = h.penumpang;
  return (
    <div
      data-uji="hasil-pindai"
      data-hasil={h.diterima ? "diterima" : "ditolak"}
      className={gabung("flex animate-masuk flex-col gap-4 rounded-panel border p-5", h.diterima ? "border-aksen/30 bg-aksen-lembut" : "border-bahaya/30 bg-bahaya-lembut")}
    >
      <div className="flex items-center gap-3">
        <span aria-hidden className={gabung("flex size-11 shrink-0 items-center justify-center rounded-full text-white", h.diterima ? "bg-aksen" : "bg-bahaya")}>
          {h.diterima ? <Check size={24} strokeWidth={2.25} /> : <X size={24} strokeWidth={2.25} />}
        </span>
        <div className="flex min-w-0 flex-col">
          <p className={gabung("text-lg font-medium", h.diterima ? "text-aksen-tua" : "text-bahaya")}>{h.diterima ? "Boleh naik" : "Ditolak"}</p>
          {!h.diterima && <p className="text-tinta">{h.pesan}</p>}
        </div>
      </div>
      {orang && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-5 gap-y-1 border-t border-tinta/10 pt-4">
          <dt className="text-sm text-tinta-kedua">Kursi</dt>
          <dd className="font-mono text-angka font-medium text-tinta">{orang.nomorKursi}</dd>
          <dt className="text-sm text-tinta-kedua">Nama</dt>
          <dd className="text-tinta wrap-break-word">{orang.nama}</dd>
          <dt className="text-sm text-tinta-kedua">Ruas</dt>
          <dd className="text-tinta">
            {orang.kotaNaik} ke {orang.kotaTurun}
          </dd>
        </dl>
      )}
      {h.diterima && h.peringatan && (
        <p className="flex items-start gap-2 text-sm text-waspada">
          <TriangleAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />
          {h.peringatan}
        </p>
      )}
    </div>
  );
}

/**
 * O-04: memindai QR tiket dengan kamera ponsel kru. Server yang memutuskan diterima atau
 * ditolak beserta alasannya; layar ini hanya membaca QR dan menampilkan jawabannya.
 */
export function Pemindai({ perjalananId, awal }: { perjalananId: number; awal: { sudahNaik: number; total: number } }) {
  const refVideo = useRef<HTMLVideoElement>(null);
  const aliran = useRef<MediaStream | null>(null);
  const terakhir = useRef<{ token: string; pada: number } | null>(null);
  const sibuk = useRef(false);
  const urut = useRef(0);
  const [kamera, setKamera] = useState<Kamera>("mati");
  const [tampil, setTampil] = useState<Tampil | null>(null);
  const [hitung, setHitung] = useState(awal);
  const [kode, setKode] = useState("");
  const [mengirim, mulaiKirim] = useTransition();

  const kirim = useCallback(
    async (token: string) => {
      if (sibuk.current) return;
      sibuk.current = true;
      try {
        const jawab = await aksiPindaiTiket({ perjalananId, token }).catch(() => null);
        const n = ++urut.current;
        if (!jawab) return setTampil({ jenis: "gagal", pesan: "Tidak tersambung ke server. Tiket belum tercatat naik; pindai lagi.", urut: n });
        if (!jawab.ok) return setTampil({ jenis: "gagal", pesan: jawab.pesan, urut: n });
        const hasil = jawab.data as Hasil;
        setTampil({ jenis: "hasil", hasil, urut: n });
        if (hasil.diterima) setHitung({ sudahNaik: hasil.sudahNaik, total: hasil.total });
        // Getar pendek untuk diterima, dua kali untuk ditolak: kru tidak perlu selalu melihat layar.
        navigator.vibrate?.(hasil.diterima ? 80 : [140, 80, 140]);
      } finally {
        sibuk.current = false;
      }
    },
    [perjalananId],
  );

  const matikan = useCallback(() => {
    aliran.current?.getTracks().forEach((t) => t.stop());
    aliran.current = null;
    setKamera((k) => (k === "hidup" || k === "meminta" ? "mati" : k));
  }, []);

  async function nyalakan() {
    if (!navigator.mediaDevices?.getUserMedia) return setKamera(window.isSecureContext ? "tidak_ada" : "tidak_aman");
    setKamera("meminta");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      aliran.current = s;
      const video = refVideo.current;
      if (!video) return s.getTracks().forEach((t) => t.stop());
      video.srcObject = s;
      await video.play().catch(() => undefined);
      setKamera("hidup");
    } catch (e) {
      const nama = e instanceof DOMException ? e.name : "";
      setKamera(nama === "NotAllowedError" || nama === "SecurityError" ? "ditolak" : "tidak_ada");
    }
  }

  // Selama kamera hidup, bingkai dibaca berkala. QR yang sama diabaikan beberapa detik.
  useEffect(() => {
    if (kamera !== "hidup") return;
    let jalan = true;
    let pewaktu: number | undefined;
    void (async () => {
      const baca = await buatPembaca().catch(() => null);
      if (!baca) return setKamera("tidak_ada");
      const putar = async () => {
        if (!jalan) return;
        const video = refVideo.current;
        if (video && video.readyState >= 2 && !sibuk.current && document.visibilityState === "visible") {
          const token = await baca(video).catch(() => null);
          const kini = Date.now();
          if (jalan && token && !(terakhir.current?.token === token && kini - terakhir.current.pada < JEDA_SAMA_MS)) {
            terakhir.current = { token, pada: kini };
            await kirim(token);
          }
        }
        if (jalan) pewaktu = window.setTimeout(putar, JEDA_BACA_MS);
      };
      void putar();
    })();
    return () => {
      jalan = false;
      window.clearTimeout(pewaktu);
    };
  }, [kamera, kirim]);

  // Kamera dilepas saat halaman ditinggalkan atau disembunyikan, supaya lampu kamera tidak tetap menyala.
  useEffect(() => {
    const saatSembunyi = () => {
      if (document.visibilityState === "hidden") matikan();
    };
    document.addEventListener("visibilitychange", saatSembunyi);
    return () => {
      document.removeEventListener("visibilitychange", saatSembunyi);
      matikan();
    };
  }, [matikan]);

  const hidup = kamera === "hidup";

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start">
      <div className="flex flex-col gap-3">
        <div className="relative aspect-square w-full overflow-hidden rounded-panel border border-garis bg-tinta">
          {/* Tanpa suara dan playsInline: iOS memutar video di tempat, tidak membuka pemutar layar penuh. */}
          <video ref={refVideo} muted playsInline aria-label="Tampilan kamera" className={gabung("size-full object-cover", !hidup && "invisible")} />
          {hidup && <span aria-hidden className="pointer-events-none absolute inset-[14%] rounded-kartu border-2 border-white/80" />}
          {!hidup && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center text-white">
              {kamera === "meminta" ? (
                <span role="status" className="text-sm">
                  Meminta izin kamera
                </span>
              ) : (
                <>
                  {kamera === "mati" ? <Camera size={28} strokeWidth={1.5} aria-hidden /> : <CameraOff size={28} strokeWidth={1.5} aria-hidden />}
                  <p className="max-w-xs text-sm text-white/85">
                    {kamera === "mati" && "Arahkan kamera ke kode QR di e-tiket penumpang"}
                    {kamera === "ditolak" && "Izin kamera ditolak. Izinkan kamera untuk situs ini di pengaturan peramban, lalu coba lagi"}
                    {kamera === "tidak_ada" && "Kamera tidak bisa dipakai di perangkat ini. Tandai penumpang dari manifes"}
                    {kamera === "tidak_aman" && "Kamera hanya bisa dipakai lewat alamat https. Tandai penumpang dari manifes"}
                  </p>
                  {(kamera === "mati" || kamera === "ditolak") && (
                    <Tombol varian="kedua" onClick={nyalakan}>
                      {kamera === "mati" ? "Nyalakan kamera" : "Coba lagi"}
                    </Tombol>
                  )}
                </>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-tinta-kedua">
            Sudah naik{" "}
            <span data-uji="hitung-pindai" className="font-mono text-base font-medium text-tinta">
              {hitung.sudahNaik}
            </span>{" "}
            dari <span className="font-mono text-tinta">{hitung.total}</span>
          </p>
          {hidup && (
            <Tombol varian="halus" ukuran="kecil" onClick={matikan}>
              Matikan kamera
            </Tombol>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-5">
        {/* Jawaban server diumumkan segera: kru sering tidak melihat layar saat memindai. */}
        <div aria-live="assertive" aria-atomic="true" className="min-h-24">
          {tampil ? <PanelHasil key={tampil.urut} tampil={tampil} /> : <p className="rounded-panel border border-dashed border-garis-kuat p-5 text-sm text-tinta-kedua">Hasil pemindaian tampil di sini: boleh naik, atau ditolak beserta alasannya.</p>}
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
      </div>
    </div>
  );
}
