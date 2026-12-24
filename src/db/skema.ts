/**
 * Skema basis data: Tahap 1 (Fondasi), Tahap 2 (Penjualan web), Tahap 3 (Operasional), dan
 * Tahap 4 (Kesiapan rilis).
 *
 * Nama tabel dan kolom memakai istilah PRD (bahasa Indonesia) supaya data bisa
 * dibaca langsung oleh tim PO. Batasan yang tidak bisa dinyatakan Drizzle
 * (exclusion constraint, trigger) ada di migrasi SQL mentah:
 * drizzle/0001_batasan_khusus.sql, drizzle/0003_batasan_penjualan.sql, dan
 * drizzle/0005_batasan_operasional.sql.
 *
 * Aturan umum:
 * - Uang: integer rupiah (tanpa pecahan).
 * - Waktu: timestamptz (UTC). Jam jadwal disimpan sebagai jam dinding WIB.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const waktu = (nama: string) => timestamp(nama, { withTimezone: true, mode: "date" });

const cap = {
  dibuatPada: waktu("dibuat_pada").notNull().defaultNow(),
  diubahPada: waktu("diubah_pada")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** Rentang bilangan bulat PostgreSQL, dipakai untuk ruas [kota_naik, kota_turun). */
const int4range = customType<{ data: string; driverData: string }>({
  dataType: () => "int4range",
});

// ---------------------------------------------------------------------------
// Pengguna dan login
// ---------------------------------------------------------------------------

export const peranPengguna = pgEnum("peran_pengguna", ["penumpang", "loket", "kru", "admin", "keuangan"]);

export const pengguna = pgTable(
  "pengguna",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nama: text("nama").notNull(),
    /** Selalu huruf kecil; dinormalkan sebelum disimpan. */
    email: text("email").notNull(),
    /** Format E.164, misalnya +6281234567890. */
    telepon: text("telepon"),
    /** Kosong untuk akun yang hanya login lewat Google (Tahap 2). */
    kataSandiHash: text("kata_sandi_hash"),
    peran: peranPengguna("peran").notNull().default("penumpang"),
    /** Kota tugas petugas loket atau agen. */
    kotaTugasId: integer("kota_tugas_id").references(() => kota.id, { onDelete: "restrict" }),
    aktif: boolean("aktif").notNull().default(true),
    /** Akun buatan admin memakai sandi sementara yang harus diganti saat login pertama. */
    wajibGantiSandi: boolean("wajib_ganti_sandi").notNull().default(false),
    /** Rahasia TOTP terenkripsi AES-256-GCM (lihat src/server/auth/enkripsi.ts). */
    totpRahasia: text("totp_rahasia"),
    totpAktifPada: waktu("totp_aktif_pada"),
    /** Langkah waktu TOTP terakhir yang diterima, supaya satu kode tidak bisa dipakai dua kali. */
    totpLangkahTerakhir: bigint("totp_langkah_terakhir", { mode: "number" }),
    /** Dinaikkan saat sandi, peran, status, atau 2FA berubah; sesi lama langsung tidak berlaku. */
    versiSesi: integer("versi_sesi").notNull().default(1),
    masukTerakhirPada: waktu("masuk_terakhir_pada"),
    /** Diisi saat pemilik email terbukti, misalnya lewat login Google. */
    emailTerverifikasiPada: waktu("email_terverifikasi_pada"),
    ...cap,
  },
  (t) => [
    uniqueIndex("pengguna_email_unik").on(t.email),
    check("pengguna_email_huruf_kecil", sql`email = lower(btrim(email))`),
    index("pengguna_peran_idx").on(t.peran, t.aktif),
  ],
);

/** Akun pihak ketiga (Google) yang tersambung ke akun penumpang. */
export const akunOauth = pgTable(
  "akun_oauth",
  {
    penyedia: text("penyedia").notNull(),
    /** Id pengguna di penyedia (klaim `sub`), bukan email, karena email bisa berganti. */
    idPenyedia: text("id_penyedia").notNull(),
    penggunaId: uuid("pengguna_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "cascade" }),
    dibuatPada: waktu("dibuat_pada").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.penyedia, t.idPenyedia] }), index("akun_oauth_pengguna_idx").on(t.penggunaId)],
);

export const kodePemulihan = pgTable(
  "kode_pemulihan",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    penggunaId: uuid("pengguna_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "cascade" }),
    kodeHash: text("kode_hash").notNull(),
    dipakaiPada: waktu("dipakai_pada"),
    dibuatPada: waktu("dibuat_pada").notNull().defaultNow(),
  },
  (t) => [index("kode_pemulihan_pengguna_idx").on(t.penggunaId)],
);

export const tahapTantangan = pgEnum("tahap_tantangan", ["ganti_sandi", "daftar_totp", "totp", "kode_baru"]);

/**
 * Tantangan login: jembatan antara langkah 1 (kata sandi benar) dan langkah 2
 * (kode verifikasi). Sesi baru dibuat hanya dengan menukar tantangan yang lulus.
 */
export const tantanganMasuk = pgTable(
  "tantangan_masuk",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull(),
    penggunaId: uuid("pengguna_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "cascade" }),
    tahap: tahapTantangan("tahap").notNull(),
    /** Rahasia TOTP terenkripsi yang belum dikonfirmasi (saat pendaftaran). */
    rahasiaSementara: text("rahasia_sementara"),
    percobaan: integer("percobaan").notNull().default(0),
    lulusPada: waktu("lulus_pada"),
    dipakaiPada: waktu("dipakai_pada"),
    kedaluwarsaPada: waktu("kedaluwarsa_pada").notNull(),
    dibuatPada: waktu("dibuat_pada").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("tantangan_masuk_token_unik").on(t.tokenHash), index("tantangan_masuk_kedaluwarsa_idx").on(t.kedaluwarsaPada)],
);

/** Penghitung jendela tetap untuk membatasi percobaan (login, dan cek pesanan di Tahap 2). */
export const batasLaju = pgTable("batas_laju", {
  kunci: text("kunci").primaryKey(),
  jumlah: integer("jumlah").notNull(),
  mulaiPada: waktu("mulai_pada").notNull(),
});

// ---------------------------------------------------------------------------
// Kota, titik naik, rute
// ---------------------------------------------------------------------------

export const kota = pgTable(
  "kota",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    nama: text("nama").notNull(),
    aktif: boolean("aktif").notNull().default(true),
    ...cap,
  },
  (t) => [uniqueIndex("kota_nama_unik").on(sql`lower(${t.nama})`)],
);

/** Titik naik sekaligus titik turun di sebuah kota. */
export const titikNaik = pgTable(
  "titik_naik",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    kotaId: integer("kota_id")
      .notNull()
      .references(() => kota.id, { onDelete: "restrict" }),
    nama: text("nama").notNull(),
    alamat: text("alamat").notNull(),
    /** Titik peta (WGS84). Keduanya diisi atau keduanya kosong. */
    lintang: numeric("lintang", { precision: 9, scale: 6 }),
    bujur: numeric("bujur", { precision: 9, scale: 6 }),
    aktif: boolean("aktif").notNull().default(true),
    ...cap,
  },
  (t) => [
    uniqueIndex("titik_naik_nama_unik").on(t.kotaId, sql`lower(${t.nama})`),
    check(
      "titik_naik_peta_sah",
      sql`(lintang IS NULL AND bujur IS NULL) OR (lintang BETWEEN -90 AND 90 AND bujur BETWEEN -180 AND 180)`,
    ),
  ],
);

