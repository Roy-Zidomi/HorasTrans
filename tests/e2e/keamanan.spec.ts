/**
 * Kepala keamanan dari aplikasi sendiri (audit temuan 13). Sebelumnya hanya Caddy yang mengirim
 * HSTS dan tidak ada Content-Security-Policy sama sekali, jadi aplikasi yang dijalankan di
 * belakang proxy lain kehilangan keduanya.
 *
 * Tes lain ikut menjaga kebijakan ini: setiap pelanggaran CSP tercetak sebagai galat konsol,
 * dan penjaga di tests/e2e/uji.ts menggagalkan tes yang halamannya mencetak galat konsol.
 */
import { expect, test } from "@playwright/test";

const JALUR = ["/", "/cari", "/cek-pesanan", "/staf/masuk", "/api/sehat", "/pesanan/TIDAKADA", "/halaman-yang-tidak-ada"];

test.describe("Kepala keamanan (audit temuan 13)", () => {
  test("halaman, API, dan halaman tidak ditemukan membawa Content-Security-Policy, HSTS, dan larangan dibingkai", async ({ request }) => {
    for (const jalur of JALUR) {
      const kepala = (await request.get(jalur, { maxRedirects: 0 })).headers();
      const csp = kepala["content-security-policy"] ?? "";
      const aturan = Object.fromEntries(csp.split(";").map((a) => a.trim().split(/\s+/)).map(([nama, ...nilai]) => [nama, nilai.join(" ")]));

      expect(aturan["default-src"], jalur).toBe("'self'");
      // Build produksi: tanpa 'unsafe-eval', dan tidak ada asal lain yang boleh memuat skrip.
      expect(aturan["script-src"], jalur).toBe("'self' 'unsafe-inline'");
      expect(aturan["connect-src"], jalur).toBe("'self'");
      expect(aturan["object-src"], jalur).toBe("'none'");
      expect(aturan["frame-src"], jalur).toBe("'none'");
      expect(aturan["frame-ancestors"], jalur).toBe("'none'");
      expect(aturan["base-uri"], jalur).toBe("'self'");
      expect(aturan["form-action"], jalur).toMatch(/^'self'( https:\/\/[a-z.]+)*$/);
      expect(csp, jalur).not.toMatch(/\*|http:|unsafe-eval/);

      expect(kepala["strict-transport-security"], jalur).toBe("max-age=31536000");
      expect(kepala["x-frame-options"], jalur).toBe("DENY");
      expect(kepala["x-content-type-options"], jalur).toBe("nosniff");
      expect(kepala["x-powered-by"], jalur).toBeUndefined();
    }
  });

  test("peramban menolak skrip, gambar, bingkai, dan sambungan ke asal lain", async ({ page }) => {
    // Bila kebijakannya bocor, permintaan ke luar tetap tidak pernah meninggalkan mesin ini.
    await page.route(/^https:\/\/luar\.invalid\//, (rute) => rute.abort());
    await page.goto("/");

    const ditolak = await page.evaluate(async () => {
      const pelanggaran: string[] = [];
      document.addEventListener("securitypolicyviolation", (e) => pelanggaran.push(e.effectiveDirective));
      const skrip = document.createElement("script");
      skrip.src = "https://luar.invalid/x.js";
      const gambar = document.createElement("img");
      gambar.src = "https://luar.invalid/x.png";
      const bingkai = document.createElement("iframe");
      bingkai.src = "https://luar.invalid/";
      document.body.append(skrip, gambar, bingkai);
      await fetch("https://luar.invalid/kirim", { method: "POST", body: "data" }).catch(() => undefined);
      await new Promise((selesai) => setTimeout(selesai, 300));
      return pelanggaran.sort();
    });
    expect(ditolak).toEqual(["connect-src", "frame-src", "img-src", "script-src-elem"]);
  });
});
