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
