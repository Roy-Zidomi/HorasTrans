/**
 * Aturan 1 (PRD "Penjualan per ruas", P-03, O-03): satu kursi tidak boleh terjual
 * ke dua orang pada ruas yang tumpang tindih, dan penolakannya datang dari
 * PostgreSQL (exclusion constraint), bukan dari kode aplikasi.
 *
 * Semua tes menulis langsung ke tabel `tiket` tanpa lewat layanan aplikasi. Sejak Tahap 2
 * tiap tiket wajib punya pesanan, dan tiket terjual wajib punya pembayaran lunas; pembantu
 * `isi` menyiapkan keduanya supaya yang diuji di sini tetap persediaan kursinya.
 */
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buatKoneksi, db, KODE_PG, sebagaiGalatPg } from "@/db/klien";
import { tiket, type StatusTiket } from "@/db/skema";
import { buatDataDasar, buatPerjalanan, isiPesanan, kosongkan, nilaiTiket, URUTAN, type DataDasar } from "./bantuan";

const BATASAN = "tiket_kursi_ruas_tidak_tumpang_tindih";

type Kota = keyof typeof URUTAN;

let dasar: DataDasar;
let perjalananId: number;

async function isi(kursi: string, naik: Kota, turun: Kota, status: StatusTiket = "terjual", idPerjalanan = perjalananId) {
  const pesananId = await isiPesanan(idPerjalanan, URUTAN[naik], URUTAN[turun], { lunas: true });
  return db
    .insert(tiket)
    .values({ ...nilaiTiket(pesananId, idPerjalanan, kursi, URUTAN[naik], URUTAN[turun]), status })
    .returning({ id: tiket.id });
}

/** Nilai satu tiket terkunci beserta pesanannya, untuk tes yang menulis lewat koneksi sendiri. */
async function nilaiTerkunci(kursi: string, naik: Kota, turun: Kota) {
  const pesananId = await isiPesanan(perjalananId, URUTAN[naik], URUTAN[turun], { lunas: true });
  return { ...nilaiTiket(pesananId, perjalananId, kursi, URUTAN[naik], URUTAN[turun]), status: "terkunci" as const };
}

/** Menjalankan aksi dan mengembalikan galat PostgreSQL yang dilemparnya. */
async function galatDari(aksi: () => PromiseLike<unknown>) {
  try {
    await aksi();
  } catch (e) {
    return sebagaiGalatPg(e);
  }
  return null;
}

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
});

beforeEach(async () => {
  await db.delete(tiket);
  ({ perjalananId } = await buatPerjalanan(dasar, { tanggal: tanggalBerikut() }));
});

let hariKe = 0;
function tanggalBerikut(): string {
  hariKe += 1;
  return `2027-01-${String(hariKe).padStart(2, "0")}`;
}

