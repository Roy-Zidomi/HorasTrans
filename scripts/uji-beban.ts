/**
 * Uji beban lewat HTTP: gerbang Tahap 2.
 *
 * Ratusan pengguna virtual menekan "Lanjut ke pembayaran" pada saat yang sama terhadap aplikasi
 * hasil build produksi (next start), lewat server action yang sama dengan yang dipakai peramban.
 * Yang dinilai adalah kebenaran hasil akhirnya di basis data, bukan kecepatannya:
 *   - nol kursi ganda: tidak ada dua tiket aktif di kursi yang sama pada ruas yang tumpang tindih;
 *   - tiap jawaban "berhasil" punya satu pesanan yang memegang persis kursi yang diminta;
 *   - tiap penolakan menyebut kursi yang memang dipegang orang lain;
 *   - isi tiap potongan jalan tidak melebihi jumlah kursi bus;
 *   - tidak ada pesanan yang tersimpan tanpa jawaban berhasil ke pemesannya.
 *
 * Tahapnya:
 *   0. uji diri: pemeriksa kursi ganda dibuktikan bisa menemukan kursi ganda buatan;
 *   1. rebutan acak: tiap pengguna memilih satu ruas dan 1 sampai 4 kursi secara acak;
 *   2. satu kursi: semua pengguna meminta dua kursi yang sama pada ruas yang sama;
 *   3. separuh pemenang tahap 1 membayar bersamaan, dan tiap notifikasi webhook datang tiga kali;
 *   4. kunci pesanan yang tidak dibayar dibuat habis, lalu pengguna baru berebut lagi.
 *
 * Dengan --server 2 (atau lebih), pengguna dibagi rata ke beberapa proses aplikasi yang memakai
 * basis data yang sama, dan tiap pesanan dibayar lewat proses yang berbeda dari proses pembuatnya.
 * Itu membuktikan penjaga kursinya ada di PostgreSQL, bukan di memori satu proses.
 *
 * Pengaman: skrip ini hanya bekerja di mesin lokal. Basis datanya sendiri (nama berakhiran
 * _beban, dibuat ulang tiap kali jalan), server aplikasinya sendiri di 127.0.0.1, dan semua
 * adapter memakai versi tiruan, jadi tidak ada pembayaran nyata dan tidak ada pesan yang keluar.
 *
 * Cara pakai:
 *   npm run uji:beban
 *   npm run uji:beban -- --pengguna 500 --benih 20261223 --server 2 --port 3200 --tanpa-build --laporan hasil.json
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import postgres from "postgres";
import { formatTanggalJam, hariIniWib, tambahHari } from "@/lib/waktu";
import { ENV_SERVER } from "../tests/e2e/lingkungan";
import { buatUlangBasisData } from "../tests/penunjang/basis-data";

// ---------------------------------------------------------------------------
// Pilihan dan pengaman
// ---------------------------------------------------------------------------

const { values: arg } = parseArgs({
  options: {
    pengguna: { type: "string" },
    benih: { type: "string" },
    port: { type: "string" },
    server: { type: "string" },
    "tanpa-build": { type: "boolean" },
    laporan: { type: "string" },
  },
});

function bulat(nilai: string | undefined, nama: string, bawaan: number, min: number, maks: number): number {
  if (nilai === undefined) return bawaan;
  const n = Number(nilai);
  if (!Number.isInteger(n) || n < min || n > maks) throw new Error(`--${nama} harus bilangan bulat ${min} sampai ${maks}.`);
  return n;
}

const JUMLAH = bulat(arg.pengguna, "pengguna", 500, 2, 5000);
const BENIH = bulat(arg.benih, "benih", 20_261_223, 0, 4_294_967_295);
const PORT = bulat(arg.port, "port", 3200, 1024, 65_000);
const JUMLAH_SERVER = bulat(arg.server, "server", 1, 1, 8);
/** Tiap proses aplikasi mendengarkan di port berurutan mulai dari --port. */
const ALAMAT = Array.from({ length: JUMLAH_SERVER }, (_, i) => `http://127.0.0.1:${PORT + i}`);
const alamatUntuk = (nomor: number): string => ALAMAT[nomor % ALAMAT.length]!;
const URL_BEBAN = process.env.DATABASE_URL_BEBAN ?? "postgres://horastrans:horastrans_lokal@127.0.0.1:54329/horastrans_beban";
const BATAS_MS = 180_000;
/** Galat Next.js dan galat tak terduga dari kode aplikasi di log server; sama dengan tests/e2e/log-server.akhir.ts. */
const GALAT_SERVER = /Next\.js encountered|Error: Route "|⨯|unhandled|uncaught|galat tak terduga|gagal memproses notifikasi|gagal mengirim e-tiket|gagal membuat transaksi/i;
const NEXT = path.resolve("node_modules/next/dist/bin/next");
const MANIFES = path.resolve(".next/server/server-reference-manifest.json");

/** Hanya PostgreSQL di mesin ini, dan hanya basis data yang namanya berakhiran _beban. */
function namaBasisData(url: string): string {
  const tujuan = new URL(url);
  const nama = tujuan.pathname.replace(/^\//, "");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(tujuan.hostname)) {
    throw new Error(`Uji beban hanya boleh memakai PostgreSQL di mesin ini, bukan "${tujuan.hostname}".`);
  }
  if (!/^[a-z0-9_]+_beban$/.test(nama)) throw new Error(`Nama basis data uji beban harus berakhiran _beban, bukan "${nama}".`);
  return nama;
}

const NAMA_DB = namaBasisData(URL_BEBAN);

// Lingkungan yang sama dipakai untuk build, server aplikasi, dan modul aplikasi yang dimuat skrip ini.
// Nilai ENV_SERVER memaksa semua adapter ke versi tiruan, apa pun isi .env di mesin ini.
Object.assign(process.env, ENV_SERVER, { DATABASE_URL: URL_BEBAN, URL_APLIKASI: ALAMAT[0] });

// ---------------------------------------------------------------------------
// Pembantu kecil
// ---------------------------------------------------------------------------

const tulis = (teks = ""): void => console.log(teks);
const angka = (n: number): string => n.toLocaleString("id-ID");
const detik = (ms: number): string => `${(ms / 1000).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} dtk`;

