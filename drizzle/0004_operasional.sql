CREATE TYPE "public"."saluran_refund" AS ENUM('transfer_bank', 'tunai', 'gateway');--> statement-breakpoint
CREATE TYPE "public"."status_naik" AS ENUM('belum', 'naik', 'tidak_hadir');--> statement-breakpoint
CREATE TABLE "penugasan_kru" (
	"perjalanan_id" integer NOT NULL,
	"pengguna_id" uuid NOT NULL,
	"ditugaskan_oleh" uuid,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "penugasan_kru_perjalanan_id_pengguna_id_pk" PRIMARY KEY("perjalanan_id","pengguna_id")
);
--> statement-breakpoint
CREATE TABLE "pindai" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "pindai_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"perjalanan_id" integer NOT NULL,
	"tiket_id" uuid,
	"kru_id" uuid,
	"cara" text NOT NULL,
	"hasil" text NOT NULL,
	"alasan" text,
	"waktu" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pindai_cara_sah" CHECK (cara IN ('qr', 'manual')),
	CONSTRAINT "pindai_hasil_sah" CHECK (hasil IN ('naik', 'ditolak', 'tidak_hadir', 'batal_tanda')),
	CONSTRAINT "pindai_tolak_beralasan" CHECK ((hasil = 'ditolak') = (alasan IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "rekonsiliasi_harian" (
	"tanggal" date PRIMARY KEY NOT NULL,
	"selisih_gateway" integer NOT NULL,
	"selisih_kas" integer NOT NULL,
	"penjelasan" text,
	"ringkasan" jsonb NOT NULL,
	"ditutup_oleh" uuid,
	"ditutup_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rekonsiliasi_selisih_dijelaskan" CHECK ((selisih_gateway = 0 AND selisih_kas = 0) OR char_length(btrim(coalesce(penjelasan, ''))) >= 10)
);
--> statement-breakpoint
CREATE TABLE "setoran_kas" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "setoran_kas_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"petugas_id" uuid NOT NULL,
	"tanggal" date NOT NULL,
	"nilai" integer NOT NULL,
	"catatan" text,
	"dicatat_oleh" uuid,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "setoran_kas_nilai_sah" CHECK (nilai > 0)
);
--> statement-breakpoint
ALTER TABLE "refund" DROP CONSTRAINT "refund_pembayaran_unik";--> statement-breakpoint
ALTER TABLE "pesanan" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "pembayaran" ADD COLUMN "petugas_id" uuid;--> statement-breakpoint
ALTER TABLE "pengiriman" ADD COLUMN "jenis" text DEFAULT 'tiket' NOT NULL;--> statement-breakpoint
ALTER TABLE "pengiriman" ADD COLUMN "data" jsonb;--> statement-breakpoint
ALTER TABLE "perjalanan" ADD COLUMN "bus_manual" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "perjalanan" ADD COLUMN "dibatalkan_pada" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "perjalanan" ADD COLUMN "alasan_batal" text;--> statement-breakpoint
ALTER TABLE "pesanan" ADD COLUMN "petugas_id" uuid;--> statement-breakpoint
ALTER TABLE "refund" ADD COLUMN "tiket_id" uuid;--> statement-breakpoint
ALTER TABLE "refund" ADD COLUMN "saluran" "saluran_refund";--> statement-breakpoint
ALTER TABLE "refund" ADD COLUMN "referensi_bukti" text;--> statement-breakpoint
ALTER TABLE "refund" ADD COLUMN "diproses_oleh" uuid;--> statement-breakpoint
ALTER TABLE "tiket" ADD COLUMN "status_naik" "status_naik" DEFAULT 'belum' NOT NULL;--> statement-breakpoint
ALTER TABLE "tiket" ADD COLUMN "naik_pada" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "penugasan_kru" ADD CONSTRAINT "penugasan_kru_perjalanan_id_perjalanan_id_fk" FOREIGN KEY ("perjalanan_id") REFERENCES "public"."perjalanan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "penugasan_kru" ADD CONSTRAINT "penugasan_kru_pengguna_id_pengguna_id_fk" FOREIGN KEY ("pengguna_id") REFERENCES "public"."pengguna"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "penugasan_kru" ADD CONSTRAINT "penugasan_kru_ditugaskan_oleh_pengguna_id_fk" FOREIGN KEY ("ditugaskan_oleh") REFERENCES "public"."pengguna"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pindai" ADD CONSTRAINT "pindai_perjalanan_id_perjalanan_id_fk" FOREIGN KEY ("perjalanan_id") REFERENCES "public"."perjalanan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pindai" ADD CONSTRAINT "pindai_tiket_id_tiket_id_fk" FOREIGN KEY ("tiket_id") REFERENCES "public"."tiket"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pindai" ADD CONSTRAINT "pindai_kru_id_pengguna_id_fk" FOREIGN KEY ("kru_id") REFERENCES "public"."pengguna"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rekonsiliasi_harian" ADD CONSTRAINT "rekonsiliasi_harian_ditutup_oleh_pengguna_id_fk" FOREIGN KEY ("ditutup_oleh") REFERENCES "public"."pengguna"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setoran_kas" ADD CONSTRAINT "setoran_kas_petugas_id_pengguna_id_fk" FOREIGN KEY ("petugas_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setoran_kas" ADD CONSTRAINT "setoran_kas_dicatat_oleh_pengguna_id_fk" FOREIGN KEY ("dicatat_oleh") REFERENCES "public"."pengguna"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "penugasan_kru_pengguna_idx" ON "penugasan_kru" USING btree ("pengguna_id");--> statement-breakpoint
CREATE INDEX "pindai_perjalanan_idx" ON "pindai" USING btree ("perjalanan_id","waktu");--> statement-breakpoint
CREATE INDEX "pindai_tiket_idx" ON "pindai" USING btree ("tiket_id");--> statement-breakpoint
CREATE INDEX "setoran_kas_tanggal_idx" ON "setoran_kas" USING btree ("tanggal","petugas_id");--> statement-breakpoint
ALTER TABLE "pembayaran" ADD CONSTRAINT "pembayaran_petugas_id_pengguna_id_fk" FOREIGN KEY ("petugas_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pesanan" ADD CONSTRAINT "pesanan_petugas_id_pengguna_id_fk" FOREIGN KEY ("petugas_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund" ADD CONSTRAINT "refund_tiket_id_tiket_id_fk" FOREIGN KEY ("tiket_id") REFERENCES "public"."tiket"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund" ADD CONSTRAINT "refund_diproses_oleh_pengguna_id_fk" FOREIGN KEY ("diproses_oleh") REFERENCES "public"."pengguna"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pembayaran_lunas_idx" ON "pembayaran" USING btree ("lunas_pada") WHERE status = 'lunas';--> statement-breakpoint
CREATE INDEX "pembayaran_petugas_idx" ON "pembayaran" USING btree ("petugas_id","lunas_pada") WHERE petugas_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "pesanan_petugas_idx" ON "pesanan" USING btree ("petugas_id","dibuat_pada") WHERE petugas_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "refund_otomatis_unik" ON "refund" USING btree ("pembayaran_id") WHERE alasan IN ('dana_terlambat', 'bayar_ganda');--> statement-breakpoint
CREATE INDEX "refund_pembayaran_idx" ON "refund" USING btree ("pembayaran_id");--> statement-breakpoint
CREATE INDEX "refund_selesai_idx" ON "refund" USING btree ("diselesaikan_pada") WHERE status = 'selesai';--> statement-breakpoint
ALTER TABLE "pembayaran" ADD CONSTRAINT "pembayaran_tunai_loket" CHECK ((metode = 'tunai') = (penyedia = 'loket') AND (penyedia = 'loket') = (petugas_id IS NOT NULL));--> statement-breakpoint
ALTER TABLE "pembayaran" ADD CONSTRAINT "pembayaran_sumber_loket" CHECK ((sumber_konfirmasi = 'loket') IS NOT TRUE OR penyedia = 'loket');--> statement-breakpoint
ALTER TABLE "perjalanan" ADD CONSTRAINT "perjalanan_batal_beralasan" CHECK (dibatalkan_pada IS NULL OR (status = 'dibatalkan' AND alasan_batal IS NOT NULL));--> statement-breakpoint
ALTER TABLE "pesanan" ADD CONSTRAINT "pesanan_web_beremail" CHECK (kanal <> 'web' OR email IS NOT NULL);--> statement-breakpoint
ALTER TABLE "pesanan" ADD CONSTRAINT "pesanan_loket_berpetugas" CHECK ((kanal = 'loket') = (petugas_id IS NOT NULL));--> statement-breakpoint
ALTER TABLE "refund" ADD CONSTRAINT "refund_selesai_lengkap" CHECK (status <> 'selesai' OR (saluran IS NOT NULL AND diselesaikan_pada IS NOT NULL));--> statement-breakpoint
ALTER TABLE "tiket" ADD CONSTRAINT "tiket_naik_berwaktu" CHECK (status_naik <> 'naik' OR naik_pada IS NOT NULL);