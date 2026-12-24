/**
 * Log terstruktur: satu baris JSON per kejadian, supaya bisa dicari dan dihitung oleh
 * pengumpul log apa pun tanpa mengurai kalimat.
 *
 * Tanpa data pribadi (PRD "Privasi"): log tidak boleh memuat nama, email, nomor telepon,
 * token QR, kata sandi, atau kunci. Tiga lapis penjaga:
 * 1. kolom yang namanya menunjukkan data pribadi atau rahasia diganti "[disaring]";
 * 2. teks apa pun (pesan galat, nilai kolom lain) disapu dari alamat email dan nomor telepon,
 *    dan pesan galat basis data dibuang nilai barisnya;
 * 3. di produksi, `console` dialihkan ke sini (`pasangPenjagaKonsol`), supaya galat yang dicetak
 *    kerangka kerja atau pustaka tidak lewat di samping penyaring.
 * Nama orang di dalam kalimat bebas tidak bisa dikenali mesin, jadi lapis 2 hanya menjamin
 * kontak. Nama dijaga di sumbernya: lapis 1, dan nilai parameter kueri yang tidak pernah dicatat.
 * Pemanggil tetap bertanggung jawab memilih data yang dicatat: kode booking, id, nama tugas,
 * dan nama penyedia boleh; isi pesan ke penumpang dan badan permintaan tidak.
 *
 * Bentuk baris: {"waktu","tingkat","peristiwa","pesan",...data}. `peristiwa` adalah nama tetap
 * bertitik (misalnya "webhook.ditolak") yang dipakai untuk mencari; `pesan` untuk dibaca orang.
 */

export type TingkatLog = "info" | "waspada" | "galat";
export type DataLog = Record<string, unknown>;

const DISARING = "[disaring]";
const MAKS_TEKS = 2000;
const MAKS_DALAM = 4;

/** Nama kolom yang nilainya tidak pernah dicatat. */
const KOLOM_TERLARANG =
  /^(nama|nama_?(pemesan|penumpang|lengkap|pembeli|penerima|kru|staf|petugas|depan|belakang)|pemesan|penumpang|pembeli|penerima|kontak.*|email|surel|telepon|ponsel|hp|wa|whatsapp|no(mor)?_?(hp|telepon|ponsel|wa|ktp)|tujuan|kepada|alamat|alamat_?ip|ip|x-forwarded-for|nik|ktp|tanggal_?lahir|token.*|.*sandi.*|.*password.*|.*rahasia.*|.*secret.*|.*server_?key.*|.*kunci_?(enkripsi|tanda).*|otorisasi|authorization|cookie|set-cookie|.*signature.*|tanda_?tangan|badan|body|params|parameter|kueri|query|detail)$/i;

const POLA_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
/** E.164 (+62812...), nomor ponsel Indonesia yang ditulis lokal (0812...), dan yang ditulis tanpa tanda plus (62812...). */
const POLA_TELEPON = /\+[1-9]\d{7,14}\b|\b(?:62|0)?8[1-9]\d{7,10}\b/g;
/**
 * Pesan galat PostgreSQL yang mengutip nilai dari baris atau masukan, misalnya
 * `invalid input syntax for type integer: "Butet Sinaga"` atau `value "…" is out of range`.
 * Nama batasan, tabel, dan kolom (`constraint "…"`, `relation "…"`) tidak berada di posisi ini.
 */
const POLA_NILAI_PG = /(: |\bvalue )"(?:[^"\\]|\\.)*"/g;

/** Membuang alamat email dan nomor telepon dari teks bebas, dan memotong teks yang terlalu panjang. */
export function saringTeks(teks: string): string {
  // Galat kueri Drizzle menyertakan nilai parameter (bisa nama atau kontak penumpang) setelah teks SQL-nya.
  const tanpaParameter = teks.replace(/\nparams: [\s\S]*$/, `\nparams: ${DISARING}`);
  const bersih = tanpaParameter.replace(POLA_EMAIL, "[email]").replace(POLA_TELEPON, "[telepon]");
  return bersih.length > MAKS_TEKS ? `${bersih.slice(0, MAKS_TEKS)}… (dipotong)` : bersih;
}

type GalatLog = { nama: string; pesan: string; kode?: string; batasan?: string; tabel?: string; digest?: string; tumpukan?: string[]; sebab?: GalatLog };

/**
 * Ringkasan galat yang aman dicatat. Dari galat PostgreSQL hanya kode, nama batasan, dan nama
 * tabel yang diambil; `detail` sengaja ditinggalkan karena memuat nilai baris yang melanggar.
 */
