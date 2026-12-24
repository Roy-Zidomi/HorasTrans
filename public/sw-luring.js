/*
 * Service worker pindai tanpa sinyal (O-06). Cakupannya hanya /luring.
 *
 * Yang disimpan: halaman /luring dan berkas statis yang dipakainya (/_next/static/...).
 * Yang tidak pernah disimpan: manifes, pindaian, dan jawaban server. Data itu ada di
 * IndexedDB dan dikelola halaman, bukan di sini.
 *
 * Halaman baru hanya menggantikan yang lama setelah semua berkasnya ikut tersimpan. Tanpa itu,
 * rilis baru yang terunduh setengah di jalan akan membuat halaman tidak bisa dibuka tanpa sinyal.
 */
const AWALAN = "horastrans-luring-";
const SIMPANAN = AWALAN + "v1";
const HALAMAN = "/luring";
const STATIS = "/_next/static/";

const layak = (jawaban) => Boolean(jawaban) && jawaban.ok && jawaban.type === "basic" && !jawaban.redirected;

function statisSah(alamat) {
  try {
    const url = new URL(alamat, self.location.origin);
    return url.origin === self.location.origin && url.pathname.startsWith(STATIS) ? url.pathname + url.search : null;
  } catch {
    return null;
  }
}

/** Menyimpan satu berkas statis bila belum ada. Berkas CSS ikut membawa fon yang dirujuknya. */
async function simpanStatis(lemari, alamat, dalam = 0) {
  if (await lemari.match(alamat)) return true;
  const jawaban = await fetch(alamat, { credentials: "same-origin" });
  // Alamat yang tidak ada (misalnya potongan teks yang mirip alamat) dilewati, bukan kegagalan.
  if (jawaban.status === 404) return true;
  if (!layak(jawaban)) return false;
  const rujukan = [];
  if (dalam === 0 && (jawaban.headers.get("content-type") || "").includes("text/css")) {
    const teks = await jawaban.clone().text();
    for (const cocok of teks.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      const sah = statisSah(new URL(cocok[1], new URL(alamat, self.location.origin)).href);
      if (sah) rujukan.push(sah);
    }
  }
  await lemari.put(alamat, jawaban);
  const hasil = await Promise.all(rujukan.map((r) => simpanStatis(lemari, r, 1).catch(() => false)));
  return hasil.every(Boolean);
}

async function simpanBanyak(lemari, daftar) {
  const unik = [...new Set(daftar.map(statisSah).filter(Boolean))];
  const hasil = await Promise.all(unik.map((a) => simpanStatis(lemari, a).catch(() => false)));
  return { jumlah: unik.length, lengkap: hasil.every(Boolean) };
}

/** Mengunduh halaman terbaru beserta berkasnya; halaman baru dipasang hanya bila lengkap. */
async function perbaruiHalaman() {
  const lemari = await caches.open(SIMPANAN);
  const jawaban = await fetch(HALAMAN, { cache: "no-store", credentials: "same-origin" });
  if (!layak(jawaban)) throw new Error("halaman tanpa sinyal tidak bisa diunduh");
  const teks = await jawaban.clone().text();
  const berkas = [...teks.matchAll(/\/_next\/static\/[^"'\\\s<>()]+/g)].map((c) => c[0].replace(/&amp;/g, "&"));
  const { lengkap } = await simpanBanyak(lemari, berkas);
  if (!lengkap) throw new Error("berkas halaman tanpa sinyal belum lengkap");
  await lemari.put(HALAMAN, jawaban.clone());
  return jawaban;
}

self.addEventListener("install", (peristiwa) => {
  peristiwa.waitUntil(perbaruiHalaman().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (peristiwa) => {
  peristiwa.waitUntil(
    (async () => {
      for (const nama of await caches.keys()) if (nama.startsWith(AWALAN) && nama !== SIMPANAN) await caches.delete(nama);
      await self.clients.claim();
    })(),
  );
});

async function layaniHalaman(peristiwa) {
  const lemari = await caches.open(SIMPANAN);
  const tersimpan = await lemari.match(HALAMAN);
  if (tersimpan) {
    // Halaman tersimpan dipakai dulu supaya terbuka seketika di sinyal lemah; versi baru diunduh di belakang.
    if (self.navigator.onLine) peristiwa.waitUntil(perbaruiHalaman().catch(() => undefined));
    return tersimpan;
  }
  return fetch(peristiwa.request);
}

async function layaniStatis(permintaan) {
  const lemari = await caches.open(SIMPANAN);
  const tersimpan = await lemari.match(permintaan);
  if (tersimpan) return tersimpan;
  const jawaban = await fetch(permintaan);
  if (layak(jawaban)) await lemari.put(permintaan, jawaban.clone());
  return jawaban;
}

self.addEventListener("fetch", (peristiwa) => {
  const permintaan = peristiwa.request;
  if (permintaan.method !== "GET") return;
  const url = new URL(permintaan.url);
  if (url.origin !== self.location.origin) return;
  if (permintaan.mode === "navigate" && url.pathname === HALAMAN) {
    peristiwa.respondWith(layaniHalaman(peristiwa));
    return;
  }
  if (url.pathname.startsWith(STATIS)) peristiwa.respondWith(layaniStatis(permintaan));
  // Selain itu (manifes, sinkron, halaman lain) langsung ke jaringan dan tidak disimpan.
});

/** Halaman mengirim daftar berkas yang benar-benar dimuatnya, lalu menanyakan apakah semuanya sudah tersimpan. */
self.addEventListener("message", (peristiwa) => {
  const data = peristiwa.data;
  const balas = peristiwa.ports[0];
  if (!data || data.jenis !== "simpan" || !Array.isArray(data.berkas) || !balas) return;
  peristiwa.waitUntil(
    (async () => {
      try {
        const lemari = await caches.open(SIMPANAN);
        const { jumlah, lengkap } = await simpanBanyak(
          lemari,
          data.berkas.filter((b) => typeof b === "string").slice(0, 300),
        );
        const halaman = Boolean(await lemari.match(HALAMAN));
        balas.postMessage({ siap: lengkap && halaman, jumlah });
      } catch {
        balas.postMessage({ siap: false, jumlah: 0 });
      }
    })(),
  );
});
