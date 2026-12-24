/**
 * Pindai tanpa sinyal (O-06): bentuk data yang disimpan di ponsel kru dan keputusan yang
 * diambil ponsel saat tidak tersambung. Berkas ini murni (tanpa basis data, tanpa DOM) supaya
 * dipakai server, halaman /luring, dan tes dengan cara yang sama.
 *
 * Yang disimpan di ponsel sengaja sedikit: nama penumpang, nomor kursi, kota naik dan turun,
 * dan status naik. Token QR tidak disimpan; yang disimpan sidiknya (SHA-256 bersama garam
 * acak per unduhan), jadi ponsel yang hilang tidak bisa dipakai membuat QR tiket. Nomor
 * telepon dan email penumpang tidak pernah dikirim ke ponsel kru.
 */

export const VERSI_PAKET = 1;
/** Bentuk isi QR tiket Horas Trans: token acak, tanpa data pribadi (Aturan 10). */
export const POLA_TOKEN = /^[A-Za-z0-9_-]{10,64}$/;
/** Paling banyak pindaian dalam satu permintaan sinkron. */
export const MAKS_SINKRON = 100;

export type StatusNaikLuring = "belum" | "naik" | "tidak_hadir";

export type PenumpangLuring = {
  tiketId: string;
  /** SHA-256 hex dari `${garam}:${tokenQr}`. */
  sidik: string;
  nama: string;
  nomorKursi: string;
  kotaNaik: string;
  kotaTurun: string;
  urutanNaik: number;
  statusNaik: StatusNaikLuring;
  /** ISO. */
  naikPada: string | null;
  kursiAda: boolean;
};

export type PaketLuring = {
  versi: typeof VERSI_PAKET;
  perjalananId: number;
  /** Jam server saat paket dibuat (ISO). */
  dibuatPada: string;
  garam: string;
  perjalanan: { namaRute: string; tanggal: string; berangkatPada: string; tibaPada: string; nomorPolisi: string; status: "terjadwal" | "dibatalkan" };
  /** Jendela pemindaian (ISO). Di luar jendela ini ponsel menolak memindai. */
  pindaiMulai: string;
  pindaiSampai: string;
  penumpang: PenumpangLuring[];
};

export type AlasanLuring = "tidak_dikenal" | "tidak_di_manifes" | "sudah_dipakai" | "perjalanan_dibatalkan" | "di_luar_jendela";

/** Satu pindaian atau penandaan yang dibuat ponsel saat tidak tersambung, menunggu dikirim ke server. */
export type CatatanLuring = {
  /** UUID buatan ponsel: sinkron yang terulang tidak mencatat dua kali. */
  idKlien: string;
  perjalananId: number;
  cara: "qr" | "manual";
  hasil: "naik" | "ditolak" | "tidak_hadir" | "batal_tanda";
  /** Hanya untuk hasil ditolak. */
  alasan: AlasanLuring | null;
  tiketId: string | null;
  /**
   * Isi QR yang dipindai. Disertakan untuk pindaian yang diterima ponsel (bukti bahwa QR-nya
   * memang dipindai, diperiksa server saat sinkron) dan untuk QR yang tidak ada di manifes
   * tersimpan. Dibuang dari ponsel begitu pindaiannya terkirim.
   */
  token: string | null;
  /** Jam ponsel saat memindai (ISO). */
  waktu: string;
};

export type OrangLuring = { nama: string; nomorKursi: string; kotaNaik: string; kotaTurun: string };

/** Jawaban server untuk satu catatan saat sinkron. */
export type JawabanSinkron = {
  idKlien: string;
  /**
   * diterima: tercatat seperti keputusan ponsel. ditolak: server menolak; bila ponsel tadi
   * mengizinkan naik, ini selisih yang harus dilihat kru. perlu_ditinjau: QR yang tadi tidak
   * ada di manifes ternyata tiket sah untuk perjalanan ini.
   */
  status: "diterima" | "ditolak" | "perlu_ditinjau";
  alasan: string | null;
  pesan: string | null;
  penumpang: OrangLuring | null;
};