export const rute = pgTable(
  "rute",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    nama: text("nama").notNull(),
    aktif: boolean("aktif").notNull().default(true),
    ...cap,
  },
  (t) => [uniqueIndex("rute_nama_unik").on(sql`lower(${t.nama})`)],
);

/** Urutan kota pada rute: 0, 1, 2, ... */
export const ruteKota = pgTable(
  "rute_kota",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    ruteId: integer("rute_id")
      .notNull()
      .references(() => rute.id, { onDelete: "cascade" }),
    urutan: integer("urutan").notNull(),
    kotaId: integer("kota_id")
      .notNull()
      .references(() => kota.id, { onDelete: "restrict" }),
    /** Menit perjalanan dari kota sebelumnya. Nol untuk kota pertama. */
    menitTempuh: integer("menit_tempuh").notNull().default(0),
    /** Lama singgah di kota ini. Nol untuk kota pertama dan terakhir. */
    menitSinggah: integer("menit_singgah").notNull().default(0),
  },
  (t) => [
    unique("rute_kota_urutan_unik").on(t.ruteId, t.urutan),
    unique("rute_kota_kota_unik").on(t.ruteId, t.kotaId),
    check("rute_kota_urutan_sah", sql`urutan >= 0`),
    check("rute_kota_singgah_sah", sql`menit_singgah >= 0`),
    check("rute_kota_tempuh_sah", sql`(urutan = 0 AND menit_tempuh = 0) OR (urutan > 0 AND menit_tempuh > 0)`),
    index("rute_kota_kota_idx").on(t.kotaId),
  ],
);

// ---------------------------------------------------------------------------
// Armada: kelas, denah kursi, bus
// ---------------------------------------------------------------------------

export const kelas = pgTable(
  "kelas",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    nama: text("nama").notNull(),
    aktif: boolean("aktif").notNull().default(true),
    ...cap,
  },
  (t) => [uniqueIndex("kelas_nama_unik").on(sql`lower(${t.nama})`)],
);

/** Denah kursi yang bisa dipakai ulang oleh banyak bus bertipe sama (O-01). */
export const denahKursi = pgTable(
  "denah_kursi",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    nama: text("nama").notNull(),
    /** Ukuran petak denah. Sel tanpa kursi berarti lorong, pintu, atau ruang kosong. */
    jumlahBaris: integer("jumlah_baris").notNull(),
    jumlahKolom: integer("jumlah_kolom").notNull(),
    aktif: boolean("aktif").notNull().default(true),
    ...cap,
  },
  (t) => [
    uniqueIndex("denah_kursi_nama_unik").on(sql`lower(${t.nama})`),
    check("denah_kursi_ukuran_sah", sql`jumlah_baris BETWEEN 1 AND 30 AND jumlah_kolom BETWEEN 1 AND 8`),
  ],
);

export const kursi = pgTable(
  "kursi",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    denahId: integer("denah_id")
      .notNull()
      .references(() => denahKursi.id, { onDelete: "cascade" }),
    /** Nomor kursi yang tercetak di tiket, misalnya 5A. Selalu huruf besar. */
    nomor: text("nomor").notNull(),
    baris: integer("baris").notNull(),
    kolom: integer("kolom").notNull(),
  },
  (t) => [
    unique("kursi_nomor_unik").on(t.denahId, t.nomor),
    unique("kursi_posisi_unik").on(t.denahId, t.baris, t.kolom),
    check("kursi_nomor_sah", sql`nomor = upper(btrim(nomor)) AND char_length(nomor) BETWEEN 1 AND 4`),
    check("kursi_posisi_sah", sql`baris >= 0 AND kolom >= 0`),
  ],
);

export const bus = pgTable(
  "bus",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    /** Disimpan huruf besar dengan satu spasi, misalnya "BK 7001 HT". */
    nomorPolisi: text("nomor_polisi").notNull(),
    kelasId: integer("kelas_id")
      .notNull()
      .references(() => kelas.id, { onDelete: "restrict" }),
    denahId: integer("denah_id")
      .notNull()
      .references(() => denahKursi.id, { onDelete: "restrict" }),
    aktif: boolean("aktif").notNull().default(true),
    ...cap,
  },
  (t) => [uniqueIndex("bus_nomor_polisi_unik").on(t.nomorPolisi), index("bus_denah_idx").on(t.denahId)],
);

// ---------------------------------------------------------------------------
// Jadwal berulang dan perjalanan harian
// ---------------------------------------------------------------------------

export const jadwal = pgTable(
  "jadwal",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    ruteId: integer("rute_id")
      .notNull()
      .references(() => rute.id, { onDelete: "restrict" }),
    nama: text("nama").notNull(),
    /** Jam berangkat dari kota pertama, jam dinding WIB. */
    jamBerangkat: time("jam_berangkat").notNull(),
    /** Hari operasi ISO: 1 = Senin ... 7 = Minggu. */
    hariOperasi: smallint("hari_operasi").array().notNull(),
    berlakuDari: date("berlaku_dari", { mode: "string" }).notNull(),
    /** Kosong berarti tanpa batas akhir; perjalanan dibuat bergulir oleh worker. */
    berlakuSampai: date("berlaku_sampai", { mode: "string" }),
    aktif: boolean("aktif").notNull().default(true),
    /**
     * Salah berarti keberangkatan jadwal ini tidak muncul dan tidak bisa dipesan di web;
     * loket tetap menjualnya. Dipakai untuk percontohan yang hanya membuka sebagian jadwal.
     */
    dijualDiWeb: boolean("dijual_di_web").notNull().default(true),
    ...cap,
  },
  (t) => [
    check("jadwal_masa_berlaku_sah", sql`berlaku_sampai IS NULL OR berlaku_sampai >= berlaku_dari`),
    check(
      "jadwal_hari_operasi_sah",
      sql`cardinality(hari_operasi) BETWEEN 1 AND 7 AND hari_operasi <@ ARRAY[1,2,3,4,5,6,7]::smallint[]`,
    ),
    index("jadwal_rute_idx").on(t.ruteId),
  ],
);

/**
 * Bus yang melayani jadwal. Lebih dari satu bus berarti bergilir tiap hari
 * menurut urutan, dihitung dari tanggal mulai berlaku.
 */
export const jadwalBus = pgTable(
  "jadwal_bus",
  {
    jadwalId: integer("jadwal_id")
      .notNull()
      .references(() => jadwal.id, { onDelete: "cascade" }),
    urutan: integer("urutan").notNull(),
    busId: integer("bus_id")
      .notNull()
      .references(() => bus.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.jadwalId, t.urutan] }),
    unique("jadwal_bus_bus_unik").on(t.jadwalId, t.busId),
    index("jadwal_bus_bus_idx").on(t.busId),
  ],
);

export const statusPerjalanan = pgEnum("status_perjalanan", ["terjadwal", "dibatalkan"]);

