-- Batasan Tahap 2 yang tidak bisa dinyatakan lewat skema Drizzle.
-- Ditulis tangan; jangan dibuat ulang dengan drizzle-kit.

-- ATURAN 3: tiket hanya terbit setelah pembayaran terkonfirmasi.
-- Status tiket hanya bisa menjadi 'terjual' bila pesanannya punya pembayaran berstatus
-- 'lunas' yang belum ditandai refund. Baris pembayaran 'lunas' sendiri hanya ditulis oleh
-- pengolah notifikasi gateway yang tanda tangannya sah, oleh cek status ke gateway, atau
-- (Tahap 3) oleh petugas loket yang mencatat uang tunai. Dengan trigger ini tidak ada
-- jalur kode, sekarang atau nanti, yang bisa menerbitkan tiket tanpa catatan pembayaran.
CREATE FUNCTION tiket_jaga_terbit() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'terjual'
     AND (TG_OP = 'INSERT' OR OLD.status <> 'terjual' OR OLD.pesanan_id <> NEW.pesanan_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pembayaran b
      WHERE b.pesanan_id = NEW.pesanan_id
        AND b.status = 'lunas'
        AND NOT EXISTS (SELECT 1 FROM refund r WHERE r.pembayaran_id = b.id)
    ) THEN
      RAISE EXCEPTION 'Tiket hanya terbit setelah pembayaran pesanannya terkonfirmasi'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'tiket_terbit_setelah_lunas';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER tiket_terbit_setelah_lunas
  BEFORE INSERT OR UPDATE OF status, pesanan_id ON "tiket"
  FOR EACH ROW EXECUTE FUNCTION tiket_jaga_terbit();
--> statement-breakpoint

-- Riwayat pesanan hanya bisa ditambah, sama seperti log audit.
CREATE FUNCTION peristiwa_pesanan_tolak_perubahan() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'peristiwa_pesanan hanya bisa ditambah, tidak bisa diubah'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'peristiwa_pesanan_hanya_tambah';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER peristiwa_pesanan_hanya_tambah
  BEFORE UPDATE ON "peristiwa_pesanan"
  FOR EACH ROW EXECUTE FUNCTION peristiwa_pesanan_tolak_perubahan();
