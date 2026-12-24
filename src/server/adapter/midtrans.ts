/**
 * Gateway pembayaran Midtrans (P-06). Bawaannya sandbox; mode produksi hanya aktif bila diminta
 * dengan tegas (`lingkungan: "produksi"`, dari MIDTRANS_LINGKUNGAN=produksi) DAN kuncinya bukan kunci sandbox.
 *
 * - `buatTransaksi` memakai Snap: penumpang dialihkan ke halaman pembayaran Midtrans.
 * - `cekStatus` dan `tutup` memakai Core API (`/v2/{order_id}/status` dan `/v2/{order_id}/expire`).
 * - `uraiNotifikasi` memeriksa `signature_key` notifikasi HTTP dengan rumus resmi.
 *
 * Semua alamat, nama field, dan rumus di sini diambil dari dokumentasi resmi Midtrans. Ringkasannya,
 * berikut URL sumber dan butir yang belum terverifikasi, ada di docs/rujukan/midtrans.md.
 * Adapter ini BELUM pernah dijalankan terhadap Midtrans sungguhan, sandbox maupun produksi: tesnya
 * memakai `fetch` tiruan. Sebelum menerima uang, jalankan satu putaran penuh di sandbox (B4 di
 * docs/DAFTAR-PERIKSA-RILIS.md).
 *
 * Server key dan kunci tanda tangan tidak pernah masuk ke pesan galat, dan berkas ini tidak menulis log.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import {
  GalatGateway,
  GalatTandaTangan,
  type GerbangPembayaran,
  type KabarPembayaran,
  type MetodeWeb,
  type PermintaanTransaksi,
  type StatusGateway,
} from "./pembayaran";

export type LingkunganMidtrans = "sandbox" | "produksi";

export type KonfigMidtrans = {
  /** Server key lingkungan yang dipilih; dipakai untuk autentikasi semua panggilan API. */
  serverKey: string;
  /** Bawaan "sandbox". "produksi" berarti uang sungguhan berpindah. */
  lingkungan?: LingkunganMidtrans;
  /**
   * Signature Secret Key untuk memeriksa `signature_key` notifikasi. Sejak 28 Oktober 2026 kunci ini
   * terpisah dari server key (https://docs.midtrans.com/docs/access-keys). Bila kosong, server key yang
   * dipakai; itu hanya benar untuk akun lama yang kuncinya belum pernah diganti. Selama pergantian kunci,
   * isi dengan kunci lama dan baru sekaligus supaya kiriman ulang bertanda tangan lama masih diterima.
   */
  kunciTandaTangan?: string | readonly string[] | null;
  /** Opsional: alamat webhook untuk menimpa pengaturan dasbor (header `X-Override-Notification`). */
  urlNotifikasi?: string | null;
  /** Disuntikkan di tes; bawaan globalThis.fetch. */
  fetch?: typeof fetch;
};

// ---------------------------------------------------------------------------
// Alamat dan batasan
// ---------------------------------------------------------------------------

/**
 * Alamat tiap lingkungan. Produksi sama dengan sandbox tanpa ".sandbox" ("Replace API domain
 * destination to Production API on Backend by removing `.sandbox` from the domain",
 * https://docs.midtrans.com/docs/switching-to-production-mode).
 * Sumber: https://docs.midtrans.com/docs/snap-snap-integration-guide (Snap) dan
 * https://docs.midtrans.com/docs/transaction-status-cycle ("API Base URL", Core API).
 */
const ALAMAT: Record<LingkunganMidtrans, { snap: string; core: string }> = {
  sandbox: { snap: "https://app.sandbox.midtrans.com/snap/v1/transactions", core: "https://api.sandbox.midtrans.com/v2" },
  produksi: { snap: "https://app.midtrans.com/snap/v1/transactions", core: "https://api.midtrans.com/v2" },
};

/**
 * Awalan server key sandbox. Dokumentasi hanya menunjukkannya lewat contoh ("if your Server Key is
 * SB-Mid-server-abc123cde456", https://docs.midtrans.com/docs/api-authorization-headers), bukan sebagai
 * aturan tertulis. Di lingkungan sandbox, kunci tanpa awalan ini ditolak supaya kunci produksi tidak
 * terpakai tanpa sengaja; di lingkungan produksi, kunci berawalan "SB-" ditolak supaya tiket tidak
 * terbit dari pembayaran sandbox yang tidak membawa uang.
 */
