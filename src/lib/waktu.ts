/**
 * Waktu disimpan dalam UTC dan ditampilkan dalam WIB (Asia/Jakarta).
 * WIB tetap UTC+7 tanpa perubahan musim, jadi konversi memakai selisih tetap.
 * Tanggal tanpa jam ditulis sebagai teks "YYYY-MM-DD" dan selalu berarti tanggal WIB.
 */
export const ZONA_WIB = "Asia/Jakarta";
const SELISIH_WIB_MENIT = 7 * 60;
const MS_PER_MENIT = 60_000;
const MS_PER_HARI = 86_400_000;

const POLA_TANGGAL = /^(\d{4})-(\d{2})-(\d{2})$/;
const POLA_JAM = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;

function pecahTanggal(tanggal: string): [number, number, number] {
  const m = POLA_TANGGAL.exec(tanggal);
  if (!m) throw new Error(`Tanggal tidak sah: ${tanggal}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Tanggal kalender tanpa zona, sebagai tengah malam UTC, untuk hitungan hari. */
function sebagaiUtc(tanggal: string): number {
  const [t, b, h] = pecahTanggal(tanggal);
  const ms = Date.UTC(t, b - 1, h);
  const cek = new Date(ms);
  if (cek.getUTCFullYear() !== t || cek.getUTCMonth() !== b - 1 || cek.getUTCDate() !== h) {
    throw new Error(`Tanggal tidak ada di kalender: ${tanggal}`);
  }
  return ms;
}

function keTeksTanggal(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function tanggalSah(tanggal: string): boolean {
  try {
    sebagaiUtc(tanggal);
    return true;
  } catch {
    return false;
  }
}

export function jamSah(jam: string): boolean {
  return POLA_JAM.test(jam);
}

/** Tanggal WIB ("YYYY-MM-DD") untuk sebuah saat. */
export function tanggalWib(saat: Date): string {
  return keTeksTanggal(saat.getTime() + SELISIH_WIB_MENIT * MS_PER_MENIT);
}

export function hariIniWib(sekarang: Date = new Date()): string {
  return tanggalWib(sekarang);
}

/** Jam dinding WIB pada sebuah tanggal WIB menjadi saat UTC. */
export function wibKeUtc(tanggal: string, jam: string): Date {
  const m = POLA_JAM.exec(jam);
  if (!m) throw new Error(`Jam tidak sah: ${jam}`);
  const menit = Number(m[1]) * 60 + Number(m[2]);
  return new Date(sebagaiUtc(tanggal) + (menit - SELISIH_WIB_MENIT) * MS_PER_MENIT);
}

export function tambahMenit(saat: Date, menit: number): Date {
  return new Date(saat.getTime() + menit * MS_PER_MENIT);
}

export function tambahHari(tanggal: string, hari: number): string {
  return keTeksTanggal(sebagaiUtc(tanggal) + hari * MS_PER_HARI);
}

/** Jumlah hari dari `dari` ke `sampai` (positif bila `sampai` lebih akhir). */
export function selisihHari(dari: string, sampai: string): number {
  return Math.round((sebagaiUtc(sampai) - sebagaiUtc(dari)) / MS_PER_HARI);
}

/** Hari ISO: 1 = Senin ... 7 = Minggu. */
export function hariIso(tanggal: string): number {
  const h = new Date(sebagaiUtc(tanggal)).getUTCDay();
  return h === 0 ? 7 : h;
}

/** Semua tanggal dari `dari` sampai `sampai`, keduanya termasuk. */
export function* rentangTanggal(dari: string, sampai: string): Generator<string> {
  const akhir = sebagaiUtc(sampai);
  for (let ms = sebagaiUtc(dari); ms <= akhir; ms += MS_PER_HARI) {
    yield keTeksTanggal(ms);
  }
}

/** Jam "HH:MM" dari teks jam basis data ("HH:MM:SS"). */
export function potongJam(jam: string): string {
  return jam.slice(0, 5);
}

export const NAMA_HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"] as const;
export const NAMA_HARI_PENDEK = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"] as const;

const fmtTanggal = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const fmtTanggalPanjang = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const fmtHariTanggal = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

/** "23 Des 2026" dari teks tanggal. */
export function formatTanggal(tanggal: string): string {
  return fmtTanggal.format(new Date(sebagaiUtc(tanggal)));
}

/** "Rabu, 23 Desember 2026". */
export function formatTanggalPanjang(tanggal: string): string {
  return fmtTanggalPanjang.format(new Date(sebagaiUtc(tanggal)));
}

/** "Rab, 23 Des". */
export function formatHariTanggal(tanggal: string): string {
  return fmtHariTanggal.format(new Date(sebagaiUtc(tanggal)));
}

function duaDigit(n: number): string {
  return String(n).padStart(2, "0");
}

/** Jam WIB dengan titik, gaya Indonesia: "07.00". */
export function formatJam(saat: Date): string {
  const wib = new Date(saat.getTime() + SELISIH_WIB_MENIT * MS_PER_MENIT);
  return `${duaDigit(wib.getUTCHours())}.${duaDigit(wib.getUTCMinutes())}`;
}

/** "07:00" atau "07:00:00" menjadi "07.00". */
export function formatJamTeks(jam: string): string {
  return potongJam(jam).replace(":", ".");
}

/** "23 Des 2026, 07.00 WIB". */
export function formatTanggalJam(saat: Date): string {
  return `${formatTanggal(tanggalWib(saat))}, ${formatJam(saat)} WIB`;
}

/** Selisih hari kalender WIB antara dua saat, untuk penanda "+1 hari". */
export function lewatHari(awal: Date, akhir: Date): number {
  return selisihHari(tanggalWib(awal), tanggalWib(akhir));
}

/** 525 menjadi "8 jam 45 mnt". */
export function formatDurasi(menit: number): string {
  const jam = Math.floor(menit / 60);
  const sisa = menit % 60;
  if (jam === 0) return `${sisa} mnt`;
  if (sisa === 0) return `${jam} jam`;
  return `${jam} jam ${sisa} mnt`;
}
