/**
 * Uji beban di dalam proses (Aturan 1 dan 2): ratusan pemesan menekan "Lanjut ke pembayaran" pada
 * saat yang sama untuk perjalanan yang sama. Yang diperiksa bukan kecepatannya, melainkan bahwa
 * hasil akhirnya benar: tidak ada kursi ganda, tidak ada penolakan keliru, tidak ada pesanan setengah jadi.
 *
 * Versi lewat HTTP terhadap aplikasi yang sudah di-build ada di scripts/uji-beban.ts (gerbang Tahap 2).
 * Pilihan acak memakai benih tetap supaya kegagalan bisa diulang; ganti lewat BENIH_BEBAN.
 */
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { pembayaran, pesanan, tiket } from "@/db/skema";
import { GalatKursiDiambil } from "@/lib/galat";
import { tambahMenit } from "@/lib/waktu";
import type { Pemesan } from "@/server/layanan/akses";
import { buatPesanan, type PesananDibuat } from "@/server/layanan/pesanan";
import { buatDataDasar, buatPerjalanan, buatTarifDasar, hari, kosongkan, type DataDasar } from "./bantuan";
import { bayarLunas, denganAkses, HARGA, kirimWebhook, kosongkanPenjualan, kursiGanda, titikDi } from "./bantuan-penjualan";

const JUMLAH_PEMESAN = 500;
const BENIH = Number(process.env.BENIH_BEBAN ?? 20_261_223);
const RUAS: [number, number][] = [[0, 1], [1, 2], [2, 3], [0, 2], [1, 3], [0, 3]];
const KURSI = Array.from({ length: 7 }, (_, baris) => ["A", "B", "C", "D"].map((h) => `${baris + 1}${h}`)).flat();

/** Pembangkit acak berbenih (mulberry32). */
function pembangkit(benih: number): () => number {
  let a = benih >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type Permintaan = { nomor: number; pemesan: Pemesan; naik: number; turun: number; kursi: string[] };
type Hasil = { permintaan: Permintaan; dibuat: PesananDibuat | null; galat: unknown };

let dasar: DataDasar;
let perjalananId: number;
let titik: number[];

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  await kosongkanPenjualan();
  ({ perjalananId } = await buatPerjalanan(dasar, { tanggal: hari(5) }));
  titik = await Promise.all([0, 1, 2, 3].map((u) => titikDi(perjalananId, u)));
});

/** Tiap pemesan: perangkat dan kontak sendiri, satu ruas acak, 1 sampai 4 kursi acak. */
function buatPermintaan(acak: () => number, gelombang: number): Permintaan[] {
  return Array.from({ length: JUMLAH_PEMESAN }, (_, i) => {
    const [naik, turun] = RUAS[Math.floor(acak() * RUAS.length)]!;
    const jumlah = 1 + Math.floor(acak() * 4);
    const kursi = new Set<string>();
    while (kursi.size < jumlah) kursi.add(KURSI[Math.floor(acak() * KURSI.length)]!);
    const nomor = gelombang * 10_000 + i;
    return { nomor, pemesan: { aktor: null, perangkatHash: `beban-${nomor}`, akses: [], ip: `10.${(nomor >> 16) & 255}.${(nomor >> 8) & 255}.${nomor & 255}` }, naik, turun, kursi: [...kursi] };
  });
}

/** Semua permintaan dilepas pada putaran event loop yang sama. */
async function serbu(daftar: Permintaan[], sekarang: Date): Promise<Hasil[]> {
  const jawaban = await Promise.allSettled(
    daftar.map((p) =>
      buatPesanan(
        p.pemesan,
        {
          perjalananId,
          urutanNaik: p.naik,
          urutanTurun: p.turun,
          titikNaikId: titik[p.naik]!,
          titikTurunId: titik[p.turun]!,
          penumpang: p.kursi.map((k) => ({ kursi: k, nama: "Penumpang Beban" })),
          kontak: { nama: "Pemesan Beban", email: `beban${p.nomor}@tes.lokal`, telepon: `+62811${String(1_000_000 + p.nomor).slice(-7)}` },
          totalDilihat: HARGA[`${p.naik}-${p.turun}`]! * p.kursi.length,
          kunciIdempoten: randomUUID(),
        },
        { sekarang },
      ),
    ),
  );
  return jawaban.map((j, i) => ({ permintaan: daftar[i]!, dibuat: j.status === "fulfilled" ? j.value : null, galat: j.status === "rejected" ? j.reason : null }));
}

type TiketAktif = { nomorKursi: string; urutanNaik: number; urutanTurun: number; status: string; pesananId: string };