export function ringkasGalat(e: unknown, dalam = 0): GalatLog {
  if (!(e instanceof Error)) return { nama: typeof e, pesan: saringTeks(typeof e === "string" ? e : JSON.stringify(e) ?? String(e)) };
  const lain = e as Error & { code?: unknown; severity?: unknown; constraint_name?: unknown; table_name?: unknown; digest?: unknown; cause?: unknown };
  // Galat dari PostgreSQL (lewat postgres.js): nilai yang dikutip di pesannya dibuang.
  const dariPg = e.name === "PostgresError" || typeof lain.severity === "string";
  const ringkas: GalatLog = { nama: e.name, pesan: saringTeks(dariPg ? e.message.replace(POLA_NILAI_PG, `$1${DISARING}`) : e.message) };
  if (typeof lain.code === "string") ringkas.kode = lain.code;
  if (typeof lain.constraint_name === "string") ringkas.batasan = lain.constraint_name;
  if (typeof lain.table_name === "string") ringkas.tabel = lain.table_name;
  if (typeof lain.digest === "string") ringkas.digest = lain.digest;
  // Baris pertama tumpukan mengulang pesan galat; hanya baris lokasinya yang dicatat.
  const lokasi = (e.stack ?? "").split("\n").filter((b) => /^\s+at /.test(b)).slice(0, 8).map((b) => b.trim());
  if (lokasi.length > 0) ringkas.tumpukan = lokasi;
  if (lain.cause !== undefined && dalam < 2) ringkas.sebab = ringkasGalat(lain.cause, dalam + 1);
  return ringkas;
}

function saringNilai(nilai: unknown, dalam: number): unknown {
  if (nilai == null || typeof nilai === "number" || typeof nilai === "boolean") return nilai;
  if (typeof nilai === "string") return saringTeks(nilai);
  if (typeof nilai === "bigint") return nilai.toString();
  if (nilai instanceof Date) return nilai.toISOString();
  if (nilai instanceof Error) return ringkasGalat(nilai);
  if (dalam >= MAKS_DALAM) return "[terlalu dalam]";
  if (Array.isArray(nilai)) return nilai.slice(0, 50).map((n) => saringNilai(n, dalam + 1));
  if (typeof nilai === "object") return saringData(nilai as DataLog, dalam + 1);
  return String(nilai);
}

/** Menyaring satu objek data: kolom terlarang diganti penanda, sisanya disapu dari email dan telepon. */
export function saringData(data: DataLog, dalam = 0): DataLog {
  const hasil: DataLog = {};
  for (const [kunci, nilai] of Object.entries(data)) {
    if (nilai === undefined) continue;
    hasil[kunci] = KOLOM_TERLARANG.test(kunci) ? DISARING : saringNilai(nilai, dalam);
  }
  return hasil;
}

type Penulis = (tingkat: TingkatLog, baris: string) => void;

type CaraKonsol = "log" | "info" | "debug" | "warn" | "error";
type KonsolAsli = Record<CaraKonsol, (...argumen: unknown[]) => void>;
const TINGKAT_KONSOL: Record<CaraKonsol, TingkatLog> = { log: "info", info: "info", debug: "info", warn: "waspada", error: "galat" };
/**
 * `console` asli disimpan di `globalThis`, bukan di variabel modul: Next.js bisa memuat modul ini
 * lebih dari sekali (satu salinan per bundel), dan semua salinan harus menulis lewat pintu yang sama.
 */
const KUNCI_KONSOL = Symbol.for("horastrans.konsol-asli");
const konsolAsli = (): KonsolAsli | undefined => (globalThis as { [KUNCI_KONSOL]?: KonsolAsli })[KUNCI_KONSOL];

const penulisBawaan: Penulis = (tingkat, baris) => {
  const tujuan = konsolAsli() ?? console;
  // Waspada dan galat ke stderr, supaya bisa dipisahkan tanpa mengurai isinya.
  if (tingkat === "info") tujuan.log(baris);
  else tujuan.error(baris);
};

let penulis: Penulis = penulisBawaan;

/** Hanya untuk tes: mengalihkan keluaran log. Mengembalikan fungsi pemulih. */
export function pasangPenulisLog(baru: Penulis): () => void {
  const lama = penulis;
  penulis = baru;
  return () => {
    penulis = lama;
  };
}

/** Nama proses penulis log: "web" atau "worker". Diisi sekali oleh worker saat mulai. */
let sumber = "web";
export function aturSumberLog(nama: string): void {
  sumber = nama;
}

