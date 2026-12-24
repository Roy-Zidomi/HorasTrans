-- Batasan Tahap 3 yang tidak bisa dinyatakan lewat skema Drizzle.
-- Ditulis tangan; jangan dibuat ulang dengan drizzle-kit.

-- O-04: tiket hanya bisa ditandai "naik" selama statusnya terjual. QR tiket yang dibatalkan,
-- kedaluwarsa, atau belum dibayar tidak bisa dipakai naik, lewat jalur kode mana pun.
CREATE FUNCTION tiket_jaga_naik() RETURNS trigger AS $$
BEGIN
  IF NEW.status_naik = 'naik' AND OLD.status_naik <> 'naik' AND NEW.status <> 'terjual' THEN
    RAISE EXCEPTION 'Hanya tiket terjual yang bisa ditandai naik'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tiket_naik_hanya_terjual';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER tiket_naik_hanya_terjual
  BEFORE UPDATE OF status_naik ON "tiket"
  FOR EACH ROW EXECUTE FUNCTION tiket_jaga_naik();
--> statement-breakpoint

-- O-04: catatan pindai hanya bisa ditambah, sama seperti log audit.
CREATE FUNCTION pindai_tolak_perubahan() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'pindai hanya bisa ditambah, tidak bisa diubah'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'pindai_hanya_tambah';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER pindai_hanya_tambah
  BEFORE UPDATE ON "pindai"
  FOR EACH ROW EXECUTE FUNCTION pindai_tolak_perubahan();
--> statement-breakpoint

-- O-04: hanya akun berperan kru yang bisa ditugaskan ke perjalanan.
CREATE FUNCTION penugasan_kru_jaga_peran() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pengguna p WHERE p.id = NEW.pengguna_id AND p.peran = 'kru') THEN
    RAISE EXCEPTION 'Hanya akun kru yang bisa ditugaskan ke perjalanan'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'penugasan_kru_hanya_kru';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER penugasan_kru_hanya_kru
  BEFORE INSERT OR UPDATE ON "penugasan_kru"
  FOR EACH ROW EXECUTE FUNCTION penugasan_kru_jaga_peran();
--> statement-breakpoint

-- O-07: jumlah semua refund atas satu pembayaran tidak boleh melebihi nilai pembayaran itu.
-- Baris pembayaran dikunci lebih dulu supaya dua refund bersamaan dihitung bergantian.
CREATE FUNCTION refund_jaga_jumlah() RETURNS trigger AS $$
DECLARE
  dibayar integer;
  dikembalikan bigint;
BEGIN
  SELECT nilai INTO dibayar FROM pembayaran WHERE id = NEW.pembayaran_id FOR UPDATE;
  SELECT coalesce(sum(nilai), 0) INTO dikembalikan FROM refund WHERE pembayaran_id = NEW.pembayaran_id AND id <> NEW.id;
  IF dikembalikan + NEW.nilai > dibayar THEN
    RAISE EXCEPTION 'Jumlah refund melebihi nilai pembayaran'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'refund_tidak_melebihi_pembayaran';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER refund_tidak_melebihi_pembayaran
  BEFORE INSERT OR UPDATE OF nilai, pembayaran_id ON "refund"
  FOR EACH ROW EXECUTE FUNCTION refund_jaga_jumlah();
--> statement-breakpoint

-- O-07: refund yang sudah selesai tidak bisa diubah nilainya atau dibuka lagi.
CREATE FUNCTION refund_jaga_selesai() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'selesai' AND (NEW.status <> 'selesai' OR NEW.nilai <> OLD.nilai OR NEW.pembayaran_id <> OLD.pembayaran_id) THEN
    RAISE EXCEPTION 'Refund yang sudah selesai tidak bisa diubah'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'refund_selesai_tetap';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER refund_selesai_tetap
  BEFORE UPDATE ON "refund"
  FOR EACH ROW EXECUTE FUNCTION refund_jaga_selesai();
