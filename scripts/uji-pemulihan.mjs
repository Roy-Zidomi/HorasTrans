/**
 * Latihan pemulihan basis data (Tahap 4): membuktikan bahwa cadangan bisa dipulihkan, dengan
 * kehilangan data paling banyak 15 menit, dan mengukur lama pemulihannya.
 *
 * Yang dipakai adalah konfigurasi produksi apa adanya (deploy/docker-compose.produksi.yml dan
 * skrip di deploy/cadangan), tetapi di proyek Docker tersendiri bernama "horastrans-uji-pulih"
 * dengan kontainer dan volume sendiri. Jalannya:
 *
 *   1. PostgreSQL dinyalakan dengan arsip WAL, diisi migrasi dan seed.
 *   2. Pemantauan diuji: arsip sengaja dibuat gagal, worker harus mencatat peringatan.
 *   3. Cadangan dasar dibuat dengan cadangkan.sh.
 *   4. Selama beberapa menit sebuah penanda ditulis tiap 5 detik (transaksi "yang sedang berjalan").
 *   5. Bencana: kontainer dimatikan paksa dan volume datanya dihapus. Yang tersisa hanya arsip.
 *   6. Pemulihan dengan pulihkan.sh; lamanya diukur, data hilang dihitung dari penanda terakhir.
 *   7. Pemulihan ke titik waktu di tengah (salah hapus data, misalnya) ke volume lain.
 *
 * Pengaman: skrip ini hanya menyentuh proyek Docker "horastrans-uji-pulih". Basis data kerja
 * (kontainer horastrans-db-1) dan basis data lain di mesin ini tidak disentuh. Tidak ada
 * pembayaran dan tidak ada pesan yang keluar: worker dijalankan dengan adapter tiruan.
 *
 * Cara pakai: node scripts/uji-pemulihan.mjs [--menit=8] [--simpan] [--catat]
 *   --menit   lama menulis penanda sebelum bencana (bawaan 8; arsip dikirim tiap 5 menit)
 *   --simpan  jangan hapus kontainer dan volume latihan setelah selesai (untuk diperiksa)
 *   --catat   tulis hasil ke docs/hasil/uji-pemulihan.json (salinan yang dirujuk docs/CADANGAN.md);
 *             tanpa ini hasil ditulis ke test-results/, supaya latihan tidak mengubah berkas yang dilacak git
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as tunggu } from "node:timers/promises";

const akar = path.resolve(import.meta.dirname, "..");
const PROYEK = "horastrans-uji-pulih";
const PORT = 54339;
const BATAS_HILANG_DETIK = 15 * 60;
const BATAS_PULIH_DETIK = 4 * 60 * 60;
const JEDA_PENANDA_MS = 5000;

const arg = (nama, bawaan) => {
  const cocok = process.argv.find((a) => a.startsWith(`--${nama}=`));
  return cocok ? cocok.slice(nama.length + 3) : bawaan;
};
const menit = Number(arg("menit", "8"));
const simpan = process.argv.includes("--simpan");
if (!Number.isFinite(menit) || menit < 6 || menit > 60) {
  console.error("--menit harus antara 6 dan 60: arsip WAL dikirim tiap 5 menit, jadi latihan yang lebih pendek tidak menguji apa pun.");
  process.exit(1);
}

const sandi = randomBytes(18).toString("hex");
const URL_DB = `postgres://horastrans:${sandi}@127.0.0.1:${PORT}/horastrans`;
// Nilai di bawah hanya untuk latihan di mesin lokal; bukan rahasia dan tidak dipakai di tempat lain.
const ENV_COMPOSE = {
  ...process.env,
  POSTGRES_PASSWORD: sandi,
  PORT_UJI_PULIH: String(PORT),
  DOMAIN: "latihan.invalid",
  EMAIL_SERTIFIKAT: "latihan@latihan.invalid",
  JEDA_CADANGAN_DETIK: "86400",
  // Web dan worker tidak dinyalakan di latihan ini; berkas contoh hanya supaya berkas compose sah.
  BERKAS_ENV: "env.produksi.contoh",
};
const ENV_APLIKASI = {
  ...process.env,
  DATABASE_URL: URL_DB,
  KUNCI_ENKRIPSI: randomBytes(32).toString("base64"),
  AUTH_SECRET: randomBytes(33).toString("base64"),
  ADAPTER_PEMBAYARAN: "tiruan",
  ADAPTER_EMAIL: "tiruan",
  ADAPTER_WHATSAPP: "tiruan",
  ADAPTER_SMS: "tiruan",
  ADAPTER_PERINGATAN: "tiruan",
  RAHASIA_WEBHOOK_TIRUAN: randomBytes(16).toString("hex"),
  MIDTRANS_SERVER_KEY: "",
  URL_APLIKASI: "http://localhost:3000",
};

const BERKAS_COMPOSE = ["-f", path.join(akar, "deploy", "docker-compose.produksi.yml"), "-f", path.join(akar, "deploy", "docker-compose.uji-pulih.yml"), "-p", PROYEK];

const catatan = [];
const mulaiSkrip = Date.now();
function tulis(teks) {
  const t = ((Date.now() - mulaiSkrip) / 1000).toFixed(0).padStart(4, " ");
  console.log(`[${t} dtk] ${teks}`);
}

function jalan(perintah, argumen, opsi = {}) {
  const h = spawnSync(perintah, argumen, { cwd: akar, encoding: "utf8", env: opsi.env ?? process.env, input: opsi.input, maxBuffer: 64 * 1024 * 1024 });
  if (h.error) throw new Error(`${perintah} tidak bisa dijalankan: ${h.error.message}`);
  if (h.status !== 0 && !opsi.bolehGagal) {
    throw new Error(`${perintah} ${argumen.slice(0, 8).join(" ")} gagal (kode ${h.status}):\n${(h.stderr || h.stdout || "").trim().slice(-1500)}`);
  }
  return { kode: h.status ?? 1, keluar: (h.stdout ?? "").trim(), galat: (h.stderr ?? "").trim() };
}
const compose = (argumen, opsi = {}) => jalan("docker", ["compose", ...BERKAS_COMPOSE, ...argumen], { env: ENV_COMPOSE, ...opsi });
/** SQL di kontainer db proyek latihan, lewat soket lokal. */
function sql(teks, opsi = {}) {
  const keluar = compose(["exec", "-T", "db", "psql", "-U", "horastrans", "-d", "horastrans", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", teks], opsi).keluar;
  // Baris status perintah (misalnya "INSERT 0 1") bukan data.
  return keluar
    .split("\n")
    .filter((b) => !/^(INSERT|UPDATE|DELETE|CREATE|SELECT) /.test(b) && b !== "CREATE TABLE")
    .join("\n");
}
function tsx(berkas, argumen = [], opsi = {}) {
  return jalan(process.execPath, [path.join(akar, "node_modules", "tsx", "dist", "cli.mjs"), berkas, ...argumen], { env: ENV_APLIKASI, ...opsi });
}

async function tungguSampai(apa, periksa, batasDetik, jedaMs = 1000) {
  const batas = Date.now() + batasDetik * 1000;
  for (;;) {
    const hasil = await periksa();
    if (hasil) return hasil;
    if (Date.now() > batas) throw new Error(`Menunggu terlalu lama: ${apa}`);
    await tunggu(jedaMs);
  }
}
function dbSiap() {
  if (compose(["exec", "-T", "db", "psql", "-U", "horastrans", "-d", "horastrans", "-qAt", "-c", "SELECT NOT pg_is_in_recovery()"], { bolehGagal: true }).keluar === "t") return true;
  // PostgreSQL yang menolak menyala (pengaturan pemulihan salah, misalnya) dinyalakan ulang terus
  // oleh Docker. Menunggunya sampai batas waktu hanya menyembunyikan sebabnya.
  const id = compose(["ps", "-aq", "db"], { bolehGagal: true }).keluar.split("\n")[0];
  if (id) {
    const ulang = Number(jalan("docker", ["inspect", "-f", "{{.RestartCount}}", id], { bolehGagal: true }).keluar);
    if (ulang >= 3) {
      const log = jalan("docker", ["logs", "--tail", "12", id], { bolehGagal: true });
      throw new Error(`PostgreSQL gagal menyala ${ulang} kali:\n${[log.keluar, log.galat].filter(Boolean).join("\n")}`);
    }
  }
  return false;
}

function periksa(nama, lulus, rincian) {
  catatan.push({ nama, lulus: Boolean(lulus), rincian });
  tulis(`${lulus ? "LULUS" : "GAGAL"}  ${nama}${rincian ? `: ${rincian}` : ""}`);
}

/** Sidik isi semua tabel aplikasi: jumlah baris dan md5 isinya, untuk dibandingkan sebelum dan sesudah pemulihan. */
function sidikTabel() {
  const tabel = sql("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('uji_pemulihan_penanda', 'detak_worker') ORDER BY 1").split("\n").filter(Boolean);
  const hasil = {};
  for (const t of tabel) hasil[t] = sql(`SELECT count(*) || ':' || coalesce(md5(string_agg(md5(x::text), '' ORDER BY md5(x::text))), '-') FROM "${t}" AS x`);
  return hasil;
}
function strukturPenting() {
  return {
    batasanEksklusi: Number(sql("SELECT count(*) FROM pg_constraint WHERE contype = 'x'")),
    batasan: Number(sql("SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public'")),
    indeks: Number(sql("SELECT count(*) FROM pg_indexes WHERE schemaname = 'public'")),
    indeksRusak: Number(sql("SELECT count(*) FROM pg_index WHERE NOT indisvalid")),
    btreeGist: Number(sql("SELECT count(*) FROM pg_extension WHERE extname = 'btree_gist'")),
    pemicu: Number(sql("SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal")),
  };
}

function bersihkan() {
  // Hanya proyek latihan: kontainer, jaringan, dan volume milik "horastrans-uji-pulih".
  compose(["down", "-v", "--remove-orphans"], { bolehGagal: true });
}

async function utama() {
  const versi = jalan("docker", ["version", "--format", "{{.Server.Version}}"], { bolehGagal: true });
  if (versi.kode !== 0) throw new Error("Docker tidak berjalan. Nyalakan Docker Desktop lalu ulangi.");
  tulis(`Docker ${versi.keluar}. Proyek latihan: ${PROYEK}, port ${PORT}. Menulis penanda selama ${menit} menit.`);
  bersihkan();

  // ---- 1. Basis data dengan arsip WAL, seperti produksi --------------------------------------
  compose(["up", "-d", "db"]);
  await tungguSampai("PostgreSQL latihan siap", dbSiap, 120);
  const atur = sql("SELECT current_setting('archive_mode') || ' ' || current_setting('archive_timeout') || ' ' || current_setting('wal_level')");
  periksa("PostgreSQL latihan memakai pengaturan arsip produksi", atur === "on 5min replica", atur);
  tsx("src/db/skrip/migrasi.ts");
  tsx("src/db/skrip/seed.ts");
  const kota = Number(sql("SELECT count(*) FROM kota"));
  periksa("migrasi dan seed terpasang", kota === 4, `${kota} kota`);

  // ---- 2. Pemantauan arsip (periksaArsipWal lewat worker) -------------------------------------
  sql("SELECT pg_switch_wal()");
  await tungguSampai("segmen WAL pertama diarsipkan", () => Number(sql("SELECT archived_count FROM pg_stat_archiver")) > 0, 90);
  tsx("src/worker/index.ts", ["--sekali"]);
  periksa("arsip sehat: worker tidak mencatat peringatan", Number(sql("SELECT count(*) FROM peringatan WHERE jenis = 'arsip_wal_gagal'")) === 0);

  // Arsip dibuat gagal: folder arsip tidak bisa ditulis.
  compose(["exec", "-T", "-u", "root", "db", "chmod", "500", "/arsip/wal"]);
  sql("CREATE TABLE IF NOT EXISTS uji_pemulihan_penanda (id serial PRIMARY KEY, dicatat_pada timestamptz NOT NULL DEFAULT clock_timestamp())");
  sql("SELECT pg_switch_wal()");
  await tungguSampai("PostgreSQL mencatat kegagalan arsip", () => Number(sql("SELECT failed_count FROM pg_stat_archiver")) > 0, 120);
  tsx("src/worker/index.ts", ["--sekali"]);
  const peringatan = sql("SELECT count(*) || ' ' || coalesce(max(tingkat), '-') FROM peringatan WHERE jenis = 'arsip_wal_gagal' AND status = 'baru'");
  periksa("arsip gagal: worker mencatat peringatan tingkat tinggi", peringatan === "1 tinggi", peringatan);
  compose(["exec", "-T", "-u", "root", "db", "chmod", "700", "/arsip/wal"]);
  // PostgreSQL mencoba lagi sendiri (paling lama semenit); tidak ada segmen yang hilang.
  await tungguSampai("arsip pulih setelah folder bisa ditulis lagi", () => sql("SELECT last_archived_time > last_failed_time FROM pg_stat_archiver") === "t", 180, 2000);
  periksa("arsip melanjutkan sendiri setelah gangguan, tanpa segmen hilang", true);

  // ---- 3. Cadangan dasar ----------------------------------------------------------------------
  const mulaiCadangan = Date.now();
  compose(["run", "--rm", "--no-deps", "cadangan", "sh", "/skrip/cadangkan.sh"]);
  const lamaCadangan = (Date.now() - mulaiCadangan) / 1000;
  const detak = sql("SELECT (terakhir_selesai_pada IS NOT NULL)::text || ' ' || tiap_detik FROM detak_worker WHERE tugas = 'cadangan-dasar'");
  periksa("cadangan dasar selesai dan tercatat untuk /admin/pemantauan", detak === "true 86400", `${lamaCadangan.toFixed(1)} dtk`);
  const kesegaran = compose(["run", "--rm", "--no-deps", "cadangan", "sh", "/skrip/periksa.sh"], { bolehGagal: true });
  periksa("periksa.sh menyatakan cadangan segar", kesegaran.kode === 0, kesegaran.keluar.replace(/\s*\n\s*/g, "; "));

  // ---- 4. Transaksi berjalan: penanda tiap 5 detik --------------------------------------------
  const sidikAwal = sidikTabel();
  const strukturAwal = strukturPenting();
  const selesaiTulis = Date.now() + menit * 60_000;
  const saatPitr = Date.now() + menit * 60_000 * 0.4;
  let pitr = null;
  let terakhir = null;
  let jumlah = 0;
  tulis(`Menulis penanda sampai ${new Date(selesaiTulis).toISOString()} ...`);
  while (Date.now() < selesaiTulis) {
    const [id, pada] = sql("INSERT INTO uji_pemulihan_penanda DEFAULT VALUES RETURNING id, to_char(dicatat_pada AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')").split("|");
    terakhir = { id: Number(id), pada };
    jumlah += 1;
    if (!pitr && Date.now() >= saatPitr) {
      // Titik pulih di antara dua penanda: penanda ini harus ada, penanda berikutnya tidak.
      await tunggu(1500);
      pitr = { id: terakhir.id, sasaran: sql("SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')") };
      await tunggu(1500);
      tulis(`Titik pulih di tengah: ${pitr.sasaran}, penanda terakhir saat itu nomor ${pitr.id}.`);
    }
    if (jumlah % 24 === 0) tulis(`${jumlah} penanda tertulis, arsip terakhir ${sql("SELECT to_char(last_archived_time AT TIME ZONE 'UTC', 'HH24:MI:SS') FROM pg_stat_archiver")} UTC`);
    await tunggu(JEDA_PENANDA_MS);
  }
  const arsipTerakhir = sql("SELECT to_char(last_archived_time AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') FROM pg_stat_archiver");

  // ---- 5. Bencana -----------------------------------------------------------------------------
  const saatBencana = new Date();
  compose(["kill", "db"]);
  compose(["rm", "-f", "-v", "db"]);
  jalan("docker", ["volume", "rm", `${PROYEK}_pgdata`]);
  tulis(`BENCANA ${saatBencana.toISOString()}: kontainer basis data dimatikan paksa, volume data dihapus. Penanda terakhir nomor ${terakhir.id} (${terakhir.pada}); arsip WAL terakhir ${arsipTerakhir}.`);

  // ---- 6. Pemulihan penuh ---------------------------------------------------------------------
  const mulaiPulih = Date.now();
  const langkahPulih = compose(["run", "--rm", "--no-deps", "-u", "root", "--entrypoint", "sh", "db", "/skrip/pulihkan.sh"]);
  tulis(langkahPulih.keluar.split("\n").join(" | "));
  compose(["up", "-d", "db"]);
  await tungguSampai("PostgreSQL selesai memutar ulang WAL dan terbuka", dbSiap, 15 * 60);
  const lamaPulih = (Date.now() - mulaiPulih) / 1000;
  periksa("pemulihan selesai dan basis data terbuka untuk baca-tulis", lamaPulih <= BATAS_PULIH_DETIK, `${lamaPulih.toFixed(1)} dtk (batas ${BATAS_PULIH_DETIK / 3600} jam untuk seluruh pemulihan layanan)`);

  const [idPulih, padaPulih, jumlahPulih] = sql("SELECT max(id), to_char(max(dicatat_pada) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'), count(*) FROM uji_pemulihan_penanda").split("|");
  // Dihitung dengan jam basis data di kedua sisi (jam mesin dan jam kontainer bisa berselisih):
  // penanda terakhir ditulis paling lama satu jeda sebelum bencana.
  const hilangDetik = (new Date(terakhir.pada).getTime() - new Date(padaPulih).getTime() + JEDA_PENANDA_MS) / 1000;
  periksa("kehilangan data paling banyak 15 menit", hilangDetik >= 0 && hilangDetik <= BATAS_HILANG_DETIK, `${hilangDetik.toFixed(0)} dtk: penanda ${idPulih} dari ${terakhir.id} kembali, ${terakhir.id - Number(idPulih)} penanda terakhir hilang`);
  periksa("penanda yang kembali berurutan tanpa lubang", Number(jumlahPulih) === Number(idPulih), `${jumlahPulih} baris, nomor terakhir ${idPulih}`);
  const sidikPulih = sidikTabel();
  const beda = Object.keys(sidikAwal).filter((t) => sidikAwal[t] !== sidikPulih[t]);
  periksa("isi semua tabel aplikasi sama dengan sebelum bencana", beda.length === 0 && Object.keys(sidikPulih).length === Object.keys(sidikAwal).length, `${Object.keys(sidikAwal).length} tabel${beda.length ? `, berbeda: ${beda.join(", ")}` : ""}`);
  const strukturPulih = strukturPenting();
  periksa("batasan, indeks, pemicu, dan btree_gist utuh", JSON.stringify(strukturPulih) === JSON.stringify(strukturAwal) && strukturPulih.batasanEksklusi > 0 && strukturPulih.indeksRusak === 0, JSON.stringify(strukturPulih));
  // Aturan 1 tetap ditegakkan basis data hasil pemulihan: kursi yang sama pada ruas yang tumpang tindih ditolak.
  const eksklusi = sql("SELECT conname || ' ' || pg_get_constraintdef(oid) || CASE WHEN convalidated THEN '' ELSE ' (BELUM SAH)' END FROM pg_constraint WHERE contype = 'x' AND conrelid = 'tiket'::regclass AND conname = 'tiket_kursi_ruas_tidak_tumpang_tindih'");
  periksa(
    "batasan eksklusi kursi per ruas ada di basis data hasil pemulihan",
    /EXCLUDE USING gist \(perjalanan_id WITH =, nomor_kursi WITH =, ruas WITH &&\)/.test(eksklusi) && /terkunci/.test(eksklusi) && /terjual/.test(eksklusi) && !/BELUM SAH/.test(eksklusi),
    eksklusi.slice(0, 220),
  );
  const amcheck = compose(["exec", "-T", "db", "pg_amcheck", "-U", "horastrans", "-d", "horastrans", "--heapallindexed", "--install-missing"], { bolehGagal: true });
  periksa("pg_amcheck: tabel dan indeks tidak rusak", amcheck.kode === 0, amcheck.kode === 0 ? "bersih" : (amcheck.galat || amcheck.keluar).slice(-300));
  // Aplikasi bisa memakai basis data hasil pemulihan: migrasi tidak menemukan yang tertinggal, worker jalan.
  tsx("src/db/skrip/migrasi.ts");
  const pekerja = tsx("src/worker/index.ts", ["--sekali"], { bolehGagal: true });
  periksa("aplikasi berjalan di atas basis data hasil pemulihan (migrasi utuh, worker satu putaran)", pekerja.kode === 0);
  sql("INSERT INTO uji_pemulihan_penanda DEFAULT VALUES");
  sql("SELECT pg_switch_wal()");
  await tungguSampai("basis data hasil pemulihan mengarsipkan WAL lagi", () => sql("SELECT last_archived_time > now() - interval '1 minute' FROM pg_stat_archiver") === "t", 120, 2000);
  periksa("arsip WAL berlanjut di garis waktu baru setelah pemulihan", true, `garis waktu ${sql("SELECT timeline_id FROM pg_control_checkpoint()")}`);

  // ---- 7. Pemulihan ke titik waktu ------------------------------------------------------------
  compose(["stop", "db"]);
  compose(["rm", "-f", "-v", "db"]);
  jalan("docker", ["volume", "rm", `${PROYEK}_pgdata`]);
  const mulaiPitr = Date.now();
  compose(["run", "--rm", "--no-deps", "-u", "root", "--entrypoint", "sh", "db", "/skrip/pulihkan.sh", pitr.sasaran]);
  compose(["up", "-d", "db"]);
  await tungguSampai("pemulihan ke titik waktu selesai", dbSiap, 15 * 60);
  const lamaPitr = (Date.now() - mulaiPitr) / 1000;
  const [idPitr, padaPitr] = sql("SELECT max(id), to_char(max(dicatat_pada) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') FROM uji_pemulihan_penanda").split("|");
  periksa("pemulihan ke titik waktu berhenti tepat di titik yang diminta", Number(idPitr) === pitr.id && padaPitr <= pitr.sasaran, `sasaran ${pitr.sasaran}, penanda terakhir nomor ${idPitr} (${padaPitr}), ${lamaPitr.toFixed(1)} dtk`);

  return {
    dijalankanPada: new Date(mulaiSkrip).toISOString(),
    docker: versi.keluar,
    postgres: sql("SHOW server_version"),
    menitMenulis: menit,
    penandaTertulis: terakhir.id,
    arsipWalTerakhirSebelumBencana: arsipTerakhir,
    saatBencana: saatBencana.toISOString(),
    penandaKembali: Number(idPulih),
    dataHilangDetik: Math.round(hilangDetik),
    batasDataHilangDetik: BATAS_HILANG_DETIK,
    lamaCadanganDasarDetik: Number(lamaCadangan.toFixed(1)),
    lamaPemulihanDetik: Number(lamaPulih.toFixed(1)),
    lamaPemulihanTitikWaktuDetik: Number(lamaPitr.toFixed(1)),
    batasPemulihanDetik: BATAS_PULIH_DETIK,
    titikWaktu: pitr,
    pemeriksaan: catatan,
  };
}

let kode = 0;
try {
  const hasil = await utama();
  const gagal = catatan.filter((c) => !c.lulus);
  const folder = process.argv.includes("--catat") ? path.join(akar, "docs", "hasil") : path.join(akar, "test-results");
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "uji-pemulihan.json"), `${JSON.stringify({ ...hasil, lulus: gagal.length === 0 }, null, 2)}\n`);
  console.log(`\nData hilang ${hasil.dataHilangDetik} dtk (batas ${BATAS_HILANG_DETIK}), pemulihan ${hasil.lamaPemulihanDetik} dtk, pemulihan ke titik waktu ${hasil.lamaPemulihanTitikWaktuDetik} dtk.`);
  console.log(`Hasil lengkap: ${path.relative(akar, path.join(folder, "uji-pemulihan.json"))}`);
  if (gagal.length > 0) {
    console.error(`\nLATIHAN PEMULIHAN GAGAL: ${gagal.length} pemeriksaan tidak lulus.`);
    kode = 1;
  } else {
    console.log(`\nLATIHAN PEMULIHAN LULUS: ${catatan.length} pemeriksaan.`);
  }
} catch (e) {
  console.error(`\nLATIHAN PEMULIHAN TERHENTI: ${e instanceof Error ? e.message : String(e)}`);
  kode = 1;
} finally {
  if (simpan) console.log(`Kontainer dan volume latihan dibiarkan (--simpan). Hapus dengan: docker compose -p ${PROYEK} down -v`);
  else bersihkan();
}
process.exit(kode);
