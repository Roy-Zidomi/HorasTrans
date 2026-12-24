/**
 * Memeriksa penyaring log akses Caddy (audit temuan 8, PRD "Privasi") dengan Caddy sungguhan.
 *
 * Blok `log { … }` disalin apa adanya dari deploy/Caddyfile ke situs percobaan yang hanya
 * menjawab "ok", di kontainer sementara bernama "horastrans-uji-caddy". Beberapa alamat yang
 * memuat tautan tiket, teks pencarian, dan kepala Referer diminta, lalu log aksesnya dibaca:
 * tidak satu pun rahasia atau data pribadi itu boleh muncul, sedangkan jalur biasa tetap utuh.
 *
 * Pengaman: hanya kontainer "horastrans-uji-caddy" yang dibuat dan dihapus. Tidak ada sertifikat
 * yang diminta dan tidak ada sambungan ke aplikasi.
 *
 * Cara pakai: npm run uji:log-caddy
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as tunggu } from "node:timers/promises";

const akar = path.resolve(import.meta.dirname, "..");
const KONTAINER = "horastrans-uji-caddy";
const PORT = 18089;

function docker(argumen, opsi = {}) {
  const hasil = spawnSync("docker", argumen, { encoding: "utf8", ...opsi });
  if (hasil.status !== 0 && !opsi.bolehGagal) throw new Error(`docker ${argumen.join(" ")} gagal:\n${hasil.stderr || hasil.stdout}`);
  return `${hasil.stdout ?? ""}${hasil.stderr ?? ""}`;
}

const caddyfile = readFileSync(path.join(akar, "deploy/Caddyfile"), "utf8");
const blokLog = /\n\tlog \{\n[\s\S]*?\n\t\}\n/.exec(caddyfile)?.[0];
if (!blokLog) throw new Error("Blok log tidak ditemukan di deploy/Caddyfile.");

const folder = mkdtempSync(path.join(tmpdir(), "uji-caddy-"));
writeFileSync(path.join(folder, "Caddyfile"), `{\n\tauto_https off\n\tadmin off\n}\n\n:8080 {\n\trespond "ok"${blokLog}}\n`);

const TOKEN = "TokenRahasiaTiket0123456789abcdefghij";
const permintaan = [
  { jalur: `/t/${TOKEN}`, harus: "/t" },
  { jalur: `/t/${TOKEN}/pdf?unduh=1`, harus: "/t/pdf" },
  { jalur: "/admin/pesanan?q=Butet%20Sinaga&halaman=2", harus: "/admin/pesanan" },
  { jalur: "/cek-pesanan?email=butet%40contoh.id&telepon=081234567890", harus: "/cek-pesanan" },
  { jalur: "/pesanan/K7M3Q9X/batalkan", harus: "/pesanan/K7M3Q9X/batalkan" },
  { jalur: "/tiket-saya", harus: "/tiket-saya" },
  { jalur: "/", harus: "/" },
];
const TERLARANG = [TOKEN, "Butet", "Sinaga", "contoh.id", "081234567890", "unduh=1", "halaman=2", "203.0.113.77", "Referer", "X-Forwarded-For"];

let gagal = [];
try {
  docker(["rm", "-f", KONTAINER], { bolehGagal: true });
  docker(["run", "-d", "--name", KONTAINER, "-p", `127.0.0.1:${PORT}:8080`, "-v", `${folder}:/etc/caddy:ro`, "caddy:2-alpine"]);

  let hidup = false;
  for (let i = 0; i < 40 && !hidup; i++) {
    await tunggu(250);
    hidup = await fetch(`http://127.0.0.1:${PORT}/sehat`).then((j) => j.ok, () => false);
  }
  if (!hidup) throw new Error(`Caddy tidak menyala:\n${docker(["logs", KONTAINER], { bolehGagal: true })}`);

  for (const p of permintaan) {
    const jawab = await fetch(`http://127.0.0.1:${PORT}${p.jalur}`, { headers: { Referer: `https://contoh.id/t/${TOKEN}?q=Butet`, "X-Forwarded-For": "203.0.113.77", Cookie: "authjs.session-token=sesi-rahasia" } });
    if (!jawab.ok) throw new Error(`Permintaan ${p.jalur} dijawab ${jawab.status}.`);
  }
  await tunggu(500);

  const baris = docker(["logs", KONTAINER])
    .split(/\r?\n/)
    .filter((b) => b.includes('"http.log.access'))
    .map((b) => JSON.parse(b));
  const akses = baris.filter((b) => b.request?.uri !== "/sehat");
  if (akses.length !== permintaan.length) gagal.push(`Jumlah baris log akses ${akses.length}, seharusnya ${permintaan.length}.`);

  akses.forEach((b, i) => {
    const p = permintaan[i];
    if (b.request.uri !== p.harus) gagal.push(`${p.jalur} dicatat sebagai "${b.request.uri}", seharusnya "${p.harus}".`);
    const teks = JSON.stringify(b);
    for (const kata of [...TERLARANG, "sesi-rahasia"]) if (teks.includes(kata)) gagal.push(`${p.jalur}: log memuat "${kata}".`);
    // Alamat pengunjung dipotong ke jaringannya: oktet terakhir IPv4 selalu 0.
    for (const kolom of ["remote_ip", "client_ip"]) {
      const ip = b.request[kolom];
      if (typeof ip !== "string" || (ip.includes(".") && !ip.endsWith(".0"))) gagal.push(`${p.jalur}: ${kolom} tidak dipotong (${ip}).`);
    }
  });

  for (const b of akses) console.log(`  ${b.request.method} ${b.request.uri}  dari ${b.request.remote_ip}  → ${b.status}`);
} finally {
  docker(["rm", "-f", KONTAINER], { bolehGagal: true });
  rmSync(folder, { recursive: true, force: true });
}

if (gagal.length > 0) {
  console.error(`\nLog akses Caddy masih bocor atau salah saring:\n- ${gagal.join("\n- ")}`);
  process.exit(1);
}
console.log(`\nLog akses Caddy bersih: ${permintaan.length} permintaan, tanpa token tautan, teks kueri, Referer, atau alamat pengunjung utuh.`);
