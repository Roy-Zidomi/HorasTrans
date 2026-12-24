/**
 * O-08 dan Aturan 11: hak akses diperiksa di server pada setiap aksi.
 * Tes wajib: selain Admin, tidak ada peran yang bisa mengubah data master.
 *
 * Tes ini memanggil layanan server secara langsung, yaitu lapisan yang dipanggil setiap
 * server action. Menyembunyikan tombol tidak berpengaruh di sini. Pemanggilan lewat HTTP
 * dengan cookie peran lain diuji di tests/e2e/hak-akses.spec.ts.
 *
 * Daftar fungsi diambil dari ekspor modul, jadi layanan baru yang lupa didaftarkan
 * membuat tes ini gagal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { Peran } from "@/db/skema";
import { GalatAkses } from "@/lib/galat";
import type { Aktor } from "@/server/izin";
import * as akun from "@/server/layanan/akun";
import * as armada from "@/server/layanan/armada";
import * as aturan from "@/server/layanan/aturan";
import * as audit from "@/server/layanan/audit";
import * as jadwal from "@/server/layanan/jadwal";
import * as kota from "@/server/layanan/kota";
import * as perjalanan from "@/server/layanan/perjalanan";
import * as ringkasan from "@/server/layanan/ringkasan";
import * as rute from "@/server/layanan/rute";
import * as tarif from "@/server/layanan/tarif";
import { buatAktor, buatDataDasar, buatPerjalanan, buatTarifDasar, galatDari, hari, kosongkan, potret, type DataDasar } from "./bantuan";

type Panggil = (aktor: Aktor | null) => Promise<unknown>;

const BUKAN_ADMIN: Peran[] = ["penumpang", "loket", "kru", "keuangan"];

let dasar: DataDasar;
let admin: Aktor;
let jadwalId: number;
let tarifId: number;
let titikId: number;
let akunLoketId: string;
const aktorPer = {} as Record<Peran, Aktor>;

beforeAll(async () => {
  await kosongkan();
  dasar = await buatDataDasar();
  await buatTarifDasar(dasar);
  admin = await buatAktor("admin");
  for (const peran of BUKAN_ADMIN) aktorPer[peran] = await buatAktor(peran);
  akunLoketId = aktorPer.loket.id;
  ({ jadwalId } = await buatPerjalanan(dasar, { tanggal: hari(10) }));
  tarifId = (await tarif.daftarTarif(admin)).baris[0]!.id;
  titikId = (await kota.ambilKota(admin, dasar.kotaId.Medan)).titik[0]!.id;
});

/** Masukan sah: bila pemeriksaan izin hilang, pemanggilan ini BERHASIL dan mengubah basis data. */
function mutasi(): Record<string, Panggil> {
  const k = dasar.kotaId;
  const isiJadwal = {
    nama: "Sore",
    ruteId: dasar.ruteId,
    jamBerangkat: "16:00",
    hariOperasi: [1, 2, 3, 4, 5, 6, 7],
    berlakuDari: hari(20),
    berlakuSampai: hari(25),
    busIds: [dasar.busId],
  };
  return {
    // Kota dan titik naik
    "kota.buatKota": (a) => kota.buatKota(a, { nama: "Tarutung", titik: { nama: "Loket Tarutung", alamat: "Jl. Contoh", titikPeta: "2.0167, 98.9667" } }),
    "kota.ubahKota": (a) => kota.ubahKota(a, { id: k.Medan, nama: "Kota Medan" }),
    "kota.rencanaHapusKota": (a) => kota.rencanaHapusKota(a, k.Medan),
    "kota.hapusKota": (a) => kota.hapusKota(a, k.Medan),
    "kota.aktifkanKota": (a) => kota.aktifkanKota(a, k.Medan),
    "kota.simpanTitikNaik": (a) => kota.simpanTitikNaik(a, { kotaId: k.Medan, nama: "Loket Amplas", alamat: "Terminal Amplas", titikPeta: "" }),
    "kota.rencanaHapusTitikNaik": (a) => kota.rencanaHapusTitikNaik(a, titikId),
    "kota.hapusTitikNaik": (a) => kota.hapusTitikNaik(a, titikId),
    // Rute
    "rute.simpanRute": (a) =>
      rute.simpanRute(a, {
        nama: "Medan - Sidikalang",
        kota: [
          { kotaId: k.Medan, menitTempuh: 0, menitSinggah: 0 },
          { kotaId: k.Sidikalang, menitTempuh: 300, menitSinggah: 0 },
        ],
      }),
    "rute.rencanaHapusRute": (a) => rute.rencanaHapusRute(a, dasar.ruteId),
    "rute.hapusRute": (a) => rute.hapusRute(a, dasar.ruteId),
    "rute.aktifkanRute": (a) => rute.aktifkanRute(a, dasar.ruteId),
    // Armada
    "armada.simpanKelas": (a) => armada.simpanKelas(a, { nama: "Eksekutif" }),
    "armada.rencanaHapusKelas": (a) => armada.rencanaHapusKelas(a, dasar.kelasId),
    "armada.hapusKelas": (a) => armada.hapusKelas(a, dasar.kelasId),
    "armada.aktifkanKelas": (a) => armada.aktifkanKelas(a, dasar.kelasId),
    "armada.simpanDenah": (a) => armada.simpanDenah(a, { nama: "Mini 2 kursi", jumlahBaris: 1, jumlahKolom: 2, kursi: [{ nomor: "1A", baris: 0, kolom: 0 }, { nomor: "1B", baris: 0, kolom: 1 }] }),
    "armada.rencanaHapusDenah": (a) => armada.rencanaHapusDenah(a, dasar.denahId),
    "armada.hapusDenah": (a) => armada.hapusDenah(a, dasar.denahId),
    "armada.aktifkanDenah": (a) => armada.aktifkanDenah(a, dasar.denahId),
    "armada.simpanBus": (a) => armada.simpanBus(a, { nomorPolisi: "BK 7099 HT", kelasId: dasar.kelasId, denahId: dasar.denahId }),
    "armada.rencanaHapusBus": (a) => armada.rencanaHapusBus(a, dasar.busId),
    "armada.hapusBus": (a) => armada.hapusBus(a, dasar.busId),
    "armada.aktifkanBus": (a) => armada.aktifkanBus(a, dasar.busId),
    // Tarif
    "tarif.buatTarif": (a) => tarif.buatTarif(a, { kotaAsalId: k.Medan, kotaTujuanId: k.Sidikalang, kelasId: dasar.kelasId, harga: 175_000, berlakuDari: hari(40), berlakuSampai: hari(50), duaArah: true }),
    "tarif.ubahTarif": (a) => tarif.ubahTarif(a, { id: tarifId, harga: 99_000, berlakuDari: hari(-30), berlakuSampai: null }),
    "tarif.rencanaHapusTarif": (a) => tarif.rencanaHapusTarif(a, tarifId),
    "tarif.hapusTarif": (a) => tarif.hapusTarif(a, tarifId),
    // Jadwal
    "jadwal.pratinjauJadwal": (a) => jadwal.pratinjauJadwal(a, isiJadwal),
    "jadwal.simpanJadwal": (a) => jadwal.simpanJadwal(a, isiJadwal),
    "jadwal.rencanaHapusJadwal": (a) => jadwal.rencanaHapusJadwal(a, jadwalId),
    "jadwal.hapusJadwal": (a) => jadwal.hapusJadwal(a, jadwalId),
    "jadwal.aktifkanJadwal": (a) => jadwal.aktifkanJadwal(a, jadwalId),
    // Tahap 4: memilih jadwal yang dijual di web.
    "jadwal.aturJualWeb": (a) => jadwal.aturJualWeb(a, jadwalId, false),
    // Akun staf
    "akun.buatAkun": (a) => akun.buatAkun(a, { nama: "Staf Baru", email: "baru@tes.lokal", peran: "admin", kotaTugasId: null }),
    "akun.ubahAkun": (a) => akun.ubahAkun(a, { id: akunLoketId, peran: "admin", kotaTugasId: null, aktif: true }),
    "akun.rencanaHapusAkun": (a) => akun.rencanaHapusAkun(a, akunLoketId),
    "akun.hapusAkun": (a) => akun.hapusAkun(a, akunLoketId),
    "akun.aturUlangSandi": (a) => akun.aturUlangSandi(a, akunLoketId),
    "akun.aturUlangDuaLangkah": (a) => akun.aturUlangDuaLangkah(a, akunLoketId),
    // Aturan layanan
    "aturan.ubahAturan": (a) =>
      aturan.ubahAturan(a, {
        menitKunciKursi: 5,
        maksPesananBelumBayar: 2,
        hariMasaJual: 60,
        menitTutupPenjualanWeb: 30,
        jamRefundAtas: 48,
        jamRefundBawah: 24,
        persenRefundAtas: 100,
        persenRefundTengah: 100,
        persenRefundBawah: 100,
        persenRefundDibatalkanPo: 100,
        masaJualKhusus: [],
      }),
  };
}