export type HasilSinkron = { jawaban: JawabanSinkron[]; paket: PaketLuring };

/** Catatan di ponsel beserta nasibnya. */
export type CatatanTersimpan = CatatanLuring & {
  terkirim: boolean;
  jawaban: JawabanSinkron | null;
  /** Selisih yang sudah dibaca kru. */
  dilihat: boolean;
};

const keHex = (byte: ArrayBuffer) => [...new Uint8Array(byte)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Sidik token di peramban dan di tes. Server menghitung nilai yang sama dengan node:crypto. */
export async function sidikToken(garam: string, token: string): Promise<string> {
  return keHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${garam}:${token}`)));
}

export type KeadaanLuring = Map<string, { statusNaik: StatusNaikLuring; naikPada: string | null }>;

/**
 * Status naik tiap tiket menurut ponsel: status dari server saat manifes disimpan, ditimpa
 * catatan yang belum terkirim, berurutan menurut waktu dibuatnya.
 */
export function keadaanLokal(paket: PaketLuring, catatan: readonly CatatanLuring[]): KeadaanLuring {
  const keadaan: KeadaanLuring = new Map(paket.penumpang.map((p) => [p.tiketId, { statusNaik: p.statusNaik, naikPada: p.naikPada }]));
  for (const c of [...catatan].sort((a, b) => a.waktu.localeCompare(b.waktu))) {
    if (c.perjalananId !== paket.perjalananId || !c.tiketId || !keadaan.has(c.tiketId)) continue;
    if (c.hasil === "naik") keadaan.set(c.tiketId, { statusNaik: "naik", naikPada: c.waktu });
    else if (c.hasil === "tidak_hadir") keadaan.set(c.tiketId, { statusNaik: "tidak_hadir", naikPada: null });
    else if (c.hasil === "batal_tanda") keadaan.set(c.tiketId, { statusNaik: "belum", naikPada: null });
  }
  return keadaan;
}

export function hitungLokal(paket: PaketLuring, keadaan: KeadaanLuring): { total: number; naik: number; tidakHadir: number; belum: number } {
  let naik = 0;
  let tidakHadir = 0;
  for (const p of paket.penumpang) {
    const s = keadaan.get(p.tiketId)?.statusNaik ?? p.statusNaik;
    if (s === "naik") naik += 1;
    else if (s === "tidak_hadir") tidakHadir += 1;
  }
  return { total: paket.penumpang.length, naik, tidakHadir, belum: paket.penumpang.length - naik - tidakHadir };
}

export function dalamJendelaLuring(paket: Pick<PaketLuring, "pindaiMulai" | "pindaiSampai">, sekarang: Date): boolean {
  const kini = sekarang.getTime();
  return kini >= new Date(paket.pindaiMulai).getTime() && kini <= new Date(paket.pindaiSampai).getTime();
}

export type PutusanLuring =
  | { diterima: true; penumpang: PenumpangLuring; peringatan: string | null; catatan: Omit<CatatanLuring, "idKlien" | "waktu"> }
  | { diterima: false; alasan: AlasanLuring; pesan: string; penumpang: PenumpangLuring | null; /** Null bila tidak ada yang perlu dikirim ke server. */ catatan: Omit<CatatanLuring, "idKlien" | "waktu"> | null };

export const PESAN_LURING: Record<AlasanLuring, string> = {
  tidak_dikenal: "QR ini bukan tiket Horas Trans.",
  tidak_di_manifes:
    "Tiket ini tidak ada di manifes yang tersimpan di ponsel. Bisa jadi dibeli setelah manifes disimpan, sudah dibatalkan, atau untuk perjalanan lain. Cocokkan dengan manifes cetak, atau cari sinyal lalu pindai lagi.",
  sudah_dipakai: "Tiket ini sudah dipakai naik.",
  perjalanan_dibatalkan: "Perjalanan ini dibatalkan. Tiket tidak berlaku.",
  di_luar_jendela: "Pemindaian untuk perjalanan ini belum dibuka atau sudah ditutup.",
};

/**
 * Keputusan ponsel untuk satu QR yang dipindai tanpa sinyal. `sidik` adalah sidik isi QR
 * (lihat `sidikToken`), atau null bila isi QR bukan berbentuk token tiket.
 *
 * Keputusan ini sementara: server memeriksa ulang saat sinkron dan bisa menolaknya (misalnya
 * tiket dibatalkan setelah manifes disimpan). Selisihnya ditampilkan kepada kru.
 */
export function putuskanPindai(paket: PaketLuring, keadaan: KeadaanLuring, masukan: { token: string; sidik: string | null }, sekarang: Date): PutusanLuring {
  const dasar = { perjalananId: paket.perjalananId, cara: "qr" as const };
  if (paket.perjalanan.status === "dibatalkan") return { diterima: false, alasan: "perjalanan_dibatalkan", pesan: PESAN_LURING.perjalanan_dibatalkan, penumpang: null, catatan: null };
  if (!dalamJendelaLuring(paket, sekarang)) return { diterima: false, alasan: "di_luar_jendela", pesan: PESAN_LURING.di_luar_jendela, penumpang: null, catatan: null };
  if (masukan.sidik === null) {
    // Isi QR sembarang (tautan, teks) tidak disimpan dan tidak dikirim; cukup dicatat bahwa ada QR asing.
    return { diterima: false, alasan: "tidak_dikenal", pesan: PESAN_LURING.tidak_dikenal, penumpang: null, catatan: { ...dasar, hasil: "ditolak", alasan: "tidak_dikenal", tiketId: null, token: null } };
  }
  const orang = paket.penumpang.find((p) => p.sidik === masukan.sidik);
  if (!orang) {
    return { diterima: false, alasan: "tidak_di_manifes", pesan: PESAN_LURING.tidak_di_manifes, penumpang: null, catatan: { ...dasar, hasil: "ditolak", alasan: "tidak_di_manifes", tiketId: null, token: masukan.token } };
  }
  const kini = keadaan.get(orang.tiketId);
  if (kini?.statusNaik === "naik") {
    return { diterima: false, alasan: "sudah_dipakai", pesan: PESAN_LURING.sudah_dipakai, penumpang: orang, catatan: { ...dasar, hasil: "ditolak", alasan: "sudah_dipakai", tiketId: orang.tiketId, token: null } };
  }
  return {
    diterima: true,
    penumpang: orang,
    peringatan: orang.kursiAda ? null : `Kursi ${orang.nomorKursi} tidak ada di bus pengganti. Tempatkan penumpang di kursi kosong dan kabari admin.`,
    catatan: { ...dasar, hasil: "naik", alasan: null, tiketId: orang.tiketId, token: masukan.token },
  };
}

/** Catatan untuk penandaan dengan tangan. Null bila tandanya tidak mengubah apa pun. */
export function catatanTanda(paket: PaketLuring, keadaan: KeadaanLuring, tiketId: string, tanda: StatusNaikLuring): Omit<CatatanLuring, "idKlien" | "waktu"> | null {
  const kini = keadaan.get(tiketId);
  if (!kini || kini.statusNaik === tanda) return null;
  return { perjalananId: paket.perjalananId, cara: "manual", hasil: tanda === "belum" ? "batal_tanda" : tanda, alasan: null, tiketId, token: null };
}

/** Catatan terkirim yang perlu dilihat kru: server menolak sesuatu yang tadi diizinkan ponsel, atau menemukan tiket sah yang tadi tidak dikenal. */
export function perluDilihat(c: CatatanTersimpan): boolean {
  if (!c.terkirim || !c.jawaban || c.dilihat) return false;
  if (c.jawaban.status === "perlu_ditinjau") return true;
  return c.jawaban.status === "ditolak" && c.hasil !== "ditolak";
}