/** Satu keberangkatan bertanggal. Menyimpan salinan rute dan bus saat dibuat. */
export const perjalanan = pgTable(
  "perjalanan",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    jadwalId: integer("jadwal_id")
      .notNull()
      .references(() => jadwal.id, { onDelete: "restrict" }),
    ruteId: integer("rute_id")
      .notNull()
      .references(() => rute.id, { onDelete: "restrict" }),
    busId: integer("bus_id")
      .notNull()
      .references(() => bus.id, { onDelete: "restrict" }),
    /** Tanggal berangkat dari kota pertama menurut WIB. */
    tanggal: date("tanggal", { mode: "string" }).notNull(),
    berangkatPada: waktu("berangkat_pada").notNull(),
    tibaPada: waktu("tiba_pada").notNull(),
    status: statusPerjalanan("status").notNull().default("terjadwal"),
    /**
     * Bus diganti dengan tangan lewat fitur ganti bus (O-05). Pembangkit perjalanan tidak
     * mengembalikannya ke bus menurut giliran jadwal.
     */
    busManual: boolean("bus_manual").notNull().default(false),
    dibatalkanPada: waktu("dibatalkan_pada"),
    /** Alasan pembatalan oleh PO, disampaikan ke penumpang. */
    alasanBatal: text("alasan_batal"),
    ...cap,
  },
  (t) => [
    unique("perjalanan_jadwal_tanggal_unik").on(t.jadwalId, t.tanggal),
    check("perjalanan_waktu_sah", sql`tiba_pada > berangkat_pada`),
    check("perjalanan_batal_beralasan", sql`dibatalkan_pada IS NULL OR (status = 'dibatalkan' AND alasan_batal IS NOT NULL)`),
    index("perjalanan_tanggal_idx").on(t.tanggal),
    index("perjalanan_rute_tanggal_idx").on(t.ruteId, t.tanggal),
    index("perjalanan_bus_idx").on(t.busId, t.berangkatPada),
  ],
);

/** Jam tiba dan berangkat di tiap kota untuk satu perjalanan. */
export const perjalananKota = pgTable(
  "perjalanan_kota",
  {
    perjalananId: integer("perjalanan_id")
      .notNull()
      .references(() => perjalanan.id, { onDelete: "cascade" }),
    urutan: integer("urutan").notNull(),
    kotaId: integer("kota_id")
      .notNull()
      .references(() => kota.id, { onDelete: "restrict" }),
    /** Kosong di kota pertama. */
    tibaPada: waktu("tiba_pada"),
    /** Kosong di kota terakhir. */
    berangkatPada: waktu("berangkat_pada"),
  },
  (t) => [
    primaryKey({ columns: [t.perjalananId, t.urutan] }),
    check("perjalanan_kota_waktu_sah", sql`tiba_pada IS NOT NULL OR berangkat_pada IS NOT NULL`),
    index("perjalanan_kota_kota_idx").on(t.kotaId, t.berangkatPada),
  ],
);

/**
 * Kru yang ditugaskan ke satu perjalanan (O-04). Ditetapkan admin dengan tangan; penjadwalan
 * kru otomatis ada di kolom "Ditunda" PRD. Kru hanya bisa membuka manifes dan memindai tiket
 * pada perjalanan yang punya baris di sini untuk akunnya.
 */
export const penugasanKru = pgTable(
  "penugasan_kru",
  {
    perjalananId: integer("perjalanan_id")
      .notNull()
      .references(() => perjalanan.id, { onDelete: "cascade" }),
    penggunaId: uuid("pengguna_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "cascade" }),
    ditugaskanOleh: uuid("ditugaskan_oleh").references(() => pengguna.id, { onDelete: "set null" }),
    dibuatPada: waktu("dibuat_pada").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.perjalananId, t.penggunaId] }), index("penugasan_kru_pengguna_idx").on(t.penggunaId)],
);

// ---------------------------------------------------------------------------
// Pesanan
// ---------------------------------------------------------------------------

/**
 * Status pesanan mengikuti diagram PRD "Alur pemesanan". Dari delapan kotak di diagram:
 * "Pilih kursi" terjadi sebelum pesanan dibuat dan tidak disimpan; "Naik bus" dan
 * "Tidak hadir" adalah keadaan per tiket (Tahap 3); lima sisanya ada di sini.
 */
export const statusPesanan = pgEnum("status_pesanan", ["menunggu_bayar", "terbit", "kedaluwarsa", "dibatalkan", "refund"]);
export const kanalPesanan = pgEnum("kanal_pesanan", ["web", "loket"]);

/**
 * Satu pesanan = satu perjalanan, satu ruas, satu sampai empat kursi.
 * Harga dihitung server saat pesanan dibuat dan disalin ke sini (Aturan 6):
 * perubahan tarif sesudahnya tidak mengubah baris ini.
 */
export const pesanan = pgTable(
  "pesanan",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Kode yang dibacakan penumpang, misalnya K7M3Q9X. Tanpa huruf dan angka yang mudah tertukar. */
    kodeBooking: text("kode_booking").notNull(),
    kanal: kanalPesanan("kanal").notNull().default("web"),
    /** Kosong bila dipesan sebagai tamu. */
    penggunaId: uuid("pengguna_id").references(() => pengguna.id, { onDelete: "restrict" }),
    /** Petugas loket yang menjual; hanya untuk kanal loket (O-03). */
    petugasId: uuid("petugas_id").references(() => pengguna.id, { onDelete: "restrict" }),
    namaPemesan: text("nama_pemesan").notNull(),
    /** Wajib untuk pesanan web (Aturan 8). Pembeli di loket boleh tidak punya email. */
    email: text("email"),
    /** Format E.164. */
    telepon: text("telepon").notNull(),
    perjalananId: integer("perjalanan_id")
      .notNull()
      .references(() => perjalanan.id, { onDelete: "restrict" }),
    urutanNaik: integer("urutan_naik").notNull(),
    urutanTurun: integer("urutan_turun").notNull(),
    titikNaikId: integer("titik_naik_id")
      .notNull()
      .references(() => titikNaik.id, { onDelete: "restrict" }),
    titikTurunId: integer("titik_turun_id")
      .notNull()
      .references(() => titikNaik.id, { onDelete: "restrict" }),
    /** Jumlah harga semua tiket, rupiah. */
    subtotal: integer("subtotal").notNull(),
    /** Biaya layanan per pesanan. PRD belum menetapkan nilainya; nol sampai diputuskan. */
    biayaLayanan: integer("biaya_layanan").notNull().default(0),
    total: integer("total").notNull(),
    status: statusPesanan("status").notNull().default("menunggu_bayar"),
    /** Batas bayar = akhir kunci kursi. */
    batasBayarPada: waktu("batas_bayar_pada").notNull(),
    dibayarPada: waktu("dibayar_pada"),
    terbitPada: waktu("terbit_pada"),
    dibatalkanPada: waktu("dibatalkan_pada"),
    /** SHA-256 cookie perangkat, untuk membatasi pesanan belum dibayar per perangkat. */
    perangkatHash: text("perangkat_hash"),
    /** HMAC alamat IP pemesan web (bukan alamatnya sendiri), untuk membatasi pesanan belum dibayar per alamat. */
    alamatHash: text("alamat_hash"),
    /** Dikirim peramban sekali per ringkasan, supaya tombol yang tertekan dua kali tidak membuat dua pesanan. */
    kunciIdempoten: text("kunci_idempoten"),
    /** Dinaikkan untuk mematikan tautan tiket yang sudah beredar. */
    versiAkses: integer("versi_akses").notNull().default(1),
    /**
     * Diisi saat Horas Trans mengubah jam berangkat perjalanan yang tiketnya sudah terbit
     * (PRD "Panel admin", baris Jadwal). Selama terisi, pemesan boleh membatalkan dengan refund penuh.
     */
    jadwalDiubahPada: waktu("jadwal_diubah_pada"),
    ...cap,
  },
  (t) => [
    uniqueIndex("pesanan_kode_booking_unik").on(t.kodeBooking),
    uniqueIndex("pesanan_kunci_idempoten_unik").on(t.kunciIdempoten).where(sql`kunci_idempoten IS NOT NULL`),
    // Sasaran foreign key gabungan dari tiket: tiket selalu berada di perjalanan dan ruas pesanannya.
    unique("pesanan_ruas_unik").on(t.id, t.perjalananId, t.urutanNaik, t.urutanTurun),
    check("pesanan_kode_sah", sql`kode_booking ~ '^[A-HJ-KM-NP-Z2-9]{6,10}$'`),
    check("pesanan_email_huruf_kecil", sql`email = lower(btrim(email))`),
    check("pesanan_web_beremail", sql`kanal <> 'web' OR email IS NOT NULL`),
    check("pesanan_loket_berpetugas", sql`(kanal = 'loket') = (petugas_id IS NOT NULL)`),
    check("pesanan_telepon_sah", sql`telepon ~ '^\\+[1-9][0-9]{7,14}$'`),
    check("pesanan_ruas_sah", sql`urutan_naik >= 0 AND urutan_turun > urutan_naik`),
    check("pesanan_uang_sah", sql`subtotal > 0 AND biaya_layanan >= 0 AND total = subtotal + biaya_layanan`),
    foreignKey({
      name: "pesanan_kota_naik_fk",
      columns: [t.perjalananId, t.urutanNaik],
      foreignColumns: [perjalananKota.perjalananId, perjalananKota.urutan],
    }).onDelete("restrict"),
    foreignKey({
      name: "pesanan_kota_turun_fk",
      columns: [t.perjalananId, t.urutanTurun],
      foreignColumns: [perjalananKota.perjalananId, perjalananKota.urutan],
    }).onDelete("restrict"),
    index("pesanan_pengguna_idx").on(t.penggunaId, t.dibuatPada),
    index("pesanan_perjalanan_idx").on(t.perjalananId),
    index("pesanan_petugas_idx").on(t.petugasId, t.dibuatPada).where(sql`petugas_id IS NOT NULL`),
    // Pesanan belum dibayar: dicari worker (lepas kunci) dan pembatas per kontak serta per perangkat.
    index("pesanan_menunggu_batas_idx").on(t.batasBayarPada).where(sql`status = 'menunggu_bayar'`),
    index("pesanan_menunggu_email_idx").on(t.email).where(sql`status = 'menunggu_bayar'`),
    index("pesanan_menunggu_telepon_idx").on(t.telepon).where(sql`status = 'menunggu_bayar'`),
    index("pesanan_menunggu_perangkat_idx").on(t.perangkatHash).where(sql`status = 'menunggu_bayar'`),
    index("pesanan_menunggu_alamat_idx").on(t.alamatHash).where(sql`status = 'menunggu_bayar' AND alamat_hash IS NOT NULL`),
  ],
);

