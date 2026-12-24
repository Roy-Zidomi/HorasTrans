"use client";

import { Camera, CameraOff, Check, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Tombol } from "@/komponen/ui/tombol";
import { gabung } from "@/lib/kelas";

/**
 * Kamera pemindai QR yang dipakai dua layar: pindai tersambung (/kru/perjalanan/[id]/pindai)
 * dan pindai tanpa sinyal (/luring). Gambar kamera dibaca di perangkat dan tidak pernah dikirim.
 */

export type Kamera = "mati" | "meminta" | "hidup" | "ditolak" | "tidak_ada" | "tidak_aman";

type PustakaQr = (data: Uint8ClampedArray, lebar: number, tinggi: number, opsi?: { inversionAttempts?: "dontInvert" }) => { data: string } | null;
/** Cara memuat jsQR: layar tersambung memuatnya saat dibutuhkan, layar tanpa sinyal membawanya sejak awal. */
export type PemuatQr = () => Promise<PustakaQr>;

/** QR yang sama tidak dibaca ulang selama ini, supaya tiket yang masih di depan kamera tidak dipindai dua kali. */
const JEDA_SAMA_MS = 6000;
const JEDA_BACA_MS = 180;
const SISI_BACA = 640;

type Pembaca = (video: HTMLVideoElement) => Promise<string | null>;
type DetektorBawaan = { detect: (sumber: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type KelasDetektor = { new (opsi: { formats: string[] }): DetektorBawaan; getSupportedFormats?: () => Promise<string[]> };

/** Pembaca QR: pendeteksi bawaan peramban bila ada (Chrome di Android), selain itu pustaka jsQR. */
async function buatPembaca(muatQr: PemuatQr): Promise<Pembaca> {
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
  const jsQR = await muatQr();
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

/**
 * Menyalakan kamera belakang dan membaca bingkainya berkala. `saatTerbaca` dipanggil satu per
 * satu: bingkai berikutnya baru dibaca setelah yang sebelumnya selesai diproses.
 */
export function useKameraQr(muatQr: PemuatQr, saatTerbaca: (isi: string) => Promise<void>): { refVideo: RefObject<HTMLVideoElement | null>; kamera: Kamera; nyalakan: () => Promise<void>; matikan: () => void } {
  const refVideo = useRef<HTMLVideoElement>(null);
  const aliran = useRef<MediaStream | null>(null);
  const terakhir = useRef<{ isi: string; pada: number } | null>(null);
  const sibuk = useRef(false);
  const [kamera, setKamera] = useState<Kamera>("mati");

  const matikan = useCallback(() => {
    aliran.current?.getTracks().forEach((t) => t.stop());
    aliran.current = null;
    setKamera((k) => (k === "hidup" || k === "meminta" ? "mati" : k));
  }, []);

  const nyalakan = useCallback(async () => {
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
  }, []);

  // Selama kamera hidup, bingkai dibaca berkala. QR yang sama diabaikan beberapa detik.
  useEffect(() => {
    if (kamera !== "hidup") return;
    let jalan = true;
    let pewaktu: number | undefined;
    void (async () => {
      const baca = await buatPembaca(muatQr).catch(() => null);
      if (!baca) return setKamera("tidak_ada");
      const putar = async () => {
        if (!jalan) return;
        const video = refVideo.current;
        if (video && video.readyState >= 2 && !sibuk.current && document.visibilityState === "visible") {
          const isi = await baca(video).catch(() => null);
          const kini = Date.now();
          if (jalan && isi && !(terakhir.current?.isi === isi && kini - terakhir.current.pada < JEDA_SAMA_MS)) {
            terakhir.current = { isi, pada: kini };
            sibuk.current = true;
            await saatTerbaca(isi)
              .catch(() => undefined)
              .finally(() => {
                sibuk.current = false;
              });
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
  }, [kamera, muatQr, saatTerbaca]);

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

  return { refVideo, kamera, nyalakan, matikan };
}

/** Bingkai kamera persegi dengan keadaan mati, meminta izin, ditolak, dan tidak tersedia. */
export function BingkaiKamera({ refVideo, kamera, nyalakan }: { refVideo: RefObject<HTMLVideoElement | null>; kamera: Kamera; nyalakan: () => void }) {
  const hidup = kamera === "hidup";
  return (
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
  );
}

export type OrangPindai = { nama: string; nomorKursi: string; kotaNaik: string; kotaTurun: string };
export type HasilPindai = { diterima: true; penumpang: OrangPindai; peringatan: string | null } | { diterima: false; pesan: string; penumpang: OrangPindai | null };

/** Jawaban satu pindaian: boleh naik atau ditolak, dengan ikon dan teks, bukan warna saja. */
export function PanelHasil({ hasil, catatan }: { hasil: HasilPindai; catatan?: string }) {
  const orang = hasil.penumpang;
  return (
    <div
      data-uji="hasil-pindai"
      data-hasil={hasil.diterima ? "diterima" : "ditolak"}
      className={gabung("flex animate-masuk flex-col gap-4 rounded-panel border p-5", hasil.diterima ? "border-aksen/30 bg-aksen-lembut" : "border-bahaya/30 bg-bahaya-lembut")}
    >
      <div className="flex items-center gap-3">
        <span aria-hidden className={gabung("flex size-11 shrink-0 items-center justify-center rounded-full text-white", hasil.diterima ? "bg-aksen" : "bg-bahaya")}>
          {hasil.diterima ? <Check size={24} strokeWidth={2.25} /> : <X size={24} strokeWidth={2.25} />}
        </span>
        <div className="flex min-w-0 flex-col">
          <p className={gabung("text-lg font-medium", hasil.diterima ? "text-aksen-tua" : "text-bahaya")}>{hasil.diterima ? "Boleh naik" : "Ditolak"}</p>
          {!hasil.diterima && <p className="text-tinta">{hasil.pesan}</p>}
          {hasil.diterima && catatan && <p className="text-sm text-tinta-lunak">{catatan}</p>}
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
      {hasil.diterima && hasil.peringatan && (
        <p className="flex items-start gap-2 text-sm text-waspada">
          <TriangleAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />
          {hasil.peringatan}
        </p>
      )}
    </div>
  );
}