function baca(): Record<string, Panggil> {
  return {
    "kota.daftarKota": (a) => kota.daftarKota(a),
    "kota.pilihanKota": (a) => kota.pilihanKota(a),
    "kota.ambilKota": (a) => kota.ambilKota(a, dasar.kotaId.Medan),
    "rute.daftarRute": (a) => rute.daftarRute(a),
    "rute.pilihanRute": (a) => rute.pilihanRute(a),
    "rute.ambilRute": (a) => rute.ambilRute(a, dasar.ruteId),
    "armada.daftarKelas": (a) => armada.daftarKelas(a),
    "armada.daftarDenah": (a) => armada.daftarDenah(a),
    "armada.ambilDenah": (a) => armada.ambilDenah(a, dasar.denahId),
    "armada.pilihanDenah": (a) => armada.pilihanDenah(a),
    "armada.daftarBus": (a) => armada.daftarBus(a),
    "armada.pilihanBus": (a) => armada.pilihanBus(a),
    "armada.ambilBus": (a) => armada.ambilBus(a, dasar.busId),
    "tarif.daftarTarif": (a) => tarif.daftarTarif(a),
    "tarif.ambilTarif": (a) => tarif.ambilTarif(a, tarifId),
    "jadwal.daftarJadwal": (a) => jadwal.daftarJadwal(a),
    "jadwal.ambilJadwal": (a) => jadwal.ambilJadwal(a, jadwalId),
    "jadwal.pilihanJadwal": (a) => jadwal.pilihanJadwal(a),
    "perjalanan.daftarPerjalanan": (a) => perjalanan.daftarPerjalanan(a),
    "akun.daftarAkun": (a) => akun.daftarAkun(a),
    "akun.ambilAkun": (a) => akun.ambilAkun(a, akunLoketId),
    "aturan.ambilAturan": (a) => aturan.ambilAturan(a),
    "audit.daftarAudit": (a) => audit.daftarAudit(a),
    "audit.ambilAudit": (a) => audit.ambilAudit(a, 1),
    "audit.auditTerbaru": (a) => audit.auditTerbaru(a),
    "ringkasan.ambilRingkasan": (a) => ringkasan.ambilRingkasan(a),
  };
}