describe("P-03/O-03 kursi per ruas: exclusion constraint di PostgreSQL", () => {
  it("P-03: 5A Medan-Sidikalang dan 5A Sidikalang-Dolok Sanggul pada perjalanan yang sama diterima", async () => {
    await isi("5A", "Medan", "Sidikalang");
    await isi("5A", "Sidikalang", "Dolok Sanggul");

    const baris = await db.select().from(tiket).where(eq(tiket.perjalananId, perjalananId));
    expect(baris).toHaveLength(2);
    expect(baris.map((b) => b.ruas).sort()).toEqual(["[1,2)", "[2,3)"]);
  });

  it("P-03: 5A Medan-Dolok Sanggul ditolak basis data bila Medan-Sidikalang sudah terisi", async () => {
    await isi("5A", "Medan", "Sidikalang");

    const galat = await galatDari(() => isi("5A", "Medan", "Dolok Sanggul"));

    expect(galat?.code).toBe(KODE_PG.eksklusiDilanggar);
    expect(galat?.constraint_name).toBe(BATASAN);
  });

  it("P-03: 5A Medan-Dolok Sanggul ditolak basis data bila Sidikalang-Dolok Sanggul sudah terisi", async () => {
    await isi("5A", "Sidikalang", "Dolok Sanggul");

    const galat = await galatDari(() => isi("5A", "Medan", "Dolok Sanggul"));

    expect(galat?.code).toBe(KODE_PG.eksklusiDilanggar);
    expect(galat?.constraint_name).toBe(BATASAN);
  });

  it("P-03: bila 5A sudah terjual Medan-Dolok Sanggul, kedua ruas di dalamnya tertutup", async () => {
    await isi("5A", "Medan", "Dolok Sanggul");

    const pertama = await galatDari(() => isi("5A", "Medan", "Sidikalang"));
    const kedua = await galatDari(() => isi("5A", "Sidikalang", "Dolok Sanggul"));

    expect(pertama?.constraint_name).toBe(BATASAN);
    expect(kedua?.constraint_name).toBe(BATASAN);
    // Ruas sebelum Medan tidak tersentuh.
    await expect(isi("5A", "Kualanamu", "Medan")).resolves.toHaveLength(1);
  });

  it("P-03: kursi yang masih terkunci (belum dibayar) juga menutup ruasnya", async () => {
    await isi("5A", "Medan", "Sidikalang", "terkunci");

    const terkunciLagi = await galatDari(() => isi("5A", "Medan", "Sidikalang", "terkunci"));
    const terjual = await galatDari(() => isi("5A", "Kualanamu", "Dolok Sanggul", "terjual"));

    expect(terkunciLagi?.constraint_name).toBe(BATASAN);
    expect(terjual?.constraint_name).toBe(BATASAN);
  });

  it("P-03: kunci kedaluwarsa dan tiket dibatalkan tidak menahan kursi", async () => {
    await isi("5A", "Medan", "Dolok Sanggul", "kedaluwarsa");
    await isi("5A", "Medan", "Dolok Sanggul", "dibatalkan");

    await expect(isi("5A", "Medan", "Dolok Sanggul", "terkunci")).resolves.toHaveLength(1);
  });

  it("P-03: kursi lain dan perjalanan lain tidak saling menutup", async () => {
    const lain = await buatPerjalanan(dasar, { tanggal: "2027-02-15" });
    await isi("5A", "Kualanamu", "Dolok Sanggul");

    await expect(isi("5B", "Kualanamu", "Dolok Sanggul")).resolves.toHaveLength(1);
    await expect(isi("5A", "Kualanamu", "Dolok Sanggul", "terjual", lain.perjalananId)).resolves.toHaveLength(1);
  });

  it("P-03: ruas yang hanya bersentuhan di satu kota boleh, yang beririsan satu ruas saja ditolak", async () => {
    await isi("5A", "Kualanamu", "Sidikalang");

    // Turun di Sidikalang, penumpang berikut naik di Sidikalang: boleh.
    await expect(isi("5A", "Sidikalang", "Dolok Sanggul")).resolves.toHaveLength(1);
    // Medan-Sidikalang berada di dalam Kualanamu-Sidikalang: ditolak.
    const galat = await galatDari(() => isi("5A", "Medan", "Sidikalang"));
    expect(galat?.constraint_name).toBe(BATASAN);
  });

  it("Aturan 5: mengaktifkan lagi kunci yang kedaluwarsa diperiksa ulang oleh basis data", async () => {
    const [lama] = await isi("5A", "Medan", "Sidikalang", "kedaluwarsa");
    await isi("5A", "Medan", "Sidikalang", "terjual");

    // Kursi sudah terjual ke orang lain, jadi kunci lama tidak bisa dihidupkan.
    const galat = await galatDari(() => db.update(tiket).set({ status: "terjual" }).where(eq(tiket.id, lama!.id)));
    expect(galat?.constraint_name).toBe(BATASAN);

    // Kursi lain yang masih kosong bisa dihidupkan lagi.
    const [lama2] = await isi("6A", "Medan", "Sidikalang", "kedaluwarsa");
    await db.update(tiket).set({ status: "terjual" }).where(eq(tiket.id, lama2!.id));
    const [kini] = await db.select().from(tiket).where(eq(tiket.id, lama2!.id));
    expect(kini?.status).toBe("terjual");
  });

  it("P-03: dua pembeli bersamaan untuk ruas yang tumpang tindih, hanya satu yang tersimpan", async () => {
    // Dua koneksi terpisah meniru dua penumpang yang menekan tombol pada saat yang sama.
    const a = buatKoneksi(process.env.DATABASE_URL!, { maks: 1 });
    const b = buatKoneksi(process.env.DATABASE_URL!, { maks: 1 });
    try {
      const nilaiA = await nilaiTerkunci("5A", "Medan", "Dolok Sanggul");
      const nilaiB = await nilaiTerkunci("5A", "Kualanamu", "Sidikalang");
      const hasil = await Promise.allSettled([
        a.db.transaction((tx) => tx.insert(tiket).values(nilaiA)),
        b.db.transaction((tx) => tx.insert(tiket).values(nilaiB)),
      ]);

      const berhasil = hasil.filter((h) => h.status === "fulfilled");
      const gagal = hasil.filter((h) => h.status === "rejected");
      expect(berhasil).toHaveLength(1);
      expect(gagal).toHaveLength(1);
      // Bila kedua transaksi benar-benar bersamaan, keduanya saling menunggu dan PostgreSQL
      // membatalkan salah satunya sebagai kebuntuan (40P01). Bila sedikit berselang, yang kedua
      // ditolak exclusion constraint (23P01). Keduanya penolakan oleh basis data.
      const galat = sebagaiGalatPg((gagal[0] as PromiseRejectedResult).reason);
      expect([KODE_PG.eksklusiDilanggar, KODE_PG.kebuntuan]).toContain(galat?.code);
      if (galat?.code === KODE_PG.eksklusiDilanggar) expect(galat.constraint_name).toBe(BATASAN);

      const tersimpan = await db.select().from(tiket).where(eq(tiket.perjalananId, perjalananId));
      expect(tersimpan).toHaveLength(1);
    } finally {
      await a.sql.end({ timeout: 5 });
      await b.sql.end({ timeout: 5 });
    }
  });

  it("P-03: pesanan pertama yang tersimpan menang; yang kedua menunggu lalu ditolak exclusion constraint", async () => {
    const a = buatKoneksi(process.env.DATABASE_URL!, { maks: 1 });
    const b = buatKoneksi(process.env.DATABASE_URL!, { maks: 1 });
    const jeda = (ms: number) => new Promise((selesai) => setTimeout(selesai, ms));
    try {
      const nilaiPertama = await nilaiTerkunci("5A", "Medan", "Sidikalang");
      const nilaiKedua = await nilaiTerkunci("5A", "Kualanamu", "Dolok Sanggul");
      let lepas = () => {};
      const ditahan = new Promise<void>((selesai) => (lepas = selesai));
      // Pembeli pertama sudah menulis kuncinya tetapi transaksinya belum selesai.
      const pertama = a.db.transaction(async (tx) => {
        await tx.insert(tiket).values(nilaiPertama);
        await ditahan;
      });
      await jeda(150);
      // Pembeli kedua memilih ruas yang tumpang tindih: PostgreSQL menahannya sampai yang pertama selesai.
      let keduaSelesai = false;
      const kedua = b.db
        .insert(tiket)
        .values(nilaiKedua)
        .then(
          () => ({ ok: true as const }),
          (e: unknown) => ({ ok: false as const, galat: sebagaiGalatPg(e) }),
        )
        .finally(() => (keduaSelesai = true));
      await jeda(300);
      expect(keduaSelesai).toBe(false);

      lepas();
      await pertama;
      const hasilKedua = await kedua;

      expect(hasilKedua.ok).toBe(false);
      expect(!hasilKedua.ok && hasilKedua.galat?.code).toBe(KODE_PG.eksklusiDilanggar);
      expect(!hasilKedua.ok && hasilKedua.galat?.constraint_name).toBe(BATASAN);
      const tersimpan = await db.select().from(tiket).where(eq(tiket.perjalananId, perjalananId));
      expect(tersimpan.map((t) => t.ruas)).toEqual(["[1,2)"]);
    } finally {
      await a.sql.end({ timeout: 5 });
      await b.sql.end({ timeout: 5 });
    }
  });

  it("P-03: 28 kursi kali tiga ruas pendek semuanya masuk, lalu satu ruas panjang mana pun ditolak", async () => {
    const kursi = ["A", "B", "C", "D"].flatMap((h) => [1, 2, 3, 4, 5, 6, 7].map((b) => `${b}${h}`));
    const ruas: [Kota, Kota][] = [
      ["Kualanamu", "Medan"],
      ["Medan", "Sidikalang"],
      ["Sidikalang", "Dolok Sanggul"],
    ];
    // Satu pesanan lunas per ruas; ke-28 kursinya menjadi tiket pesanan itu.
    for (const [naik, turun] of ruas) {
      const pesananId = await isiPesanan(perjalananId, URUTAN[naik], URUTAN[turun], { lunas: true });
      await db.insert(tiket).values(
        kursi.map((nomorKursi) => ({ ...nilaiTiket(pesananId, perjalananId, nomorKursi, URUTAN[naik], URUTAN[turun]), status: "terjual" as const })),
      );
    }

    const galat = await galatDari(() => isi("3C", "Kualanamu", "Dolok Sanggul"));
    expect(galat?.constraint_name).toBe(BATASAN);
  });
});

