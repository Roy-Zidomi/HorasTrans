-- Tahap 2: pesanan, pembayaran, refund, pengiriman e-tiket, dan kolom baru tiket.
-- Dibuat drizzle-kit dari src/db/skema.ts; penjaga di bawah ini ditambahkan tangan.

-- Tiket Tahap 1 tidak punya pesanan, nama penumpang, atau harga, jadi tidak bisa dibawa.
-- Tahap 1 belum pernah menjual tiket; baris yang ada hanyalah data uji.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "tiket") THEN
    RAISE EXCEPTION 'Tabel tiket masih berisi data uji Tahap 1 (tanpa pesanan). Jalankan TRUNCATE tiket; lalu ulangi migrasi.';
  END IF;
END $$;
--> statement-breakpoint
CREATE TYPE "public"."alasan_refund" AS ENUM('dibatalkan_penumpang', 'dana_terlambat', 'bayar_ganda', 'dibatalkan_po');--> statement-breakpoint
CREATE TYPE "public"."kanal_pengiriman" AS ENUM('email', 'whatsapp', 'sms');--> statement-breakpoint
CREATE TYPE "public"."kanal_pesanan" AS ENUM('web', 'loket');--> statement-breakpoint
CREATE TYPE "public"."metode_pembayaran" AS ENUM('qris', 'va', 'ewallet', 'tunai');--> statement-breakpoint
CREATE TYPE "public"."status_pembayaran" AS ENUM('menunggu', 'lunas', 'gagal', 'kedaluwarsa', 'dibatalkan');--> statement-breakpoint
CREATE TYPE "public"."status_pengiriman" AS ENUM('antre', 'terkirim', 'gagal');--> statement-breakpoint
CREATE TYPE "public"."status_pesanan" AS ENUM('menunggu_bayar', 'terbit', 'kedaluwarsa', 'dibatalkan', 'refund');--> statement-breakpoint
CREATE TYPE "public"."status_refund" AS ENUM('menunggu', 'diproses', 'selesai', 'gagal');--> statement-breakpoint
CREATE TABLE "akun_oauth" (
	"penyedia" text NOT NULL,
	"id_penyedia" text NOT NULL,
	"pengguna_id" uuid NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "akun_oauth_penyedia_id_penyedia_pk" PRIMARY KEY("penyedia","id_penyedia")
);
--> statement-breakpoint
CREATE TABLE "gateway_tiruan" (
	"referensi" text PRIMARY KEY NOT NULL,
	"nilai" integer NOT NULL,
	"metode" text NOT NULL,
	"status" text DEFAULT 'menunggu' NOT NULL,
	"kedaluwarsa_pada" timestamp with time zone NOT NULL,
	"dibayar_pada" timestamp with time zone,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifikasi_pembayaran" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notifikasi_pembayaran_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"penyedia" text NOT NULL,
	"sidik" text NOT NULL,
	"referensi" text,
	"tanda_tangan_sah" boolean NOT NULL,
	"status_gateway" text,
	"hasil" text NOT NULL,
	"keterangan" text,
	"jumlah_terima" integer DEFAULT 1 NOT NULL,
	"diterima_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"terakhir_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifikasi_pembayaran_sidik_unik" UNIQUE("penyedia","sidik")
);
--> statement-breakpoint
CREATE TABLE "pembayaran" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pesanan_id" uuid NOT NULL,
	"penyedia" text NOT NULL,
	"metode" "metode_pembayaran" NOT NULL,
	"nilai" integer NOT NULL,
	"referensi" text NOT NULL,
	"id_transaksi_gateway" text,
	"status" "status_pembayaran" DEFAULT 'menunggu' NOT NULL,
	"instruksi" jsonb,
	"kedaluwarsa_pada" timestamp with time zone NOT NULL,
	"lunas_pada" timestamp with time zone,
	"sumber_konfirmasi" text,
	"diperiksa_pada" timestamp with time zone,
	"jumlah_periksa" integer DEFAULT 0 NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pembayaran_nilai_sah" CHECK (nilai > 0),
	CONSTRAINT "pembayaran_lunas_berwaktu" CHECK (status <> 'lunas' OR (lunas_pada IS NOT NULL AND sumber_konfirmasi IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "pengiriman" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "pengiriman_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"pesanan_id" uuid NOT NULL,
	"kanal" "kanal_pengiriman" NOT NULL,
	"pemicu" text DEFAULT 'otomatis' NOT NULL,
	"tujuan" text NOT NULL,
	"status" "status_pengiriman" DEFAULT 'antre' NOT NULL,
	"percobaan" integer DEFAULT 0 NOT NULL,
	"coba_berikut_pada" timestamp with time zone,
	"galat_terakhir" text,
	"id_pesan_penyedia" text,
	"terkirim_pada" timestamp with time zone,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "peristiwa_pesanan" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "peristiwa_pesanan_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"pesanan_id" uuid NOT NULL,
	"jenis" text NOT NULL,
	"keterangan" text NOT NULL,
	"data" jsonb,
	"waktu" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pesan_tiruan" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "pesan_tiruan_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"kanal" "kanal_pengiriman" NOT NULL,
	"tujuan" text NOT NULL,
	"subjek" text,
	"isi" text NOT NULL,
	"lampiran" jsonb,
	"berhasil" boolean NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pesanan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kode_booking" text NOT NULL,
	"kanal" "kanal_pesanan" DEFAULT 'web' NOT NULL,
	"pengguna_id" uuid,
	"nama_pemesan" text NOT NULL,
	"email" text NOT NULL,
	"telepon" text NOT NULL,
	"perjalanan_id" integer NOT NULL,
	"urutan_naik" integer NOT NULL,
	"urutan_turun" integer NOT NULL,
	"titik_naik_id" integer NOT NULL,
	"titik_turun_id" integer NOT NULL,
	"subtotal" integer NOT NULL,
	"biaya_layanan" integer DEFAULT 0 NOT NULL,
	"total" integer NOT NULL,
	"status" "status_pesanan" DEFAULT 'menunggu_bayar' NOT NULL,
	"batas_bayar_pada" timestamp with time zone NOT NULL,
	"dibayar_pada" timestamp with time zone,
	"terbit_pada" timestamp with time zone,
	"dibatalkan_pada" timestamp with time zone,
	"perangkat_hash" text,
	"kunci_idempoten" text,
	"versi_akses" integer DEFAULT 1 NOT NULL,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pesanan_ruas_unik" UNIQUE("id","perjalanan_id","urutan_naik","urutan_turun"),
	CONSTRAINT "pesanan_kode_sah" CHECK (kode_booking ~ '^[A-HJ-KM-NP-Z2-9]{6,10}$'),
	CONSTRAINT "pesanan_email_huruf_kecil" CHECK (email = lower(btrim(email))),
	CONSTRAINT "pesanan_telepon_sah" CHECK (telepon ~ '^\+[1-9][0-9]{7,14}$'),
	CONSTRAINT "pesanan_ruas_sah" CHECK (urutan_naik >= 0 AND urutan_turun > urutan_naik),
	CONSTRAINT "pesanan_uang_sah" CHECK (subtotal > 0 AND biaya_layanan >= 0 AND total = subtotal + biaya_layanan)
);
--> statement-breakpoint
CREATE TABLE "refund" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pesanan_id" uuid NOT NULL,
	"pembayaran_id" uuid NOT NULL,
	"alasan" "alasan_refund" NOT NULL,
	"dasar" integer NOT NULL,
	"persen" integer NOT NULL,
	"nilai" integer NOT NULL,
	"status" "status_refund" DEFAULT 'menunggu' NOT NULL,
	"catatan" text,
	"diselesaikan_pada" timestamp with time zone,
	"dibuat_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"diubah_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refund_pembayaran_unik" UNIQUE("pembayaran_id"),
	CONSTRAINT "refund_nilai_sah" CHECK (persen BETWEEN 0 AND 100 AND dasar >= 0 AND nilai >= 0 AND nilai <= dasar)
);
--> statement-breakpoint
ALTER TABLE "aturan_layanan" ADD COLUMN "maks_pesanan_belum_bayar" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "pengguna" ADD COLUMN "email_terverifikasi_pada" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tiket" ADD COLUMN "pesanan_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "tiket" ADD COLUMN "nama_penumpang" text NOT NULL;--> statement-breakpoint
ALTER TABLE "tiket" ADD COLUMN "harga" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "tiket" ADD COLUMN "token_qr" text NOT NULL;--> statement-breakpoint
ALTER TABLE "tiket" ADD COLUMN "terbit_pada" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "akun_oauth" ADD CONSTRAINT "akun_oauth_pengguna_id_pengguna_id_fk" FOREIGN KEY ("pengguna_id") REFERENCES "public"."pengguna"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembayaran" ADD CONSTRAINT "pembayaran_pesanan_id_pesanan_id_fk" FOREIGN KEY ("pesanan_id") REFERENCES "public"."pesanan"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pengiriman" ADD CONSTRAINT "pengiriman_pesanan_id_pesanan_id_fk" FOREIGN KEY ("pesanan_id") REFERENCES "public"."pesanan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "peristiwa_pesanan" ADD CONSTRAINT "peristiwa_pesanan_pesanan_id_pesanan_id_fk" FOREIGN KEY ("pesanan_id") REFERENCES "public"."pesanan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pesanan" ADD CONSTRAINT "pesanan_pengguna_id_pengguna_id_fk" FOREIGN KEY ("pengguna_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pesanan" ADD CONSTRAINT "pesanan_perjalanan_id_perjalanan_id_fk" FOREIGN KEY ("perjalanan_id") REFERENCES "public"."perjalanan"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pesanan" ADD CONSTRAINT "pesanan_titik_naik_id_titik_naik_id_fk" FOREIGN KEY ("titik_naik_id") REFERENCES "public"."titik_naik"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pesanan" ADD CONSTRAINT "pesanan_titik_turun_id_titik_naik_id_fk" FOREIGN KEY ("titik_turun_id") REFERENCES "public"."titik_naik"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pesanan" ADD CONSTRAINT "pesanan_kota_naik_fk" FOREIGN KEY ("perjalanan_id","urutan_naik") REFERENCES "public"."perjalanan_kota"("perjalanan_id","urutan") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pesanan" ADD CONSTRAINT "pesanan_kota_turun_fk" FOREIGN KEY ("perjalanan_id","urutan_turun") REFERENCES "public"."perjalanan_kota"("perjalanan_id","urutan") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund" ADD CONSTRAINT "refund_pesanan_id_pesanan_id_fk" FOREIGN KEY ("pesanan_id") REFERENCES "public"."pesanan"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund" ADD CONSTRAINT "refund_pembayaran_id_pembayaran_id_fk" FOREIGN KEY ("pembayaran_id") REFERENCES "public"."pembayaran"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "akun_oauth_pengguna_idx" ON "akun_oauth" USING btree ("pengguna_id");--> statement-breakpoint
CREATE INDEX "notifikasi_pembayaran_referensi_idx" ON "notifikasi_pembayaran" USING btree ("referensi");--> statement-breakpoint
CREATE UNIQUE INDEX "pembayaran_referensi_unik" ON "pembayaran" USING btree ("referensi");--> statement-breakpoint
CREATE UNIQUE INDEX "pembayaran_satu_menunggu" ON "pembayaran" USING btree ("pesanan_id") WHERE status = 'menunggu';--> statement-breakpoint
CREATE INDEX "pembayaran_pesanan_idx" ON "pembayaran" USING btree ("pesanan_id");--> statement-breakpoint
CREATE INDEX "pembayaran_menunggu_idx" ON "pembayaran" USING btree ("diperiksa_pada") WHERE status = 'menunggu';--> statement-breakpoint
CREATE INDEX "pengiriman_pesanan_idx" ON "pengiriman" USING btree ("pesanan_id");--> statement-breakpoint
CREATE INDEX "pengiriman_antre_idx" ON "pengiriman" USING btree ("coba_berikut_pada") WHERE status = 'antre';--> statement-breakpoint
CREATE INDEX "peristiwa_pesanan_idx" ON "peristiwa_pesanan" USING btree ("pesanan_id","waktu");--> statement-breakpoint
CREATE INDEX "pesan_tiruan_tujuan_idx" ON "pesan_tiruan" USING btree ("tujuan","dibuat_pada");--> statement-breakpoint
CREATE UNIQUE INDEX "pesanan_kode_booking_unik" ON "pesanan" USING btree ("kode_booking");--> statement-breakpoint
CREATE UNIQUE INDEX "pesanan_kunci_idempoten_unik" ON "pesanan" USING btree ("kunci_idempoten") WHERE kunci_idempoten IS NOT NULL;--> statement-breakpoint
CREATE INDEX "pesanan_pengguna_idx" ON "pesanan" USING btree ("pengguna_id","dibuat_pada");--> statement-breakpoint
CREATE INDEX "pesanan_perjalanan_idx" ON "pesanan" USING btree ("perjalanan_id");--> statement-breakpoint
CREATE INDEX "pesanan_menunggu_batas_idx" ON "pesanan" USING btree ("batas_bayar_pada") WHERE status = 'menunggu_bayar';--> statement-breakpoint
CREATE INDEX "pesanan_menunggu_email_idx" ON "pesanan" USING btree ("email") WHERE status = 'menunggu_bayar';--> statement-breakpoint
CREATE INDEX "pesanan_menunggu_telepon_idx" ON "pesanan" USING btree ("telepon") WHERE status = 'menunggu_bayar';--> statement-breakpoint
CREATE INDEX "pesanan_menunggu_perangkat_idx" ON "pesanan" USING btree ("perangkat_hash") WHERE status = 'menunggu_bayar';--> statement-breakpoint
CREATE INDEX "refund_pesanan_idx" ON "refund" USING btree ("pesanan_id");--> statement-breakpoint
CREATE INDEX "refund_status_idx" ON "refund" USING btree ("status");--> statement-breakpoint
ALTER TABLE "tiket" ADD CONSTRAINT "tiket_pesanan_fk" FOREIGN KEY ("pesanan_id","perjalanan_id","urutan_naik","urutan_turun") REFERENCES "public"."pesanan"("id","perjalanan_id","urutan_naik","urutan_turun") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "tiket_token_qr_unik" ON "tiket" USING btree ("token_qr");--> statement-breakpoint
CREATE INDEX "tiket_pesanan_idx" ON "tiket" USING btree ("pesanan_id");--> statement-breakpoint
ALTER TABLE "aturan_layanan" ADD CONSTRAINT "aturan_layanan_belum_bayar_sah" CHECK (maks_pesanan_belum_bayar BETWEEN 1 AND 20);--> statement-breakpoint
ALTER TABLE "tiket" ADD CONSTRAINT "tiket_nama_sah" CHECK (nama_penumpang = btrim(nama_penumpang) AND char_length(nama_penumpang) BETWEEN 2 AND 80);--> statement-breakpoint
ALTER TABLE "tiket" ADD CONSTRAINT "tiket_harga_sah" CHECK (harga > 0);--> statement-breakpoint
ALTER TABLE "tiket" ADD CONSTRAINT "tiket_kunci_berbatas" CHECK (status <> 'terkunci' OR kunci_kedaluwarsa_pada IS NOT NULL);