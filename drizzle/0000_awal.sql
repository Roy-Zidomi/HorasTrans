CREATE TYPE "public"."peran_pengguna" AS ENUM('penumpang', 'loket', 'kru', 'admin', 'keuangan');--> statement-breakpoint
CREATE TYPE "public"."status_perjalanan" AS ENUM('terjadwal', 'dibatalkan');--> statement-breakpoint
CREATE TYPE "public"."status_tiket" AS ENUM('terkunci', 'terjual', 'kedaluwarsa', 'dibatalkan');--> statement-breakpoint
CREATE TYPE "public"."tahap_tantangan" AS ENUM('ganti_sandi', 'daftar_totp', 'totp', 'kode_baru');--> statement-breakpoint
CREATE TABLE "aturan_layanan" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"menit_kunci_kursi" integer DEFAULT 15 NOT NULL,
	"hari_masa_jual" integer DEFAULT 30 NOT NULL,
	"menit_tutup_penjualan_web" integer DEFAULT 60 NOT NULL,
	"jam_refund_atas" integer DEFAULT 48 NOT NULL,
	"jam_refund_bawah" integer DEFAULT 24 NOT NULL,
	"persen_refund_atas" integer DEFAULT 90 NOT NULL,
	"persen_refund_tengah" integer DEFAULT 75 NOT NULL,
	"persen_refund_bawah" integer DEFAULT 0 NOT NULL,
	"persen_refund_dibatalkan_po" integer DEFAULT 100 NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_oleh" uuid,
	CONSTRAINT "aturan_layanan_satu_baris" CHECK (id = 1),
	CONSTRAINT "aturan_layanan_kunci_sah" CHECK (menit_kunci_kursi BETWEEN 1 AND 120),
	CONSTRAINT "aturan_layanan_masa_jual_sah" CHECK (hari_masa_jual BETWEEN 1 AND 365),
	CONSTRAINT "aturan_layanan_tutup_sah" CHECK (menit_tutup_penjualan_web BETWEEN 0 AND 1440),
	CONSTRAINT "aturan_layanan_jam_refund_sah" CHECK (jam_refund_bawah >= 0 AND jam_refund_atas > jam_refund_bawah),
	CONSTRAINT "aturan_layanan_persen_sah" CHECK (persen_refund_atas BETWEEN 0 AND 100 AND persen_refund_tengah BETWEEN 0 AND 100 AND persen_refund_bawah BETWEEN 0 AND 100 AND persen_refund_dibatalkan_po BETWEEN 0 AND 100)
);
--> statement-breakpoint
CREATE TABLE "batas_laju" (
	"kunci" text PRIMARY KEY NOT NULL,
	"jumlah" integer NOT NULL,
	"mulai_pada" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bus" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "bus_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"nomor_polisi" text NOT NULL,
	"kelas_id" integer NOT NULL,
	"denah_id" integer NOT NULL,
	"aktif" boolean DEFAULT true NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "denah_kursi" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "denah_kursi_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"nama" text NOT NULL,
	"jumlah_baris" integer NOT NULL,
	"jumlah_kolom" integer NOT NULL,
	"aktif" boolean DEFAULT true NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "denah_kursi_ukuran_sah" CHECK (jumlah_baris BETWEEN 1 AND 30 AND jumlah_kolom BETWEEN 1 AND 8)
);
--> statement-breakpoint
CREATE TABLE "jadwal" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "jadwal_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"rute_id" integer NOT NULL,
	"nama" text NOT NULL,
	"jam_berangkat" time NOT NULL,
	"hari_operasi" smallint[] NOT NULL,
	"berlaku_dari" date NOT NULL,
	"berlaku_sampai" date,
	"aktif" boolean DEFAULT true NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jadwal_masa_berlaku_sah" CHECK (berlaku_sampai IS NULL OR berlaku_sampai >= berlaku_dari),
	CONSTRAINT "jadwal_hari_operasi_sah" CHECK (cardinality(hari_operasi) BETWEEN 1 AND 7 AND hari_operasi <@ ARRAY[1,2,3,4,5,6,7]::smallint[])
);
--> statement-breakpoint
CREATE TABLE "jadwal_bus" (
	"jadwal_id" integer NOT NULL,
	"urutan" integer NOT NULL,
	"bus_id" integer NOT NULL,
	CONSTRAINT "jadwal_bus_jadwal_id_urutan_pk" PRIMARY KEY("jadwal_id","urutan"),
	CONSTRAINT "jadwal_bus_bus_unik" UNIQUE("jadwal_id","bus_id")
);
--> statement-breakpoint
CREATE TABLE "kelas" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "kelas_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"nama" text NOT NULL,
	"aktif" boolean DEFAULT true NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kode_pemulihan" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "kode_pemulihan_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"pengguna_id" uuid NOT NULL,
	"kode_hash" text NOT NULL,
	"dipakai_pada" timestamp with time zone,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kota" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "kota_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"nama" text NOT NULL,
	"aktif" boolean DEFAULT true NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kursi" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "kursi_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"denah_id" integer NOT NULL,
	"nomor" text NOT NULL,
	"baris" integer NOT NULL,
	"kolom" integer NOT NULL,
	CONSTRAINT "kursi_nomor_unik" UNIQUE("denah_id","nomor"),
	CONSTRAINT "kursi_posisi_unik" UNIQUE("denah_id","baris","kolom"),
	CONSTRAINT "kursi_nomor_sah" CHECK (nomor = upper(btrim(nomor)) AND char_length(nomor) BETWEEN 1 AND 4),
	CONSTRAINT "kursi_posisi_sah" CHECK (baris >= 0 AND kolom >= 0)
);
--> statement-breakpoint
CREATE TABLE "log_audit" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "log_audit_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"waktu" timestamp with time zone DEFAULT now() NOT NULL,
	"pelaku_id" uuid,
	"pelaku_nama" text NOT NULL,
	"pelaku_peran" text NOT NULL,
	"aksi" text NOT NULL,
	"entitas" text NOT NULL,
	"entitas_id" text,
	"ringkasan" text NOT NULL,
	"sebelum" jsonb,
	"sesudah" jsonb,
	"alamat_ip" text
);
--> statement-breakpoint
CREATE TABLE "masa_jual_khusus" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "masa_jual_khusus_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"kota_asal_id" integer NOT NULL,
	"kota_tujuan_id" integer NOT NULL,
	"hari" integer NOT NULL,
	CONSTRAINT "masa_jual_khusus_pasangan_unik" UNIQUE("kota_asal_id","kota_tujuan_id"),
	CONSTRAINT "masa_jual_khusus_hari_sah" CHECK (hari BETWEEN 1 AND 365),
	CONSTRAINT "masa_jual_khusus_kota_berbeda" CHECK (kota_asal_id <> kota_tujuan_id)
);
--> statement-breakpoint
CREATE TABLE "pengguna" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nama" text NOT NULL,
	"email" text NOT NULL,
	"telepon" text,
	"kata_sandi_hash" text,
	"peran" "peran_pengguna" DEFAULT 'penumpang' NOT NULL,
	"kota_tugas_id" integer,
	"aktif" boolean DEFAULT true NOT NULL,
	"wajib_ganti_sandi" boolean DEFAULT false NOT NULL,
	"totp_rahasia" text,
	"totp_aktif_pada" timestamp with time zone,
	"totp_langkah_terakhir" bigint,
	"versi_sesi" integer DEFAULT 1 NOT NULL,
	"gagal_masuk" integer DEFAULT 0 NOT NULL,
	"terkunci_sampai" timestamp with time zone,
	"masuk_terakhir_pada" timestamp with time zone,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pengguna_email_huruf_kecil" CHECK (email = lower(btrim(email)))
);
--> statement-breakpoint
CREATE TABLE "perjalanan" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "perjalanan_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"jadwal_id" integer NOT NULL,
	"rute_id" integer NOT NULL,
	"bus_id" integer NOT NULL,
	"tanggal" date NOT NULL,
	"berangkat_pada" timestamp with time zone NOT NULL,
	"tiba_pada" timestamp with time zone NOT NULL,
	"status" "status_perjalanan" DEFAULT 'terjadwal' NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "perjalanan_jadwal_tanggal_unik" UNIQUE("jadwal_id","tanggal"),
	CONSTRAINT "perjalanan_waktu_sah" CHECK (tiba_pada > berangkat_pada)
);
--> statement-breakpoint
CREATE TABLE "perjalanan_kota" (
	"perjalanan_id" integer NOT NULL,
	"urutan" integer NOT NULL,
	"kota_id" integer NOT NULL,
	"tiba_pada" timestamp with time zone,
	"berangkat_pada" timestamp with time zone,
	CONSTRAINT "perjalanan_kota_perjalanan_id_urutan_pk" PRIMARY KEY("perjalanan_id","urutan"),
	CONSTRAINT "perjalanan_kota_waktu_sah" CHECK (tiba_pada IS NOT NULL OR berangkat_pada IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "rute" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "rute_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"nama" text NOT NULL,
	"aktif" boolean DEFAULT true NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rute_kota" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "rute_kota_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"rute_id" integer NOT NULL,
	"urutan" integer NOT NULL,
	"kota_id" integer NOT NULL,
	"menit_tempuh" integer DEFAULT 0 NOT NULL,
	"menit_singgah" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rute_kota_urutan_unik" UNIQUE("rute_id","urutan"),
	CONSTRAINT "rute_kota_kota_unik" UNIQUE("rute_id","kota_id"),
	CONSTRAINT "rute_kota_urutan_sah" CHECK (urutan >= 0),
	CONSTRAINT "rute_kota_singgah_sah" CHECK (menit_singgah >= 0),
	CONSTRAINT "rute_kota_tempuh_sah" CHECK ((urutan = 0 AND menit_tempuh = 0) OR (urutan > 0 AND menit_tempuh > 0))
);
--> statement-breakpoint
CREATE TABLE "tantangan_masuk" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"pengguna_id" uuid NOT NULL,
	"tahap" "tahap_tantangan" NOT NULL,
	"rahasia_sementara" text,
	"percobaan" integer DEFAULT 0 NOT NULL,
	"lulus_pada" timestamp with time zone,
	"dipakai_pada" timestamp with time zone,
	"kedaluwarsa_pada" timestamp with time zone NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tarif" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "tarif_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"kota_asal_id" integer NOT NULL,
	"kota_tujuan_id" integer NOT NULL,
	"kelas_id" integer NOT NULL,
	"harga" integer NOT NULL,
	"berlaku_dari" date NOT NULL,
	"berlaku_sampai" date,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tarif_pasangan_mulai_unik" UNIQUE("kota_asal_id","kota_tujuan_id","kelas_id","berlaku_dari"),
	CONSTRAINT "tarif_harga_sah" CHECK (harga > 0),
	CONSTRAINT "tarif_kota_berbeda" CHECK (kota_asal_id <> kota_tujuan_id),
	CONSTRAINT "tarif_masa_berlaku_sah" CHECK (berlaku_sampai IS NULL OR berlaku_sampai >= berlaku_dari)
);
--> statement-breakpoint
CREATE TABLE "tiket" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"perjalanan_id" integer NOT NULL,
	"nomor_kursi" text NOT NULL,
	"urutan_naik" integer NOT NULL,
	"urutan_turun" integer NOT NULL,
	"ruas" "int4range" GENERATED ALWAYS AS (int4range(urutan_naik, urutan_turun)) STORED NOT NULL,
	"status" "status_tiket" DEFAULT 'terkunci' NOT NULL,
	"kunci_kedaluwarsa_pada" timestamp with time zone,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tiket_ruas_sah" CHECK (urutan_naik >= 0 AND urutan_turun > urutan_naik),
	CONSTRAINT "tiket_nomor_kursi_sah" CHECK (nomor_kursi = upper(btrim(nomor_kursi)) AND char_length(nomor_kursi) BETWEEN 1 AND 4)
);
--> statement-breakpoint
CREATE TABLE "titik_naik" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "titik_naik_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"kota_id" integer NOT NULL,
	"nama" text NOT NULL,
	"alamat" text NOT NULL,
	"lintang" numeric(9, 6),
	"bujur" numeric(9, 6),
	"aktif" boolean DEFAULT true NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "titik_naik_peta_sah" CHECK ((lintang IS NULL AND bujur IS NULL) OR (lintang BETWEEN -90 AND 90 AND bujur BETWEEN -180 AND 180))
);
--> statement-breakpoint
ALTER TABLE "aturan_layanan" ADD CONSTRAINT "aturan_layanan_diubah_oleh_pengguna_id_fk" FOREIGN KEY ("diubah_oleh") REFERENCES "public"."pengguna"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bus" ADD CONSTRAINT "bus_kelas_id_kelas_id_fk" FOREIGN KEY ("kelas_id") REFERENCES "public"."kelas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bus" ADD CONSTRAINT "bus_denah_id_denah_kursi_id_fk" FOREIGN KEY ("denah_id") REFERENCES "public"."denah_kursi"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jadwal" ADD CONSTRAINT "jadwal_rute_id_rute_id_fk" FOREIGN KEY ("rute_id") REFERENCES "public"."rute"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jadwal_bus" ADD CONSTRAINT "jadwal_bus_jadwal_id_jadwal_id_fk" FOREIGN KEY ("jadwal_id") REFERENCES "public"."jadwal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jadwal_bus" ADD CONSTRAINT "jadwal_bus_bus_id_bus_id_fk" FOREIGN KEY ("bus_id") REFERENCES "public"."bus"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kode_pemulihan" ADD CONSTRAINT "kode_pemulihan_pengguna_id_pengguna_id_fk" FOREIGN KEY ("pengguna_id") REFERENCES "public"."pengguna"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kursi" ADD CONSTRAINT "kursi_denah_id_denah_kursi_id_fk" FOREIGN KEY ("denah_id") REFERENCES "public"."denah_kursi"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "log_audit" ADD CONSTRAINT "log_audit_pelaku_id_pengguna_id_fk" FOREIGN KEY ("pelaku_id") REFERENCES "public"."pengguna"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "masa_jual_khusus" ADD CONSTRAINT "masa_jual_khusus_kota_asal_id_kota_id_fk" FOREIGN KEY ("kota_asal_id") REFERENCES "public"."kota"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "masa_jual_khusus" ADD CONSTRAINT "masa_jual_khusus_kota_tujuan_id_kota_id_fk" FOREIGN KEY ("kota_tujuan_id") REFERENCES "public"."kota"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pengguna" ADD CONSTRAINT "pengguna_kota_tugas_id_kota_id_fk" FOREIGN KEY ("kota_tugas_id") REFERENCES "public"."kota"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perjalanan" ADD CONSTRAINT "perjalanan_jadwal_id_jadwal_id_fk" FOREIGN KEY ("jadwal_id") REFERENCES "public"."jadwal"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perjalanan" ADD CONSTRAINT "perjalanan_rute_id_rute_id_fk" FOREIGN KEY ("rute_id") REFERENCES "public"."rute"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perjalanan" ADD CONSTRAINT "perjalanan_bus_id_bus_id_fk" FOREIGN KEY ("bus_id") REFERENCES "public"."bus"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perjalanan_kota" ADD CONSTRAINT "perjalanan_kota_perjalanan_id_perjalanan_id_fk" FOREIGN KEY ("perjalanan_id") REFERENCES "public"."perjalanan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perjalanan_kota" ADD CONSTRAINT "perjalanan_kota_kota_id_kota_id_fk" FOREIGN KEY ("kota_id") REFERENCES "public"."kota"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rute_kota" ADD CONSTRAINT "rute_kota_rute_id_rute_id_fk" FOREIGN KEY ("rute_id") REFERENCES "public"."rute"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rute_kota" ADD CONSTRAINT "rute_kota_kota_id_kota_id_fk" FOREIGN KEY ("kota_id") REFERENCES "public"."kota"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tantangan_masuk" ADD CONSTRAINT "tantangan_masuk_pengguna_id_pengguna_id_fk" FOREIGN KEY ("pengguna_id") REFERENCES "public"."pengguna"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tarif" ADD CONSTRAINT "tarif_kota_asal_id_kota_id_fk" FOREIGN KEY ("kota_asal_id") REFERENCES "public"."kota"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tarif" ADD CONSTRAINT "tarif_kota_tujuan_id_kota_id_fk" FOREIGN KEY ("kota_tujuan_id") REFERENCES "public"."kota"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tarif" ADD CONSTRAINT "tarif_kelas_id_kelas_id_fk" FOREIGN KEY ("kelas_id") REFERENCES "public"."kelas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tiket" ADD CONSTRAINT "tiket_perjalanan_id_perjalanan_id_fk" FOREIGN KEY ("perjalanan_id") REFERENCES "public"."perjalanan"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tiket" ADD CONSTRAINT "tiket_kota_naik_fk" FOREIGN KEY ("perjalanan_id","urutan_naik") REFERENCES "public"."perjalanan_kota"("perjalanan_id","urutan") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tiket" ADD CONSTRAINT "tiket_kota_turun_fk" FOREIGN KEY ("perjalanan_id","urutan_turun") REFERENCES "public"."perjalanan_kota"("perjalanan_id","urutan") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "titik_naik" ADD CONSTRAINT "titik_naik_kota_id_kota_id_fk" FOREIGN KEY ("kota_id") REFERENCES "public"."kota"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bus_nomor_polisi_unik" ON "bus" USING btree ("nomor_polisi");--> statement-breakpoint
CREATE INDEX "bus_denah_idx" ON "bus" USING btree ("denah_id");--> statement-breakpoint
CREATE UNIQUE INDEX "denah_kursi_nama_unik" ON "denah_kursi" USING btree (lower("nama"));--> statement-breakpoint
CREATE INDEX "jadwal_rute_idx" ON "jadwal" USING btree ("rute_id");--> statement-breakpoint
CREATE INDEX "jadwal_bus_bus_idx" ON "jadwal_bus" USING btree ("bus_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kelas_nama_unik" ON "kelas" USING btree (lower("nama"));--> statement-breakpoint
CREATE INDEX "kode_pemulihan_pengguna_idx" ON "kode_pemulihan" USING btree ("pengguna_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kota_nama_unik" ON "kota" USING btree (lower("nama"));--> statement-breakpoint
CREATE INDEX "log_audit_waktu_idx" ON "log_audit" USING btree ("waktu");--> statement-breakpoint
CREATE INDEX "log_audit_entitas_idx" ON "log_audit" USING btree ("entitas","entitas_id");--> statement-breakpoint
CREATE INDEX "log_audit_pelaku_idx" ON "log_audit" USING btree ("pelaku_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pengguna_email_unik" ON "pengguna" USING btree ("email");--> statement-breakpoint
CREATE INDEX "pengguna_peran_idx" ON "pengguna" USING btree ("peran","aktif");--> statement-breakpoint
CREATE INDEX "perjalanan_tanggal_idx" ON "perjalanan" USING btree ("tanggal");--> statement-breakpoint
CREATE INDEX "perjalanan_rute_tanggal_idx" ON "perjalanan" USING btree ("rute_id","tanggal");--> statement-breakpoint
CREATE INDEX "perjalanan_bus_idx" ON "perjalanan" USING btree ("bus_id","berangkat_pada");--> statement-breakpoint
CREATE INDEX "perjalanan_kota_kota_idx" ON "perjalanan_kota" USING btree ("kota_id","berangkat_pada");--> statement-breakpoint
CREATE UNIQUE INDEX "rute_nama_unik" ON "rute" USING btree (lower("nama"));--> statement-breakpoint
CREATE INDEX "rute_kota_kota_idx" ON "rute_kota" USING btree ("kota_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tantangan_masuk_token_unik" ON "tantangan_masuk" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "tantangan_masuk_kedaluwarsa_idx" ON "tantangan_masuk" USING btree ("kedaluwarsa_pada");--> statement-breakpoint
CREATE INDEX "tarif_tujuan_idx" ON "tarif" USING btree ("kota_tujuan_id");--> statement-breakpoint
CREATE INDEX "tiket_perjalanan_status_idx" ON "tiket" USING btree ("perjalanan_id","status");--> statement-breakpoint
CREATE INDEX "tiket_kunci_idx" ON "tiket" USING btree ("kunci_kedaluwarsa_pada") WHERE status = 'terkunci';--> statement-breakpoint
CREATE UNIQUE INDEX "titik_naik_nama_unik" ON "titik_naik" USING btree ("kota_id",lower("nama"));