/** Riwayat pesanan: tiap perubahan status dan kejadian penting, hanya ditambah. */
export const peristiwaPesanan = pgTable(
  "peristiwa_pesanan",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    pesananId: uuid("pesanan_id")
      .notNull()
      .references(() => pesanan.id, { onDelete: "cascade" }),
    /** Misalnya dibuat, pembayaran_dimulai, lunas, terbit, kedaluwarsa, dibatalkan, refund, kirim_ulang. */
    jenis: text("jenis").notNull(),
    keterangan: text("keterangan").notNull(),
    data: jsonb("data").$type<Record<string, unknown> | null>(),
    waktu: waktu("waktu").notNull().defaultNow(),
  },
  (t) => [index("peristiwa_pesanan_idx").on(t.pesananId, t.waktu)],
);

// ---------------------------------------------------------------------------
// Tiket: persediaan kursi per ruas
// ---------------------------------------------------------------------------

export const statusTiket = pgEnum("status_tiket", ["terkunci", "terjual", "kedaluwarsa", "dibatalkan"]);
/** Kotak "Naik bus" dan "Tidak hadir" pada diagram PRD: keadaan per tiket di hari keberangkatan (O-04). */
export const statusNaik = pgEnum("status_naik", ["belum", "naik", "tidak_hadir"]);

/**
 * Satu baris per kursi per penumpang.
 *
 * Batasan utama (di migrasi SQL mentah):
 * - untuk status terkunci dan terjual, tidak boleh ada dua baris dengan perjalanan dan
 *   kursi yang sama yang ruasnya tumpang tindih (Aturan 1);
 * - status hanya bisa menjadi terjual bila pesanannya punya pembayaran lunas (Aturan 3);
 * - status naik hanya bisa menjadi "naik" untuk tiket terjual (O-04).
 */
export const tiket = pgTable(
  "tiket",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pesananId: uuid("pesanan_id").notNull(),
    perjalananId: integer("perjalanan_id")
      .notNull()
      .references(() => perjalanan.id, { onDelete: "restrict" }),
    nomorKursi: text("nomor_kursi").notNull(),
    /** Urutan kota naik dan turun pada perjalanan. Ruas = [naik, turun). */
    urutanNaik: integer("urutan_naik").notNull(),
    urutanTurun: integer("urutan_turun").notNull(),
    ruas: int4range("ruas")
      .notNull()
      .generatedAlwaysAs(sql`int4range(urutan_naik, urutan_turun)`),
    namaPenumpang: text("nama_penumpang").notNull(),
    /** Harga ruas saat dipesan, rupiah. Dasar hitungan refund. */
    harga: integer("harga").notNull(),
    /** Isi QR: token acak, tanpa data pribadi (Aturan 10). */
    tokenQr: text("token_qr").notNull(),
    status: statusTiket("status").notNull().default("terkunci"),
    /** Batas kunci kursi. Wajib ada selama status terkunci. */
    kunciKedaluwarsaPada: waktu("kunci_kedaluwarsa_pada"),
    terbitPada: waktu("terbit_pada"),
    statusNaik: statusNaik("status_naik").notNull().default("belum"),
    /** Saat tiket dipindai atau ditandai naik oleh kru. */
    naikPada: waktu("naik_pada"),
    ...cap,
  },
  (t) => [
    check("tiket_ruas_sah", sql`urutan_naik >= 0 AND urutan_turun > urutan_naik`),
    check("tiket_naik_berwaktu", sql`status_naik <> 'naik' OR naik_pada IS NOT NULL`),
    check("tiket_nomor_kursi_sah", sql`nomor_kursi = upper(btrim(nomor_kursi)) AND char_length(nomor_kursi) BETWEEN 1 AND 4`),
    check("tiket_nama_sah", sql`nama_penumpang = btrim(nama_penumpang) AND char_length(nama_penumpang) BETWEEN 2 AND 80`),
    check("tiket_harga_sah", sql`harga > 0`),
    // Kunci tanpa batas waktu tidak akan pernah lepas.
    check("tiket_kunci_berbatas", sql`status <> 'terkunci' OR kunci_kedaluwarsa_pada IS NOT NULL`),
    uniqueIndex("tiket_token_qr_unik").on(t.tokenQr),
    // Kota naik dan turun harus benar-benar ada di perjalanan itu.
    foreignKey({
      name: "tiket_kota_naik_fk",
      columns: [t.perjalananId, t.urutanNaik],
      foreignColumns: [perjalananKota.perjalananId, perjalananKota.urutan],
    }).onDelete("restrict"),
    foreignKey({
      name: "tiket_kota_turun_fk",
      columns: [t.perjalananId, t.urutanTurun],
      foreignColumns: [perjalananKota.perjalananId, perjalananKota.urutan],
    }).onDelete("restrict"),
    // Tiket tidak bisa berada di perjalanan atau ruas yang berbeda dari pesanannya.
    foreignKey({
      name: "tiket_pesanan_fk",
      columns: [t.pesananId, t.perjalananId, t.urutanNaik, t.urutanTurun],
      foreignColumns: [pesanan.id, pesanan.perjalananId, pesanan.urutanNaik, pesanan.urutanTurun],
    })
      .onDelete("restrict")
      .onUpdate("cascade"),
    index("tiket_pesanan_idx").on(t.pesananId),
    index("tiket_perjalanan_status_idx").on(t.perjalananId, t.status),
    index("tiket_kunci_idx").on(t.kunciKedaluwarsaPada).where(sql`status = 'terkunci'`),
  ],
);

