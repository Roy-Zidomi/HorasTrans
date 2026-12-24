/**
 * Kepala keamanan dari aplikasi sendiri (audit temuan 13). Sebelumnya hanya Caddy yang mengirim
 * HSTS dan tidak ada Content-Security-Policy sama sekali, jadi aplikasi yang dijalankan di
 * belakang proxy lain kehilangan keduanya.
 *
 * Tes lain ikut menjaga kebijakan ini: setiap pelanggaran CSP tercetak sebagai galat konsol,
 * dan penjaga di tests/e2e/uji.ts menggagalkan tes yang halamannya mencetak galat konsol.
 * Bahwa peramban benar-benar menolak asal lain, dan bahwa penjaga menangkapnya, diuji di
 * tests/e2e/penjaga-peramban.spec.ts, satu-satunya berkas yang boleh sengaja membuat galat konsol.
 */
import { expect } from "@playwright/test";
import { test } from "./uji";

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
});
