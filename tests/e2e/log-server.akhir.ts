/**
 * Dijalankan paling akhir, setelah tes penjualan dan tes panel: selama semua tes itu, server
 * aplikasi tidak boleh mencatat galat kerangka kerja atau galat tak terduga.
 *
 * Tes di peramban tidak melihat galat semacam ini. Contohnya galat Next.js "encountered the
 * unstable value `new Date()` while prerendering": halaman tetap tampil, tetapi prefetch-nya
 * gagal dan log server penuh galat.
 */
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { BERKAS_LOG_SERVER } from "./lingkungan";

/**
 * Yang dianggap galat: pesan galat Next.js, dan catatan galat tak terduga dari kode aplikasi
 * (src/server/aksi.ts, webhook, pembayaran, pengiriman). Galat Auth.js untuk cookie sesi palsu
 * memang diharapkan (tests/e2e/hak-akses.spec.ts) dan tidak termasuk.
 */
const GALAT = /Next\.js encountered|Error: Route "|⨯|unhandled|uncaught|galat tak terduga|gagal memproses notifikasi|gagal mengirim e-tiket|gagal membuat transaksi/i;

function prosesHidup(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test("server aplikasi tidak mencatat galat kerangka kerja atau galat tak terduga selama tes", () => {
  test.skip(!existsSync(BERKAS_LOG_SERVER), "Server tidak dinyalakan lewat tests/e2e/server.mjs, jadi lognya tidak ada.");
  const baris = readFileSync(BERKAS_LOG_SERVER, "utf8").split(/\r?\n/);
  const pid = Number(/^\[server-e2e\] pid=(\d+) /.exec(baris[0] ?? "")?.[1]);
  test.skip(!Number.isInteger(pid) || !prosesHidup(pid), "Log yang ada bukan milik server yang sedang berjalan.");

  const galat = baris.filter((b) => GALAT.test(b));
  expect(galat, `Log server memuat ${galat.length} baris galat. Contoh:\n${galat.slice(0, 8).join("\n")}`).toEqual([]);
});