/**
 * Catatan setiap pemindaian QR dan penandaan dengan tangan oleh kru (O-04), termasuk yang
 * ditolak beserta alasannya. Hanya bisa ditambah (trigger di migrasi SQL).
 */
export const pindai = pgTable(
  "pindai",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    perjalananId: integer("perjalanan_id")
      .notNull()
      .references(() => perjalanan.id, { onDelete: "cascade" }),
    /** Kosong bila QR tidak dikenali. */
    tiketId: uuid("tiket_id").references(() => tiket.id, { onDelete: "set null" }),
    kruId: uuid("kru_id").references(() => pengguna.id, { onDelete: "set null" }),
    /** qr atau manual. */
    cara: text("cara").notNull(),
    /** naik, ditolak, tidak_hadir, atau batal_tanda. */
    hasil: text("hasil").notNull(),
    /**
     * Untuk hasil ditolak: tidak_dikenal, salah_perjalanan, sudah_dipakai, tiket_dibatalkan, belum_dibayar,
     * perjalanan_dibatalkan, tidak_di_manifes (dipindai tanpa sinyal dan tidak ada di manifes tersimpan),
     * atau di_luar_jendela (dipindai tanpa sinyal di luar jam pemindaian).
     */
    alasan: text("alasan"),
    /** Untuk pindaian tanpa sinyal: jam di ponsel kru saat memindai, dibatasi supaya tidak melewati jam server. */
    waktu: waktu("waktu").notNull().defaultNow(),
    /** O-06: nomor acak yang dibuat ponsel kru untuk tiap pindaian tanpa sinyal, supaya sinkron yang terulang tidak mencatat dua kali. */
    idKlien: uuid("id_klien"),
    /** O-06: kapan pindaian tanpa sinyal sampai di server. Kosong untuk pindaian yang langsung tersambung. */
    disinkronkanPada: waktu("disinkronkan_pada"),
  },
  (t) => [
    uniqueIndex("pindai_id_klien_unik").on(t.idKlien).where(sql`id_klien IS NOT NULL`),
    check("pindai_luring_lengkap", sql`(id_klien IS NULL) = (disinkronkan_pada IS NULL)`),
    check("pindai_cara_sah", sql`cara IN ('qr', 'manual')`),
    check("pindai_hasil_sah", sql`hasil IN ('naik', 'ditolak', 'tidak_hadir', 'batal_tanda')`),
    check("pindai_tolak_beralasan", sql`(hasil = 'ditolak') = (alasan IS NOT NULL)`),
    index("pindai_perjalanan_idx").on(t.perjalananId, t.waktu),
    index("pindai_tiket_idx").on(t.tiketId),
  ],
);

// ---------------------------------------------------------------------------
// Pembayaran, notifikasi gateway, refund
// ---------------------------------------------------------------------------

export const statusPembayaran = pgEnum("status_pembayaran", ["menunggu", "lunas", "gagal", "kedaluwarsa", "dibatalkan"]);
export const metodePembayaran = pgEnum("metode_pembayaran", ["qris", "va", "ewallet", "tunai"]);

/** Petunjuk bayar yang ditampilkan ke penumpang; bentuknya bergantung pada gateway dan metode. */
export type InstruksiBayar =
  | { jenis: "alih"; url: string }
  | { jenis: "va"; bank: string; nomor: string; url?: string }
  | { jenis: "qris"; teksQr: string; url?: string }
  | { jenis: "ewallet"; nama: string; url: string };

/**
 * Satu baris per percobaan bayar. `referensi` adalah nomor yang kita kirim ke gateway
 * dan unik, sehingga notifikasi yang sama selalu jatuh ke baris yang sama (Aturan 4).
 */
export const pembayaran = pgTable(
  "pembayaran",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pesananId: uuid("pesanan_id")
      .notNull()
      .references(() => pesanan.id, { onDelete: "restrict" }),
    /** Nama adapter: tiruan, midtrans, atau loket (Tahap 3). */
    penyedia: text("penyedia").notNull(),
    metode: metodePembayaran("metode").notNull(),
    nilai: integer("nilai").notNull(),
    referensi: text("referensi").notNull(),
    idTransaksiGateway: text("id_transaksi_gateway"),
    status: statusPembayaran("status").notNull().default("menunggu"),
    instruksi: jsonb("instruksi").$type<InstruksiBayar | null>(),
    kedaluwarsaPada: waktu("kedaluwarsa_pada").notNull(),
    /** Saat sistem ini menerima konfirmasi. */
    lunasPada: waktu("lunas_pada"),
    /** webhook, cek_status, atau loket. Tidak pernah dari halaman peramban (Aturan 3). */
    sumberKonfirmasi: text("sumber_konfirmasi"),
    /**
     * Saat gateway pertama kali melaporkan dana transaksi ini dikembalikan (refund atau chargeback).
     * Statusnya tetap lunas: dananya memang pernah masuk. Keuangan mencocokkannya dengan refund
     * yang tercatat; tiket tidak dibatalkan otomatis.
     */
    dikembalikanGatewayPada: waktu("dikembalikan_gateway_pada"),
    /** Cek status terakhir ke gateway, untuk mengatur jarak antar pemeriksaan. */
    diperiksaPada: waktu("diperiksa_pada"),
    jumlahPeriksa: integer("jumlah_periksa").notNull().default(0),
    /** Petugas loket yang mencatat uang tunai (Aturan 3). Kosong untuk pembayaran lewat gateway. */
    petugasId: uuid("petugas_id").references(() => pengguna.id, { onDelete: "restrict" }),
    ...cap,
  },
  (t) => [
    uniqueIndex("pembayaran_referensi_unik").on(t.referensi),
    // Satu pesanan hanya punya satu percobaan bayar yang masih menunggu.
    uniqueIndex("pembayaran_satu_menunggu").on(t.pesananId).where(sql`status = 'menunggu'`),
    check("pembayaran_nilai_sah", sql`nilai > 0`),
    check("pembayaran_lunas_berwaktu", sql`status <> 'lunas' OR (lunas_pada IS NOT NULL AND sumber_konfirmasi IS NOT NULL)`),
    // Uang tunai hanya dicatat loket, selalu atas nama petugasnya; gateway tidak pernah mencatat tunai.
    check("pembayaran_tunai_loket", sql`(metode = 'tunai') = (penyedia = 'loket') AND (penyedia = 'loket') = (petugas_id IS NOT NULL)`),
    check("pembayaran_sumber_loket", sql`(sumber_konfirmasi = 'loket') IS NOT TRUE OR penyedia = 'loket'`),
    index("pembayaran_pesanan_idx").on(t.pesananId),
    index("pembayaran_lunas_idx").on(t.lunasPada).where(sql`status = 'lunas'`),
    index("pembayaran_petugas_idx").on(t.petugasId, t.lunasPada).where(sql`petugas_id IS NOT NULL`),
    index("pembayaran_menunggu_idx").on(t.diperiksaPada).where(sql`status = 'menunggu'`),
  ],
);

/**
 * Catatan setiap notifikasi yang diterima endpoint webhook, termasuk yang ditolak.
 * Notifikasi berisi sama yang datang lagi tidak menambah baris, hanya menaikkan hitungan.
 */