const tiketAktif = async (): Promise<TiketAktif[]> =>
  db
    .select({ nomorKursi: tiket.nomorKursi, urutanNaik: tiket.urutanNaik, urutanTurun: tiket.urutanTurun, status: tiket.status, pesananId: tiket.pesananId })
    .from(tiket)
    .where(inArray(tiket.status, ["terkunci", "terjual"]));

const tumpangTindih = (a: { urutanNaik: number; urutanTurun: number }, naik: number, turun: number) => a.urutanNaik < turun && naik < a.urutanTurun;

/** Menghitung ulang di JavaScript, terpisah dari constraint dan dari kueri kursiGanda. */
function pasanganGanda(daftar: TiketAktif[]): string[] {
  const ganda: string[] = [];
  const perKursi = Map.groupBy(daftar, (t) => t.nomorKursi);
  for (const [nomor, punya] of perKursi) {
    for (let i = 0; i < punya.length; i++) {
      for (let j = i + 1; j < punya.length; j++) {
        if (tumpangTindih(punya[i]!, punya[j]!.urutanNaik, punya[j]!.urutanTurun)) ganda.push(`${nomor} [${punya[i]!.urutanNaik},${punya[i]!.urutanTurun}) & [${punya[j]!.urutanNaik},${punya[j]!.urutanTurun})`);
      }
    }
  }
  return ganda;
}

/** Tiap penolakan harus benar: kursi yang disebut memang diminta dan memang terisi pada ruas yang bersinggungan. */
function periksaPenolakan(hasil: Hasil[], aktif: TiketAktif[]): void {
  for (const h of hasil.filter((x) => x.dibuat === null)) {
    expect(h.galat, `permintaan ${h.permintaan.nomor}: ${String(h.galat)}`).toBeInstanceOf(GalatKursiDiambil);
    const disebut = (h.galat as GalatKursiDiambil).kolom.kursi ?? [];
    expect(disebut.length).toBeGreaterThan(0);
    for (const nomor of disebut) {
      expect(h.permintaan.kursi).toContain(nomor);
      const terisi = aktif.some((t) => t.nomorKursi === nomor && tumpangTindih(t, h.permintaan.naik, h.permintaan.turun));
      expect(terisi, `permintaan ${h.permintaan.nomor} ditolak untuk kursi ${nomor} yang ternyata kosong`).toBe(true);
    }
  }
}

function periksaKapasitas(aktif: TiketAktif[]): void {
  // Pada tiap potongan jalan antara dua kota berurutan, penumpang tidak boleh melebihi jumlah kursi.
  for (const [naik, turun] of [[0, 1], [1, 2], [2, 3]] as const) {
    expect(aktif.filter((t) => tumpangTindih(t, naik, turun)).length).toBeLessThanOrEqual(KURSI.length);
  }
}

