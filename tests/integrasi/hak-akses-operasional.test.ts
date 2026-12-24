/**
 * Aturan 11 untuk Tahap 3: hak akses diperiksa di server pada setiap aksi loket, kru,
 * operasional, dan keuangan (PRD "Pengguna dan peran").
 *
 * Setiap fungsi layanan dipanggil langsung dengan masukan yang sah oleh setiap peran. Peran
 * tanpa izin harus ditolak tanpa mengubah satu baris pun; peran yang berizin tidak boleh
 * ditolak karena izin. Daftar fungsi dibandingkan dengan ekspor modul, jadi layanan baru yang
 * lupa didaftarkan membuat tes ini gagal.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db/klien";
import { refund, setoranKas, type Peran } from "@/db/skema";
import { GalatAkses } from "@/lib/galat";
import { hariIniWib, wibKeUtc } from "@/lib/waktu";
import type { Aktor } from "@/server/izin";
import * as keuangan from "@/server/layanan/keuangan";
import * as loket from "@/server/layanan/loket";
import * as manifes from "@/server/layanan/manifes";
import * as operasi from "@/server/layanan/operasi";
import { batalkanPesanan } from "@/server/layanan/pesanan";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, potret, type DataDasar } from "./bantuan";
import { buatBusLain, masukanLoket, tugaskan } from "./bantuan-operasional";
import { bayarLunas, pesan, tiketDari } from "./bantuan-penjualan";

type Panggil = (aktor: Aktor | null) => Promise<unknown>;

const SEMUA_PERAN: Peran[] = ["penumpang", "loket", "kru", "admin", "keuangan"];
const TANGGAL = hari(5);
const SAAT_NAIK = wibKeUtc(TANGGAL, "06:30");

let dasar: DataDasar;
let perjalananId: number;
let busKecilId: number;
let tiketTanpaKursi: { id: string; tokenQr: string };
let refundId: string;
let setoranId: number;
const aktorPer = {} as Record<Peran, Aktor>;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  for (const peran of SEMUA_PERAN) aktorPer[peran] = await buatAktor(peran);
  ({ perjalananId } = await buatPerjalanan(dasar, { tanggal: TANGGAL }));
  busKecilId = (await buatBusLain(dasar, { baris: 5 })).busId;
  await tugaskan(aktorPer.kru, perjalananId);

  // Satu tiket lunas di kursi yang tidak ada di bus kecil, satu refund yang menunggu, satu setoran.
  const p = await pesan(perjalananId, 1, 2, ["6A"]);
  await bayarLunas(p);
  tiketTanpaKursi = (await tiketDari(p.kode))[0]!;
  const batal = await pesan(perjalananId, 1, 2, ["1A"]);
  await bayarLunas(batal);
  await batalkanPesanan(batal.pemesan, batal.kode, { nilaiDisetujui: 135_000 });
  refundId = (await db.select({ id: refund.id }).from(refund))[0]!.id;
  setoranId = (await db.insert(setoranKas).values({ petugasId: aktorPer.loket.id, tanggal: hariIniWib(), nilai: 10_000 }).returning({ id: setoranKas.id }))[0]!.id;
});

/** Masukan sah: bila pemeriksaan izin hilang, pemanggilan ini BERHASIL dan membaca atau mengubah data. */
function daftar(): { izin: Peran[]; fungsi: Record<string, Panggil> }[] {
  const k = dasar.kotaId;
  return [
    {
      // O-03: loket dan agen; admin menambah pesanan lewat layar yang sama.
      izin: ["loket", "admin"],
      fungsi: {
        "loket.pilihanLoket": (a) => loket.pilihanLoket(a),
        "loket.cariUntukLoket": (a) => loket.cariUntukLoket(a, { asalId: k.Medan, tujuanId: k.Sidikalang, tanggal: TANGGAL }),
        "loket.ruasUntukLoket": (a) => loket.ruasUntukLoket(a, { perjalananId, urutanNaik: 1, urutanTurun: 2 }),
        "loket.jualDiLoket": async (a) => loket.jualDiLoket(a, await masukanLoket(perjalananId, 0, 1, ["7D"], { kunciIdempoten: randomUUID() })),
        "loket.daftarPenjualanLoket": (a) => loket.daftarPenjualanLoket(a),
        "loket.ambilPenjualanLoket": (a) => loket.ambilPenjualanLoket(a, "ABCDEFG"),
      },
    },
    {
      // O-04: manifes untuk kru (yang ditugaskan) dan admin.
      izin: ["kru", "admin"],
      fungsi: {
        "manifes.perjalananKru": (a) => manifes.perjalananKru(a),
        "manifes.ambilManifes": (a) => manifes.ambilManifes(a, perjalananId),
        "manifes.csvManifes": (a) => manifes.csvManifes(a, perjalananId),
      },
    },
    {
      // O-04: memindai dan menandai hanya kru.
      izin: ["kru"],
      fungsi: {
        "manifes.pindaiTiket": (a) => manifes.pindaiTiket(a, { perjalananId, token: tiketTanpaKursi.tokenQr }, { sekarang: SAAT_NAIK }),
        "manifes.tandaiPenumpang": (a) => manifes.tandaiPenumpang(a, { perjalananId, tiketId: tiketTanpaKursi.id, tanda: "tidak_hadir" }, { sekarang: SAAT_NAIK }),
        "manifes.paketLuring": (a) => manifes.paketLuring(a, perjalananId, { sekarang: SAAT_NAIK }),
        "manifes.sinkronLuring": (a) =>
          manifes.sinkronLuring(
            a,
            { perjalananId, pindaian: [{ idKlien: "7b0f5a52-5c0e-4d0c-9a53-2f8a8f0f4d11", cara: "manual", hasil: "tidak_hadir", alasan: null, tiketId: tiketTanpaKursi.id, token: null, waktu: SAAT_NAIK.toISOString() }] },
            { sekarang: SAAT_NAIK },
          ),
      },
    },
    {
      // O-07: keuangan.
      izin: ["keuangan"],
      fungsi: {
        "keuangan.daftarTransaksi": (a) => keuangan.daftarTransaksi(a),
        "keuangan.daftarRefund": (a) => keuangan.daftarRefund(a),
        "keuangan.rekonsiliasiHari": (a) => keuangan.rekonsiliasiHari(a),
        "keuangan.riwayatTutup": (a) => keuangan.riwayatTutup(a),
        "keuangan.gagalkanRefund": (a) => keuangan.gagalkanRefund(a, { id: refundId, catatan: "Rekening ditolak bank" }),
        "keuangan.selesaikanRefund": (a) => keuangan.selesaikanRefund(a, { id: refundId, saluran: "transfer_bank", referensiBukti: "TRF-001", catatan: null }),
        "keuangan.catatSetoran": (a) => keuangan.catatSetoran(a, { petugasId: aktorPer.loket.id, tanggal: hariIniWib(), nilai: 5_000, catatan: null }),
        "keuangan.hapusSetoran": (a) => keuangan.hapusSetoran(a, setoranId),
        "keuangan.tutupHari": (a) => keuangan.tutupHari(a, { tanggal: hari(-1), penjelasan: "Ditutup untuk uji hak akses saja" }),
        "keuangan.bukaHari": (a) => keuangan.bukaHari(a, { tanggal: hari(-1) }),
      },
    },
    {
      // O-05 dan penugasan kru: admin. Urutannya penting untuk peran yang berizin: batal perjalanan paling akhir.
      izin: ["admin"],
      fungsi: {
        "operasi.ambilOperasi": (a) => operasi.ambilOperasi(a, perjalananId),
        "operasi.aturKru": (a) => operasi.aturKru(a, { perjalananId, kruIds: [aktorPer.kru.id] }),
        "operasi.gantiBus": (a) => operasi.gantiBus(a, { perjalananId, busId: busKecilId, alasan: "Bus semula rusak" }),
        "operasi.pindahKursi": (a) => operasi.pindahKursi(a, { tiketId: tiketTanpaKursi.id, kursi: "2A" }),
        "operasi.refundTiketPo": (a) => operasi.refundTiketPo(a, { tiketId: tiketTanpaKursi.id }),
        "operasi.ubahJamPerjalanan": (a) => operasi.ubahJamPerjalanan(a, { perjalananId, jam: "07:30", alasan: "Bus terlambat tiba" }),
        "operasi.batalkanPerjalanan": (a) => operasi.batalkanPerjalanan(a, { perjalananId, alasan: "Jalan longsor" }),
      },
    },
  ];
}

