/** Galat yang pesannya aman ditampilkan ke pengguna. */
export class GalatAplikasi extends Error {
  readonly kode: string;
  constructor(kode: string, pesan: string) {
    super(pesan);
    this.name = new.target.name;
    this.kode = kode;
  }
}

export type GalatKolom = Record<string, string[]>;

/** Isian salah. `kolom` memetakan nama isian ke pesannya. */
export class GalatValidasi extends GalatAplikasi {
  readonly kolom: GalatKolom;
  constructor(kolom: GalatKolom, pesan = "Periksa lagi isian yang ditandai.") {
    super("VALIDASI", pesan);
    this.kolom = kolom;
  }
}

/** Aturan bisnis menolak aksi, misalnya menghapus data yang masih dipakai. */
export class GalatAturan extends GalatAplikasi {
  readonly kolom?: GalatKolom;
  constructor(pesan: string, kolom?: GalatKolom) {
    super("ATURAN", pesan);
    this.kolom = kolom;
  }
}

export class GalatAkses extends GalatAplikasi {
  constructor(kode: "BELUM_MASUK" | "DILARANG") {
    super(kode, kode === "BELUM_MASUK" ? "Sesi berakhir. Masuk lagi untuk melanjutkan." : "Akun ini tidak punya akses untuk aksi tersebut.");
  }
}

export class GalatTidakDitemukan extends GalatAplikasi {
  constructor(apa: string) {
    super("TIDAK_DITEMUKAN", `${apa} tidak ditemukan. Mungkin sudah dihapus.`);
  }
}

/**
 * Kursi yang dipilih sudah diambil pesanan lain pada ruas yang tumpang tindih.
 * Pesanan pertama yang tersimpan menang; yang ini diminta memilih ulang (PRD "Kunci kursi").
 */
export class GalatKursiDiambil extends GalatAplikasi {
  readonly kolom: GalatKolom;
  constructor(kursi: string[]) {
    super(
      "KURSI_DIAMBIL",
      kursi.length === 1
        ? `Kursi ${kursi[0]} baru saja diambil orang lain. Pilih kursi lain.`
        : `Kursi ${kursi.join(", ")} baru saja diambil orang lain. Pilih kursi lain.`,
    );
    this.kolom = { kursi };
  }
}

/**
 * Pesanan tidak ada, atau peminta belum membuktikan bahwa pesanan itu miliknya.
 * Pesannya sengaja sama untuk kedua keadaan, supaya kode booking tidak bisa ditebak-tebak.
 */
export class GalatAksesPesanan extends GalatAplikasi {
  constructor() {
    super("PERLU_BUKTI", "Pesanan tidak ditemukan. Buka dengan kode booking dan email atau nomor telepon pemesan.");
  }
}
