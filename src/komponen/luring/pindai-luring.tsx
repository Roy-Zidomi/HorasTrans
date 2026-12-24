"use client";

import jsQR from "jsqr";
import { Check, CircleCheck, CloudOff, CloudUpload, Download, RefreshCw, Smartphone, Trash2, TriangleAlert, Undo2, UserX, Wifi, WifiOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { BingkaiKamera, PanelHasil, useKameraQr, type HasilPindai, type PemuatQr } from "@/komponen/kru/kamera-qr";
import { bacaCatatan, bacaPaket, daftarPaket, hapusCatatan, hapusPerjalanan, rapikan, simpanPaket, tambahCatatan, terapkanSinkron, type PaketTersimpan } from "@/komponen/luring/simpanan";
import { Isian } from "@/komponen/ui/isian";
import { Catatan, Status } from "@/komponen/ui/status";
import { Memuat } from "@/komponen/ui/tata";
import { kelasTombol, LabelRingkas, Tombol } from "@/komponen/ui/tombol";
import {
  MAKS_SINKRON,
  POLA_TOKEN,
  catatanTanda,
  dalamJendelaLuring,
  hitungLokal,
  keadaanLokal,
  perluDilihat,
  putuskanPindai,
  sidikToken,
  type CatatanLuring,
  type CatatanTersimpan,
  type HasilSinkron,
  type PaketLuring,
  type StatusNaikLuring,
} from "@/lib/luring";
import { NAMA_PO } from "@/lib/merek";
import { formatJam, formatTanggalJam, formatTanggalPanjang } from "@/lib/waktu";

/**
 * O-06: pindai tanpa sinyal. Halaman ini berjalan sepenuhnya di ponsel: manifes dan antrean
 * pindaian ada di IndexedDB, keputusan diambil dengan `@/lib/luring`, dan server hanya
 * dihubungi untuk mengunduh manifes dan mengirim pindaian. Tidak ada server action dan tidak
 * ada pemuatan kode belakangan, supaya halaman yang dibuka dari simpanan ponsel tetap utuh.
 */

/** jsQR dibawa sejak awal: tanpa sinyal tidak ada yang bisa dimuat belakangan. */
const muatQr: PemuatQr = async () => jsQR;

type Muatan =
  | { tahap: "membuka" }
  | { tahap: "daftar"; paket: { paket: PaketTersimpan; menunggu: number }[] }
  | { tahap: "tanpa_manifes"; perjalananId: number; sebab: "tanpa_sinyal" | "perlu_masuk" | "tidak_ditugaskan" | "gangguan" }
  | { tahap: "tidak_bisa"; pesan: string }
  | { tahap: "siap"; paket: PaketTersimpan; catatan: CatatanTersimpan[] };

type SimpananHalaman = "menyiapkan" | "siap" | "belum" | "tidak_didukung";
type Kirim = "diam" | "mengirim" | "perlu_masuk" | "tidak_ditugaskan" | "gangguan";
type Unduh = { ok: true; paket: PaketLuring } | { ok: false; sebab: "tanpa_sinyal" | "perlu_masuk" | "tidak_ditugaskan" | "gangguan" };

const alamat = (perjalananId: number) => `/kru/perjalanan/${perjalananId}/luring`;
const tautanMasuk = (perjalananId: number) => `/staf/masuk?kembali=${encodeURIComponent(`/luring?perjalanan=${perjalananId}`)}`;

function sebabDari(status: number): "perlu_masuk" | "tidak_ditugaskan" | "gangguan" {
  return status === 401 ? "perlu_masuk" : status === 404 ? "tidak_ditugaskan" : "gangguan";
}

async function unduhPaket(perjalananId: number): Promise<Unduh> {
  // Peramban sudah tahu tidak ada sambungan: tidak perlu mencoba.
  if (!navigator.onLine) return { ok: false, sebab: "tanpa_sinyal" };
  let jawaban: Response;
  try {
    jawaban = await fetch(alamat(perjalananId), { credentials: "same-origin", cache: "no-store", headers: { accept: "application/json" } });
  } catch {
    return { ok: false, sebab: "tanpa_sinyal" };
  }
  // Sesi habis bisa berupa pengalihan ke halaman masuk, bukan 401.
  if (jawaban.redirected || !(jawaban.headers.get("content-type") ?? "").includes("application/json")) return { ok: false, sebab: jawaban.ok ? "perlu_masuk" : sebabDari(jawaban.status) };
  if (!jawaban.ok) return { ok: false, sebab: sebabDari(jawaban.status) };
  const isi = (await jawaban.json().catch(() => null)) as { ok?: boolean; paket?: PaketLuring } | null;
  return isi?.ok && isi.paket ? { ok: true, paket: isi.paket } : { ok: false, sebab: "gangguan" };
}

function nomorAcak(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Berkas statis yang benar-benar dimuat halaman ini, untuk disimpan service worker. */
function berkasHalaman(): string[] {
  const dari = [
    ...performance.getEntriesByType("resource").map((e) => e.name),
    ...[...document.querySelectorAll<HTMLScriptElement>("script[src]")].map((e) => e.src),
    ...[...document.querySelectorAll<HTMLLinkElement>("link[href]")].map((e) => e.href),
  ];
  return [...new Set(dari.filter((a) => a.startsWith(`${location.origin}/_next/static/`)))];
}

/** Mendaftarkan service worker dan memastikan halaman beserta berkasnya sudah tersimpan di ponsel. */
async function siapkanHalaman(): Promise<SimpananHalaman> {
  // Saat pengembangan berkas berubah terus; menyimpannya justru menampilkan kode basi.
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return "tidak_didukung";
  try {
    await navigator.serviceWorker.register("/sw-luring.js", { scope: "/luring", updateViaCache: "none" });
    const pekerja = (await navigator.serviceWorker.ready).active;
    if (!pekerja) return "belum";
    const jawab = await new Promise<{ siap?: boolean }>((selesai) => {
      const saluran = new MessageChannel();
      const batas = window.setTimeout(() => selesai({ siap: false }), 20_000);
      saluran.port1.onmessage = (e: MessageEvent<{ siap?: boolean }>) => {
        window.clearTimeout(batas);
        selesai(e.data);
      };
      pekerja.postMessage({ jenis: "simpan", berkas: berkasHalaman() }, [saluran.port2]);
    });
    return jawab.siap ? "siap" : "belum";
  } catch {
    return "belum";
  }
}

function langgananSambungan(berubah: () => void): () => void {
  window.addEventListener("online", berubah);
  window.addEventListener("offline", berubah);
  return () => {
    window.removeEventListener("online", berubah);
    window.removeEventListener("offline", berubah);
  };
}

function useTersambung(): boolean {
  return useSyncExternalStore(
    langgananSambungan,
    () => navigator.onLine,
    () => true,
  );
}

function Kerangka({ tersambung, children }: { tersambung: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-garis bg-permukaan">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4 md:px-6">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="font-medium text-tinta">{NAMA_PO}</span>
            <span className="truncate text-sm text-tinta-kedua">Pindai tanpa sinyal</span>
          </span>
          <span data-uji="status-sambungan" data-tersambung={tersambung ? "ya" : "tidak"} role="status" className="inline-flex shrink-0 items-center gap-1.5 text-sm text-tinta-kedua">
            {tersambung ? <Wifi size={16} strokeWidth={1.75} className="text-aksen" aria-hidden /> : <WifiOff size={16} strokeWidth={1.75} className="text-waspada" aria-hidden />}
            {tersambung ? "Tersambung" : "Tanpa sinyal"}
          </span>
        </div>
      </header>
      <main id="isi" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 md:px-6 md:py-8">
        {children}
      </main>
    </div>
  );
}

function BarisStatus({ ikon, children, aksi, uji, keadaan }: { ikon: ReactNode; children: ReactNode; aksi?: ReactNode; uji?: string; keadaan?: string }) {
  return (
    <li data-uji={uji} data-keadaan={keadaan} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
      <span className="flex min-w-0 items-start gap-2.5 text-sm text-tinta">
        <span className="mt-0.5 shrink-0" aria-hidden>
          {ikon}
        </span>
        <span className="min-w-0">{children}</span>
      </span>
      {aksi}
    </li>
  );
}

function DaftarTersimpan({ paket }: { paket: { paket: PaketTersimpan; menunggu: number }[] }) {
  if (paket.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-kartu border border-dashed border-garis-kuat px-6 py-12 text-center">
        <Smartphone size={24} strokeWidth={1.5} className="text-tinta-redup" aria-hidden />
        <div className="flex max-w-sm flex-col gap-1">
          <p className="font-medium text-tinta">Belum ada manifes di ponsel ini</p>
          <p className="text-sm text-tinta-kedua">Selagi ada sinyal, buka perjalanan Anda lalu pilih Simpan untuk tanpa sinyal.</p>
        </div>
        <a href="/kru" className={kelasTombol("kedua")}>
          Perjalanan saya
        </a>
      </div>
    );
  }
  return (
    <ul className="divide-y divide-garis rounded-kartu border border-garis bg-permukaan">
      {paket.map(({ paket: p, menunggu }) => (
        <li key={p.perjalananId}>
          <a href={`/luring?perjalanan=${p.perjalananId}`} data-uji="manifes-tersimpan" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 transition-colors duration-150 ease-keluar hover:bg-timbul">
            <span className="flex min-w-0 flex-col">
              <span className="font-medium text-tinta">{p.perjalanan.namaRute}</span>
              <span className="text-sm text-tinta-kedua">
                {formatTanggalPanjang(p.perjalanan.tanggal)} · <span className="font-mono">{formatJam(new Date(p.perjalanan.berangkatPada))}</span> WIB · bus <span className="font-mono">{p.perjalanan.nomorPolisi}</span>
              </span>
            </span>
            <span className="text-sm text-tinta-kedua">{menunggu > 0 ? `${menunggu} pindaian belum terkirim` : `${p.penumpang.length} penumpang`}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

async function daftarTersimpan(): Promise<{ paket: PaketTersimpan; menunggu: number }[]> {
  const semua = await daftarPaket();
  return Promise.all(semua.map(async (p) => ({ paket: p, menunggu: (await bacaCatatan(p.perjalananId)).filter((c) => !c.terkirim).length })));
}

const PESAN_TANPA_MANIFES: Record<"tanpa_sinyal" | "perlu_masuk" | "tidak_ditugaskan" | "gangguan", { judul: string; isi: string }> = {
  tanpa_sinyal: { judul: "Manifes perjalanan ini belum ada di ponsel", isi: "Manifes harus disimpan selagi ada sinyal. Cari sinyal, lalu muat ulang halaman ini." },
  perlu_masuk: { judul: "Masuk dulu untuk menyimpan manifes", isi: "Sesi Anda sudah berakhir. Masuk lagi, lalu manifes disimpan ke ponsel ini." },
  tidak_ditugaskan: { judul: "Perjalanan tidak ditemukan", isi: "Perjalanan ini tidak ada atau tidak ditugaskan kepada akun Anda." },
  gangguan: { judul: "Manifes belum bisa diunduh", isi: "Server sedang terganggu. Coba lagi sebentar lagi." },
};

type Tampil = { hasil: HasilPindai; urut: number };

function LayarPerjalanan({
  paket,
  catatan,
  tersambung,
  halaman,
  setMuatan,
}: {
  paket: PaketTersimpan;
  catatan: CatatanTersimpan[];
  tersambung: boolean;
  halaman: SimpananHalaman;
  setMuatan: (m: Muatan) => void;
}) {
  const id = paket.perjalananId;
  const [tampil, setTampil] = useState<Tampil | null>(null);
  const [kirim, setKirim] = useState<Kirim>("diam");
  const [memperbarui, setMemperbarui] = useState(false);
  const [kode, setKode] = useState("");
  const [yakinHapus, setYakinHapus] = useState(false);
  const urut = useRef(0);
  const sedangKirim = useRef(false);
  const refPaket = useRef(paket);
  const refCatatan = useRef(catatan);
  useEffect(() => {
    refPaket.current = paket;
    refCatatan.current = catatan;
  }, [paket, catatan]);

  const menunggu = useMemo(() => catatan.filter((c) => !c.terkirim), [catatan]);
  const tinjau = useMemo(() => catatan.filter(perluDilihat), [catatan]);
  const keadaan = useMemo(() => keadaanLokal(paket, menunggu), [paket, menunggu]);
  const hitung = useMemo(() => hitungLokal(paket, keadaan), [paket, keadaan]);
  const dibatalkan = paket.perjalanan.status === "dibatalkan";
  const [dibuka, setDibuka] = useState(true);
  useEffect(() => {
    const periksa = () => setDibuka(dalamJendelaLuring(paket, new Date()));
    periksa();
    const pewaktu = window.setInterval(periksa, 60_000);
    return () => window.clearInterval(pewaktu);
  }, [paket]);

  const muatUlang = useCallback(async () => {
    const [p, c] = await Promise.all([bacaPaket(id), bacaCatatan(id)]);
    if (p) setMuatan({ tahap: "siap", paket: p, catatan: c });
  }, [id, setMuatan]);

  /** Mengirim antrean ke server, seratus pindaian sekali jalan, sampai habis atau sambungan putus. */
  const kirimAntrean = useCallback(async () => {
    if (sedangKirim.current) return;
    sedangKirim.current = true;
    try {
      for (;;) {
        const antre = (await bacaCatatan(id)).filter((c) => !c.terkirim).slice(0, MAKS_SINKRON);
        if (antre.length === 0 || !navigator.onLine) return setKirim("diam");
        setKirim("mengirim");
        const pindaian: CatatanLuring[] = antre.map(({ idKlien, perjalananId, cara, hasil, alasan, tiketId, token, waktu }) => ({ idKlien, perjalananId, cara, hasil, alasan, tiketId, token, waktu }));
        let jawaban: Response;
        try {
          jawaban = await fetch(alamat(id), { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ pindaian }) });
        } catch {
          // Belum tersambung: antrean tetap di ponsel dan dicoba lagi nanti.
          return setKirim("diam");
        }
        if (!jawaban.ok || !(jawaban.headers.get("content-type") ?? "").includes("application/json")) return setKirim(jawaban.ok ? "perlu_masuk" : sebabDari(jawaban.status));
        const isi = (await jawaban.json().catch(() => null)) as ({ ok?: boolean } & Partial<HasilSinkron>) | null;
        if (!isi?.ok || !isi.jawaban || !isi.paket) return setKirim("gangguan");
        await terapkanSinkron(isi.paket, isi.jawaban);
        await muatUlang();
      }
    } catch {
      setKirim("gangguan");
    } finally {
      sedangKirim.current = false;
    }
  }, [id, muatUlang]);

  const catat = useCallback(
    async (isi: Omit<CatatanLuring, "idKlien" | "waktu">) => {
      const baru: CatatanTersimpan = { ...isi, idKlien: nomorAcak(), waktu: new Date().toISOString(), terkirim: false, jawaban: null, dilihat: false };
      await tambahCatatan(baru);
      refCatatan.current = [...refCatatan.current, baru];
      setMuatan({ tahap: "siap", paket: refPaket.current, catatan: refCatatan.current });
      void kirimAntrean();
    },
    [kirimAntrean, setMuatan],
  );

  const pindai = useCallback(
    async (isiQr: string) => {
      const token = isiQr.trim();
      const p = refPaket.current;
      const sidik = POLA_TOKEN.test(token) ? await sidikToken(p.garam, token) : null;
      const putusan = putuskanPindai(p, keadaanLokal(p, refCatatan.current.filter((c) => !c.terkirim)), { token, sidik }, new Date());
      try {
        if (putusan.catatan) await catat(putusan.catatan);
      } catch {
        // Keputusan yang tidak tersimpan tidak boleh ditampilkan sebagai boleh naik.
        setTampil({ hasil: { diterima: false, pesan: "Pindaian tidak bisa disimpan di ponsel. Periksa sisa ruang penyimpanan, lalu pindai lagi.", penumpang: null }, urut: ++urut.current });
        navigator.vibrate?.([140, 80, 140]);
        return;
      }
      const orang = putusan.penumpang ? { nama: putusan.penumpang.nama, nomorKursi: putusan.penumpang.nomorKursi, kotaNaik: putusan.penumpang.kotaNaik, kotaTurun: putusan.penumpang.kotaTurun } : null;
      setTampil({
        hasil: putusan.diterima ? { diterima: true, penumpang: orang!, peringatan: putusan.peringatan } : { diterima: false, pesan: putusan.pesan, penumpang: orang },
        urut: ++urut.current,
      });
      navigator.vibrate?.(putusan.diterima ? 80 : [140, 80, 140]);
    },
    [catat],
  );
  const { refVideo, kamera, nyalakan, matikan } = useKameraQr(muatQr, pindai);

  async function tandai(tiketId: string, tanda: StatusNaikLuring) {
    const isi = catatanTanda(paket, keadaan, tiketId, tanda);
    if (isi) await catat(isi).catch(() => setKirim("gangguan"));
  }

  async function perbarui() {
    setMemperbarui(true);
    try {
      await kirimAntrean();
      const hasil = await unduhPaket(id);
      if (hasil.ok) {
        await simpanPaket(hasil.paket);
        await muatUlang();
      } else if (hasil.sebab !== "tanpa_sinyal") setKirim(hasil.sebab);
    } finally {
      setMemperbarui(false);
    }
  }

  // Antrean dikirim saat halaman dibuka, saat sinyal kembali, dan berkala selama masih ada isinya.
  useEffect(() => {
    if (!tersambung) return;
    const pewaktu = window.setTimeout(() => void kirimAntrean(), 0);
    return () => window.clearTimeout(pewaktu);
  }, [tersambung, kirimAntrean]);
  useEffect(() => {
    if (menunggu.length === 0) return;
    const pewaktu = window.setInterval(() => void kirimAntrean(), 30_000);
    return () => window.clearInterval(pewaktu);
  }, [menunggu.length, kirimAntrean]);

  const p = paket.perjalanan;
  const bisaPindai = !dibatalkan && dibuka;
  const urutPenumpang = useMemo(() => [...paket.penumpang].sort((a, b) => a.urutanNaik - b.urutanNaik || a.nomorKursi.localeCompare(b.nomorKursi, "id", { numeric: true })), [paket.penumpang]);

  return (
    <>
      <div className="flex flex-col gap-2">
        <a href={`/kru/perjalanan/${id}`} className="self-start text-sm text-tinta-kedua underline-offset-4 hover:text-tinta hover:underline">
          Manifes lengkap
        </a>
        <h1 className="text-judul font-medium text-tinta">Pindai tanpa sinyal</h1>
        <p className="text-tinta-kedua">
          {p.namaRute} · {formatTanggalPanjang(p.tanggal)} · <span className="font-mono text-tinta">{formatJam(new Date(p.berangkatPada))}</span> WIB · bus <span className="font-mono text-tinta">{p.nomorPolisi}</span>
        </p>
      </div>

      {dibatalkan && (
        <Catatan jenis="bahaya" judul="Perjalanan ini dibatalkan">
          Tiketnya tidak berlaku, jadi tidak ada yang dipindai.
        </Catatan>
      )}
      {!dibatalkan && !dibuka && (
        <Catatan jenis="info" judul="Pemindaian belum dibuka atau sudah ditutup">
          Pemindaian perjalanan ini dibuka {formatTanggalJam(new Date(paket.pindaiMulai))} sampai {formatTanggalJam(new Date(paket.pindaiSampai))}. Manifes sudah tersimpan dan siap dipakai saat waktunya.
        </Catatan>
      )}

      <ul className="divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4">
        <BarisStatus uji="status-manifes" ikon={<Download size={16} strokeWidth={1.75} className="text-tinta-redup" />}>
          Manifes tersimpan {formatTanggalJam(new Date(paket.disimpanPada))}, <span className="font-mono">{paket.penumpang.length}</span> penumpang
        </BarisStatus>
        <BarisStatus
          uji="status-halaman"
          keadaan={halaman}
          ikon={halaman === "siap" ? <CircleCheck size={16} strokeWidth={1.75} className="text-aksen" /> : <Smartphone size={16} strokeWidth={1.75} className="text-tinta-redup" />}
        >
          {halaman === "siap" && "Halaman ini bisa dibuka tanpa sinyal"}
          {halaman === "menyiapkan" && "Menyimpan halaman ke ponsel"}
          {halaman === "belum" && "Halaman belum tersimpan di ponsel. Muat ulang selagi ada sinyal, dan jangan tutup halaman ini di jalan"}
          {halaman === "tidak_didukung" && "Peramban ini tidak bisa menyimpan halaman. Jangan tutup atau muat ulang halaman ini di jalan"}
        </BarisStatus>
        <BarisStatus
          uji="antrean-luring"
          keadaan={String(menunggu.length)}
          ikon={menunggu.length === 0 ? <CircleCheck size={16} strokeWidth={1.75} className="text-aksen" /> : tersambung ? <CloudUpload size={16} strokeWidth={1.75} className="text-tinta-redup" /> : <CloudOff size={16} strokeWidth={1.75} className="text-waspada" />}
          aksi={
            menunggu.length > 0 && (
              <Tombol varian="kedua" ukuran="kecil" tunda={kirim === "mengirim"} onClick={() => void kirimAntrean()}>
                Kirim sekarang
              </Tombol>
            )
          }
        >
          <span aria-live="polite">
            {menunggu.length === 0 ? "Semua pindaian sudah terkirim" : `${menunggu.length} pindaian tersimpan di ponsel, ${kirim === "mengirim" ? "sedang dikirim" : "dikirim saat tersambung"}`}
          </span>
        </BarisStatus>
      </ul>

      {kirim === "perlu_masuk" && (
        <Catatan jenis="waspada" judul="Masuk lagi untuk mengirim pindaian" peran="alert">
          Sesi Anda berakhir. Pindaian tetap tersimpan di ponsel dan tetap bisa dipakai memindai.{" "}
          <a href={tautanMasuk(id)} className="font-medium underline underline-offset-4">
            Masuk lagi
          </a>
        </Catatan>
      )}
      {kirim === "tidak_ditugaskan" && (
        <Catatan jenis="waspada" judul="Pindaian belum bisa dikirim" peran="alert">
          Akun yang sedang masuk tidak ditugaskan pada perjalanan ini. Masuk dengan akun kru perjalanan ini, atau hubungi admin. Pindaian tetap tersimpan di ponsel.
        </Catatan>
      )}
      {kirim === "gangguan" && (
        <Catatan jenis="waspada" judul="Pindaian belum terkirim" peran="alert">
          Server atau simpanan ponsel sedang terganggu. Pindaian yang sudah tersimpan dicoba kirim lagi sebentar lagi.
        </Catatan>
      )}

      {tinjau.length > 0 && (
        <section aria-labelledby="judul-tinjau" className="flex flex-col gap-3 rounded-kartu border border-waspada/25 bg-waspada-lembut p-4">
          <h2 id="judul-tinjau" className="flex items-center gap-2 font-medium text-waspada">
            <TriangleAlert size={16} strokeWidth={1.75} aria-hidden />
            {tinjau.length} pindaian perlu dilihat
          </h2>
          <p className="text-sm text-tinta-lunak">Server memeriksa ulang pindaian tanpa sinyal dan hasilnya berbeda dari yang tampil di ponsel.</p>
          <ul className="flex flex-col divide-y divide-waspada/20">
            {tinjau.map((c) => (
              <li key={c.idKlien} data-uji="perlu-dilihat" className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium text-tinta">
                    {c.jawaban?.penumpang ? (
                      <>
                        Kursi <span className="font-mono">{c.jawaban.penumpang.nomorKursi}</span> · {c.jawaban.penumpang.nama}
                      </>
                    ) : (
                      "Tiket tidak dikenali"
                    )}
                  </span>
                  <span className="text-sm text-tinta-lunak">{c.jawaban?.pesan}</span>
                  <span className="text-xs text-tinta-kedua">
                    Dipindai {formatTanggalJam(new Date(c.waktu))}, {c.hasil === "naik" ? "ponsel tadi mengizinkan naik" : c.hasil === "ditolak" ? "ponsel tadi menolak" : "ditandai dengan tangan"}
                  </span>
                </div>
                <Tombol
                  varian="kedua"
                  ukuran="kecil"
                  onClick={() =>
                    void hapusCatatan(c.idKlien)
                      .then(muatUlang)
                      .catch(() => undefined)
                  }
                >
                  Sudah dilihat
                </Tombol>
              </li>
            ))}
          </ul>
        </section>
      )}

      {bisaPindai && (
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start">
          <div className="flex flex-col gap-3">
            <BingkaiKamera refVideo={refVideo} kamera={kamera} nyalakan={() => void nyalakan()} />
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-tinta-kedua">
                Sudah naik{" "}
                <span data-uji="hitung-pindai" className="font-mono text-base font-medium text-tinta">
                  {hitung.naik}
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
            <div aria-live="assertive" aria-atomic="true" className="min-h-24">
              {tampil ? (
                <PanelHasil key={tampil.urut} hasil={tampil.hasil} catatan="Tercatat di ponsel. Server memeriksa ulang saat tersambung" />
              ) : (
                <p className="rounded-panel border border-dashed border-garis-kuat p-5 text-sm text-tinta-kedua">Hasil pemindaian tampil di sini. Ponsel memutuskan dari manifes yang tersimpan, tanpa menunggu sinyal.</p>
              )}
            </div>
            <form
              method="post"
              className="flex flex-col gap-3 border-t border-garis pt-5"
              onSubmit={(e) => {
                e.preventDefault();
                const token = kode.trim();
                if (!token) return;
                void pindai(token).then(() => setKode(""));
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
                petunjuk="Untuk alat pemindai genggam yang mengetikkan isi QR. Penumpang yang QR-nya tidak terbaca ditandai dari daftar di bawah."
              />
              <Tombol type="submit" varian="kedua" className="self-start" disabled={kode.trim() === ""}>
                Periksa kode
              </Tombol>
            </form>
          </div>
        </div>
      )}

      <section aria-labelledby="judul-penumpang" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="judul-penumpang" className="text-base font-medium text-tinta">
            Penumpang
          </h2>
          <p className="text-sm text-tinta-kedua">
            Naik <span className="font-mono text-tinta">{hitung.naik}</span> · belum <span className="font-mono text-tinta">{hitung.belum}</span> · tidak hadir <span className="font-mono text-tinta">{hitung.tidakHadir}</span>
          </p>
        </div>
        {urutPenumpang.length === 0 ? (
          <p className="rounded-kartu border border-dashed border-garis-kuat px-6 py-8 text-center text-sm text-tinta-kedua">Belum ada penumpang di manifes yang tersimpan. Perbarui manifes sebelum berangkat.</p>
        ) : (
          <ul className="divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4">
            {urutPenumpang.map((o) => {
              const s = keadaan.get(o.tiketId) ?? { statusNaik: o.statusNaik, naikPada: o.naikPada };
              const nama = `${o.nama}, kursi ${o.nomorKursi}`;
              return (
                <li key={o.tiketId} data-uji="penumpang-luring" data-status={s.statusNaik} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="w-10 shrink-0 font-mono text-base font-medium text-tinta">{o.nomorKursi}</span>
                    <div className="flex min-w-0 flex-col">
                      <span className="font-medium text-tinta wrap-break-word">{o.nama}</span>
                      <span className="text-sm text-tinta-kedua">
                        {o.kotaNaik} ke {o.kotaTurun}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 pl-13 sm:pl-0">
                    {s.statusNaik === "naik" ? (
                      <Status jenis="aktif">Naik{s.naikPada ? ` ${formatJam(new Date(s.naikPada))}` : ""}</Status>
                    ) : s.statusNaik === "tidak_hadir" ? (
                      <Status jenis="batal">Tidak hadir</Status>
                    ) : (
                      <Status jenis="info">Belum naik</Status>
                    )}
                    {bisaPindai && (
                      <span className="ml-2 flex items-center gap-1">
                        {s.statusNaik !== "belum" ? (
                          <Tombol varian="halus" ukuran="baris" onClick={() => void tandai(o.tiketId, "belum")} ikon={<Undo2 size={16} strokeWidth={1.5} aria-hidden />}>
                            <LabelRingkas>Batalkan tanda</LabelRingkas>
                            <span className="sr-only"> {nama}</span>
                          </Tombol>
                        ) : (
                          <>
                            <Tombol varian="kedua" ukuran="baris" onClick={() => void tandai(o.tiketId, "naik")} ikon={<Check size={16} strokeWidth={1.75} aria-hidden />}>
                              Naik<span className="sr-only">: {nama}</span>
                            </Tombol>
                            <Tombol varian="halus" ukuran="baris" onClick={() => void tandai(o.tiketId, "tidak_hadir")} ikon={<UserX size={16} strokeWidth={1.5} aria-hidden />}>
                              <LabelRingkas>Tidak hadir</LabelRingkas>
                              <span className="sr-only">: {nama}</span>
                            </Tombol>
                          </>
                        )}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="flex flex-col gap-3 border-t border-garis pt-5">
        <div className="flex flex-wrap items-center gap-2">
          <Tombol varian="kedua" tunda={memperbarui} onClick={() => void perbarui()} ikon={<RefreshCw size={16} strokeWidth={1.75} aria-hidden />}>
            Perbarui manifes
          </Tombol>
          {!yakinHapus && (
            <Tombol varian="bahaya-halus" disabled={menunggu.length > 0} onClick={() => setYakinHapus(true)} ikon={<Trash2 size={16} strokeWidth={1.75} aria-hidden />}>
              Hapus dari ponsel ini
            </Tombol>
          )}
        </div>
        {yakinHapus && (
          <div role="alert" className="flex flex-col gap-3 rounded-kartu border border-bahaya/25 bg-bahaya-lembut p-4">
            <p className="text-sm text-tinta">Manifes perjalanan ini dihapus dari ponsel. Pindaian yang sudah terkirim tetap tercatat di server.</p>
            <div className="flex flex-wrap gap-2">
              <Tombol
                varian="bahaya"
                ukuran="kecil"
                onClick={() =>
                  void hapusPerjalanan(id)
                    .then(async () => {
                      history.replaceState(null, "", "/luring");
                      setMuatan({ tahap: "daftar", paket: await daftarTersimpan() });
                    })
                    .catch(() => setKirim("gangguan"))
                }
              >
                Ya, hapus
              </Tombol>
              <Tombol varian="halus" ukuran="kecil" onClick={() => setYakinHapus(false)}>
                Batal
              </Tombol>
            </div>
          </div>
        )}
        <p className="text-sm text-tinta-kedua">
          {menunggu.length > 0
            ? "Manifes baru bisa dihapus setelah semua pindaian terkirim."
            : "Di ponsel ini hanya tersimpan nama, kursi, dan kota naik dan turun. Manifes terhapus sendiri begitu jam pemindaian berakhir atau saat Anda keluar dari akun."}
        </p>
      </div>
    </>
  );
}

export function PindaiLuring() {
  const tersambung = useTersambung();
  const [muatan, setMuatan] = useState<Muatan>({ tahap: "membuka" });
  const [halaman, setHalaman] = useState<SimpananHalaman>("menyiapkan");

  useEffect(() => {
    let jalan = true;
    void siapkanHalaman().then((h) => {
      if (jalan) setHalaman(h);
    });
    void (async () => {
      if (!window.isSecureContext || !("indexedDB" in window) || !crypto.subtle) {
        return setMuatan({ tahap: "tidak_bisa", pesan: "Pindai tanpa sinyal hanya bekerja lewat alamat https dan peramban yang bisa menyimpan data di ponsel." });
      }
      try {
        await rapikan(new Date()).catch(() => undefined);
        const teks = new URLSearchParams(location.search).get("perjalanan") ?? "";
        const id = /^[1-9]\d{0,8}$/.test(teks) ? Number(teks) : null;
        if (!id) {
          const paket = await daftarTersimpan();
          if (jalan) setMuatan({ tahap: "daftar", paket });
          return;
        }
        const tersimpan = await bacaPaket(id);
        // Manifes yang sudah ada langsung dipakai; versi terbaru diunduh di belakang.
        if (tersimpan && jalan) setMuatan({ tahap: "siap", paket: tersimpan, catatan: await bacaCatatan(id) });
        const hasil = await unduhPaket(id);
        if (!jalan) return;
        if (hasil.ok) {
          const baru = await simpanPaket(hasil.paket);
          if (jalan) setMuatan({ tahap: "siap", paket: baru, catatan: await bacaCatatan(id) });
        } else if (!tersimpan) {
          setMuatan({ tahap: "tanpa_manifes", perjalananId: id, sebab: hasil.sebab });
        }
      } catch {
        if (jalan) setMuatan({ tahap: "tidak_bisa", pesan: "Simpanan ponsel tidak bisa dibuka. Pastikan peramban tidak dalam mode samaran dan ruang penyimpanan masih ada." });
      }
    })();
    return () => {
      jalan = false;
    };
  }, []);

  return (
    <Kerangka tersambung={tersambung}>
      {muatan.tahap === "membuka" && <Memuat label="Menyiapkan pindai tanpa sinyal" />}
      {muatan.tahap === "tidak_bisa" && (
        <Catatan jenis="bahaya" judul="Pindai tanpa sinyal tidak bisa dipakai di sini" peran="alert">
          {muatan.pesan}
        </Catatan>
      )}
      {muatan.tahap === "daftar" && (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="text-judul font-medium text-tinta">Pindai tanpa sinyal</h1>
            <p className="text-tinta-kedua">Manifes yang tersimpan di ponsel ini</p>
          </div>
          <DaftarTersimpan paket={muatan.paket} />
        </>
      )}
      {muatan.tahap === "tanpa_manifes" && (
        <>
          <h1 className="text-judul font-medium text-tinta">Pindai tanpa sinyal</h1>
          <Catatan jenis={muatan.sebab === "tanpa_sinyal" || muatan.sebab === "perlu_masuk" ? "waspada" : "bahaya"} judul={PESAN_TANPA_MANIFES[muatan.sebab].judul} peran="alert">
            {PESAN_TANPA_MANIFES[muatan.sebab].isi}
          </Catatan>
          <div className="flex flex-wrap gap-2">
            {muatan.sebab === "perlu_masuk" ? (
              <a href={tautanMasuk(muatan.perjalananId)} className={kelasTombol("utama")}>
                Masuk
              </a>
            ) : (
              <Tombol varian="kedua" onClick={() => location.reload()} ikon={<RefreshCw size={16} strokeWidth={1.75} aria-hidden />}>
                Muat ulang
              </Tombol>
            )}
            <a href="/luring" className={kelasTombol("halus")}>
              Manifes tersimpan
            </a>
          </div>
        </>
      )}
      {muatan.tahap === "siap" && <LayarPerjalanan paket={muatan.paket} catatan={muatan.catatan} tersambung={tersambung} halaman={halaman} setMuatan={setMuatan} />}
    </Kerangka>
  );
}