describe("Aturan 1: rebutan kursi di bawah beban", () => {
  const acak = pembangkit(BENIH);
  const t0 = new Date();
  let gelombang1: Hasil[];
  let dibayar: Hasil[];
  let dibiarkan: Hasil[];

  it(`Aturan 1: ${JUMLAH_PEMESAN} pemesan bersamaan pada satu perjalanan menghasilkan nol kursi ganda`, { timeout: 180_000 }, async () => {
    const mulai = performance.now();
    gelombang1 = await serbu(buatPermintaan(acak, 1), t0);
    const lama = Math.round(performance.now() - mulai);

    const menang = gelombang1.filter((h) => h.dibuat !== null);
    const aktif = await tiketAktif();
    console.info(`[beban] gelombang 1: ${gelombang1.length} permintaan, ${menang.length} pesanan dibuat, ${gelombang1.length - menang.length} ditolak, ${aktif.length} kursi terkunci, ${lama} ms (benih ${BENIH})`);

    // Tidak ada dua tiket aktif di kursi yang sama pada ruas yang tumpang tindih: dihitung dua cara.
    expect(await kursiGanda(perjalananId)).toBe(0);
    expect(pasanganGanda(aktif)).toEqual([]);
    periksaKapasitas(aktif);

    // Ada yang menang, dan semua yang kalah diminta memilih ulang karena alasan yang benar.
    expect(menang.length).toBeGreaterThan(0);
    periksaPenolakan(gelombang1, aktif);

    // Tidak ada pesanan setengah jadi: jumlah pesanan sama dengan jumlah yang berhasil, dan tiap
    // pesanan memegang persis kursi yang dimintanya.
    expect(await db.$count(pesanan)).toBe(menang.length);
    expect(aktif.length).toBe(menang.reduce((n, h) => n + h.permintaan.kursi.length, 0));
    const idDariKode = new Map((await db.select({ id: pesanan.id, kode: pesanan.kodeBooking, status: pesanan.status }).from(pesanan)).map((p) => [p.kode, p]));
    for (const h of menang) {
      const p = idDariKode.get(h.dibuat!.kode)!;
      expect(p.status).toBe("menunggu_bayar");
      const milik = aktif.filter((t) => t.pesananId === p.id);
      expect(milik.map((t) => t.nomorKursi).sort()).toEqual([...h.permintaan.kursi].sort());
      expect(milik.every((t) => t.status === "terkunci" && t.urutanNaik === h.permintaan.naik && t.urutanTurun === h.permintaan.turun)).toBe(true);
    }
  });

  it("Aturan 3 dan 4 di bawah beban: separuh pemenang membayar bersamaan, tiap webhook dikirim tiga kali", { timeout: 180_000 }, async () => {
    const menang = gelombang1.filter((h) => h.dibuat !== null);
    dibayar = menang.filter((_, i) => i % 2 === 0);
    dibiarkan = menang.filter((_, i) => i % 2 === 1);

    await Promise.all(
      dibayar.map(async (h) => {
        const p = { kode: h.dibuat!.kode, pemesan: denganAkses(h.permintaan.pemesan, h.dibuat!) };
        const { referensi } = await bayarLunas(p);
        // Notifikasi yang sama datang lagi dua kali, bersamaan.
        await Promise.all([kirimWebhook(referensi), kirimWebhook(referensi)]);
      }),
    );

    const kode = dibayar.map((h) => h.dibuat!.kode);
    const baris = await db.select().from(pesanan).where(inArray(pesanan.kodeBooking, kode));
    expect(baris.map((p) => p.status)).toEqual(kode.map(() => "terbit"));
    const tiketTerjual = await db.select().from(tiket).where(eq(tiket.status, "terjual"));
    expect(tiketTerjual.length).toBe(dibayar.reduce((n, h) => n + h.permintaan.kursi.length, 0));
    // Satu pembayaran lunas per pesanan, walau notifikasinya datang tiga kali.
    expect(await db.$count(pembayaran, eq(pembayaran.status, "lunas"))).toBe(dibayar.length);
    expect(new Set(tiketTerjual.map((t) => t.tokenQr)).size).toBe(tiketTerjual.length);
    expect(await kursiGanda(perjalananId)).toBe(0);
  });

  it(`Aturan 2 di bawah beban: setelah 15 menit, ${JUMLAH_PEMESAN} pemesan baru berebut kursi yang kuncinya habis; kursi terjual tidak tersentuh`, { timeout: 180_000 }, async () => {
    const terjualSebelum = (await tiketAktif()).filter((t) => t.status === "terjual");
    const t1 = tambahMenit(t0, 15);

    const mulai = performance.now();
    const gelombang2 = await serbu(buatPermintaan(acak, 2), t1);
    const lama = Math.round(performance.now() - mulai);

    const menang = gelombang2.filter((h) => h.dibuat !== null);
    const aktif = await tiketAktif();
    console.info(`[beban] gelombang 2: ${gelombang2.length} permintaan, ${menang.length} pesanan dibuat, ${gelombang2.length - menang.length} ditolak, ${lama} ms`);

    expect(await kursiGanda(perjalananId)).toBe(0);
    expect(pasanganGanda(aktif)).toEqual([]);
    periksaKapasitas(aktif);
    periksaPenolakan(gelombang2, aktif);

    // Kunci gelombang pertama yang tidak dibayar sudah dilepas semuanya, dan kursinya diperebutkan lagi.
    const kedaluwarsa = await db.select({ status: pesanan.status }).from(pesanan).where(inArray(pesanan.kodeBooking, dibiarkan.map((h) => h.dibuat!.kode)));
    expect(kedaluwarsa.map((p) => p.status)).toEqual(dibiarkan.map(() => "kedaluwarsa"));
    expect(menang.length).toBeGreaterThan(0);

    // Kursi yang sudah terjual tetap milik pembelinya.
    const terjualSesudah = aktif.filter((t) => t.status === "terjual");
    const kunciBaris = (t: TiketAktif) => `${t.pesananId}:${t.nomorKursi}:${t.urutanNaik}-${t.urutanTurun}`;
    expect(terjualSesudah.map(kunciBaris).sort()).toEqual(terjualSebelum.map(kunciBaris).sort());
    expect(aktif.length).toBe(terjualSebelum.length + menang.reduce((n, h) => n + h.permintaan.kursi.length, 0));
  });
});