const AWALAN_KUNCI_SANDBOX = "SB-Mid-server-";
const AWALAN_SANDBOX = "SB-";

const BATAS_WAKTU_MS = 10_000;

/** `order_id`: paling panjang 50 karakter; huruf, angka, dan - _ ~ . (https://docs.midtrans.com/reference/json-objects). */
const POLA_ORDER_ID = /^[A-Za-z0-9._~-]{1,50}$/;
/** `item_details.id` dan `item_details.name`: String(50). */
const MAKS_TEKS_BUTIR = 50;
/** `customer_details.first_name`: String(255). */
const MAKS_NAMA = 255;
/** BCA VA: "limit the customer names (first_name and last_name), to only 30 characters". */
const MAKS_NAMA_VA = 30;

/**
 * Nilai `enabled_payments` Snap untuk tiap metode di web. Tanpa parameter ini Snap menampilkan semua
 * metode yang aktif di akun, jadi ia selalu dikirim. Metode yang belum aktif di akun tidak ditampilkan.
 * Daftar nilai resmi: https://docs.midtrans.com/reference/request-body-json-parameter
 */
const METODE_SNAP: Readonly<Record<MetodeWeb, readonly string[]>> = {
  // QRIS umum yang bisa dipindai aplikasi bank atau dompet mana pun; butuh GoPay atau ShopeePay QRIS aktif
  // di akun. Karena hanya satu nilai, Snap langsung menampilkan kodenya tanpa halaman daftar metode.
  // https://docs.midtrans.com/reference/other-qris
  qris: ["other_qris"],
  // Virtual account bank, disebut satu per satu karena isi alias `bank_transfer` ditulis berbeda di dua halaman.
  // SENGAJA tanpa `permata_va`, `echannel` (Mandiri Bill Payment), dan `other_va` (diproses lewat VA bank lain,
  // bisa Permata): pada Permata dan Mandiri Bill, `settlement` bisa berubah menjadi `deny` dalam 1-5 menit
  // ("Reversal Case", https://docs.midtrans.com/docs/transaction-status-cycle), padahal tiket terbit seketika.
  va: ["bca_va", "bni_va", "bri_va", "cimb_va", "danamon_va", "bsi_va", "seabank_va", "saqu_va"],
  // Dompet digital. SENGAJA tanpa `dana`: status dan pembatalannya hanya bisa lewat transaction_id, bukan
  // order_id, dan masa berlakunya paling singkat 15 menit (https://docs.midtrans.com/reference/dana).
  ewallet: ["gopay", "shopeepay", "ovo"],
};

/**
 * `transaction_status` Midtrans ke status kita. "lunas" di tabel ini baru calon: `statusKita` masih
 * memeriksa `status_code` dan `fraud_status`. Sumber: kolom "Fund Received" di
 * https://docs.midtrans.com/docs/https-notification-webhooks, lalu
 * https://docs.midtrans.com/reference/transaction-status dan https://docs.midtrans.com/docs/transaction-status-cycle
 */
const PETA_STATUS: ReadonlyMap<string, StatusGateway> = new Map<string, StatusGateway>([
  // "The transaction is successfully settled. Funds have been credited to your account."
  ["settlement", "lunas"],
  // Kartu: saldo sudah ditangkap. "It is safe to assume a successful payment."
  ["capture", "lunas"],
  ["pending", "menunggu"],
  // Pra-otorisasi kartu: dana baru ditahan, belum diterima. Belum pasti, jadi bukan lunas.
  ["authorize", "menunggu"],
  // Ditolak penyedia pembayaran atau sistem fraud. Di Snap ini berlaku per percobaan: order yang sama
  // masih bisa dicoba lagi, jadi kabar lunas boleh datang sesudahnya.
  ["deny", "gagal"],
  // "Unexpected error occurred during transaction processing."
  ["failure", "gagal"],
  ["cancel", "dibatalkan"],
  ["expire", "kedaluwarsa"],
  ["refund", "dikembalikan"],
  ["partial_refund", "dikembalikan"],
  ["chargeback", "dikembalikan"],
  ["partial_chargeback", "dikembalikan"],
]);

