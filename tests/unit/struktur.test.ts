/**
 * O-08 dan Aturan 11: penjaga struktur. Tes ini membaca kode sumber dan gagal bila ada
 * halaman panel tanpa pemeriksaan izin, server action yang tidak lewat pembungkus,
 * halaman yang menyentuh basis data secara langsung, layanan pesanan yang lupa memeriksa
 * pemiliknya, atau jalan baru menuju penerbitan tiket (Aturan 3).
 *
 * Ini bukan pengganti tes perilaku (tests/integrasi/hak-akses.test.ts dan
 * tests/e2e/hak-akses.spec.ts); ini mencegah halaman baru lupa dijaga.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const AKAR = path.resolve(import.meta.dirname, "../../src");

function berkas(folder: string): string[] {
  return readdirSync(folder).flatMap((nama) => {
    const jalur = path.join(folder, nama);
    return statSync(jalur).isDirectory() ? berkas(jalur) : [jalur];
  });
}

const relatif = (jalur: string) => path.relative(AKAR, jalur).replaceAll("\\", "/");
const semua = berkas(AKAR).filter((f) => /\.(ts|tsx)$/.test(f));

describe("O-08 struktur: tidak ada jalan pintas di sekitar pemeriksaan izin", () => {
  it("setiap halaman panel admin memanggil penjaga izin", () => {
    const halaman = semua.filter((f) => /app[\\/]admin[\\/].*page\.tsx$/.test(f));
    expect(halaman.length).toBeGreaterThanOrEqual(25);

    const tanpaPenjaga = halaman.filter((f) => !/wajibHalaman\(|<Penjaga\s/.test(readFileSync(f, "utf8"))).map(relatif);
    expect(tanpaPenjaga).toEqual([]);
  });

  it("O-03 O-04 O-07 setiap halaman loket, kru, dan keuangan memanggil penjaga izin dengan izin areanya", () => {
    const IZIN_AREA: Record<string, RegExp> = {
      loket: /wajibHalaman\("loket:jual"/,
      kru: /wajibHalaman\("(manifes:lihat|tiket:pindai)"/,
      keuangan: /wajibHalaman\("keuangan:kelola"/,
    };
    const halaman = semua.filter((f) => /app[\\/](loket|kru|keuangan)[\\/](.*[\\/])?page\.tsx$/.test(f));
    expect(halaman.length).toBeGreaterThanOrEqual(10);
    const tanpaPenjaga = halaman.filter((f) => !IZIN_AREA[relatif(f).split("/")[1]!]!.test(readFileSync(f, "utf8"))).map(relatif);
    expect(tanpaPenjaga).toEqual([]);

    // Halaman pindai memakai izin pindai, bukan sekadar izin melihat manifes.
    expect(readFileSync(path.join(AKAR, "app/kru/perjalanan/[id]/pindai/page.tsx"), "utf8")).toMatch(/wajibHalaman\("tiket:pindai"/);
    // Halaman operasional perjalanan memakai izin kelola, bukan sekadar izin melihat data master.
    expect(readFileSync(path.join(AKAR, "app/admin/perjalanan/[id]/page.tsx"), "utf8")).toMatch(/wajibHalaman\("perjalanan:kelola"/);
  });

  it("O-04 route handler di area staf memuat aktor dari sesi dan menyerahkannya ke layanan", () => {
    const rute = semua.filter((f) => /app[\\/](admin|loket|kru|keuangan)[\\/].*route\.ts$/.test(f));
    expect(rute.length).toBeGreaterThanOrEqual(1);
    const pelanggar = rute.filter((f) => !/\w+\(await ambilAktor\(\), /.test(readFileSync(f, "utf8"))).map(relatif);
    expect(pelanggar).toEqual([]);
  });

  it("kerangka area staf tidak dijadikan tempat pemeriksaan izin", () => {
    for (const berkasLayout of ["app/loket/layout.tsx", "app/kru/layout.tsx", "app/keuangan/layout.tsx", "komponen/staf/kerangka.tsx"]) {
      expect(readFileSync(path.join(AKAR, berkasLayout), "utf8"), berkasLayout).not.toMatch(/wajibHalaman\(/);
    }
  });

  it("layout panel admin tidak dijadikan satu-satunya tempat pemeriksaan izin", () => {
    // Layout tidak dijalankan ulang saat berpindah halaman, jadi tidak boleh ada yang bergantung padanya.
    const layout = readFileSync(path.join(AKAR, "app/admin/layout.tsx"), "utf8");
    expect(layout).not.toMatch(/wajibHalaman\(/);
  });

  it("setiap server action panel admin, loket, kru, dan keuangan lewat pembungkus jalankanAksi", () => {
    const aksi = semua.filter((f) => /app[\\/](admin|loket|kru|keuangan)[\\/].*aksi\.ts$/.test(f));
    expect(aksi.length).toBeGreaterThanOrEqual(13);
    for (const area of ["admin", "loket", "kru", "keuangan"]) expect(aksi.some((f) => relatif(f).startsWith(`app/${area}/`)), area).toBe(true);

    for (const f of aksi) {
      const isi = readFileSync(f, "utf8");
      expect(isi.startsWith('"use server";'), relatif(f)).toBe(true);
      const fungsi = isi.split(/^export async function /m).slice(1);
      expect(fungsi.length, relatif(f)).toBeGreaterThan(0);
      for (const badan of fungsi) {
        const nama = badan.slice(0, badan.indexOf("("));
        expect(badan, `${relatif(f)}: ${nama}`).toMatch(/return jalankanAksi\(\(aktor\) => \w+\(aktor[,)]/);
      }
    }
  });

  it("halaman, komponen, dan server action tidak mengakses basis data secara langsung", () => {
    const pelanggar = semua
      .filter((f) => /[\\/](app|komponen)[\\/]/.test(f))
      .filter((f) => !/app[\\/]api[\\/]sehat[\\/]route\.ts$/.test(f))
      .filter((f) => /from "@\/db\/klien"|from "drizzle-orm|from "postgres"/.test(readFileSync(f, "utf8")))
      .map(relatif);
    expect(pelanggar).toEqual([]);
  });

  it("setiap fungsi layanan yang diekspor dan menerima aktor memeriksa izin lebih dulu", () => {
    const layanan = semua.filter((f) => /server[\\/]layanan[\\/]\w+\.ts$/.test(f));
    const tanpaIzin: string[] = [];
    for (const f of layanan) {
      const isi = readFileSync(f, "utf8");
      for (const bagian of isi.split(/^export async function /m).slice(1)) {
        const baris = bagian.split("\n");
        const nama = bagian.slice(0, bagian.indexOf("("));
        // Tanda tangan berakhir di baris pertama berbentuk "): Promise<...> {"; baris sesudahnya adalah awal badan fungsi.
        const akhirTanda = baris.findIndex((b) => /\): Promise<.*> \{$/.test(b));
        if (akhirTanda < 0) {
          tanpaIzin.push(`${relatif(f)}: ${nama} (tipe kembalian Promise<...> tidak ditulis)`);
          continue;
        }
        const tanda = baris.slice(0, akhirTanda + 1).join("\n");
        if (!/\baktor: AktorMungkin\b/.test(tanda)) continue;
        if (!baris[akhirTanda + 1]?.trimStart().startsWith("wajibIzin(aktor, ")) tanpaIzin.push(`${relatif(f)}: ${nama}`);
      }
    }
    expect(tanpaIzin).toEqual([]);
  });

  it("setiap modul layanan yang menerima aktor ikut dalam tes hak akses per peran", () => {
    const folderTes = path.resolve(import.meta.dirname, "../integrasi");
    const tesHakAkses = readdirSync(folderTes)
      .filter((nama) => /^hak-akses.*\.test\.ts$/.test(nama))
      .map((nama) => readFileSync(path.join(folderTes, nama), "utf8"))
      .join("\n");
    const layanan = semua.filter((f) => /server[\\/]layanan[\\/]\w+\.ts$/.test(f) && /\baktor: AktorMungkin\b/.test(readFileSync(f, "utf8")));
    expect(layanan.length).toBeGreaterThanOrEqual(14);
    const belumDiuji = layanan.map((f) => path.basename(f, ".ts")).filter((nama) => !new RegExp(`import \\* as \\w+ from "@/server/layanan/${nama}";`).test(tesHakAkses));
    expect(belumDiuji).toEqual([]);
  });

  it("modul yang dipakai klien tidak memuat rahasia server", () => {
    const klien = semua.filter((f) => readFileSync(f, "utf8").startsWith('"use client"'));
    const pelanggar = klien.filter((f) => /process\.env\.(AUTH_SECRET|KUNCI_ENKRIPSI|DATABASE_URL)|@\/server\/auth\/(sandi|enkripsi|masuk)"/.test(readFileSync(f, "utf8"))).map(relatif);
    expect(pelanggar).toEqual([]);
  });
});

/** Fungsi layanan yang diekspor, dipecah menjadi nama, tanda tangan, dan baris pertama badannya. */
function fungsiLayanan(): { berkas: string; nama: string; tanda: string; barisPertama: string }[] {
  const layanan = semua.filter((f) => /server[\\/]layanan[\\/]\w+\.ts$/.test(f));
  return layanan.flatMap((f) =>
    readFileSync(f, "utf8")
      .split(/^export async function /m)
      .slice(1)
      .map((bagian) => {
        const baris = bagian.split("\n");
        const akhirTanda = baris.findIndex((b) => /\): Promise<.*> \{$/.test(b));
        return {
          berkas: relatif(f),
          nama: bagian.slice(0, bagian.indexOf("(")),
          tanda: baris.slice(0, akhirTanda + 1).join("\n"),
          barisPertama: baris[akhirTanda + 1]?.trim() ?? "",
        };
      }),
  );
}