export const notifikasiPembayaran = pgTable(
  "notifikasi_pembayaran",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    penyedia: text("penyedia").notNull(),
    /** SHA-256 isi mentah. */
    sidik: text("sidik").notNull(),
    referensi: text("referensi"),
    tandaTanganSah: boolean("tanda_tangan_sah").notNull(),
    statusGateway: text("status_gateway"),
    /** diproses, duplikat, diabaikan, ditolak, atau galat. */
    hasil: text("hasil").notNull(),
    keterangan: text("keterangan"),
    jumlahTerima: integer("jumlah_terima").notNull().default(1),
    diterimaPada: waktu("diterima_pada").notNull().defaultNow(),
    terakhirPada: waktu("terakhir_pada").notNull().defaultNow(),
  },
  (t) => [unique("notifikasi_pembayaran_sidik_unik").on(t.penyedia, t.sidik), index("notifikasi_pembayaran_referensi_idx").on(t.referensi)],
);

export const alasanRefund = pgEnum("alasan_refund", ["dibatalkan_penumpang", "dana_terlambat", "bayar_ganda", "dibatalkan_po"]);
export const statusRefund = pgEnum("status_refund", ["menunggu", "diproses", "selesai", "gagal"]);
/** Cara dana dikembalikan, dicatat Keuangan saat refund diselesaikan (O-07). */
export const saluranRefund = pgEnum("saluran_refund", ["transfer_bank", "tunai", "gateway"]);

/**
 * Dana yang harus dikembalikan. Sistem menandai; Keuangan mengirim dananya dan mencatat
 * salurannya (O-07).
 *
 * Refund otomatis (dana terlambat, bayar ganda) paling banyak satu per pembayaran, sehingga
 * notifikasi ganda tidak bisa membuat dua refund. Refund lain boleh lebih dari satu per
 * pembayaran (misalnya satu tiket direfund PO setelah ganti bus, lalu sisanya dibatalkan
 * penumpang); trigger di migrasi SQL menjaga jumlahnya tidak melebihi nilai pembayaran.
 */
export const refund = pgTable(
  "refund",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pesananId: uuid("pesanan_id")
      .notNull()
      .references(() => pesanan.id, { onDelete: "restrict" }),
    pembayaranId: uuid("pembayaran_id")
      .notNull()
      .references(() => pembayaran.id, { onDelete: "restrict" }),
    /** Tiket yang direfund, bila refund hanya untuk satu tiket (ganti bus). Kosong bila untuk seluruh pesanan. */
    tiketId: uuid("tiket_id").references(() => tiket.id, { onDelete: "restrict" }),
    alasan: alasanRefund("alasan").notNull(),
    /** Dasar hitungan: jumlah harga tiket, atau seluruh dana untuk refund 100%. */
    dasar: integer("dasar").notNull(),
    persen: integer("persen").notNull(),
    nilai: integer("nilai").notNull(),
    status: statusRefund("status").notNull().default("menunggu"),
    catatan: text("catatan"),
    saluran: saluranRefund("saluran"),
    /** Nomor bukti transfer, kuitansi, atau id refund di gateway. */
    referensiBukti: text("referensi_bukti"),
    diprosesOleh: uuid("diproses_oleh").references(() => pengguna.id, { onDelete: "set null" }),
    diselesaikanPada: waktu("diselesaikan_pada"),
    ...cap,
  },
  (t) => [
    uniqueIndex("refund_otomatis_unik").on(t.pembayaranId).where(sql`alasan IN ('dana_terlambat', 'bayar_ganda')`),
    check("refund_nilai_sah", sql`persen BETWEEN 0 AND 100 AND dasar >= 0 AND nilai >= 0 AND nilai <= dasar`),
    check("refund_selesai_lengkap", sql`status <> 'selesai' OR (saluran IS NOT NULL AND diselesaikan_pada IS NOT NULL)`),
    index("refund_pembayaran_idx").on(t.pembayaranId),
    index("refund_selesai_idx").on(t.diselesaikanPada).where(sql`status = 'selesai'`),
    index("refund_pesanan_idx").on(t.pesananId),
    index("refund_status_idx").on(t.status),
  ],
);

// ---------------------------------------------------------------------------
// Pengiriman e-tiket dan pemberitahuan
// ---------------------------------------------------------------------------

export const kanalPengiriman = pgEnum("kanal_pengiriman", ["email", "whatsapp", "sms"]);
export const statusPengiriman = pgEnum("status_pengiriman", ["antre", "terkirim", "gagal"]);

/**
 * Satu baris per pesan yang harus sampai: e-tiket dan pemberitahuan ke penumpang.
 * Tiap kanal berdiri sendiri: kegagalan satu
 * kanal tidak menahan kanal lain (PRD "Pengiriman tiket"). SMS dibuat sebagai cadangan
 * ketika WhatsApp gagal.
 */
export const pengiriman = pgTable(
  "pengiriman",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    pesananId: uuid("pesanan_id")
      .notNull()
      .references(() => pesanan.id, { onDelete: "cascade" }),
    kanal: kanalPengiriman("kanal").notNull(),
    /**
     * Isi pesannya: tiket (e-tiket), pemberitahuan perubahan (O-05, O-07): bus_diganti,
     * kursi_diganti, perjalanan_batal, refund_po, refund_selesai, atau pengingat keberangkatan
     * (P-10): pengingat_24, pengingat_3.
     */
    jenis: text("jenis").notNull().default("tiket"),
    /** Bahan isi pemberitahuan, misalnya nomor polisi bus lama dan baru. Tanpa data pribadi. */
    data: jsonb("data").$type<Record<string, string | number | null> | null>(),
    /** otomatis (setelah lunas), kirim_ulang (diminta penumpang), atau cadangan (SMS pengganti WhatsApp). */
    pemicu: text("pemicu").notNull().default("otomatis"),
    tujuan: text("tujuan").notNull(),
    status: statusPengiriman("status").notNull().default("antre"),
    percobaan: integer("percobaan").notNull().default(0),
    /** Kapan boleh dicoba lagi. Kosong setelah terkirim atau menyerah. */
    cobaBerikutPada: waktu("coba_berikut_pada"),
    galatTerakhir: text("galat_terakhir"),
    idPesanPenyedia: text("id_pesan_penyedia"),
    terkirimPada: waktu("terkirim_pada"),
    ...cap,
  },
  (t) => [
    index("pengiriman_pesanan_idx").on(t.pesananId),
    index("pengiriman_antre_idx").on(t.cobaBerikutPada).where(sql`status = 'antre'`),
    // P-10: tiap pengingat paling banyak sekali per pesanan dan kanal, walaupun worker jalan ganda atau terulang.
    uniqueIndex("pengiriman_pengingat_unik").on(t.pesananId, t.jenis, t.kanal).where(sql`jenis IN ('pengingat_24', 'pengingat_3')`),
  ],
);

// ---------------------------------------------------------------------------
// Kas loket dan rekonsiliasi harian (O-07)
// ---------------------------------------------------------------------------

/**
 * Uang tunai hasil penjualan loket yang diterima Keuangan dari seorang petugas, untuk satu
 * tanggal penjualan (WIB). Dibandingkan dengan pembayaran tunai yang dicatat sistem.
 */
