-- Batasan yang tidak bisa dinyatakan lewat skema Drizzle.
-- Ditulis tangan; jangan dibuat ulang dengan drizzle-kit.

-- btree_gist memberi operator "=" untuk integer dan teks di indeks GiST,
-- sehingga bisa digabung dengan operator rentang "&&" dalam satu exclusion constraint.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint

-- ATURAN 1: kursi per ruas.
-- Pada satu perjalanan, kursi yang sama tidak boleh punya dua baris aktif
-- (terkunci atau terjual) yang ruasnya tumpang tindih. Ruas = [kota_naik, kota_turun),
-- jadi 5A Medan-Sidikalang [1,2) dan 5A Sidikalang-Dolok Sanggul [2,3) boleh berdampingan,
-- sedangkan 5A Medan-Dolok Sanggul [1,3) bertabrakan dengan keduanya.
ALTER TABLE "tiket" ADD CONSTRAINT "tiket_kursi_ruas_tidak_tumpang_tindih"
  EXCLUDE USING gist (
    "perjalanan_id" WITH =,
    "nomor_kursi" WITH =,
    "ruas" WITH &&
  ) WHERE (status IN ('terkunci', 'terjual'));
--> statement-breakpoint

-- Satu bus tidak boleh berada di dua perjalanan yang waktunya bertabrakan.
-- DEFERRABLE: saat jadwal diubah, banyak perjalanan bergeser dalam satu transaksi;
-- pemeriksaan ditunda ke akhir transaksi supaya urutan pembaruan tidak menimbulkan bentrok semu.
ALTER TABLE "perjalanan" ADD CONSTRAINT "perjalanan_bus_tidak_bentrok"
  EXCLUDE USING gist (
    "bus_id" WITH =,
    tstzrange("berangkat_pada", "tiba_pada", '[)') WITH &&
  ) WHERE (status <> 'dibatalkan') DEFERRABLE INITIALLY IMMEDIATE;
--> statement-breakpoint

-- Log audit hanya bisa ditambah. Satu-satunya perubahan yang diizinkan adalah
-- pengosongan pelaku_id oleh foreign key ketika akun dihapus.
CREATE FUNCTION log_audit_tolak_perubahan() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.pelaku_id IS NULL
     AND (to_jsonb(NEW) - 'pelaku_id') = (to_jsonb(OLD) - 'pelaku_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'log_audit hanya bisa ditambah, tidak bisa diubah atau dihapus'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'log_audit_hanya_tambah';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER log_audit_hanya_tambah
  BEFORE UPDATE OR DELETE ON "log_audit"
  FOR EACH ROW EXECUTE FUNCTION log_audit_tolak_perubahan();
--> statement-breakpoint

-- Admin aktif terakhir tidak bisa dihapus, dinonaktifkan, atau diturunkan perannya.
-- Kunci advisory membuat dua perubahan bersamaan diperiksa bergantian, sehingga
-- dua admin tidak bisa saling menonaktifkan pada saat yang sama.
CREATE FUNCTION pengguna_jaga_admin_terakhir() RETURNS trigger AS $$
BEGIN
  IF OLD.peran = 'admin' AND OLD.aktif
     AND (TG_OP = 'DELETE' OR NEW.peran <> 'admin' OR NOT NEW.aktif) THEN
    PERFORM pg_advisory_xact_lock(hashtext('pengguna_admin_terakhir'));
    IF NOT EXISTS (
      SELECT 1 FROM pengguna WHERE peran = 'admin' AND aktif AND id <> OLD.id
    ) THEN
      RAISE EXCEPTION 'Admin aktif terakhir tidak bisa dihapus, dinonaktifkan, atau diubah perannya'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'pengguna_admin_terakhir';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER pengguna_admin_terakhir
  BEFORE UPDATE OR DELETE ON "pengguna"
  FOR EACH ROW EXECUTE FUNCTION pengguna_jaga_admin_terakhir();
--> statement-breakpoint

-- Baris tunggal aturan layanan dengan nilai awal dari PRD.
INSERT INTO "aturan_layanan" ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;