/**
 * Mencatat satu kejadian. `galat` (bila ada) diringkas lewat `ringkasGalat`.
 * Tidak pernah melempar: gangguan saat mencatat tidak boleh menggagalkan pekerjaan utamanya.
 */
export function catat(tingkat: TingkatLog, peristiwa: string, pesan: string, data: DataLog = {}, galat?: unknown): void {
  try {
    const baris = {
      waktu: new Date().toISOString(),
      tingkat,
      sumber,
      peristiwa,
      pesan: saringTeks(pesan),
      ...saringData(data),
      ...(galat === undefined ? {} : { galat: ringkasGalat(galat) }),
    };
    penulis(tingkat, JSON.stringify(baris));
  } catch {
    // Data yang tidak bisa dijadikan JSON (misalnya rujukan melingkar): catat intinya saja.
    try {
      penulis(tingkat, JSON.stringify({ waktu: new Date().toISOString(), tingkat, sumber, peristiwa, pesan: "log tidak bisa dituliskan" }));
    } catch {
      // Tidak ada lagi yang bisa dilakukan.
    }
  }
}

const POLA_WARNA = /\u001b\[[0-9;]*m/g;

/** Menyusun argumen `console.*` menjadi satu baris teks, dengan pengganti %s/%d/%o seperlunya. */
function teksKonsol(argumen: unknown[]): string {
  const tulis = (a: unknown): string => (typeof a === "string" ? a : a instanceof Error ? `${a.name}: ${a.message}` : (JSON.stringify(saringNilai(a, 0)) ?? String(a)));
  const sisa = [...argumen];
  let teks = "";
  if (typeof sisa[0] === "string" && /%[sdifoOj]/.test(sisa[0])) {
    teks = (sisa.shift() as string).replace(/%[sdifoOj]/g, (tanda) => (sisa.length > 0 ? tulis(sisa.shift()) : tanda));
  }
  return [teks, ...sisa.map(tulis)].filter((b) => b !== "").join(" ").replace(POLA_WARNA, "").replace(/\s*\n\s*/g, " | ").trim();
}

/**
 * Mengalihkan `console.log/info/debug/warn/error` ke log terstruktur ini. Next.js mencetak galat
 * yang tidak tertangani dengan `console.error(galat)` sebelum `onRequestError` dipanggil, dan
 * cetakan itu memuat seluruh isi objek galat: teks SQL, nilai parameter, dan `detail` PostgreSQL
 * (nama, email, nomor telepon penumpang). Lewat penjaga ini galat diringkas dengan `ringkasGalat`
 * dan teks lainnya disapu `saringTeks`, sama seperti log aplikasi sendiri.
 *
 * Dipasang sekali per proses (src/instrumentation.ts untuk web, src/worker/index.ts untuk worker).
 * Mengembalikan fungsi pemulih untuk tes.
 */
export function pasangPenjagaKonsol(): () => void {
  if (konsolAsli()) return () => {};
  const global = globalThis as { [KUNCI_KONSOL]?: KonsolAsli };
  const asli = {} as KonsolAsli;
  const semula = {} as KonsolAsli;
  for (const cara of Object.keys(TINGKAT_KONSOL) as CaraKonsol[]) {
    semula[cara] = console[cara] as KonsolAsli[CaraKonsol];
    asli[cara] = console[cara].bind(console) as KonsolAsli[CaraKonsol];
    console[cara] = (...argumen: unknown[]) => {
      try {
        const galat = argumen.find((a) => a instanceof Error);
        const teks = teksKonsol(argumen.filter((a) => a !== galat));
        if (teks === "" && galat === undefined) return;
        catat(TINGKAT_KONSOL[cara], "konsol", teks || "galat dicetak ke konsol", {}, galat);
      } catch {
        // Penjaga tidak boleh menjatuhkan kode yang hanya ingin mencetak.
      }
    };
  }
  global[KUNCI_KONSOL] = asli;
  return () => {
    for (const cara of Object.keys(TINGKAT_KONSOL) as CaraKonsol[]) console[cara] = semula[cara];
    delete global[KUNCI_KONSOL];
  };
}

export const log = {
  info: (peristiwa: string, pesan: string, data?: DataLog) => catat("info", peristiwa, pesan, data),
  waspada: (peristiwa: string, pesan: string, data?: DataLog, galat?: unknown) => catat("waspada", peristiwa, pesan, data, galat),
  galat: (peristiwa: string, pesan: string, data?: DataLog, galat?: unknown) => catat("galat", peristiwa, pesan, data, galat),
};