const AWALAN_TULIS = /^(buat|ubah|hapus|simpan|aktifkan|atur|rencanaHapus|pratinjau)[A-Z]/;
const AWALAN_BACA = /^(daftar|ambil|pilihan|auditTerbaru)/;
const MODUL = { kota, rute, armada, tarif, jadwal, perjalanan, akun, aturan, audit, ringkasan };

function eksporCocok(pola: RegExp): string[] {
  return Object.entries(MODUL).flatMap(([nama, modul]) =>
    Object.entries(modul)
      .filter(([kunci, nilai]) => typeof nilai === "function" && pola.test(kunci))
      .map(([kunci]) => `${nama}.${kunci}`),
  );
}

describe("O-08 hak akses: daftar layanan lengkap", () => {
  it("setiap fungsi tulis yang diekspor layanan data master ikut diuji", () => {
    expect(Object.keys(mutasi()).sort()).toEqual(eksporCocok(AWALAN_TULIS).sort());
  });

  it("setiap fungsi baca yang diekspor layanan data master ikut diuji", () => {
    expect(Object.keys(baca()).sort()).toEqual(eksporCocok(AWALAN_BACA).sort());
  });
});

describe("O-08 hak akses: selain Admin tidak bisa mengubah data master", () => {
  for (const peran of BUKAN_ADMIN) {
    it(`peran ${peran} ditolak di semua aksi tulis, dan tidak ada satu baris pun yang berubah`, async () => {
      const sebelum = await potret();
      for (const [nama, panggil] of Object.entries(mutasi())) {
        const galat = await galatDari(() => panggil(aktorPer[peran]));
        expect(galat, nama).toBeInstanceOf(GalatAkses);
        expect((galat as GalatAkses).kode, nama).toBe("DILARANG");
      }
      expect(await potret()).toEqual(sebelum);
    });
  }

  it("tanpa login semua aksi tulis ditolak, dan tidak ada satu baris pun yang berubah", async () => {
    const sebelum = await potret();
    for (const [nama, panggil] of Object.entries(mutasi())) {
      const galat = await galatDari(() => panggil(null));
      expect(galat, nama).toBeInstanceOf(GalatAkses);
      expect((galat as GalatAkses).kode, nama).toBe("BELUM_MASUK");
    }
    expect(await potret()).toEqual(sebelum);
  });

  it("aktor dengan peran palsu yang tidak dikenal juga ditolak", async () => {
    const palsu = { ...aktorPer.loket, peran: "superadmin" as Peran };
    for (const [nama, panggil] of Object.entries(mutasi())) {
      expect(await galatDari(() => panggil(palsu)), nama).toBeInstanceOf(GalatAkses);
    }
  });
});

