/** Ringkasan panel admin: angka pokok, keberangkatan berikutnya, dan hal yang perlu perhatian. */
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db/klien";
import { bus, jadwal, jadwalBus, kota, pengguna, peringatan, rute, type LogAudit } from "@/db/skema";
import { rentang } from "@/lib/rentang";
import { formatTanggal, hariIniWib, tambahHari } from "@/lib/waktu";
import { wajibIzin } from "../izin";
import { auditTerbaru } from "./audit";
import type { AktorMungkin } from "./bersama";
import { daftarPerjalanan, type BarisPerjalanan } from "./perjalanan";
import { pasanganTanpaTarif } from "./tarif";

export type Perhatian = { pesan: string; href: string; tautan: string };

export type Ringkasan = {
  hitung: { kota: number; rute: number; jadwal: number; bus: number };
  keberangkatan: BarisPerjalanan[];
  perhatian: Perhatian[];
  aktivitas: LogAudit[];
};

const HARI_AKAN_BERAKHIR = 7;

export async function ambilRingkasan(aktor: AktorMungkin): Promise<Ringkasan> {
  wajibIzin(aktor, "master:lihat");
  const hariIni = hariIniWib();

  const [jumlahKota, jumlahRute, jumlahBus, jadwalAktif, adminAktif, berangkat, aktivitas] = await Promise.all([
    db.$count(kota, eq(kota.aktif, true)),
    db.$count(rute, eq(rute.aktif, true)),
    db.$count(bus, eq(bus.aktif, true)),
    db.select().from(jadwal).where(eq(jadwal.aktif, true)).orderBy(asc(jadwal.jamBerangkat)),
    db.$count(pengguna, and(eq(pengguna.peran, "admin"), eq(pengguna.aktif, true))),
    // Mulai hari ini; yang sudah berangkat disaring di bawah.
    daftarPerjalanan(aktor, { dari: hariIni, status: "terjadwal" }),
    auditTerbaru(aktor, 6),
  ]);

  const sekarang = new Date();
  const keberangkatan = berangkat.baris.filter((p) => p.berangkat > sekarang).slice(0, 8);

  const perhatian: Perhatian[] = [];

  // Jadwal aktif dengan pasangan kota yang belum bertarif: pasangan itu tidak bisa dijual.
  const kelasPerJadwal = await db
    .select({ jadwalId: jadwalBus.jadwalId, kelasId: bus.kelasId })
    .from(jadwalBus)
    .innerJoin(bus, eq(bus.id, jadwalBus.busId));
  for (const j of jadwalAktif) {
    if (j.berlakuSampai && j.berlakuSampai < hariIni) continue;
    const kelasIds = [...new Set(kelasPerJadwal.filter((k) => k.jadwalId === j.id).map((k) => k.kelasId))];
    const masa = rentang(j.berlakuDari > hariIni ? j.berlakuDari : hariIni, j.berlakuSampai);
    const kurang = await pasanganTanpaTarif(db, { ruteId: j.ruteId, kelasIds, masa });
    if (kurang.length > 0) {
      perhatian.push({
        pesan: `Jadwal ${j.nama}: ${kurang.length} pasangan kota belum bertarif, mulai ${formatTanggal(kurang[0]!.mulai)}`,
        href: "/admin/tarif",
        tautan: "Lihat tarif",
      });
    }
  }

  // Jadwal yang masa berlakunya segera habis.
  for (const j of jadwalAktif) {
    if (j.berlakuSampai && j.berlakuSampai >= hariIni && j.berlakuSampai <= tambahHari(hariIni, HARI_AKAN_BERAKHIR)) {
      perhatian.push({
        pesan: `Jadwal ${j.nama} berakhir ${formatTanggal(j.berlakuSampai)}. Setelah itu tidak ada perjalanan baru`,
        href: `/admin/jadwal/${j.id}`,
        tautan: "Perpanjang",
      });
    }
  }

  // Kota di rute aktif tanpa titik naik aktif: penumpang tidak bisa memilih tempat naik.
  const tanpaTitik = await db.execute<{ nama: string; id: number }>(sql`
    SELECT DISTINCT k.id, k.nama FROM kota k
    JOIN rute_kota rk ON rk.kota_id = k.id
    JOIN rute r ON r.id = rk.rute_id AND r.aktif
    WHERE k.aktif AND NOT EXISTS (SELECT 1 FROM titik_naik t WHERE t.kota_id = k.id AND t.aktif)
    ORDER BY k.nama
  `);
  for (const k of tanpaTitik) {
    perhatian.push({ pesan: `${k.nama} ada di rute aktif tetapi tidak punya titik naik yang dipakai`, href: `/admin/kota/${k.id}`, tautan: "Tambah titik naik" });
  }

  // Tahap 4: webhook, pengiriman tiket, atau worker yang gagal dan belum dilihat orang.
  const peringatanTerbuka = await db.$count(peringatan, eq(peringatan.status, "baru"));
  if (peringatanTerbuka > 0) {
    perhatian.unshift({ pesan: `${peringatanTerbuka} peringatan sistem belum ditangani`, href: "/admin/pemantauan", tautan: "Buka pemantauan" });
  }

  if (adminAktif === 1) {
    perhatian.push({
      pesan: "Hanya ada satu admin aktif. Bila akun itu bermasalah, tidak ada yang bisa mengelola panel",
      href: "/admin/akun/baru",
      tautan: "Tambah admin cadangan",
    });
  }

  return {
    hitung: { kota: jumlahKota, rute: jumlahRute, jadwal: jadwalAktif.length, bus: jumlahBus },
    keberangkatan,
    perhatian,
    aktivitas,
  };
}
