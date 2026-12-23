/**
 * Skema basis data Tahap 1 (Fondasi).
 *
 * Nama tabel dan kolom memakai istilah PRD (bahasa Indonesia) supaya data bisa
 * dibaca langsung oleh tim PO. Batasan yang tidak bisa dinyatakan Drizzle
 * (exclusion constraint, trigger) ada di migrasi SQL mentah:
 * drizzle/0001_batasan_khusus.sql.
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
    gagalMasuk: integer("gagal_masuk").notNull().default(0),
    terkunciSampai: waktu("terkunci_sampai"),
    masukTerakhirPada: waktu("masuk_terakhir_pada"),
    ...cap,
  },
  (t) => [
    uniqueIndex("pengguna_email_unik").on(t.email),
    check("pengguna_email_huruf_kecil", sql`email = lower(btrim(email))`),
    index("pengguna_peran_idx").on(t.peran, t.aktif),
  ],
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
    ...cap,
  },
  (t) => [
    unique("perjalanan_jadwal_tanggal_unik").on(t.jadwalId, t.tanggal),
    check("perjalanan_waktu_sah", sql`tiba_pada > berangkat_pada`),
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

// ---------------------------------------------------------------------------
// Tiket: persediaan kursi per ruas
// ---------------------------------------------------------------------------

export const statusTiket = pgEnum("status_tiket", ["terkunci", "terjual", "kedaluwarsa", "dibatalkan"]);

/**
 * Tahap 1 hanya memuat kolom persediaan kursi. Tahap 2 menambah pesanan,
 * nama penumpang, harga, token QR, dan titik naik.
 *
 * Batasan utama (di migrasi SQL mentah): untuk status terkunci dan terjual,
 * tidak boleh ada dua baris dengan perjalanan dan kursi yang sama yang ruasnya
 * tumpang tindih.
 */
export const tiket = pgTable(
  "tiket",
  {
    id: uuid("id").primaryKey().defaultRandom(),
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
    status: statusTiket("status").notNull().default("terkunci"),
    /** Batas kunci kursi. Diisi saat status terkunci. */
    kunciKedaluwarsaPada: waktu("kunci_kedaluwarsa_pada"),
    ...cap,
  },
  (t) => [
    check("tiket_ruas_sah", sql`urutan_naik >= 0 AND urutan_turun > urutan_naik`),
    check("tiket_nomor_kursi_sah", sql`nomor_kursi = upper(btrim(nomor_kursi)) AND char_length(nomor_kursi) BETWEEN 1 AND 4`),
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
    index("tiket_perjalanan_status_idx").on(t.perjalananId, t.status),
    index("tiket_kunci_idx").on(t.kunciKedaluwarsaPada).where(sql`status = 'terkunci'`),
  ],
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
export type Tarif = typeof tarif.$inferSelect;
export type AturanLayanan = typeof aturanLayanan.$inferSelect;
export type LogAudit = typeof logAudit.$inferSelect;
