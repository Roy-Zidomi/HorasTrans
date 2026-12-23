/**
 * O-08 dan Aturan 11: penjaga struktur. Tes ini membaca kode sumber dan gagal bila ada
 * halaman panel tanpa pemeriksaan izin, server action yang tidak lewat pembungkus,
 * atau halaman yang menyentuh basis data secara langsung.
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

  it("layout panel admin tidak dijadikan satu-satunya tempat pemeriksaan izin", () => {
    // Layout tidak dijalankan ulang saat berpindah halaman, jadi tidak boleh ada yang bergantung padanya.
    const layout = readFileSync(path.join(AKAR, "app/admin/layout.tsx"), "utf8");
    expect(layout).not.toMatch(/wajibHalaman\(/);
  });

  it("setiap server action panel admin lewat pembungkus jalankanAksi", () => {
    const aksi = semua.filter((f) => /app[\\/]admin[\\/].*aksi\.ts$/.test(f));
    expect(aksi.length).toBeGreaterThanOrEqual(9);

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

  it("modul yang dipakai klien tidak memuat rahasia server", () => {
    const klien = semua.filter((f) => readFileSync(f, "utf8").startsWith('"use client"'));
    const pelanggar = klien.filter((f) => /process\.env\.(AUTH_SECRET|KUNCI_ENKRIPSI|DATABASE_URL)|@\/server\/auth\/(sandi|enkripsi|masuk)"/.test(readFileSync(f, "utf8"))).map(relatif);
    expect(pelanggar).toEqual([]);
  });
});
