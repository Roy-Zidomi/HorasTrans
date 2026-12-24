CREATE TABLE "detak_worker" (
	"tugas" text PRIMARY KEY NOT NULL,
	"tiap_detik" integer NOT NULL,
	"terakhir_selesai_pada" timestamp with time zone,
	"terakhir_gagal_pada" timestamp with time zone,
	"galat_terakhir" text,
	"lama_ms" integer,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "peringatan" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "peringatan_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"jenis" text NOT NULL,
	"kunci" text NOT NULL,
	"tingkat" text NOT NULL,
	"ringkasan" text NOT NULL,
	"data" jsonb,
	"jumlah" integer DEFAULT 1 NOT NULL,
	"pertama_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"terakhir_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'baru' NOT NULL,
	"ditangani_oleh" uuid,
	"ditangani_pada" timestamp with time zone,
	"catatan" text,
	"diberitahukan_pada" timestamp with time zone,
	CONSTRAINT "peringatan_tingkat_sah" CHECK (tingkat IN ('tinggi', 'sedang')),
	CONSTRAINT "peringatan_status_sah" CHECK (status IN ('baru', 'ditangani')),
	CONSTRAINT "peringatan_jumlah_sah" CHECK (jumlah >= 1),
	CONSTRAINT "peringatan_ditangani_lengkap" CHECK ((status = 'ditangani') = (ditangani_pada IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "jadwal" ADD COLUMN "dijual_di_web" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "pindai" ADD COLUMN "id_klien" uuid;--> statement-breakpoint
ALTER TABLE "pindai" ADD COLUMN "disinkronkan_pada" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "peringatan" ADD CONSTRAINT "peringatan_ditangani_oleh_pengguna_id_fk" FOREIGN KEY ("ditangani_oleh") REFERENCES "public"."pengguna"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "peringatan_terbuka_unik" ON "peringatan" USING btree ("jenis","kunci") WHERE status = 'baru';--> statement-breakpoint
CREATE INDEX "peringatan_status_idx" ON "peringatan" USING btree ("status","terakhir_pada");--> statement-breakpoint
CREATE UNIQUE INDEX "pengiriman_pengingat_unik" ON "pengiriman" USING btree ("pesanan_id","jenis","kanal") WHERE jenis IN ('pengingat_24', 'pengingat_3');--> statement-breakpoint
CREATE UNIQUE INDEX "pindai_id_klien_unik" ON "pindai" USING btree ("id_klien") WHERE id_klien IS NOT NULL;--> statement-breakpoint
ALTER TABLE "pindai" ADD CONSTRAINT "pindai_luring_lengkap" CHECK ((id_klien IS NULL) = (disinkronkan_pada IS NULL));