describe("P-03 keutuhan data tiket", () => {
  it("menolak ruas terbalik atau kosong (kota turun harus setelah kota naik)", async () => {
    // Pesanannya sah (Medan-Sidikalang); yang salah adalah ruas pada tiketnya.
    const pesananId = await isiPesanan(perjalananId, URUTAN.Medan, URUTAN.Sidikalang, { lunas: true });
    const terbalik = await galatDari(() =>
      db.insert(tiket).values({ ...nilaiTiket(pesananId, perjalananId, "5A", URUTAN.Sidikalang, URUTAN.Medan), status: "terjual" }),
    );
    const kosong = await galatDari(() =>
      db.insert(tiket).values({ ...nilaiTiket(pesananId, perjalananId, "5A", URUTAN.Medan, URUTAN.Medan), status: "terjual" }),
    );

    // Ruas terbalik sudah gagal saat PostgreSQL menghitung kolom int4range (22000: batas bawah
    // melebihi batas atas), sebelum CHECK diperiksa. Ruas kosong ditolak oleh CHECK tiket_ruas_sah.
    expect(terbalik?.code).toBe("22000");
    expect(kosong?.code).toBe(KODE_PG.cekDilanggar);
    expect(kosong?.constraint_name).toBe("tiket_ruas_sah");
    await expect(db.select().from(tiket).where(eq(tiket.perjalananId, perjalananId))).resolves.toHaveLength(0);
  });

  it("menolak kota naik atau turun yang tidak ada di perjalanan itu", async () => {
    const pesananId = await isiPesanan(perjalananId, 2, 3, { lunas: true });
    const galat = await galatDari(() => db.insert(tiket).values({ ...nilaiTiket(pesananId, perjalananId, "5A", 2, 9), status: "terjual" }));

    expect(galat?.code).toBe(KODE_PG.fkDilanggar);
    expect(galat?.constraint_name).toBe("tiket_kota_turun_fk");
  });

  it("menolak nomor kursi yang tidak dinormalkan, supaya 5a dan 5A tidak dianggap dua kursi", async () => {
    const pesananId = await isiPesanan(perjalananId, 1, 2, { lunas: true });
    const galat = await galatDari(() => db.insert(tiket).values({ ...nilaiTiket(pesananId, perjalananId, "5a", 1, 2), status: "terjual" }));

    expect(galat?.code).toBe(KODE_PG.cekDilanggar);
    expect(galat?.constraint_name).toBe("tiket_nomor_kursi_sah");
  });
});
