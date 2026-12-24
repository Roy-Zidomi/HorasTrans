/**
 * Aturan 11 untuk Tahap 4: hak akses diperiksa di server pada setiap fungsi layanan pemantauan
 * dan pindai tanpa sinyal. Daftar fungsi dibandingkan dengan ekspor modul, jadi fungsi baru
 * yang lupa didaftarkan membuat tes ini gagal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { Peran } from "@/db/skema";
import { GalatAkses } from "@/lib/galat";
import type { Aktor } from "@/server/izin";
import * as pemantauan from "@/server/layanan/pemantauan";
import { laporkan } from "@/server/pemantauan";
import { buatAktor, galatDari, kosongkan, potret } from "./bantuan";

type Panggil = (aktor: Aktor | null) => Promise<unknown>;

const SEMUA_PERAN: Peran[] = ["penumpang", "loket", "kru", "admin", "keuangan"];
const aktorPer = {} as Record<Peran, Aktor>;

beforeAll(async () => {
  await kosongkan();
  for (const peran of SEMUA_PERAN) aktorPer[peran] = await buatAktor(peran);
  await laporkan({ jenis: "worker_gagal", kunci: "uji", ringkasan: "Tugas worker uji gagal" });
});

function daftar(): { izin: Peran[]; fungsi: Record<string, Panggil> }[] {
  return [
    {
      izin: ["admin"],
      fungsi: {
        "pemantauan.ambilPemantauan": (a) => pemantauan.ambilPemantauan(a),
        "pemantauan.tanganiPeringatan": (a) => pemantauan.tanganiPeringatan(a, { id: 1 }),
      },
    },
  ];
}

describe("Aturan 11 hak akses layanan Tahap 4", () => {
  it("semua fungsi layanan Tahap 4 yang diekspor ikut diuji", () => {
    const diekspor = Object.entries({ pemantauan }).flatMap(([modul, isi]) =>
      Object.entries(isi)
        .filter(([, nilai]) => typeof nilai === "function")
        .map(([nama]) => `${modul}.${nama}`),
    );
    expect(daftar().flatMap((d) => Object.keys(d.fungsi)).sort()).toEqual([...diekspor].sort());
  });

  it("Tahap 4 peran tanpa izin dan pengunjung tanpa sesi ditolak di setiap fungsi, tanpa mengubah data", async () => {
    const sebelum = await potret();
    for (const { izin, fungsi } of daftar()) {
      for (const [nama, panggil] of Object.entries(fungsi)) {
        for (const peran of SEMUA_PERAN.filter((p) => !izin.includes(p))) {
          const galat = await galatDari(() => panggil(aktorPer[peran]));
          expect(galat, `${nama} oleh ${peran}`).toBeInstanceOf(GalatAkses);
          expect((galat as GalatAkses).kode, `${nama} oleh ${peran}`).toBe("DILARANG");
        }
        const tanpaSesi = await galatDari(() => panggil(null));
        expect(tanpaSesi, `${nama} tanpa sesi`).toBeInstanceOf(GalatAkses);
        expect((tanpaSesi as GalatAkses).kode, `${nama} tanpa sesi`).toBe("BELUM_MASUK");
      }
    }
    expect(await potret()).toEqual(sebelum);
  });

  it("Tahap 4 peran yang berizin tidak ditolak karena izin", async () => {
    for (const { izin, fungsi } of daftar()) {
      for (const [nama, panggil] of Object.entries(fungsi)) {
        for (const peran of izin) {
          let galat: unknown = null;
          try {
            await panggil(aktorPer[peran]);
          } catch (e) {
            galat = e;
          }
          expect(galat, `${nama} oleh ${peran}`).not.toBeInstanceOf(GalatAkses);
        }
      }
    }
  });
});