// ---------------------------------------------------------------------------
// Pembantu murni
// ---------------------------------------------------------------------------

function teksAtauNull(nilai: unknown): string | null {
  return typeof nilai === "string" && nilai !== "" ? nilai : null;
}

/** `status_code` biasanya string ("200"); angka diterima juga supaya jawaban API yang longgar tetap terbaca. */
function teksKode(nilai: unknown): string {
  if (typeof nilai === "string") return nilai;
  return typeof nilai === "number" && Number.isFinite(nilai) ? String(nilai) : "";
}

/** `status_code` di badan jawaban Core API. Di sanalah hasil sebenarnya dibawa (404, 407, 412, ...). */
function kodeBadan(isi: Record<string, unknown> | null): number | null {
  const teks = isi ? teksKode(isi.status_code) : "";
  return /^\d{3}$/.test(teks) ? Number(teks) : null;
}

/** Tidak menerima "." dan "..": keduanya lolos pola tetapi mengubah jalur URL. */
function referensiSah(referensi: string): boolean {
  return POLA_ORDER_ID.test(referensi) && referensi !== "." && referensi !== "..";
}

/** Memotong menurut karakter Unicode, bukan unit UTF-16, supaya karakter di luar BMP tidak terbelah. */
function potong(teks: string, maks: number): string {
  return teks.length <= maks ? teks : Array.from(teks).slice(0, maks).join("");
}

/** `expiry.start_time`: "yyyy-MM-dd HH:mm:ss Z" dalam WIB, misalnya "2026-12-23 14:05:09 +0700". */
function waktuMulai(saat: Date): string {
  return `${new Date(saat.getTime() + 7 * 3_600_000).toISOString().slice(0, 19).replace("T", " ")} +0700`;
}

/**
 * `gross_amount` datang sebagai string berdesimal ("150000.00"). Rupiah tidak punya pecahan, jadi hanya
 * desimal nol yang diterima; selain itu null.
 */
function rupiahBulat(mentah: unknown): number | null {
  if (typeof mentah === "number") return Number.isSafeInteger(mentah) && mentah >= 0 ? mentah : null;
  if (typeof mentah !== "string") return null;
  const cocok = /^(\d{1,15})(?:\.0+)?$/.exec(mentah);
  return cocok ? Number(cocok[1]) : null;
}

function urlHttps(teks: string): boolean {
  try {
    return new URL(teks).protocol === "https:";
  } catch {
    return false;
  }
}

/** Rumus resmi: SHA512(order_id+status_code+gross_amount+SignatureSecretKey), ditulis heksadesimal. */
function tandaTangan(orderId: string, kodeStatus: string, nilaiBruto: string, kunci: string): string {
  return createHash("sha512").update(orderId + kodeStatus + nilaiBruto + kunci).digest("hex");
}