describe("Aturan 3, 9, dan 11 struktur: pesanan hanya dibuka pemiliknya, tiket hanya terbit dari kabar gateway", () => {
  it("Aturan 11: setiap server action pesanan lewat pembungkus jalankanAksiPemesan", () => {
    const isi = readFileSync(path.join(AKAR, "app/(penumpang)/aksi.ts"), "utf8");
    expect(isi.startsWith('"use server";')).toBe(true);
    const fungsi = isi.split(/^export async function /m).slice(1);
    expect(fungsi.length).toBeGreaterThanOrEqual(6);
    for (const badan of fungsi) {
      const nama = badan.slice(0, badan.indexOf("("));
      expect(badan, nama).toMatch(/^\w+\([^)]*\): Promise<HasilAksi<.*> \{\n  return jalankanAksiPemesan\(/);
    }

    // Server action lain di alur penumpang (masuk akun, simulator gateway) tidak boleh menyentuh pesanan.
    const lain = semua.filter((f) => /app[\\/]\(penumpang\)[\\/].+[\\/]aksi\.ts$/.test(f));
    expect(lain.length).toBeGreaterThanOrEqual(2);
    const pelanggar = lain.filter((f) => /@\/server\/layanan\/(pesanan|pembayaran|pengiriman|rincian)"/.test(readFileSync(f, "utf8"))).map(relatif);
    expect(pelanggar).toEqual([]);
  });

  it("Aturan 9 dan 11: setiap fungsi layanan yang menerima kode booking dari pemesan memeriksa aksesnya lebih dulu", () => {
    const penerima = fungsiLayanan().filter((f) => /\bpemesan: Pemesan, kode: unknown\b/.test(f.tanda) && f.nama !== "wajibAksesPesanan");
    expect(penerima.map((f) => f.nama).sort()).toEqual(["aksesHanyaTautan", "ambilPesanan", "batalkanPesanan", "kirimUlangTiket", "matikanTautan", "mulaiPembayaran", "periksaPembayaran", "pratinjauBatal"]);

    const tanpaPeriksa = penerima.filter((f) => !/^(const \w+ = )?await wajibAksesPesanan\(pemesan, kode\);$/.test(f.barisPertama)).map((f) => `${f.berkas}: ${f.nama}`);
    expect(tanpaPeriksa).toEqual([]);
  });

  it("Aturan 3 dan O-03: status tiket terjual hanya ditulis layanan pembayaran, dan pintunya tidak bisa dipanggil dari halaman", () => {
    const baca = (f: string) => readFileSync(f, "utf8");
    // Satu-satunya tempat tiket menjadi terjual.
    expect(semua.filter((f) => /status: "terjual"/.test(baca(f))).map(relatif)).toEqual(["server/layanan/pembayaran.ts"]);
    // Satu-satunya pintu ke sana, dan hanya layanan yang memanggilnya: webhook bertanda tangan atau cek status ke gateway.
    expect(semua.filter((f) => /\bprosesKabar\(/.test(baca(f))).map(relatif).sort()).toEqual(["server/layanan/pembayaran.ts", "server/layanan/pesanan.ts"]);
    // Pintu tunai (O-03): hanya layanan loket yang memanggilnya, setelah petugas mencatat uang yang diterima.
    expect(semua.filter((f) => /\bterbitkanTunai\(/.test(baca(f))).map(relatif).sort()).toEqual(["server/layanan/loket.ts", "server/layanan/pembayaran.ts"]);
    // Pintu pindah jadwal: hanya layanan pesanan staf yang memanggilnya, dan di dalamnya hanya tiket yang sudah terjual yang disentuh.
    expect(semua.filter((f) => /\bpindahkanTiketTerjual\(/.test(baca(f))).map(relatif).sort()).toEqual(["server/layanan/pembayaran.ts", "server/layanan/pesanan-staf.ts"]);
    const pindah = baca(path.join(AKAR, "server/layanan/pembayaran.ts")).split("export async function pindahkanTiketTerjual(")[1]!.split("\nexport ")[0]!;
    expect(pindah).toMatch(/eq\(tiket\.status, "terjual"\)/);
    expect(pindah).toMatch(/keluar\.length !== id\.length/);
    // Halaman, komponen, server action, dan route handler tidak mengimpor adapter pembayaran secara langsung.
    const pelanggar = semua.filter((f) => /[\\/](app|komponen)[\\/]/.test(f) && /@\/server\/adapter\/(?!jenis")/.test(baca(f))).map(relatif);
    expect(pelanggar).toEqual([]);
    // Route webhook hanya meneruskan badan mentah dan kepala permintaan ke layanan yang memverifikasi tanda tangannya.
    const webhook = baca(path.join(AKAR, "app/api/webhook/pembayaran/[penyedia]/route.ts"));
    expect(webhook).toMatch(/await terimaNotifikasi\(penyedia, badan, permintaan\.headers\)/);
    expect(webhook).not.toMatch(/cookies\(|ambilAktor|ambilPemesan/);
  });
});

describe("O-06 struktur: halaman pindai tanpa sinyal berdiri sendiri", () => {
  const milikLuring = semua.filter((f) => /(app|komponen)[\\/]luring[\\/]/.test(f));
  // Semua yang ikut termuat di /luring: berkasnya sendiri dan komponen kamera yang dipakai bersama.
  const termuat = [...milikLuring, path.join(AKAR, "komponen/kru/kamera-qr.tsx"), path.join(AKAR, "lib/luring.ts")];

  it("O-06 halaman /luring tidak memakai server action, kode server, navigasi aplikasi, atau kode yang dimuat belakangan", () => {
    expect(milikLuring.length).toBeGreaterThanOrEqual(3);
    // Halaman yang dibuka dari simpanan ponsel tidak boleh butuh apa pun dari server untuk tampil:
    // nomor server action berubah tiap rilis, dan import() serta navigasi aplikasi mengambil berkas baru.
    const terlarang = /from "@\/(server|db|app)\/|from "next\/(navigation|link|headers|cache)"|\bimport\(|"use server"/;
    expect(termuat.filter((f) => terlarang.test(readFileSync(f, "utf8"))).map(relatif)).toEqual([]);
  });

  it("O-06 halaman /luring berada di luar area yang dijaga sesi, dan service worker hanya menyimpan halaman itu dan berkas statis", () => {
    expect(readFileSync(path.join(AKAR, "proxy.ts"), "utf8")).not.toMatch(/luring/);
    const pekerja = readFileSync(path.resolve(AKAR, "../public/sw-luring.js"), "utf8");
    expect(pekerja).toContain('const HALAMAN = "/luring";');
    expect(pekerja).toContain('const STATIS = "/_next/static/";');
    // Manifes dan jawaban sinkron tidak pernah masuk simpanan service worker.
    expect(pekerja).not.toMatch(/\/kru\//);
    expect(readFileSync(path.join(AKAR, "komponen/luring/pindai-luring.tsx"), "utf8")).toContain('scope: "/luring"');
  });

  it("O-06 manifes dan sinkron dilayani route handler kru dengan jawaban yang tidak boleh disimpan", () => {
    const rute = readFileSync(path.join(AKAR, "app/kru/perjalanan/[id]/luring/route.ts"), "utf8");
    expect(rute).toContain("paketLuring(await ambilAktor(), id)");
    expect(rute).toContain("sinkronLuring(await ambilAktor(), { perjalananId: id, pindaian })");
    expect(rute).toContain('"Cache-Control": "private, no-store"');
    expect(rute).toContain("asalSama(permintaan)");
  });
});

describe("tes peramban: galat di peramban menggagalkan tes", () => {
  it("setiap berkas tes peramban memakai `test` yang dijaga dari tests/e2e/uji.ts", () => {
    const folder = path.resolve(import.meta.dirname, "../e2e");
    // penjaga-peramban.spec.ts menguji penjaga itu sendiri dan sengaja memakai `test` asli.
    const tesPeramban = readdirSync(folder).filter((nama) => /\.(spec|setup)\.ts$/.test(nama) && nama !== "penjaga-peramban.spec.ts");
    expect(tesPeramban.length).toBeGreaterThan(5);

    const pelanggar = tesPeramban.filter((nama) => {
      const isi = readFileSync(path.join(folder, nama), "utf8");
      const dariUji = /import \{[^}]*\btest\b[^}]*\} from "\.\/uji";/.test(isi);
      const dariPlaywright = /import \{[^}]*\btest\b[^}]*\} from "@playwright\/test";/.test(isi);
      return !dariUji || dariPlaywright;
    });
    expect(pelanggar).toEqual([]);
  });
});

describe("Build tidak bergantung pada server luar", () => {
  it("huruf dimuat dari berkas di repo, bukan diunduh dari Google Fonts saat build", () => {
    const pemakai = semua.filter((f) => /next\/font\/google|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(readFileSync(f, "utf8"))).map(relatif);
    expect(pemakai).toEqual([]);

    const tataLetak = readFileSync(path.join(AKAR, "app/layout.tsx"), "utf8");
    const jalur = [...tataLetak.matchAll(/path: "(\.\/huruf\/[^"]+)"/g)].map((m) => m[1]!);
    expect(jalur.length).toBeGreaterThanOrEqual(5);
    for (const j of jalur) expect(statSync(path.join(AKAR, "app", j)).size, j).toBeGreaterThan(5_000);
    expect(readFileSync(path.join(AKAR, "app/huruf/LISENSI-OFL.txt"), "utf8")).toContain("SIL Open Font License");
  });
});
