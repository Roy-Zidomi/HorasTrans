/**
 * Dijalankan paling akhir, setelah tes penjualan dan tes panel: selama semua tes itu, server
 * aplikasi tidak boleh mencatat galat kerangka kerja atau galat tak terduga.
 *
 * Tes di peramban tidak melihat galat semacam ini. Contohnya galat Next.js "encountered the
 * unstable value `new Date()` while prerendering": halaman tetap tampil, tetapi prefetch-nya
 * gagal dan log server penuh galat.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { kueri } from "./bantuan";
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

/** Baris log server yang sedang berjalan, atau null bila log itu tidak ada atau milik server lain. */
function barisLog(): string[] | null {
  if (!existsSync(BERKAS_LOG_SERVER)) return null;
  const baris = readFileSync(BERKAS_LOG_SERVER, "utf8").split(/\r?\n/);
  const pid = Number(/^\[server-e2e\] pid=(\d+) /.exec(baris[0] ?? "")?.[1]);
  return Number.isInteger(pid) && prosesHidup(pid) ? baris : null;
}

test("server aplikasi tidak mencatat galat kerangka kerja atau galat tak terduga selama tes", () => {
  const baris = barisLog();
  test.skip(baris === null, "Server tidak dinyalakan lewat tests/e2e/server.mjs, atau lognya milik server lain.");
  if (baris === null) return;

  const galat = baris.filter((b) => GALAT.test(b));
  expect(galat, `Log server memuat ${galat.length} baris galat. Contoh:\n${galat.slice(0, 8).join("\n")}`).toEqual([]);
});

/**
 * PRD "Privasi" (audit temuan 8): selama semua tes di atas, ratusan pesanan dibuat dengan nama,
 * email, dan nomor telepon. Tidak satu pun boleh sampai ke log server, lewat jalan mana pun:
 * log aplikasi, galat yang dicetak Next.js, atau baris Auth.js.
 */
test("Privasi: log server tidak memuat nama, email, nomor telepon, atau nilai parameter kueri", async () => {
  const baris = barisLog();
  test.skip(baris === null, "Server tidak dinyalakan lewat tests/e2e/server.mjs, atau lognya milik server lain.");
  if (baris === null) return;

  // Nama orang yang dipakai tes: yang tertulis di berkas tes, ditambah akun yang ada di basis data.
  const sumber = readdirSync(path.resolve("tests/e2e"))
    .filter((f) => /\.(spec|setup)\.ts$/.test(f) || f === "bantuan.ts")
    .map((f) => readFileSync(path.resolve("tests/e2e", f), "utf8"))
    .join("\n");
  const dariTes = [...sumber.matchAll(/\b(?:nama\w*|penumpang|pemesan): "([^"]+)"/g)].map((c) => c[1]!);
  const dariAkun = (await kueri<{ nama: string }>("SELECT nama FROM pengguna")).map((a) => a.nama);
  // Hanya nama lengkap orang (dua kata atau lebih): nama kota, bus, dan jadwal boleh ada di log.
  const nama = [...new Set([...dariTes, ...dariAkun])].filter((n) => /^\p{Lu}\p{L}+( \p{Lu}\p{L}+)+$/u.test(n) && !/Kualanamu|Medan|Sidikalang|Dolok|Horas|Pagi|Siang|Malam|Bus |Loket |Terminal|Bandara|Kelas|Denah/.test(n));
  expect(nama.length, "daftar nama uji seharusnya tidak kosong").toBeGreaterThan(5);

  const POLA = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+|\+[1-9]\d{7,14}\b|\b(?:62|0)?8[1-9]\d{7,10}\b|params: (?!\[disaring\])|"(?:query|params|detail)":/;
  const bocor = baris.filter((b) => POLA.test(b) || nama.some((n) => b.includes(n)));
  expect(bocor, `Log server memuat ${bocor.length} baris berisi data pribadi. Contoh:\n${bocor.slice(0, 8).join("\n")}`).toEqual([]);

  // Setelah server siap, semua keluaran lewat log terstruktur: tidak ada lagi baris bebas dari console.
  // Yang boleh tersisa hanya spanduk awal `next start` (versi, alamat, "Ready"), yang dicetak sebelum penjaga terpasang.
  const polos = (b: string) => b.replace(/\u001b\[[0-9;]*m/g, "");
  const bebas = baris.slice(1).map(polos).filter((b) => b.trim() !== "" && !b.startsWith("{") && !/^\s*(▲ Next\.js [\d.]+|- (Local|Network|Environments|Experiments):.*|✓ (Ready|Starting|Running next\.config).*)$/.test(b));
  expect(bebas, `Ada ${bebas.length} baris log yang tidak lewat penyaring. Contoh:\n${bebas.slice(0, 8).join("\n")}`).toEqual([]);
});
