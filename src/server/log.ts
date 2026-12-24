/**
 * Log terstruktur: satu baris JSON per kejadian, supaya bisa dicari dan dihitung oleh
 * pengumpul log apa pun tanpa mengurai kalimat.
 *
 * Tanpa data pribadi (PRD "Privasi"): log tidak boleh memuat nama, email, nomor telepon,
 * token QR, kata sandi, atau kunci. Dua lapis penjaga:
 * 1. kolom yang namanya menunjukkan data pribadi atau rahasia diganti "[disaring]";
 * 2. teks apa pun (pesan galat, nilai kolom lain) disapu dari alamat email dan nomor telepon.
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
  /^(nama|nama_?(pemesan|penumpang|lengkap)|email|surel|telepon|ponsel|no_?(hp|telepon)|tujuan|kepada|alamat|alamat_?ip|ip|nik|token.*|.*sandi.*|.*password.*|.*rahasia.*|.*secret.*|.*server_?key.*|.*kunci_?(enkripsi|tanda).*|otorisasi|authorization|cookie|set-cookie|.*signature.*|tanda_?tangan|badan|body|params)$/i;

const POLA_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
/** E.164 (+62812...) dan nomor ponsel Indonesia yang ditulis lokal (0812...). */
const POLA_TELEPON = /\+[1-9]\d{7,14}\b|\b0?8[1-9]\d{7,10}\b/g;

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
  const lain = e as Error & { code?: unknown; constraint_name?: unknown; table_name?: unknown; digest?: unknown; cause?: unknown };
  const ringkas: GalatLog = { nama: e.name, pesan: saringTeks(e.message) };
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

const penulisBawaan: Penulis = (tingkat, baris) => {
  // Waspada dan galat ke stderr, supaya bisa dipisahkan tanpa mengurai isinya.
  if (tingkat === "info") console.log(baris);
  else console.error(baris);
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

export const log = {
  info: (peristiwa: string, pesan: string, data?: DataLog) => catat("info", peristiwa, pesan, data),
  waspada: (peristiwa: string, pesan: string, data?: DataLog, galat?: unknown) => catat("waspada", peristiwa, pesan, data, galat),
  galat: (peristiwa: string, pesan: string, data?: DataLog, galat?: unknown) => catat("galat", peristiwa, pesan, data, galat),
};