describe("Aturan 11 hak akses layanan Tahap 3", () => {
  it("semua fungsi layanan loket, manifes, operasi, dan keuangan yang diekspor ikut diuji", () => {
    const diekspor = Object.entries({ loket, manifes, operasi, keuangan }).flatMap(([modul, isi]) =>
      Object.entries(isi)
        .filter(([, nilai]) => typeof nilai === "function")
        .map(([nama]) => `${modul}.${nama}`),
    );
    const diuji = daftar().flatMap((d) => Object.keys(d.fungsi));
    expect([...diuji].sort()).toEqual([...diekspor].sort());
    expect(diuji.length).toBeGreaterThanOrEqual(27);
  });

  it("O-03 O-04 O-05 O-07 peran tanpa izin dan pengunjung tanpa sesi ditolak di setiap fungsi, tanpa mengubah data", async () => {
    const sebelum = await potret();
    let jumlah = 0;
    for (const { izin, fungsi } of daftar()) {
      for (const [nama, panggil] of Object.entries(fungsi)) {
        for (const peran of SEMUA_PERAN.filter((p) => !izin.includes(p))) {
          const galat = await galatDari(() => panggil(aktorPer[peran]));
          expect(galat, `${nama} oleh ${peran}`).toBeInstanceOf(GalatAkses);
          expect((galat as GalatAkses).kode, `${nama} oleh ${peran}`).toBe("DILARANG");
          jumlah += 1;
        }
        const tanpaSesi = await galatDari(() => panggil(null));
        expect(tanpaSesi, `${nama} tanpa sesi`).toBeInstanceOf(GalatAkses);
        expect((tanpaSesi as GalatAkses).kode, `${nama} tanpa sesi`).toBe("BELUM_MASUK");
        jumlah += 1;
      }
    }
    expect(jumlah).toBeGreaterThan(100);
    expect(await potret()).toEqual(sebelum);
  });

  it("O-03 O-04 O-05 O-07 peran yang berizin tidak ditolak karena izin", async () => {
    for (const { izin, fungsi } of daftar()) {
      for (const [nama, panggil] of Object.entries(fungsi)) {
        for (const peran of izin) {
          let galat: unknown = null;
          try {
            await panggil(aktorPer[peran]);
          } catch (e) {
            galat = e;
          }
          // Aturan bisnis boleh menolak (misalnya kode booking yang tidak ada); izin tidak boleh.
          expect(galat, `${nama} oleh ${peran}`).not.toBeInstanceOf(GalatAkses);
        }
      }
    }
  });
});
