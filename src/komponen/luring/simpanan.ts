import { perluDilihat, type CatatanTersimpan, type JawabanSinkron, type PaketLuring } from "@/lib/luring";

/**
 * Simpanan pindai tanpa sinyal di ponsel kru (IndexedDB): manifes ringkas per perjalanan dan
 * antrean pindaian yang belum terkirim. Hanya dipakai di peramban.
 *
 * Yang tersimpan: nama, kursi, kota naik dan turun, status naik, dan sidik token QR. Ponsel
 * tidak bisa menanyakan sesi ke server saat tanpa sinyal, jadi siapa pun yang memegang ponselnya
 * bisa membaca simpanan ini. Karena itu umurnya dibuat sependek mungkin: dihapus begitu jam
 * pemindaian berakhir (12 jam setelah bus tiba) dan saat kru keluar dari akunnya, asalkan tidak
 * ada pindaian yang belum terkirim.
 */

const NAMA = "horastrans-luring";
const VERSI = 1;

export type PaketTersimpan = PaketLuring & { /** Jam ponsel saat manifes disimpan (ISO). */ disimpanPada: string };

function tunggu<T>(permintaan: IDBRequest<T>): Promise<T> {
  return new Promise((selesai, gagal) => {
    permintaan.onsuccess = () => selesai(permintaan.result);
    permintaan.onerror = () => gagal(permintaan.error ?? new Error("Simpanan ponsel tidak bisa dibaca."));
  });
}

function tuntas(tx: IDBTransaction): Promise<void> {
  return new Promise((selesai, gagal) => {
    tx.oncomplete = () => selesai();
    tx.onerror = () => gagal(tx.error ?? new Error("Simpanan ponsel tidak bisa ditulis."));
    tx.onabort = () => gagal(tx.error ?? new Error("Penyimpanan ke ponsel dibatalkan."));
  });
}

let bukaan: Promise<IDBDatabase> | null = null;

function buka(): Promise<IDBDatabase> {
  bukaan ??= new Promise<IDBDatabase>((selesai, gagal) => {
    const permintaan = indexedDB.open(NAMA, VERSI);
    permintaan.onupgradeneeded = () => {
      const basis = permintaan.result;
      if (!basis.objectStoreNames.contains("paket")) basis.createObjectStore("paket", { keyPath: "perjalananId" });
      if (!basis.objectStoreNames.contains("catatan")) basis.createObjectStore("catatan", { keyPath: "idKlien" }).createIndex("perjalanan", "perjalananId");
    };
    permintaan.onsuccess = () => selesai(permintaan.result);
    permintaan.onerror = () => gagal(permintaan.error ?? new Error("Simpanan ponsel tidak bisa dibuka."));
  }).catch((e: unknown) => {
    bukaan = null;
    throw e;
  });
  return bukaan;
}

export async function bacaPaket(perjalananId: number): Promise<PaketTersimpan | null> {
  const basis = await buka();
  return ((await tunggu(basis.transaction("paket").objectStore("paket").get(perjalananId))) as PaketTersimpan | undefined) ?? null;
}

export async function daftarPaket(): Promise<PaketTersimpan[]> {
  const basis = await buka();
  const semua = (await tunggu(basis.transaction("paket").objectStore("paket").getAll())) as PaketTersimpan[];
  return semua.sort((a, b) => a.perjalanan.berangkatPada.localeCompare(b.perjalanan.berangkatPada));
}

export async function simpanPaket(paket: PaketLuring): Promise<PaketTersimpan> {
  const basis = await buka();
  const tersimpan: PaketTersimpan = { ...paket, disimpanPada: new Date().toISOString() };
  const tx = basis.transaction("paket", "readwrite");
  tx.objectStore("paket").put(tersimpan);
  await tuntas(tx);
  return tersimpan;
}

export async function bacaCatatan(perjalananId: number): Promise<CatatanTersimpan[]> {
  const basis = await buka();
  const semua = (await tunggu(basis.transaction("catatan").objectStore("catatan").index("perjalanan").getAll(perjalananId))) as CatatanTersimpan[];
  return semua.sort((a, b) => a.waktu.localeCompare(b.waktu));
}

export async function tambahCatatan(catatan: CatatanTersimpan): Promise<void> {
  const basis = await buka();
  const tx = basis.transaction("catatan", "readwrite");
  tx.objectStore("catatan").add(catatan);
  await tuntas(tx);
}

/**
 * Menerapkan jawaban sinkron dalam satu transaksi: manifes diganti dengan yang terbaru, catatan
 * yang diterima apa adanya dihapus, dan catatan yang jawabannya berbeda dari keputusan ponsel
 * disimpan sampai kru melihatnya.
 */
export async function terapkanSinkron(paket: PaketLuring, jawaban: readonly JawabanSinkron[]): Promise<void> {
  const basis = await buka();
  const tx = basis.transaction(["paket", "catatan"], "readwrite");
  const lemari = tx.objectStore("catatan");
  for (const j of jawaban) {
    const ada = (await tunggu(lemari.get(j.idKlien))) as CatatanTersimpan | undefined;
    if (!ada) continue;
    // Isi QR hanya dibutuhkan server; setelah terkirim tidak disimpan lagi di ponsel.
    const baru: CatatanTersimpan = { ...ada, token: null, terkirim: true, jawaban: j };
    if (perluDilihat(baru)) lemari.put(baru);
    else lemari.delete(j.idKlien);
  }
  tx.objectStore("paket").put({ ...paket, disimpanPada: new Date().toISOString() } satisfies PaketTersimpan);
  await tuntas(tx);
}

export async function hapusCatatan(idKlien: string): Promise<void> {
  const basis = await buka();
  const tx = basis.transaction("catatan", "readwrite");
  tx.objectStore("catatan").delete(idKlien);
  await tuntas(tx);
}

export async function hapusPerjalanan(perjalananId: number): Promise<void> {
  const basis = await buka();
  const tx = basis.transaction(["paket", "catatan"], "readwrite");
  tx.objectStore("paket").delete(perjalananId);
  const kunci = await tunggu(tx.objectStore("catatan").index("perjalanan").getAllKeys(perjalananId));
  for (const k of kunci) tx.objectStore("catatan").delete(k);
  await tuntas(tx);
}

/**
 * Membuang manifes yang jam pemindaiannya sudah berakhir, kecuali masih ada pindaian yang belum
 * terkirim. Dengan `semua`, manifes yang jamnya masih berjalan ikut dibuang (kru keluar dari akun).
 */
export async function rapikan(sekarang: Date, opsi: { semua?: boolean } = {}): Promise<void> {
  for (const p of await daftarPaket()) {
    if (!opsi.semua && sekarang.getTime() < new Date(p.pindaiSampai).getTime()) continue;
    if ((await bacaCatatan(p.perjalananId)).some((c) => !c.terkirim)) continue;
    await hapusPerjalanan(p.perjalananId);
  }
}

/** Dipanggil saat staf keluar dari akunnya. Tidak pernah menggagalkan proses keluar. */
export async function bersihkanSaatKeluar(): Promise<void> {
  try {
    if (typeof indexedDB === "undefined") return;
    // Peramban yang tidak pernah dipakai memindai tidak perlu dibuatkan simpanan hanya untuk dikosongkan.
    const ada = typeof indexedDB.databases === "function" ? (await indexedDB.databases()).some((b) => b.name === NAMA) : true;
    if (ada) await rapikan(new Date(), { semua: true });
  } catch {
    // Simpanan yang tidak bisa dibuka akan dirapikan lagi saat halaman pindai dibuka.
  }
}