/** Pembangkit acak berbenih (mulberry32), sama dengan tests/integrasi/beban.test.ts. */
function pembangkit(benih: number): () => number {
  let a = benih >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function persentil(urut: number[], p: number): number {
  if (urut.length === 0) return 0;
  return urut[Math.min(urut.length - 1, Math.ceil((p / 100) * urut.length) - 1)] ?? 0;
}

const samaIsi = (a: string[], b: string[]): boolean => a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");

type Periksa = { nama: string; lolos: boolean; rincian: string };
type Tahap = { judul: string; angka: [string, string][]; periksa: Periksa[] };

function cetak(tahap: Tahap): void {
  tulis();
  tulis(tahap.judul);
  const lebar = Math.max(0, ...tahap.angka.map(([nama]) => nama.length));
  for (const [nama, nilai] of tahap.angka) tulis(`  ${nama.padEnd(lebar)}  ${nilai}`);
  for (const p of tahap.periksa) tulis(`  [${p.lolos ? "lolos" : "GAGAL"}] ${p.nama}${p.rincian ? `: ${p.rincian}` : ""}`);
}

// ---------------------------------------------------------------------------
// Basis data, build, dan server aplikasi
// ---------------------------------------------------------------------------

async function siapkanData(): Promise<void> {
  try {
    await buatUlangBasisData(URL_BEBAN);
  } catch (e) {
    throw new Error(`Gagal menyiapkan basis data ${NAMA_DB}. Pastikan PostgreSQL jalan (npm run db:up). Rincian: ${e instanceof Error ? e.message : String(e)}`);
  }
  const { buatKoneksi } = await import("@/db/klien");
  const { isiDataContoh } = await import("@/db/seed");
  const { sql, db } = buatKoneksi(URL_BEBAN, { maks: 1 });
  try {
    await isiDataContoh(db);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

function bangun(): void {
  const hasil = spawnSync(process.execPath, [NEXT, "build"], { env: process.env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (hasil.status !== 0) {
    console.error(hasil.stdout);
    console.error(hasil.stderr);
    throw new Error("next build gagal; keluarannya ada di atas.");
  }
}

type Manifes = { node?: Record<string, { exportedName?: string }> };

/** ID server action dibuat saat build, jadi dibaca dari manifesnya, bukan ditulis tetap di sini. */
function idAksi(nama: string): string {
  const manifes = JSON.parse(readFileSync(MANIFES, "utf8")) as Manifes;
  const cocok = Object.entries(manifes.node ?? {}).filter(([, isi]) => isi.exportedName === nama);
  const id = cocok[0]?.[0];
  if (cocok.length !== 1 || !id) throw new Error(`Server action ${nama} tidak ditemukan tepat satu kali di hasil build.`);
  return id;
}

function portTerpakai(port: number): Promise<boolean> {
  return new Promise((selesai) => {
    const soket = createConnection({ host: "127.0.0.1", port });
    const tutup = (terpakai: boolean): void => {
      soket.destroy();
      selesai(terpakai);
    };
    soket.setTimeout(1500, () => tutup(false));
    soket.once("connect", () => tutup(true));
    soket.once("error", () => tutup(false));
  });
}

type Server = { alamat: string; anak: ChildProcess; catatan: string[] };

function nyalakan(alamat: string): Server {
  // URL_APLIKASI tiap proses menunjuk dirinya sendiri: ke sanalah gateway tiruan mengirim webhook.
  const anak = spawn(process.execPath, [NEXT, "start", "-p", new URL(alamat).port, "-H", "127.0.0.1"], { env: { ...process.env, URL_APLIKASI: alamat }, stdio: ["ignore", "pipe", "pipe"] });
  const catatan: string[] = [];
  const simpan = (potong: Buffer): void => {
    for (const baris of potong.toString("utf8").split(/\r?\n/)) {
      if (!baris.trim()) continue;
      catatan.push(baris);
      if (catatan.length > 2000) catatan.shift();
    }
  };
  anak.stdout?.on("data", simpan);
  anak.stderr?.on("data", simpan);
  return { alamat, anak, catatan };
}

function matikan(anak: ChildProcess): void {
  if (anak.exitCode !== null || anak.pid === undefined) return;
  // Di Windows, kill() tidak menjangkau proses turunan; taskkill /T menutup seluruh pohonnya.
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(anak.pid), "/T", "/F"], { stdio: "ignore" });
  else anak.kill("SIGTERM");
}

async function tungguHidup(server: Server): Promise<void> {
  const batas = Date.now() + 90_000;
  while (Date.now() < batas) {
    if (server.anak.exitCode !== null) throw new Error(`Server aplikasi berhenti sendiri:\n${server.catatan.slice(-20).join("\n")}`);
    try {
      const jawab = await fetch(`${server.alamat}/api/sehat`, { signal: AbortSignal.timeout(3000) });
      await jawab.arrayBuffer();
      if (jawab.ok) return;
    } catch {
      // Belum siap; coba lagi.
    }
    await new Promise((lanjut) => setTimeout(lanjut, 500));
  }
  throw new Error(`Server aplikasi tidak siap dalam 90 detik:\n${server.catatan.slice(-20).join("\n")}`);
}

// ---------------------------------------------------------------------------
// Memanggil server action seperti peramban
// ---------------------------------------------------------------------------

type HasilAksi = { ok: boolean; kode?: string; pesan?: string; kolom?: Record<string, string[]>; data?: unknown };
type Jawaban = { status: number; alih: string | null; hasil: HasilAksi | null; ms: number; galat: string | null; cuplikan: string };

const ID = { buat: "", mulaiBayar: "", simulasi: "" };

const sebagaiHasil = (nilai: unknown): HasilAksi | null =>
  typeof nilai === "object" && nilai !== null && "ok" in nilai && typeof nilai.ok === "boolean" ? (nilai as HasilAksi) : null;

/** Nilai kembalian server action ada di salah satu baris jawaban React Server Components. */
function bacaHasil(teks: string): HasilAksi | null {
  for (const baris of teks.split("\n")) {
    const batas = baris.indexOf(":");
    if (batas < 1 || baris[batas + 1] !== "{" || !baris.includes('"ok":')) continue;
    try {
      const isi: unknown = JSON.parse(baris.slice(batas + 1));
      const hasil = sebagaiHasil(isi) ?? (typeof isi === "object" && isi !== null && "a" in isi ? sebagaiHasil(isi.a) : null);
      if (hasil) return hasil;
    } catch {
      // Bukan baris JSON utuh; lanjut ke baris berikutnya.
    }
  }
  return null;
}

/**
 * Satu panggilan server action lewat HTTP: POST ke alamat halaman pemilik form dengan kepala
 * `next-action`, isi berupa daftar argumen. Cookie yang dipasang server disimpan di `kue`,
 * seperti di peramban.
 */
async function panggilAksi(alamat: string, id: string, jalur: string, argumen: unknown[], kue: Map<string, string>): Promise<Jawaban> {
  const mulai = performance.now();
  try {
    const kepala: Record<string, string> = { "next-action": id, accept: "text/x-component", "content-type": "text/plain;charset=UTF-8", origin: alamat };
    if (kue.size > 0) kepala.cookie = [...kue].map(([nama, nilai]) => `${nama}=${nilai}`).join("; ");
    const jawab = await fetch(`${alamat}${jalur}`, { method: "POST", headers: kepala, body: JSON.stringify(argumen), redirect: "manual", signal: AbortSignal.timeout(BATAS_MS) });
    const teks = await jawab.text();
    for (const baris of jawab.headers.getSetCookie()) {
      const pasangan = baris.split(";", 1)[0] ?? "";
      const batas = pasangan.indexOf("=");
      if (batas > 0) kue.set(pasangan.slice(0, batas), pasangan.slice(batas + 1));
    }
    return {
      status: jawab.status,
      alih: jawab.headers.get("x-action-redirect") ?? jawab.headers.get("location"),
      hasil: bacaHasil(teks),
      ms: performance.now() - mulai,
      galat: null,
      cuplikan: teks.slice(0, 200).replace(/\s+/g, " "),
    };
  } catch (e) {
    return { status: 0, alih: null, hasil: null, ms: performance.now() - mulai, galat: e instanceof Error ? `${e.name}: ${e.message}` : String(e), cuplikan: "" };
  }
}

const ringkas = (j: Jawaban): string =>
  `HTTP ${j.status}${j.galat ? ` ${j.galat}` : ""}${j.hasil ? ` ${j.hasil.kode ?? ""} ${j.hasil.pesan ?? ""}` : j.alih ? ` dialihkan ke ${j.alih}` : ` ${j.cuplikan}`}`.trim();

// ---------------------------------------------------------------------------
// Pengguna virtual
// ---------------------------------------------------------------------------

type Ruas = { naik: number; turun: number; harga: number; titikNaikId: number; titikTurunId: number };
type Permintaan = { nomor: number; perjalananId: number; ruas: Ruas; kursi: string[] };
type Hasil = { permintaan: Permintaan; jawaban: Jawaban; kue: Map<string, string>; kode: string | null; golongan: "dibuat" | "kursi_diambil" | "lain" };

/** Satu pengguna: peramban baru tanpa cookie, kontak sendiri, langsung menekan "Lanjut ke pembayaran". */
async function pesan(p: Permintaan): Promise<Hasil> {
  const kue = new Map<string, string>();
  const jalur = `/pesan/${p.perjalananId}/data?naik=${p.ruas.naik}&turun=${p.ruas.turun}&kursi=${encodeURIComponent(p.kursi.join(","))}&tn=${p.ruas.titikNaikId}&tt=${p.ruas.titikTurunId}`;
  const jawaban = await panggilAksi(
    alamatUntuk(p.nomor),
    ID.buat,
    jalur,
    [
      {
        perjalananId: p.perjalananId,
        urutanNaik: p.ruas.naik,
        urutanTurun: p.ruas.turun,
        titikNaikId: p.ruas.titikNaikId,
        titikTurunId: p.ruas.titikTurunId,
        penumpang: p.kursi.map((kursi) => ({ kursi, nama: "Penumpang Beban" })),
        // Kontak unik per pengguna. Nomornya berakhiran 7 supaya pengirim tiruan tidak sengaja digagalkan.
        kontak: { nama: "Pemesan Beban", email: `beban${p.nomor}@tes.lokal`, telepon: `+62811${String(p.nomor).padStart(6, "0")}7` },
        totalDilihat: p.ruas.harga * p.kursi.length,
        kunciIdempoten: randomUUID(),
      },
    ],
    kue,
  );
  const kode = /^\/pesanan\/([A-Z0-9]{6,10})(?:[;?/]|$)/.exec(jawaban.alih ?? "")?.[1] ?? null;
  const golongan = kode ? "dibuat" : jawaban.hasil?.ok === false && jawaban.hasil.kode === "KURSI_DIAMBIL" ? "kursi_diambil" : "lain";
  return { permintaan: p, jawaban, kue, kode, golongan };
}

/** Semua permintaan dilepas pada putaran event loop yang sama. */
async function serbu(daftar: Permintaan[]): Promise<{ hasil: Hasil[]; lamaMs: number }> {
  const mulai = performance.now();
  const hasil = await Promise.all(daftar.map(pesan));
  return { hasil, lamaMs: performance.now() - mulai };
}

function angkaGelombang(hasil: Hasil[], lamaMs: number): [string, string][] {
  const lama = hasil.map((h) => h.jawaban.ms).sort((a, b) => a - b);
  const menang = hasil.filter((h) => h.golongan === "dibuat");
  return [
    ["permintaan bersamaan", angka(hasil.length)],
    ["pesanan dibuat", angka(menang.length)],
    ["ditolak, kursi diambil orang lain", angka(hasil.filter((h) => h.golongan === "kursi_diambil").length)],
    ["galat lain", angka(hasil.filter((h) => h.golongan === "lain").length)],
    ["kursi yang terkunci", angka(menang.reduce((n, h) => n + h.permintaan.kursi.length, 0))],
    ["lama sampai semua terjawab", `${detik(lamaMs)} (median ${detik(persentil(lama, 50))}, persentil 95 ${detik(persentil(lama, 95))}, terlama ${detik(lama.at(-1) ?? 0)})`],
  ];
}

// ---------------------------------------------------------------------------
// Pemeriksaan di basis data
// ---------------------------------------------------------------------------

const sql = postgres(URL_BEBAN, { max: 4, onnotice: () => {}, connection: { TimeZone: "UTC", application_name: "horastrans-uji-beban" } });

type BarisTiket = { id: string; kode: string; nomor_kursi: string; urutan_naik: number; urutan_turun: number; status: string };
type BarisPesanan = { kode: string; status: string; total: number };

/** Koneksi biasa atau transaksi yang sedang berjalan. */
type Kueri = typeof sql | postgres.TransactionSql;

const muatTiket = (perjalananId: number, q: Kueri = sql): Promise<BarisTiket[]> => q<BarisTiket[]>`
  SELECT t.id, p.kode_booking AS kode, t.nomor_kursi, t.urutan_naik, t.urutan_turun, t.status
  FROM tiket t JOIN pesanan p ON p.id = t.pesanan_id
  WHERE t.perjalanan_id = ${perjalananId}`;

const muatPesanan = (perjalananId: number): Promise<BarisPesanan[]> => sql<BarisPesanan[]>`
  SELECT kode_booking AS kode, status, total FROM pesanan WHERE perjalanan_id = ${perjalananId}`;

/**
 * Pasangan tiket aktif di kursi yang sama dengan ruas bersinggungan. Sengaja dihitung dari
 * urutan kota naik dan turun, bukan dari kolom `ruas` yang dipakai exclusion constraint.
 */
async function hitungGandaSql(perjalananId: number, q: Kueri = sql): Promise<number> {
  const baris = await q<{ jumlah: number }[]>`
    SELECT count(*)::int AS jumlah
    FROM tiket a
    JOIN tiket b ON b.perjalanan_id = a.perjalanan_id AND b.nomor_kursi = a.nomor_kursi AND b.id > a.id
      AND a.urutan_naik < b.urutan_turun AND b.urutan_naik < a.urutan_turun
    WHERE a.perjalanan_id = ${perjalananId} AND a.status IN ('terkunci', 'terjual') AND b.status IN ('terkunci', 'terjual')`;
  return baris[0]?.jumlah ?? -1;
}

const AKTIF = new Set(["terkunci", "terjual"]);
const tumpang = (t: { urutan_naik: number; urutan_turun: number }, naik: number, turun: number): boolean => t.urutan_naik < turun && naik < t.urutan_turun;

/** Hitung ulang di skrip, terpisah dari constraint dan dari kueri di atas. */
function pasanganGanda(aktif: BarisTiket[]): string[] {
  const ganda: string[] = [];
  for (const [nomor, punya] of Map.groupBy(aktif, (t) => t.nomor_kursi)) {
    for (let i = 0; i < punya.length; i++) {
      for (let j = i + 1; j < punya.length; j++) {
        const a = punya[i]!;
        const b = punya[j]!;
        if (tumpang(a, b.urutan_naik, b.urutan_turun)) ganda.push(`${nomor} [${a.urutan_naik},${a.urutan_turun}) dan [${b.urutan_naik},${b.urutan_turun})`);
      }
    }
  }
  return ganda;
}

const CONSTRAINT_KURSI = "tiket_kursi_ruas_tidak_tumpang_tindih";

class Batal extends Error {}

/**
 * Tahap 0, uji diri. Hasil "nol kursi ganda" hanya berarti bila pemeriksanya memang bisa
 * menemukan kursi ganda. Di dalam satu transaksi yang selalu dibatalkan:
 *   1. tiket kedua di kursi dan ruas yang sama harus ditolak PostgreSQL (Aturan 1);
 *   2. constraint dilepas, tiket kedua dimasukkan, dan kedua pemeriksa harus menemukannya.
 * Dijalankan sebelum ada permintaan ke server, pada basis data uji beban saja.
 */
async function ujiPemeriksa(perjalanan: { id: number; ruas: Ruas[]; kursi: string[] }): Promise<Periksa[]> {
  const ruas = perjalanan.ruas[0]!;
  const kursi = perjalanan.kursi[0]!;
  let kodeTolak = "tidak ditolak";
  let gandaSql = -1;
  let gandaSkrip = -1;

  try {
    await sql.begin(async (tx) => {
      const pesananId: string[] = [];
      for (const kode of ["UJDRKK2", "UJDRKK3"]) {
        const [baris] = await tx<{ id: string }[]>`
          INSERT INTO pesanan (kode_booking, nama_pemesan, email, telepon, perjalanan_id, urutan_naik, urutan_turun, titik_naik_id, titik_turun_id, subtotal, total, batas_bayar_pada)
          VALUES (${kode}, 'Uji Diri', ${`${kode.toLowerCase()}@tes.lokal`}, '+628110000017', ${perjalanan.id}, ${ruas.naik}, ${ruas.turun}, ${ruas.titikNaikId}, ${ruas.titikTurunId}, ${ruas.harga}, ${ruas.harga}, now() + interval '15 minutes')
          RETURNING id`;
        pesananId.push(baris!.id);
      }
      const tambahTiket = (q: postgres.TransactionSql, pemilik: string): Promise<unknown> => q`
        INSERT INTO tiket (pesanan_id, perjalanan_id, nomor_kursi, urutan_naik, urutan_turun, nama_penumpang, harga, token_qr, status, kunci_kedaluwarsa_pada)
        VALUES (${pemilik}, ${perjalanan.id}, ${kursi}, ${ruas.naik}, ${ruas.turun}, 'Uji Diri', ${ruas.harga}, ${randomUUID()}, 'terkunci', now() + interval '15 minutes')`;

      await tambahTiket(tx, pesananId[0]!);
      try {
        await tx.savepoint((titik) => tambahTiket(titik, pesananId[1]!));
      } catch (e) {
        kodeTolak = typeof e === "object" && e !== null && "code" in e ? String(e.code) : "galat lain";
      }

      await tx.unsafe(`ALTER TABLE tiket DROP CONSTRAINT ${CONSTRAINT_KURSI}`);
      await tambahTiket(tx, pesananId[1]!);
      gandaSql = await hitungGandaSql(perjalanan.id, tx);
      gandaSkrip = pasanganGanda((await muatTiket(perjalanan.id, tx)).filter((t) => AKTIF.has(t.status))).length;
      throw new Batal();
    });
  } catch (e) {
    if (!(e instanceof Batal)) throw e;
  }

  const [sisa] = await sql<{ batasan: number; pesanan: number; tiket: number }[]>`
    SELECT (SELECT count(*)::int FROM pg_constraint WHERE conname = ${CONSTRAINT_KURSI}) AS batasan,
           (SELECT count(*)::int FROM pesanan) AS pesanan,
           (SELECT count(*)::int FROM tiket) AS tiket`;
  return [
    { nama: "PostgreSQL menolak tiket kedua di kursi dan ruas yang sama (exclusion constraint)", lolos: kodeTolak === "23P01", rincian: `kode galat ${kodeTolak}` },
    { nama: "tanpa constraint, pemeriksa menemukan kursi ganda buatan", lolos: gandaSql === 1 && gandaSkrip === 1, rincian: `kueri SQL ${gandaSql}, hitung ulang di skrip ${gandaSkrip}` },
    {
      nama: "transaksi uji dibatalkan: constraint utuh dan tidak ada baris tersisa",
      lolos: sisa?.batasan === 1 && sisa.pesanan === 0 && sisa.tiket === 0,
      rincian: `constraint ${sisa?.batasan ?? "?"}, pesanan ${sisa?.pesanan ?? "?"}, tiket ${sisa?.tiket ?? "?"}`,
    },
  ];
}

const contoh = (daftar: string[]): string => (daftar.length === 0 ? "" : `; contoh: ${daftar.slice(0, 3).join(" | ")}`);

async function periksaRebutan(p: { perjalananId: number; hasil: Hasil[]; kodeSebelum: Set<string>; jumlahKursi: number; jumlahKota: number }): Promise<{ periksa: Periksa[]; tiket: BarisTiket[] }> {
  const [tiket, pesananKini, gandaSql] = await Promise.all([muatTiket(p.perjalananId), muatPesanan(p.perjalananId), hitungGandaSql(p.perjalananId)]);
  const aktif = tiket.filter((t) => AKTIF.has(t.status));
  const menang = p.hasil.filter((h) => h.golongan === "dibuat");
  const ditolak = p.hasil.filter((h) => h.golongan === "kursi_diambil");
  const lain = p.hasil.filter((h) => h.golongan === "lain");
  const periksa: Periksa[] = [];

  const gandaSkrip = pasanganGanda(aktif);
  periksa.push({
    nama: "nol kursi ganda",
    lolos: gandaSql === 0 && gandaSkrip.length === 0,
    rincian: `kueri SQL ${gandaSql}, hitung ulang di skrip ${gandaSkrip.length}${contoh(gandaSkrip)}`,
  });

  const isi = Array.from({ length: p.jumlahKota - 1 }, (_, i) => aktif.filter((t) => tumpang(t, i, i + 1)).length);
  periksa.push({ nama: `isi tiap potongan jalan tidak melebihi ${p.jumlahKursi} kursi`, lolos: isi.every((n) => n <= p.jumlahKursi), rincian: isi.join(", ") });

  const tiketPerKode = Map.groupBy(tiket, (t) => t.kode);
  const pesananPerKode = new Map(pesananKini.map((baris) => [baris.kode, baris]));
  const salah: string[] = [];
  for (const h of menang) {
    const r = h.permintaan;
    const milik = tiketPerKode.get(h.kode ?? "") ?? [];
    const baris = pesananPerKode.get(h.kode ?? "");
    const benar =
      baris?.status === "menunggu_bayar" &&
      baris.total === r.ruas.harga * r.kursi.length &&
      samaIsi(milik.map((t) => t.nomor_kursi), r.kursi) &&
      milik.every((t) => t.status === "terkunci" && t.urutan_naik === r.ruas.naik && t.urutan_turun === r.ruas.turun);
    if (!benar) salah.push(`pengguna ${r.nomor} (${h.kode})`);
  }
  periksa.push({
    nama: "tiap pesanan memegang persis kursi yang diminta, dengan harga dari server",
    lolos: salah.length === 0,
    rincian: `${angka(menang.length - salah.length)} dari ${angka(menang.length)}${contoh(salah)}`,
  });

  const baru = pesananKini.filter((baris) => !p.kodeSebelum.has(baris.kode)).map((baris) => baris.kode);
  periksa.push({
    nama: "tidak ada pesanan tersimpan tanpa jawaban berhasil",
    lolos: samaIsi(baru, menang.map((h) => h.kode ?? "")),
    rincian: `${angka(baru.length)} pesanan baru di basis data, ${angka(menang.length)} jawaban berhasil`,
  });

  const keliru: string[] = [];
  for (const h of ditolak) {
    const r = h.permintaan;
    const disebut = h.jawaban.hasil?.kolom?.kursi ?? [];
    const benar = disebut.length > 0 && disebut.every((nomor) => r.kursi.includes(nomor) && aktif.some((t) => t.nomor_kursi === nomor && tumpang(t, r.ruas.naik, r.ruas.turun)));
    if (!benar) keliru.push(`pengguna ${r.nomor} ruas [${r.ruas.naik},${r.ruas.turun}) kursi ${r.kursi.join(",")} disebut ${disebut.join(",") || "-"}`);
  }
  periksa.push({
    nama: "tiap penolakan menyebut kursi yang memang dipegang orang lain",
    lolos: keliru.length === 0,
    rincian: `${angka(ditolak.length - keliru.length)} dari ${angka(ditolak.length)}${contoh(keliru)}`,
  });

  periksa.push({
    nama: "tidak ada galat selain kursi diambil orang lain",
    lolos: lain.length === 0,
    rincian: `${angka(lain.length)}${contoh(lain.map((h) => `pengguna ${h.permintaan.nomor}: ${ringkas(h.jawaban)}`))}`,
  });

  return { periksa, tiket };
}

// ---------------------------------------------------------------------------
// Jalannya uji
// ---------------------------------------------------------------------------

type Perjalanan = { id: number; berangkatPada: Date; kota: string[]; kursi: string[]; ruas: Ruas[] };

async function muatPerjalanan(id: number, berangkatPada: Date): Promise<Perjalanan> {
  const { rincianRuas } = await import("@/server/layanan/pencarian");
  const utuh = await rincianRuas({ perjalananId: id, urutanNaik: 0, urutanTurun: 1 });
  if (!utuh) throw new Error(`Perjalanan ${id} tidak terbaca.`);
  const kota = utuh.perhentian.map((k) => k.nama);
  const ruas: Ruas[] = [];
  for (let naik = 0; naik < kota.length - 1; naik++) {
    for (let turun = naik + 1; turun < kota.length; turun++) {
      const r = await rincianRuas({ perjalananId: id, urutanNaik: naik, urutanTurun: turun });
      const titikNaik = r?.titikNaik[0];
      const titikTurun = r?.titikTurun[0];
      // Sama dengan yang dilihat penumpang di halaman pilih kursi: ruas harus sedang dijual dan bertarif.
      if (!r || !r.bisaDipesan || r.harga === null || !titikNaik || !titikTurun) {
        throw new Error(`Ruas ${kota[naik]} ke ${kota[turun]} pada perjalanan ${id} sedang tidak bisa dipesan, jadi tidak bisa dipakai untuk uji beban.`);
      }
      ruas.push({ naik, turun, harga: r.harga, titikNaikId: titikNaik.id, titikTurunId: titikTurun.id });
    }
  }
  return { id, berangkatPada, kota, kursi: utuh.denah.kursi.map((k) => k.nomor), ruas };
}

/** Tiap pengguna: satu ruas acak dan 1 sampai 4 kursi acak. */
function permintaanAcak(acak: () => number, perjalanan: Perjalanan, gelombang: number): Permintaan[] {
  return Array.from({ length: JUMLAH }, (_, i) => {
    const ruas = perjalanan.ruas[Math.floor(acak() * perjalanan.ruas.length)]!;
    const jumlah = 1 + Math.floor(acak() * 4);
    const kursi = new Set<string>();
    while (kursi.size < jumlah) kursi.add(perjalanan.kursi[Math.floor(acak() * perjalanan.kursi.length)]!);
    return { nomor: gelombang * 10_000 + i, perjalananId: perjalanan.id, ruas, kursi: [...kursi] };
  });
}

const namaPerjalanan = (p: Perjalanan): string => `perjalanan ${p.id}, ${p.kota[0]} ke ${p.kota.at(-1)}, berangkat ${formatTanggalJam(p.berangkatPada)}, ${p.kursi.length} kursi`;

type Bayar = { kode: string; kursi: number; referensi: string | null; gagal: string | null; notifikasi: number[] };

const METODE = ["qris", "va", "ewallet"] as const;

/**
 * Pemesan memilih metode, lalu gateway tiruan menerima dana dan mengirim notifikasinya tiga kali.
 * Bila ada lebih dari satu proses aplikasi, tiap langkah sengaja dilayani proses yang berbeda dari
 * proses yang membuat pesanannya.
 */
async function bayar(h: Hasil, urutan: number): Promise<Bayar> {
  const kode = h.kode ?? "";
  const dasar = { kode, kursi: h.permintaan.kursi.length };
  const mulai = await panggilAksi(alamatUntuk(h.permintaan.nomor + 1), ID.mulaiBayar, `/pesanan/${kode}`, [kode, { metode: METODE[urutan % METODE.length] }], h.kue);
  const data = mulai.hasil?.ok ? mulai.hasil.data : null;
  const referensi = typeof data === "object" && data !== null && "referensi" in data && typeof data.referensi === "string" ? data.referensi : null;
  if (!referensi) return { ...dasar, referensi: null, gagal: `memulai pembayaran: ${ringkas(mulai)}`, notifikasi: [] };

  const notifikasi: number[] = [];
  for (const tindakan of ["bayar", "notifikasi_ganda"] as const) {
    const jawab = await panggilAksi(alamatUntuk(h.permintaan.nomor + (tindakan === "bayar" ? 2 : 3)), ID.simulasi, `/tiruan/bayar/${referensi}`, [referensi, { tindakan }], new Map());
    const isi = jawab.hasil?.ok ? jawab.hasil.data : null;
    if (typeof isi !== "object" || isi === null || !("notifikasi" in isi) || !Array.isArray(isi.notifikasi)) {
      return { ...dasar, referensi, gagal: `simulator (${tindakan}): ${ringkas(jawab)}`, notifikasi };
    }
    notifikasi.push(...isi.notifikasi.map(Number));
  }
  return { ...dasar, referensi, gagal: null, notifikasi };
}

type BarisBayar = { kode: string; status: string; tiket: number; terjual: number; pembayaran_lunas: number; terbit: number; kiriman: number };

async function utama(): Promise<boolean> {
  const versiNext = (JSON.parse(readFileSync(path.resolve("node_modules/next/package.json"), "utf8")) as { version: string }).version;
  tulis(`Uji beban HTTP Horas Trans: ${angka(JUMLAH)} pengguna virtual per gelombang, benih acak ${BENIH}`);
  tulis(`Dijalankan ${formatTanggalJam(new Date())}`);
  const mesin = { prosesor: os.cpus()[0]?.model.trim() ?? "tidak dikenal", intiLogis: os.cpus().length, ramGb: Math.round(os.totalmem() / 2 ** 30), sistem: `${os.type()} ${os.release()}` };
  tulis(`Mesin: ${mesin.prosesor} (${mesin.intiLogis} inti logis), RAM ${mesin.ramGb} GB, ${mesin.sistem}`);

  tulis();
  tulis(`Menyiapkan basis data ${NAMA_DB}: dibuat ulang, migrasi, data contoh`);
  await siapkanData();
  const [{ versi } = { versi: "?" }] = await sql<{ versi: string }[]>`SELECT current_setting('server_version') AS versi`;

  if (!arg["tanpa-build"]) {
    tulis("Membangun aplikasi (next build)");
    bangun();
  } else if (!existsSync(MANIFES)) {
    throw new Error("Belum ada hasil build. Jalankan tanpa --tanpa-build.");
  }
  ID.buat = idAksi("aksiBuatPesanan");
  ID.mulaiBayar = idAksi("aksiMulaiBayar");
  ID.simulasi = idAksi("aksiSimulasi");

  for (const alamat of ALAMAT) {
    if (await portTerpakai(Number(new URL(alamat).port))) throw new Error(`Port ${new URL(alamat).port} sudah dipakai program lain. Pilih port lain dengan --port.`);
  }
  const server = ALAMAT.map(nyalakan);
  const tahapan: Tahap[] = [];
  const catat = (tahap: Tahap): void => {
    tahapan.push(tahap);
    cetak(tahap);
  };

  try {
    await Promise.all(server.map(tungguHidup));
    tulis(`Server: ${JUMLAH_SERVER} proses next start ${versiNext} (build produksi) di ${ALAMAT.join(" dan ")}, Node ${process.version}, PostgreSQL ${versi}, adapter tiruan`);

    // Besok menurut WIB: semua ruas sedang dijual, termasuk Kualanamu-Medan yang masa jualnya hanya 1 hari.
    const besok = tambahHari(hariIniWib(), 1);
    const jadwal = await sql<{ id: number; berangkat_pada: Date }[]>`
      SELECT p.id, p.berangkat_pada
      FROM perjalanan p
      JOIN perjalanan_kota pk ON pk.perjalanan_id = p.id AND pk.urutan = 0
      JOIN kota k ON k.id = pk.kota_id
      WHERE k.nama = 'Kualanamu' AND p.tanggal = ${besok}::date AND p.status = 'terjadwal'
      ORDER BY p.berangkat_pada`;
    const [barisA, barisB] = [jadwal.at(-2), jadwal.at(-1)];
    if (!barisA || !barisB) throw new Error(`Butuh dua perjalanan dari Kualanamu pada ${besok}, hanya ada ${jadwal.length}.`);
    const perjalananA = await muatPerjalanan(barisA.id, barisA.berangkat_pada);
    const perjalananB = await muatPerjalanan(barisB.id, barisB.berangkat_pada);
    const acak = pembangkit(BENIH);

    // ----- Tahap 0 -----
    catat({ judul: "Tahap 0. Uji diri pemeriksa kursi ganda", angka: [], periksa: await ujiPemeriksa(perjalananA) });

    // ----- Tahap 1 -----
    const gelombang1 = await serbu(permintaanAcak(acak, perjalananA, 1));
    const periksa1 = await periksaRebutan({ perjalananId: perjalananA.id, hasil: gelombang1.hasil, kodeSebelum: new Set(), jumlahKursi: perjalananA.kursi.length, jumlahKota: perjalananA.kota.length });
    const menang1 = gelombang1.hasil.filter((h) => h.golongan === "dibuat");
    catat({
      judul: `Tahap 1. Rebutan acak pada ${namaPerjalanan(perjalananA)}`,
      angka: angkaGelombang(gelombang1.hasil, gelombang1.lamaMs),
      periksa: [{ nama: "ada pesanan yang berhasil", lolos: menang1.length > 0, rincian: angka(menang1.length) }, ...periksa1.periksa],
    });

    // ----- Tahap 2 -----
    const utuhB = perjalananB.ruas.find((r) => r.naik === 0 && r.turun === perjalananB.kota.length - 1)!;
    const rebutan = perjalananB.kursi.slice(0, 2);
    const gelombang2 = await serbu(Array.from({ length: JUMLAH }, (_, i) => ({ nomor: 20_000 + i, perjalananId: perjalananB.id, ruas: utuhB, kursi: rebutan })));
    const periksa2 = await periksaRebutan({ perjalananId: perjalananB.id, hasil: gelombang2.hasil, kodeSebelum: new Set(), jumlahKursi: perjalananB.kursi.length, jumlahKota: perjalananB.kota.length });
    const menang2 = gelombang2.hasil.filter((h) => h.golongan === "dibuat");
    catat({
      judul: `Tahap 2. Semua pengguna meminta kursi ${rebutan.join(" dan ")} untuk ${perjalananB.kota[0]} ke ${perjalananB.kota.at(-1)} pada ${namaPerjalanan(perjalananB)}`,
      angka: angkaGelombang(gelombang2.hasil, gelombang2.lamaMs),
      periksa: [{ nama: "tepat satu pengguna yang mendapat kursinya", lolos: menang2.length === 1, rincian: angka(menang2.length) }, ...periksa2.periksa],
    });

    // ----- Tahap 3 -----
    const dibayar = menang1.filter((_, i) => i % 2 === 0);
    const dibiarkan = menang1.filter((_, i) => i % 2 === 1);
    const mulaiBayar = performance.now();
    const pembayaran = await Promise.all(dibayar.map(bayar));
    const lamaBayar = performance.now() - mulaiBayar;
    const barisBayar = await sql<BarisBayar[]>`
      SELECT p.kode_booking AS kode, p.status,
        (SELECT count(*)::int FROM tiket t WHERE t.pesanan_id = p.id) AS tiket,
        (SELECT count(*)::int FROM tiket t WHERE t.pesanan_id = p.id AND t.status = 'terjual') AS terjual,
        (SELECT count(*)::int FROM pembayaran b WHERE b.pesanan_id = p.id AND b.status = 'lunas') AS pembayaran_lunas,
        (SELECT count(*)::int FROM peristiwa_pesanan e WHERE e.pesanan_id = p.id AND e.jenis = 'terbit') AS terbit,
        (SELECT count(*)::int FROM pengiriman k WHERE k.pesanan_id = p.id AND k.pemicu = 'otomatis') AS kiriman
      FROM pesanan p WHERE p.perjalanan_id = ${perjalananA.id}`;
    const perKodeBayar = new Map(barisBayar.map((b) => [b.kode, b]));
    const gagalBayar = pembayaran.filter((b) => b.gagal !== null);
    const semuaNotifikasi = pembayaran.flatMap((b) => b.notifikasi);
    const tidakTerbit = pembayaran.filter((b) => {
      const baris = perKodeBayar.get(b.kode);
      return !(baris?.status === "terbit" && baris.tiket === b.kursi && baris.terjual === b.kursi);
    });
    const tidakTunggal = pembayaran.filter((b) => {
      const baris = perKodeBayar.get(b.kode);
      return !(baris?.pembayaran_lunas === 1 && baris.terbit === 1 && baris.kiriman === 2);
    });
    const terusik = dibiarkan.filter((h) => perKodeBayar.get(h.kode ?? "")?.status !== "menunggu_bayar");
    catat({
      judul: "Tahap 3. Separuh pemenang tahap 1 membayar bersamaan; notifikasi webhook tiap pembayaran datang tiga kali",
      angka: [
        ["pesanan yang dibayar", angka(dibayar.length)],
        ["pesanan yang dibiarkan", angka(dibiarkan.length)],
        ["notifikasi webhook terkirim", angka(semuaNotifikasi.length)],
        ["lama sampai semua selesai", detik(lamaBayar)],
      ],
      periksa: [
        { nama: "semua langkah pembayaran terjawab", lolos: gagalBayar.length === 0, rincian: `${angka(pembayaran.length - gagalBayar.length)} dari ${angka(pembayaran.length)}${contoh(gagalBayar.map((b) => `${b.kode}: ${b.gagal}`))}` },
        {
          nama: "webhook menjawab 200 untuk tiap notifikasi, termasuk yang berulang",
          lolos: semuaNotifikasi.length === dibayar.length * 3 && semuaNotifikasi.every((kodeHttp) => kodeHttp === 200),
          rincian: `${angka(semuaNotifikasi.filter((kodeHttp) => kodeHttp === 200).length)} dari ${angka(dibayar.length * 3)}`,
        },
        { nama: "tiap pesanan yang dibayar terbit dengan semua kursinya terjual", lolos: tidakTerbit.length === 0, rincian: `${angka(pembayaran.length - tidakTerbit.length)} dari ${angka(pembayaran.length)}${contoh(tidakTerbit.map((b) => b.kode))}` },
        {
          nama: "tiga notifikasi tetap satu pembayaran lunas, satu penerbitan, satu pasang kiriman e-tiket",
          lolos: tidakTunggal.length === 0,
          rincian: `${angka(pembayaran.length - tidakTunggal.length)} dari ${angka(pembayaran.length)}${contoh(tidakTunggal.map((b) => b.kode))}`,
        },
        { nama: "pesanan yang tidak dibayar tetap menunggu pembayaran", lolos: terusik.length === 0, rincian: `${angka(dibiarkan.length - terusik.length)} dari ${angka(dibiarkan.length)}` },
        { nama: "nol kursi ganda", lolos: (await hitungGandaSql(perjalananA.id)) === 0, rincian: "kueri SQL 0" },
      ],
    });

    // ----- Tahap 4 -----
    // Satu-satunya campur tangan langsung ke basis data: jam batas dimundurkan, seolah 16 menit berlalu.
    await sql`UPDATE pesanan SET batas_bayar_pada = batas_bayar_pada - interval '16 minutes' WHERE perjalanan_id = ${perjalananA.id} AND status = 'menunggu_bayar'`;
    await sql`UPDATE tiket SET kunci_kedaluwarsa_pada = kunci_kedaluwarsa_pada - interval '16 minutes' WHERE perjalanan_id = ${perjalananA.id} AND status = 'terkunci'`;
    const tiketSebelum = await muatTiket(perjalananA.id);
    const terjualSebelum = tiketSebelum.filter((t) => t.status === "terjual").map((t) => t.id);
    const kodeSebelum = new Set((await muatPesanan(perjalananA.id)).map((baris) => baris.kode));

    const gelombang4 = await serbu(permintaanAcak(acak, perjalananA, 4));
    const periksa4 = await periksaRebutan({ perjalananId: perjalananA.id, hasil: gelombang4.hasil, kodeSebelum, jumlahKursi: perjalananA.kursi.length, jumlahKota: perjalananA.kota.length });
    const menang4 = gelombang4.hasil.filter((h) => h.golongan === "dibuat");
    const terjualSesudah = periksa4.tiket.filter((t) => t.status === "terjual").map((t) => t.id);
    const pesananAkhir = new Map((await muatPesanan(perjalananA.id)).map((baris) => [baris.kode, baris.status]));
    const belumLepas = dibiarkan.filter((h) => pesananAkhir.get(h.kode ?? "") !== "kedaluwarsa" || periksa4.tiket.some((t) => t.kode === h.kode && t.status !== "kedaluwarsa"));
    catat({
      judul: `Tahap 4. Kunci yang tidak dibayar habis, lalu ${angka(JUMLAH)} pengguna baru berebut lagi pada perjalanan ${perjalananA.id}`,
      angka: angkaGelombang(gelombang4.hasil, gelombang4.lamaMs),
      periksa: [
        { nama: "kursi yang kuncinya habis bisa dipesan lagi", lolos: menang4.length > 0, rincian: `${angka(menang4.length)} pesanan baru` },
        { nama: "pesanan yang tidak dibayar menjadi kedaluwarsa dan kursinya lepas", lolos: belumLepas.length === 0, rincian: `${angka(dibiarkan.length - belumLepas.length)} dari ${angka(dibiarkan.length)}` },
        { nama: "kursi yang sudah terjual tetap milik pembelinya", lolos: samaIsi(terjualSebelum, terjualSesudah), rincian: `${angka(terjualSesudah.length)} tiket terjual, sama seperti sebelum gelombang ini` },
        ...periksa4.periksa,
      ],
    });

    // ----- Penutup -----
    const galatServer = server.flatMap((s) => s.catatan).filter((baris) => GALAT_SERVER.test(baris));
    const penutup: Tahap = {
      judul: "Penutup",
      angka: [["permintaan pesanan lewat HTTP", angka(gelombang1.hasil.length + gelombang2.hasil.length + gelombang4.hasil.length)]],
      periksa: [{ nama: "log server tanpa galat tak terduga", lolos: galatServer.length === 0, rincian: `${angka(galatServer.length)} baris${contoh(galatServer)}` }],
    };
    catat(penutup);

    const semua = tahapan.flatMap((t) => t.periksa);
    const lolos = semua.every((p) => p.lolos);
    tulis();
    tulis(lolos ? `HASIL: LOLOS. ${angka(semua.length)} pemeriksaan lolos, nol kursi ganda.` : `HASIL: GAGAL. ${angka(semua.filter((p) => !p.lolos).length)} dari ${angka(semua.length)} pemeriksaan gagal.`);

    if (arg.laporan) {
      const berkas = path.resolve(arg.laporan);
      writeFileSync(berkas, `${JSON.stringify({ dijalankanPada: new Date().toISOString(), pengguna: JUMLAH, benih: BENIH, prosesServer: JUMLAH_SERVER, mesin, next: versiNext, node: process.version, postgresql: versi, lolos, tahapan }, null, 2)}\n`);
      // Jalur relatif terhadap folder proyek, supaya keluaran yang disimpan tidak memuat nama folder pengguna.
      tulis(`Laporan JSON: ${path.relative(process.cwd(), berkas).replaceAll(path.sep, "/") || berkas}`);
    }
    return lolos;
  } finally {
    for (const s of server) matikan(s.anak);
  }
}

let lolos = false;
try {
  lolos = await utama();
} catch (e) {
  console.error(`\nUji beban berhenti: ${e instanceof Error ? e.message : String(e)}`);
} finally {
  await sql.end({ timeout: 5 });
  const { tutupKoneksi } = await import("@/db/klien");
  await tutupKoneksi();
}
process.exit(lolos ? 0 : 1);