function samaAman(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Hanya menjadi "lunas" bila ketiga syarat dokumentasi terpenuhi ("Check the following three fields when
 * confirming success transactions"): `transaction_status` settlement atau capture, `status_code` 200, dan
 * `fraud_status` accept bila ada. `status_code` ikut ditandatangani sedangkan `transaction_status` tidak,
 * jadi syarat kedua juga mencegah notifikasi "pending" yang sah diubah isinya menjadi "settlement".
 */
function statusKita(statusTransaksi: string, statusFraud: string | null, kodeStatus: string): StatusGateway {
  const dasar = PETA_STATUS.get(statusTransaksi.toLowerCase());
  // Status yang belum dikenal tidak boleh menggerakkan apa pun, apalagi menerbitkan tiket.
  if (dasar === undefined) return "menunggu";
  if (dasar !== "lunas") return dasar;
  const fraud = statusFraud?.toLowerCase() ?? null;
  if (fraud === "deny") return "gagal";
  // challenge, atau nilai lain yang belum dikenal: sistem fraud belum memutuskan.
  if (fraud !== null && fraud !== "accept") return "menunggu";
  return kodeStatus === "200" ? "lunas" : "menunggu";
}

/** Notifikasi dan jawaban cek status memakai nama field yang sama, jadi diurai oleh fungsi yang sama. */
function sebagaiKabar(isi: Record<string, unknown>, referensi: string, statusTransaksi: string): KabarPembayaran {
  const nilai = rupiahBulat(isi.gross_amount);
  const status = statusKita(statusTransaksi, teksAtauNull(isi.fraud_status), teksKode(isi.status_code));
  return {
    referensi,
    // Lunas tanpa nilai yang terbaca tidak bisa dicocokkan dengan tagihan, jadi belum dianggap lunas.
    status: status === "lunas" && nilai === null ? "menunggu" : status,
    nilai,
    idTransaksiGateway: teksAtauNull(isi.transaction_id),
    statusMentah: statusTransaksi,
    jenisMentah: teksAtauNull(isi.payment_type),
  };
}

/** Snap memakai `error_messages` (larik); Core API memakai `status_message`. */
function pesanMidtrans(isi: Record<string, unknown> | null): string {
  if (!isi) return "tanpa keterangan";
  const daftar: unknown[] = Array.isArray(isi.error_messages) ? isi.error_messages : [];
  const teks = daftar.filter((p): p is string => typeof p === "string").join("; ");
  return (teks || teksAtauNull(isi.status_message) || teksAtauNull(isi.message) || "tanpa keterangan").slice(0, 300);
}

function pesanJaringan(e: unknown): string {
  if (!(e instanceof Error)) return "galat tak dikenal";
  return e.cause instanceof Error ? `${e.message} (${e.cause.message})` : e.message;
}

function habisWaktu(e: unknown): boolean {
  return e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
}

function daftarKunci(nilai: string | readonly string[] | null | undefined): string[] {
  const daftar = typeof nilai === "string" ? [nilai] : (nilai ?? []);
  return daftar.map((kunci) => kunci.trim()).filter((kunci) => kunci !== "");
}

/** Koma memisahkan beberapa alamat di header penimpa; adapter ini hanya mengirim satu alamat. */
function bacaUrlNotifikasi(nilai: string | null | undefined): string | null {
  const teks = nilai?.trim() ?? "";
  if (teks === "") return null;
  let alamat = "";
  try {
    const url = new URL(teks);
    if (url.protocol === "https:" || url.protocol === "http:") alamat = url.href;
  } catch {
    // Ditolak di bawah.
  }
  if (alamat === "" || alamat.includes(",")) throw new Error("urlNotifikasi Midtrans harus satu alamat http(s) yang utuh, tanpa koma.");
  return alamat;
}

/**
 * Badan permintaan Snap (https://docs.midtrans.com/reference/request-body-json-parameter dan
 * https://docs.midtrans.com/reference/json-objects). Yang pasti ditolak Midtrans ditolak di sini lebih dulu.
 */
function badanSnap(p: PermintaanTransaksi): Record<string, unknown> {
  if (!referensiSah(p.referensi)) {
    throw new GalatGateway("Referensi pembayaran melanggar aturan order_id Midtrans: paling panjang 50 karakter, hanya huruf, angka, dan - _ ~ .", false);
  }
  if (!Number.isSafeInteger(p.nilai) || p.nilai <= 0) throw new GalatGateway("Nilai transaksi harus rupiah bulat lebih dari nol.", false);
  const diaktifkan = Object.hasOwn(METODE_SNAP, p.metode) ? METODE_SNAP[p.metode] : null;
  if (!diaktifkan) throw new GalatGateway("Metode pembayaran tidak dikenal adapter Midtrans.", false);

  // "Subtotal (item price multiplied by quantity) of all the item details needs to be exactly the same as
  // the gross_amount". Harga boleh negatif (potongan), jumlah paling sedikit 1.
  let subtotal = 0;
  for (const b of p.butir) {
    if (!Number.isSafeInteger(b.harga) || !Number.isSafeInteger(b.jumlah) || b.jumlah < 1) {
      throw new GalatGateway("Harga butir harus rupiah bulat dan jumlahnya paling sedikit 1.", false);
    }
    subtotal += b.harga * b.jumlah;
  }
  if (subtotal !== p.nilai) throw new GalatGateway("Jumlah harga butir tidak sama dengan nilai transaksi; Midtrans menolak permintaan seperti itu.", false);

  // Satuan terkecil `expiry` adalah menit. Sisa waktu dibulatkan KE BAWAH supaya batas di Midtrans tidak
  // pernah melewati batas kunci kursi. Tanggal yang rusak menghasilkan NaN dan ikut ditolak.
  const menit = Math.floor((p.kedaluwarsaPada.getTime() - p.sekarang.getTime()) / 60_000);
  if (!Number.isFinite(menit) || menit < 1) {
    throw new GalatGateway("Sisa waktu bayar kurang dari satu menit, satuan terkecil masa berlaku di Midtrans. Transaksi tidak dibuat.", false);
  }

  return {
    transaction_details: { order_id: p.referensi, gross_amount: p.nilai },
    item_details: p.butir.map((b) => ({ id: potong(b.id, MAKS_TEKS_BUTIR), price: b.harga, quantity: b.jumlah, name: potong(b.nama, MAKS_TEKS_BUTIR) })),
    customer_details: { first_name: potong(p.pemesan.nama, p.metode === "va" ? MAKS_NAMA_VA : MAKS_NAMA), email: p.pemesan.email, phone: p.pemesan.telepon },
    enabled_payments: [...diaktifkan],
    // `expiry` berlaku untuk halaman Snap sekaligus metode pembayarannya. `start_time` wajib dikirim: tanpanya
    // hitungan baru mulai saat penumpang memilih metode, sehingga batasnya bisa melewati kunci kursi.
    expiry: { start_time: waktuMulai(p.sekarang), unit: "minute", duration: menit },
    // `finish` dipakai setelah pembayaran berhasil, `error` setelah gagal. Keduanya ke halaman pesanan, yang
    // bertanya sendiri ke server; parameter status yang ditempelkan Midtrans di URL tidak pernah dipercaya.
    callbacks: { finish: p.urlSelesai, error: p.urlSelesai },
    // GoPay tidak memakai `callbacks`; kembali dari aplikasinya harus dinyalakan lewat objek `gopay`.
    ...(p.metode === "ewallet" ? { gopay: { enable_callback: true, callback_url: p.urlSelesai } } : {}),
  };
}

// ---------------------------------------------------------------------------
// Gerbang
// ---------------------------------------------------------------------------

type Jawaban = { http: number; isi: Record<string, unknown> | null };

export function buatGerbangMidtrans(konfig: KonfigMidtrans): GerbangPembayaran {
  const serverKey = typeof konfig.serverKey === "string" ? konfig.serverKey.trim() : "";
  const lingkungan = konfig.lingkungan ?? "sandbox";
  if (lingkungan !== "sandbox" && lingkungan !== "produksi") throw new Error('Lingkungan Midtrans harus "sandbox" atau "produksi".');
  if (lingkungan === "sandbox" && (!serverKey.startsWith(AWALAN_KUNCI_SANDBOX) || serverKey.length === AWALAN_KUNCI_SANDBOX.length)) {
    throw new Error(`Server key Midtrans harus kunci sandbox (berawalan "${AWALAN_KUNCI_SANDBOX}"). Untuk menerima uang sungguhan, pilih lingkungan produksi dengan sengaja.`);
  }
  if (lingkungan === "produksi" && (serverKey.length < 12 || serverKey.toUpperCase().startsWith(AWALAN_SANDBOX))) {
    throw new Error(`Lingkungan Midtrans produksi butuh server key produksi; kunci sandbox (berawalan "${AWALAN_SANDBOX}") ditolak.`);
  }
  const { snap: URL_SNAP, core: URL_CORE } = ALAMAT[lingkungan];
  const kunciKhusus = daftarKunci(konfig.kunciTandaTangan);
  const kunciPeriksa = kunciKhusus.length > 0 ? kunciKhusus : [serverKey];
  const urlNotifikasi = bacaUrlNotifikasi(konfig.urlNotifikasi);

  // Basic Auth: nama pengguna = server key, kata sandi kosong ("AUTH_STRING = Base64(SERVER_KEY + :)").
  // https://docs.midtrans.com/reference/backend-integration
  const tokenBasic = Buffer.from(`${serverKey}:`).toString("base64");
  const rahasia = [serverKey, tokenBasic, ...kunciPeriksa];

  /** Lapisan terakhir: bila teks dari luar ternyata memuat kunci, kunci itu dihapus sebelum menjadi pesan galat. */
  function galat(pesan: string, sementara: boolean): GalatGateway {
    let aman = pesan;
    for (const r of rahasia) aman = aman.split(r).join("[disamarkan]");
    return new GalatGateway(aman, sementara);
  }

  /** 5xx dan 429 (batas laju) layak dicoba lagi; 4xx lain tidak. Kode 408 Midtrans berarti "Wrong data type", bukan habis waktu. */
  function galatDari(j: Jawaban, tindakan: string): GalatGateway {
    const kode = kodeBadan(j.isi);
    const sementara = j.http >= 500 || j.http === 429 || (kode !== null && (kode >= 500 || kode === 429));
    const kodeTeks = kode !== null && kode !== j.http ? `HTTP ${j.http}, status_code ${kode}` : `HTTP ${j.http}`;
    return galat(`Permintaan ${tindakan} ke Midtrans gagal (${kodeTeks}): ${pesanMidtrans(j.isi)}`, sementara);
  }

  async function panggil(metode: "GET" | "POST", url: string, opsi: { badan?: unknown; header?: Record<string, string> } = {}): Promise<Jawaban> {
    let http: number;
    let teks: string;
    try {
      const jawab = await (konfig.fetch ?? globalThis.fetch)(url, {
        method: metode,
        headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Basic ${tokenBasic}`, ...opsi.header },
        body: opsi.badan === undefined ? undefined : JSON.stringify(opsi.badan),
        signal: AbortSignal.timeout(BATAS_WAKTU_MS),
        // Status pembayaran harus selalu segar; di Next.js `fetch` di server bisa di-cache bila diminta.
        cache: "no-store",
        // Server key tidak ikut dibawa ke alamat lain lewat pengalihan.
        redirect: "manual",
      });
      http = jawab.status;
      teks = await jawab.text();
    } catch (e) {
      throw galat(habisWaktu(e) ? `Midtrans tidak menjawab dalam ${BATAS_WAKTU_MS / 1000} detik.` : `Midtrans tidak bisa dihubungi: ${pesanJaringan(e)}`, true);
    }
    let isi: Record<string, unknown> | null = null;
    try {
      const urai: unknown = JSON.parse(teks);
      if (typeof urai === "object" && urai !== null && !Array.isArray(urai)) isi = urai as Record<string, unknown>;
    } catch {
      // Bukan JSON (misalnya halaman galat dari proxy): diperlakukan sebagai jawaban tanpa isi.
    }
    return { http, isi };
  }

  return {
    nama: "midtrans",

    async buatTransaksi(p) {
      const badan = badanSnap(p);
      const j = await panggil("POST", URL_SNAP, { badan, header: urlNotifikasi ? { "X-Override-Notification": urlNotifikasi } : undefined });
      // Jawaban berhasil: HTTP 201 berisi `token` dan `redirect_url` (https://docs.midtrans.com/reference/sample-response).
      if (j.http < 200 || j.http >= 300) throw galatDari(j, "membuat transaksi");
      const alamat = j.isi ? teksAtauNull(j.isi.redirect_url) : null;
      if (alamat === null) throw galat("Midtrans menjawab berhasil tetapi tanpa alamat halaman pembayaran (redirect_url).", false);
      if (!urlHttps(alamat)) throw galat("Midtrans mengirim alamat halaman pembayaran yang bukan https.", false);
      // Jawaban Snap tidak memuat transaction_id; id itu baru ada setelah penumpang memilih metode,
      // dan sampai ke kita lewat notifikasi atau cek status.
      return { idTransaksiGateway: null, instruksi: { jenis: "alih", url: alamat } };
    },

    async cekStatus(referensi) {
      // Referensi yang melanggar aturan order_id tidak mungkin pernah dibuat lewat adapter ini.
      if (!referensiSah(referensi)) return null;
      const j = await panggil("GET", `${URL_CORE}/${encodeURIComponent(referensi)}/status`);
      if (j.http >= 500 || j.http === 429) throw galatDari(j, "cek status");
      const statusTransaksi = j.isi ? teksAtauNull(j.isi.transaction_status) : null;
      if (j.isi && statusTransaksi !== null) {
        // Alamat ini juga menerima transaction_id; pastikan jawabannya memang untuk order yang ditanyakan.
        if (j.isi.order_id !== referensi) throw galat("Midtrans menjawab cek status dengan order_id yang berbeda dari yang ditanyakan.", false);
        return sebagaiKabar(j.isi, referensi, statusTransaksi);
      }
      // Order tak dikenal dijawab dengan `status_code: "404"` di badan JSON. Termasuk di sini transaksi Snap
      // yang penumpangnya belum memilih metode: null BUKAN berarti transaksi itu tidak bisa dibayar lagi.
      // HTTP 404 tanpa badan seperti itu (misalnya dari proxy) sengaja tidak dianggap "tidak dikenal".
      if (kodeBadan(j.isi) === 404) return null;
      throw galatDari(j, "cek status");
    },

    /**
     * Menutup lewat API expire, bukan cancel:
     * - expire memang untuk transaksi yang belum dibayar ("Update order_id with pending status to be marked
     *   as expired"; "when the customer fails to complete the payment") dan tersedia untuk integrasi Snap;
     * - cancel adalah void, yang juga bisa membatalkan pembayaran kartu yang sudah berhasil (`capture`)
     *   selama belum settlement, jadi salah panggil bisa menghapus pembayaran yang sah;
     * - hasilnya `expire`, sama dengan yang terjadi sendiri bila batas waktunya lewat.
     *
     * Keterbatasan: selama penumpang belum memilih metode di halaman Snap, Core API belum mengenal transaksinya
     * (404), dan sesi Snap itu hanya bisa ditutup dengan token Snap, yang tidak diterima fungsi ini. Halaman
     * itu tetap bisa dibayar sampai `expiry` yang dikirim saat membuat transaksi.
     */
    async tutup(referensi) {
      if (!referensiSah(referensi)) return;
      const j = await panggil("POST", `${URL_CORE}/${encodeURIComponent(referensi)}/expire`);
      if (j.http >= 500 || j.http === 429) throw galatDari(j, "menutup transaksi");
      const kode = kodeBadan(j.isi);
      // 407 "Success, transaction has expired": berhasil ditutup.
      // 412 "Merchant cannot modify the status of the transaction": sudah dibayar atau sudah tertutup.
      // 404: Midtrans tidak mengenalnya.
      if (kode === 407 || kode === 412 || kode === 404) return;
      if (j.isi && teksAtauNull(j.isi.transaction_status)?.toLowerCase() === "expire") return;
      throw galatDari(j, "menutup transaksi");
    },

    // Parameter `header` tidak dipakai: Midtrans menaruh tanda tangan di badan (`signature_key`), bukan di header.
    uraiNotifikasi(badanMentah) {
      let urai: unknown;
      try {
        urai = JSON.parse(badanMentah);
      } catch {
        throw new GalatTandaTangan("Isi notifikasi tidak terbaca.");
      }
      if (typeof urai !== "object" || urai === null || Array.isArray(urai)) throw new GalatTandaTangan("Isi notifikasi tidak terbaca.");
      const isi = urai as Record<string, unknown>;
      const { order_id: orderId, status_code: kodeStatus, gross_amount: nilaiBruto, signature_key: diberikan, transaction_status: statusTransaksi } = isi;
      // Tiga bahan tanda tangan harus string persis seperti dikirim: "150000.00" yang terbaca sebagai angka
      // kehilangan desimalnya dan tidak bisa ditandatangani ulang.
      if (typeof orderId !== "string" || typeof kodeStatus !== "string" || typeof nilaiBruto !== "string" || typeof diberikan !== "string") {
        throw new GalatTandaTangan("Isi notifikasi tidak lengkap.");
      }
      if (typeof statusTransaksi !== "string" || orderId === "" || statusTransaksi === "") throw new GalatTandaTangan("Isi notifikasi tidak lengkap.");

      let sah = false;
      for (const kunci of kunciPeriksa) {
        if (samaAman(tandaTangan(orderId, kodeStatus, nilaiBruto, kunci), diberikan.toLowerCase())) sah = true;
      }
      if (!sah) throw new GalatTandaTangan();
      return sebagaiKabar(isi, orderId, statusTransaksi);
    },
  };
}