export const setoranKas = pgTable(
  "setoran_kas",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    petugasId: uuid("petugas_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    /** Tanggal penjualan yang disetor (WIB), bukan tanggal uangnya diserahkan. */
    tanggal: date("tanggal", { mode: "string" }).notNull(),
    nilai: integer("nilai").notNull(),
    catatan: text("catatan"),
    dicatatOleh: uuid("dicatat_oleh").references(() => pengguna.id, { onDelete: "set null" }),
    dibuatPada: waktu("dibuat_pada").notNull().defaultNow(),
  },
  (t) => [check("setoran_kas_nilai_sah", sql`nilai > 0`), index("setoran_kas_tanggal_idx").on(t.tanggal, t.petugasId)],
);

/**
 * Penutupan rekonsiliasi satu hari (WIB). Hari ditutup setelah uang di gateway, kas loket,
 * dan sistem dibandingkan; selisih yang tersisa wajib diberi penjelasan (PRD "Tujuan":
 * selisih yang belum dijelaskan Rp0).
 */
export const rekonsiliasiHarian = pgTable(
  "rekonsiliasi_harian",
  {
    tanggal: date("tanggal", { mode: "string" }).primaryKey(),
    /**
     * Selisih saat ditutup, rupiah: jumlah nilai mutlak perbedaan per transaksi gateway, dan per
     * petugas antara uang tunai yang dicatat sistem dan setorannya. Nol berarti semuanya cocok.
     */
    selisihGateway: integer("selisih_gateway").notNull(),
    selisihKas: integer("selisih_kas").notNull(),
    penjelasan: text("penjelasan"),
    /** Angka-angka pokok saat ditutup, supaya laporan lama tidak berubah bila data dikoreksi. */
    ringkasan: jsonb("ringkasan").$type<Record<string, number>>().notNull(),
    ditutupOleh: uuid("ditutup_oleh").references(() => pengguna.id, { onDelete: "set null" }),
    ditutupPada: waktu("ditutup_pada").notNull().defaultNow(),
  },
  () => [check("rekonsiliasi_selisih_dijelaskan", sql`(selisih_gateway = 0 AND selisih_kas = 0) OR char_length(btrim(coalesce(penjelasan, ''))) >= 10`)],
);

// ---------------------------------------------------------------------------
// Adapter tiruan (pengembangan dan tes)
// ---------------------------------------------------------------------------

/** Buku besar gateway pembayaran tiruan: keadaan transaksi menurut "gateway", terpisah dari tabel pembayaran. */
export const gatewayTiruan = pgTable("gateway_tiruan", {
  referensi: text("referensi").primaryKey(),
  nilai: integer("nilai").notNull(),
  metode: text("metode").notNull(),
  /** menunggu, lunas, gagal, kedaluwarsa, atau dibatalkan. */
  status: text("status").notNull().default("menunggu"),
  kedaluwarsaPada: waktu("kedaluwarsa_pada").notNull(),
  dibayarPada: waktu("dibayar_pada"),
  dibuatPada: waktu("dibuat_pada").notNull().defaultNow(),
});

/** Kotak keluar adapter pesan tiruan: email, WhatsApp, dan SMS yang "terkirim" saat pengembangan. */
export const pesanTiruan = pgTable(
  "pesan_tiruan",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    kanal: kanalPengiriman("kanal").notNull(),
    tujuan: text("tujuan").notNull(),
    subjek: text("subjek"),
    isi: text("isi").notNull(),
    /** Nama dan ukuran lampiran; isinya tidak disimpan. */
    lampiran: jsonb("lampiran").$type<{ nama: string; tipe: string; ukuran: number }[] | null>(),
    berhasil: boolean("berhasil").notNull(),
    dibuatPada: waktu("dibuat_pada").notNull().defaultNow(),
  },
  (t) => [index("pesan_tiruan_tujuan_idx").on(t.tujuan, t.dibuatPada)],
);

// ---------------------------------------------------------------------------
// Tarif dan aturan layanan
// ---------------------------------------------------------------------------

/**
 * Tarif per pasangan kota berarah, kelas, dan masa berlaku. Bila beberapa baris
 * mencakup tanggal yang sama, baris dengan berlaku_dari paling baru yang dipakai
 * (tarif khusus menimpa tarif dasar).
 */
export const tarif = pgTable(
  "tarif",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    kotaAsalId: integer("kota_asal_id")
      .notNull()
      .references(() => kota.id, { onDelete: "restrict" }),
    kotaTujuanId: integer("kota_tujuan_id")
      .notNull()
      .references(() => kota.id, { onDelete: "restrict" }),
    kelasId: integer("kelas_id")
      .notNull()
      .references(() => kelas.id, { onDelete: "restrict" }),
    /** Rupiah per kursi, bilangan bulat. */
    harga: integer("harga").notNull(),
    berlakuDari: date("berlaku_dari", { mode: "string" }).notNull(),
    berlakuSampai: date("berlaku_sampai", { mode: "string" }),
    ...cap,
  },
  (t) => [
    unique("tarif_pasangan_mulai_unik").on(t.kotaAsalId, t.kotaTujuanId, t.kelasId, t.berlakuDari),
    check("tarif_harga_sah", sql`harga > 0`),
    check("tarif_kota_berbeda", sql`kota_asal_id <> kota_tujuan_id`),
    check("tarif_masa_berlaku_sah", sql`berlaku_sampai IS NULL OR berlaku_sampai >= berlaku_dari`),
    index("tarif_tujuan_idx").on(t.kotaTujuanId),
  ],
);

/** Satu baris saja (id = 1). Semua angka bisa diubah admin tanpa rilis kode. */
export const aturanLayanan = pgTable(
  "aturan_layanan",
  {
    id: smallint("id").primaryKey().default(1),
    menitKunciKursi: integer("menit_kunci_kursi").notNull().default(15),
    hariMasaJual: integer("hari_masa_jual").notNull().default(30),
    menitTutupPenjualanWeb: integer("menit_tutup_penjualan_web").notNull().default(60),
    /** Batas jam sebelum berangkat untuk tingkat refund. */
    jamRefundAtas: integer("jam_refund_atas").notNull().default(48),
    jamRefundBawah: integer("jam_refund_bawah").notNull().default(24),
    persenRefundAtas: integer("persen_refund_atas").notNull().default(90),
    persenRefundTengah: integer("persen_refund_tengah").notNull().default(75),
    persenRefundBawah: integer("persen_refund_bawah").notNull().default(0),
    persenRefundDibatalkanPo: integer("persen_refund_dibatalkan_po").notNull().default(100),
    /** Batas pesanan belum dibayar per kontak dan per perangkat (PRD "Risiko": kursi dikunci massal). */
    maksPesananBelumBayar: integer("maks_pesanan_belum_bayar").notNull().default(2),
    diubahPada: waktu("diubah_pada").notNull().defaultNow(),
    diubahOleh: uuid("diubah_oleh").references(() => pengguna.id, { onDelete: "set null" }),
  },
  () => [
    check("aturan_layanan_satu_baris", sql`id = 1`),
    check("aturan_layanan_kunci_sah", sql`menit_kunci_kursi BETWEEN 1 AND 120`),
    check("aturan_layanan_masa_jual_sah", sql`hari_masa_jual BETWEEN 1 AND 365`),
    check("aturan_layanan_tutup_sah", sql`menit_tutup_penjualan_web BETWEEN 0 AND 1440`),
    check("aturan_layanan_jam_refund_sah", sql`jam_refund_bawah >= 0 AND jam_refund_atas > jam_refund_bawah`),
    check(
      "aturan_layanan_persen_sah",
      sql`persen_refund_atas BETWEEN 0 AND 100 AND persen_refund_tengah BETWEEN 0 AND 100 AND persen_refund_bawah BETWEEN 0 AND 100 AND persen_refund_dibatalkan_po BETWEEN 0 AND 100`,
    ),
    check("aturan_layanan_belum_bayar_sah", sql`maks_pesanan_belum_bayar BETWEEN 1 AND 20`),
  ],
);