describe("O-08 hak akses: data master panel hanya terbaca oleh Admin", () => {
  for (const peran of BUKAN_ADMIN) {
    it(`peran ${peran} ditolak di semua aksi baca`, async () => {
      for (const [nama, panggil] of Object.entries(baca())) {
        expect(await galatDari(() => panggil(aktorPer[peran])), nama).toBeInstanceOf(GalatAkses);
      }
    });
  }

  it("tanpa login semua aksi baca ditolak", async () => {
    for (const [nama, panggil] of Object.entries(baca())) {
      expect(await galatDari(() => panggil(null)), nama).toBeInstanceOf(GalatAkses);
    }
  });
});

describe("O-08 hak akses: Admin diterima (pembanding, supaya penolakan di atas bukan karena masukan salah)", () => {
  it("Admin bisa membaca semua data master", async () => {
    for (const [nama, panggil] of Object.entries(baca())) {
      if (nama === "audit.ambilAudit") continue; // belum ada catatan bernomor 1 saat ini
      await expect(panggil(admin), nama).resolves.toBeDefined();
    }
  });

  it("Admin bisa menjalankan aksi tulis dengan masukan yang sama", async () => {
    const daftar = mutasi();
    // Urutan dipilih supaya tiap aksi sah: yang membuat lebih dulu, yang menghapus belakangan.
    const urutan = [
      "kota.buatKota", "kota.ubahKota", "kota.simpanTitikNaik", "rute.simpanRute", "armada.simpanKelas", "armada.simpanDenah",
      "armada.simpanBus", "tarif.buatTarif", "tarif.ubahTarif", "jadwal.pratinjauJadwal", "jadwal.simpanJadwal",
      "akun.buatAkun", "akun.ubahAkun", "akun.aturUlangSandi", "aturan.ubahAturan",
    ];
    const sebelum = await potret();
    for (const nama of urutan) {
      await expect(daftar[nama]!(admin), nama).resolves.toBeDefined();
    }
    expect(await potret()).not.toEqual(sebelum);
  });
});