/** Pengecualian masa jual per pasangan kota berarah, misalnya Kualanamu-Medan 1 hari. */
export const masaJualKhusus = pgTable(
  "masa_jual_khusus",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    kotaAsalId: integer("kota_asal_id")
      .notNull()
      .references(() => kota.id, { onDelete: "restrict" }),
    kotaTujuanId: integer("kota_tujuan_id")
      .notNull()
      .references(() => kota.id, { onDelete: "restrict" }),
    hari: integer("hari").notNull(),
  },
  (t) => [
    unique("masa_jual_khusus_pasangan_unik").on(t.kotaAsalId, t.kotaTujuanId),
    check("masa_jual_khusus_hari_sah", sql`hari BETWEEN 1 AND 365`),
    check("masa_jual_khusus_kota_berbeda", sql`kota_asal_id <> kota_tujuan_id`),
  ],
);

// ---------------------------------------------------------------------------
// Pemantauan (Tahap 4)
// ---------------------------------------------------------------------------

/**
 * Hal yang perlu dilihat orang: webhook ditolak atau gagal diproses, pesan ke penumpang yang
 * menyerah, tugas worker yang gagal, galat server. Kejadian yang sama selama belum ditangani
 * hanya menambah hitungan, tidak membuat baris baru. Tanpa data pribadi: `ringkasan` dan
 * `data` hanya memuat kode booking, nama tugas, nama penyedia, dan pesan galat yang sudah disaring.
 */
export const peringatan = pgTable(
  "peringatan",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    jenis: text("jenis").notNull(),
    /** Pembeda di dalam satu jenis, misalnya nama penyedia, nama tugas, atau kode booking. */
    kunci: text("kunci").notNull(),
    tingkat: text("tingkat").notNull(),
    ringkasan: text("ringkasan").notNull(),
    data: jsonb("data").$type<Record<string, string | number | boolean | null> | null>(),
    jumlah: integer("jumlah").notNull().default(1),
    pertamaPada: waktu("pertama_pada").notNull().defaultNow(),
    terakhirPada: waktu("terakhir_pada").notNull().defaultNow(),
    status: text("status").notNull().default("baru"),
    ditanganiOleh: uuid("ditangani_oleh").references(() => pengguna.id, { onDelete: "set null" }),
    ditanganiPada: waktu("ditangani_pada"),
    catatan: text("catatan"),
    /** Kapan terakhir diteruskan ke saluran peringatan (ADAPTER_PERINGATAN). */
    diberitahukanPada: waktu("diberitahukan_pada"),
  },
  (t) => [
    check("peringatan_tingkat_sah", sql`tingkat IN ('tinggi', 'sedang')`),
    check("peringatan_status_sah", sql`status IN ('baru', 'ditangani')`),
    check("peringatan_jumlah_sah", sql`jumlah >= 1`),
    check("peringatan_ditangani_lengkap", sql`(status = 'ditangani') = (ditangani_pada IS NOT NULL)`),
    uniqueIndex("peringatan_terbuka_unik").on(t.jenis, t.kunci).where(sql`status = 'baru'`),
    index("peringatan_status_idx").on(t.status, t.terakhirPada),
  ],
);

/** Satu baris per tugas worker: kapan terakhir selesai dan kapan terakhir gagal. Dibaca /api/sehat/worker dan halaman pemantauan. */
export const detakWorker = pgTable("detak_worker", {
  tugas: text("tugas").primaryKey(),
  tiapDetik: integer("tiap_detik").notNull(),
  terakhirSelesaiPada: waktu("terakhir_selesai_pada"),
  terakhirGagalPada: waktu("terakhir_gagal_pada"),
  galatTerakhir: text("galat_terakhir"),
  lamaMs: integer("lama_ms"),
  diubahPada: waktu("diubah_pada").notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Log audit
// ---------------------------------------------------------------------------

/** Hanya bisa ditambah. Trigger di migrasi SQL menolak UPDATE dan DELETE. */
export const logAudit = pgTable(
  "log_audit",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    waktu: waktu("waktu").notNull().defaultNow(),
    /** Kosong untuk aksi sistem (worker, seed). */
    pelakuId: uuid("pelaku_id").references(() => pengguna.id, { onDelete: "set null" }),
    /** Salinan nama dan peran saat kejadian, supaya log tetap terbaca bila akun berubah. */
    pelakuNama: text("pelaku_nama").notNull(),
    pelakuPeran: text("pelaku_peran").notNull(),
    aksi: text("aksi").notNull(),
    entitas: text("entitas").notNull(),
    entitasId: text("entitas_id"),
    ringkasan: text("ringkasan").notNull(),
    sebelum: jsonb("sebelum").$type<Record<string, unknown> | null>(),
    sesudah: jsonb("sesudah").$type<Record<string, unknown> | null>(),
    alamatIp: text("alamat_ip"),
  },
  (t) => [
    index("log_audit_waktu_idx").on(t.waktu),
    index("log_audit_entitas_idx").on(t.entitas, t.entitasId),
    index("log_audit_pelaku_idx").on(t.pelakuId),
  ],
);

// ---------------------------------------------------------------------------
// Tipe turunan
// ---------------------------------------------------------------------------

export type Peran = (typeof peranPengguna.enumValues)[number];
export type Peringatan = typeof peringatan.$inferSelect;
export type DetakWorker = typeof detakWorker.$inferSelect;
export type Pengguna = typeof pengguna.$inferSelect;
export type Kota = typeof kota.$inferSelect;
export type TitikNaik = typeof titikNaik.$inferSelect;
export type Rute = typeof rute.$inferSelect;
export type RuteKota = typeof ruteKota.$inferSelect;
export type Kelas = typeof kelas.$inferSelect;
export type DenahKursi = typeof denahKursi.$inferSelect;
export type Kursi = typeof kursi.$inferSelect;
export type Bus = typeof bus.$inferSelect;
export type Jadwal = typeof jadwal.$inferSelect;
export type Perjalanan = typeof perjalanan.$inferSelect;
export type PerjalananKota = typeof perjalananKota.$inferSelect;
export type Tiket = typeof tiket.$inferSelect;
export type StatusTiket = (typeof statusTiket.enumValues)[number];
export type Pesanan = typeof pesanan.$inferSelect;
export type StatusPesanan = (typeof statusPesanan.enumValues)[number];
export type Pembayaran = typeof pembayaran.$inferSelect;
export type StatusPembayaran = (typeof statusPembayaran.enumValues)[number];
export type MetodePembayaran = (typeof metodePembayaran.enumValues)[number];
export type Refund = typeof refund.$inferSelect;
export type AlasanRefund = (typeof alasanRefund.enumValues)[number];
export type Pengiriman = typeof pengiriman.$inferSelect;
export type KanalPengiriman = (typeof kanalPengiriman.enumValues)[number];
export type Tarif = typeof tarif.$inferSelect;
export type AturanLayanan = typeof aturanLayanan.$inferSelect;
export type LogAudit = typeof logAudit.$inferSelect;
export type StatusNaik = (typeof statusNaik.enumValues)[number];
export type StatusRefund = (typeof statusRefund.enumValues)[number];
export type SaluranRefund = (typeof saluranRefund.enumValues)[number];
export type SetoranKas = typeof setoranKas.$inferSelect;
export type RekonsiliasiHarian = typeof rekonsiliasiHarian.$inferSelect;
