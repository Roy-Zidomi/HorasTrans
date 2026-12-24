import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { lingkunganMidtrans } from "@/server/adapter";
import { buatGerbangMidtrans, type KonfigMidtrans } from "@/server/adapter/midtrans";
import { GalatGateway, GalatTandaTangan, type GerbangPembayaran, type MetodeWeb, type PermintaanTransaksi, type StatusGateway } from "@/server/adapter/pembayaran";

// Semua kunci di berkas ini palsu, dan tidak ada panggilan ke Midtrans: `fetch` selalu tiruan yang disuntikkan.
const KUNCI = "SB-Mid-server-KUNCI_PALSU_UNTUK_TES";
const KUNCI_TTD = "TTD-KUNCI_TANDA_TANGAN_PALSU_UNTUK_TES";
const KUNCI_TTD_LAMA = "TTD-KUNCI_LAMA_PALSU_UNTUK_TES";
const BASIC = Buffer.from(`${KUNCI}:`).toString("base64");

const URL_SNAP = "https://app.sandbox.midtrans.com/snap/v1/transactions";
const URL_CORE = "https://api.sandbox.midtrans.com/v2";
const URL_BAYAR = "https://app.sandbox.midtrans.com/snap/v3/redirection/66e4fa55-fdac-4ef9-91b5-733b97d1b862";
const URL_PESANAN = "https://horastrans.contoh/pesanan/HT-7K2M9Q";
const REFERENSI = "HT-7K2M9Q-1";
const ID_TRANSAKSI = "9aed5972-5b6a-401e-894b-a32c91ed1a3a";

type Isi = Record<string, unknown>;
type Panggilan = { url: string; init: RequestInit; galatBentuk: string | null };
type Penjawab = (p: Panggilan) => Response | Promise<Response>;

/** Membangun Request sungguhan, tanpa jaringan, supaya opsi yang tidak sah bagi `fetch` asli ketahuan di tes. */
function periksaBentuk(url: string, init: RequestInit): string | null {
  try {
    return new Request(url, init) instanceof Request ? null : "bukan Request";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

const json = (status: number, isi: unknown): Response => new Response(JSON.stringify(isi), { status, headers: { "content-type": "application/json" } });
const snapBerhasil: Penjawab = () => json(201, { token: "66e4fa55-fdac-4ef9-91b5-733b97d1b862", redirect_url: URL_BAYAR });
const takBolehDipanggil: Penjawab = () => {
  throw new Error("fetch tidak boleh dipanggil di tes ini.");
};

/** Gerbang dengan `fetch` tiruan yang mencatat setiap panggilan. */
function pasang(jawab: Penjawab, konfig: Partial<KonfigMidtrans> = {}): { gerbang: GerbangPembayaran; panggilan: Panggilan[] } {
  const panggilan: Panggilan[] = [];
  const tiruan: typeof fetch = async (masukan, init) => {
    const p: Panggilan = { url: String(masukan), init: init ?? {}, galatBentuk: periksaBentuk(String(masukan), init ?? {}) };
    panggilan.push(p);
    return jawab(p);
  };
  return { gerbang: buatGerbangMidtrans({ serverKey: KUNCI, fetch: tiruan, ...konfig }), panggilan };
}

function satuSatunya(panggilan: Panggilan[]): Panggilan {
  expect(panggilan).toHaveLength(1);
  const [p] = panggilan;
  if (!p) throw new Error("Tidak ada panggilan fetch.");
  expect(p.galatBentuk).toBeNull();
  return p;
}

const badanTerkirim = (p: Panggilan): Isi => JSON.parse(String(p.init.body)) as Isi;

function permintaan(ubah: Partial<PermintaanTransaksi> = {}): PermintaanTransaksi {
  return {
    referensi: REFERENSI,
    nilai: 305_000,
    metode: "qris",
    // 14:00:10 WIB; batas bayar 14 menit 49,6 detik kemudian.
    sekarang: new Date("2026-12-23T07:00:10.400Z"),
    kedaluwarsaPada: new Date("2026-12-23T07:15:00.000Z"),
    pemesan: { nama: "Tiur Sinaga", email: "tiur@contoh.com", telepon: "+6281234567890" },
    butir: [
      { id: "TIKET-1", nama: "Tiket bus Horas Trans", harga: 150_000, jumlah: 2 },
      { id: "BIAYA", nama: "Biaya layanan", harga: 5_000, jumlah: 1 },
    ],
    urlSelesai: URL_PESANAN,
    ...ubah,
  };
}

async function galatGateway(janji: Promise<unknown>): Promise<GalatGateway> {
  const e: unknown = await janji.then(
    () => null,
    (galat: unknown) => galat,
  );
  if (e instanceof GalatGateway) return e;
  throw new Error(`Seharusnya melempar GalatGateway, ternyata: ${String(e)}`);
}

/** Rumus dokumentasi: SHA512(order_id+status_code+gross_amount+SignatureSecretKey). */
function tandaTangan(orderId: string, statusCode: string, grossAmount: string, kunci: string): string {
  return createHash("sha512").update(orderId + statusCode + grossAmount + kunci).digest("hex");
}

/** Notifikasi berbentuk seperti contoh dokumentasi, ditandatangani SETELAH `ubah` diterapkan. */
function notifikasi(ubah: Isi = {}, kunci = KUNCI): Isi {
  const isi: Isi = {
    transaction_time: "2026-12-23 14:03:11",
    transaction_status: "settlement",
    transaction_id: ID_TRANSAKSI,
    status_message: "midtrans payment notification",
    status_code: "200",
    payment_type: "qris",
    order_id: REFERENSI,
    merchant_id: "G000000000",
    gross_amount: "305000.00",
    fraud_status: "accept",
    currency: "IDR",
    ...ubah,
  };
  return { ...isi, signature_key: tandaTangan(String(isi.order_id), String(isi.status_code), String(isi.gross_amount), kunci) };
}

const HEADER = new Headers({ "content-type": "application/json", "user-agent": "Veritrans" });
const urai = (gerbang: GerbangPembayaran, isi: unknown) => gerbang.uraiNotifikasi(JSON.stringify(isi), HEADER);

function jawabanStatus(ubah: Isi = {}): Isi {
  return {
    status_code: "200",
    status_message: "Success, transaction is found",
    transaction_id: ID_TRANSAKSI,
    order_id: REFERENSI,
    gross_amount: "305000.00",
    payment_type: "qris",
    transaction_time: "2026-12-23 14:03:11",
    transaction_status: "settlement",
    fraud_status: "accept",
    currency: "IDR",
    ...ubah,
  };
}

const TIDAK_DIKENAL = { status_code: "404", status_message: "Transaction doesn't exist.", id: "ca1774d3-302a-4d47-8495-11524ee306b8" };
const SUDAH_TERTUTUP = { status_code: "412", status_message: "Merchant cannot modify the status of the transaction" };
const BERHASIL_DITUTUP = { status_code: "407", status_message: "Success, transaction has expired", order_id: REFERENSI, transaction_status: "expire", gross_amount: "305000.00" };

describe("P-06 Midtrans: membuat gerbang", () => {
  it("P-06: gerbang bernama midtrans", () => {
    expect(pasang(takBolehDipanggil).gerbang.nama).toBe("midtrans");
  });

  it("P-06: kunci yang bukan kunci sandbox ditolak, supaya kunci produksi tidak terpakai tanpa sengaja", () => {
    const bukanSandbox = ["Mid-server-KUNCI_PRODUKSI_PALSU_UNTUK_TES", "SB-Mid-client-KUNCI_PALSU_UNTUK_TES", "sb-mid-server-KUNCI_PALSU_UNTUK_TES", "SB-Mid-server-", ""];
    for (const serverKey of bukanSandbox) {
      let pesan = "";
      try {
        buatGerbangMidtrans({ serverKey });
      } catch (e) {
        pesan = e instanceof Error ? e.message : String(e);
      }
      expect(pesan).toMatch(/harus kunci sandbox/);
      // Pesannya menyebut awalan yang diminta, bukan kunci yang diberikan.
      if (serverKey.length > "SB-Mid-server-".length) expect(pesan).not.toContain(serverKey);
    }
    // Spasi atau baris baru di ujung (salah salin dari .env) tidak membuat kunci sandbox ditolak.
    expect(() => buatGerbangMidtrans({ serverKey: `  ${KUNCI}\n` })).not.toThrow();
  });

  it("P-06: mode produksi hanya aktif bila diminta dengan tegas, memakai alamat produksi, dan menolak kunci sandbox", async () => {
    const KUNCI_PRODUKSI = "Mid-server-KUNCI_PRODUKSI_PALSU_UNTUK_TES";
    // Tanpa pilihan lingkungan, kunci produksi tetap ditolak (tes di atas). Dengan lingkungan produksi, kunci sandbox ditolak.
    for (const serverKey of [KUNCI, "sb-mid-server-KUNCI_PALSU_UNTUK_TES", "pendek", ""]) {
      expect(() => buatGerbangMidtrans({ serverKey, lingkungan: "produksi" })).toThrow(/butuh server key produksi/);
    }
    expect(() => buatGerbangMidtrans({ serverKey: KUNCI_PRODUKSI, lingkungan: "uji" as never })).toThrow(/sandbox.*produksi/);

    const { gerbang, panggilan } = pasang((p) => (p.url.includes("/snap/") ? snapBerhasil(p) : json(404, { status_code: "404" })), { serverKey: KUNCI_PRODUKSI, lingkungan: "produksi" });
    await gerbang.buatTransaksi(permintaan());
    await gerbang.cekStatus(REFERENSI);
    expect(panggilan.map((p) => p.url)).toEqual(["https://app.midtrans.com/snap/v1/transactions", `https://api.midtrans.com/v2/${REFERENSI}/status`]);
    expect(panggilan.every((p) => !p.url.includes("sandbox"))).toBe(true);
    expect(new Headers(panggilan[0]!.init.headers).get("authorization")).toBe(`Basic ${Buffer.from(`${KUNCI_PRODUKSI}:`).toString("base64")}`);
  });

  it("P-06: MIDTRANS_LINGKUNGAN kosong berarti sandbox; salah ketik ditolak, tidak diam-diam menjadi salah satunya", () => {
    expect(lingkunganMidtrans(undefined)).toBe("sandbox");
    expect(lingkunganMidtrans("")).toBe("sandbox");
    expect(lingkunganMidtrans(" Sandbox ")).toBe("sandbox");
    expect(lingkunganMidtrans("produksi")).toBe("produksi");
    for (const salah of ["production", "prod", "live", "1"]) expect(() => lingkunganMidtrans(salah)).toThrow(/tidak dikenal/);
  });

  it("P-06: urlNotifikasi harus satu alamat http(s) yang utuh", () => {
    for (const urlNotifikasi of ["bukan-url", "ftp://horastrans.contoh/webhook", "https://a.contoh/webhook,https://b.contoh/webhook"]) {
      expect(() => buatGerbangMidtrans({ serverKey: KUNCI, urlNotifikasi })).toThrow(/urlNotifikasi/);
    }
    for (const urlNotifikasi of [undefined, null, "", "https://horastrans.contoh/api/webhook/pembayaran/midtrans"]) {
      expect(() => buatGerbangMidtrans({ serverKey: KUNCI, urlNotifikasi })).not.toThrow();
    }
  });
});

describe("P-06 Midtrans: membuat transaksi lewat Snap", () => {
  it("P-06: permintaan Snap memakai alamat sandbox dan header Basic Auth persis seperti contoh dokumentasi", async () => {
    // Dokumentasi: server key "SB-Mid-server-abc123cde456" menghasilkan "Basic U0ItTWlkLXNlcnZlci1hYmMxMjNjZGU0NTY6".
    const { gerbang, panggilan } = pasang(snapBerhasil, { serverKey: "SB-Mid-server-abc123cde456" });
    await gerbang.buatTransaksi(permintaan());
    const p = satuSatunya(panggilan);
    expect(p.url).toBe(URL_SNAP);
    expect(p.init.method).toBe("POST");
    const header = new Headers(p.init.headers);
    expect(header.get("authorization")).toBe("Basic U0ItTWlkLXNlcnZlci1hYmMxMjNjZGU0NTY6");
    expect(header.get("accept")).toBe("application/json");
    expect(header.get("content-type")).toBe("application/json");
  });

  it("P-06: setiap permintaan diberi batas waktu dan tidak boleh di-cache", async () => {
    const { gerbang, panggilan } = pasang(snapBerhasil);
    await gerbang.buatTransaksi(permintaan());
    const p = satuSatunya(panggilan);
    expect(p.init.signal).toBeInstanceOf(AbortSignal);
    expect(p.init.signal?.aborted).toBe(false);
    expect(p.init.cache).toBe("no-store");
    expect(p.init.redirect).toBe("manual");
  });

  it("P-06: isi badan Snap memuat order_id, nilai, butir, pemesan, metode terbatas, masa berlaku, dan alamat kembali", async () => {
    const { gerbang, panggilan } = pasang(snapBerhasil);
    await gerbang.buatTransaksi(permintaan());
    expect(badanTerkirim(satuSatunya(panggilan))).toEqual({
      transaction_details: { order_id: REFERENSI, gross_amount: 305_000 },
      item_details: [
        { id: "TIKET-1", price: 150_000, quantity: 2, name: "Tiket bus Horas Trans" },
        { id: "BIAYA", price: 5_000, quantity: 1, name: "Biaya layanan" },
      ],
      customer_details: { first_name: "Tiur Sinaga", email: "tiur@contoh.com", phone: "+6281234567890" },
      enabled_payments: ["other_qris"],
      // Sisa 14 menit 49,6 detik dibulatkan KE BAWAH menjadi 14 menit, dihitung dari `sekarang` dalam WIB.
      expiry: { start_time: "2026-12-23 14:00:10 +0700", unit: "minute", duration: 14 },
      callbacks: { finish: URL_PESANAN, error: URL_PESANAN },
    });
  });

  it("P-06: tiap metode web dibatasi ke nilai enabled_payments resminya", async () => {
    const harapan: Record<MetodeWeb, string[]> = {
      qris: ["other_qris"],
      va: ["bca_va", "bni_va", "bri_va", "cimb_va", "danamon_va", "bsi_va", "seabank_va", "saqu_va"],
      ewallet: ["gopay", "shopeepay", "ovo"],
    };
    for (const metode of ["qris", "va", "ewallet"] as const) {
      const { gerbang, panggilan } = pasang(snapBerhasil);
      await gerbang.buatTransaksi(permintaan({ metode }));
      const badan = badanTerkirim(satuSatunya(panggilan));
      expect(badan.enabled_payments).toEqual(harapan[metode]);
      // Kartu tidak ditawarkan; DANA, Permata, Mandiri Bill, dan "bank lain" sengaja tidak diaktifkan (lihat rujukan).
      for (const terlarang of ["credit_card", "dana", "permata_va", "echannel", "other_va", "bank_transfer"]) {
        expect(badan.enabled_payments).not.toContain(terlarang);
      }
      // Kembali dari aplikasi GoPay harus dinyalakan lewat objek gopay; hanya relevan untuk e-wallet.
      expect(badan.gopay).toEqual(metode === "ewallet" ? { enable_callback: true, callback_url: URL_PESANAN } : undefined);
    }
  });

  it("P-06: metode yang tidak dikenal ditolak, tidak dikirim tanpa pembatasan metode", async () => {
    const { gerbang, panggilan } = pasang(snapBerhasil);
    for (const metode of ["kartu", "constructor", ""]) {
      const e = await galatGateway(gerbang.buatTransaksi(permintaan({ metode: metode as MetodeWeb })));
      expect(e.sementara).toBe(false);
    }
    expect(panggilan).toHaveLength(0);
  });

  it("P-06: masa berlaku dibulatkan ke bawah ke menit penuh dan tidak pernah melewati batas kunci kursi", async () => {
    const awal = Date.parse("2026-12-23T07:00:00.000Z");
    const kasus: [sisaMs: number, menit: number][] = [
      [15 * 60_000, 15],
      [15 * 60_000 - 1, 14],
      [14 * 60_000 + 49_600, 14],
      [119_999, 1],
      [60_000, 1],
    ];
    for (const [sisaMs, menit] of kasus) {
      const { gerbang, panggilan } = pasang(snapBerhasil);
      const kedaluwarsaPada = new Date(awal + sisaMs);
      await gerbang.buatTransaksi(permintaan({ sekarang: new Date(awal), kedaluwarsaPada }));
      const expiry = badanTerkirim(satuSatunya(panggilan)).expiry as { start_time: string; unit: string; duration: number };
      expect(expiry).toEqual({ start_time: "2026-12-23 14:00:00 +0700", unit: "minute", duration: menit });
      const batasDiGateway = Date.parse(expiry.start_time.replace(" ", "T").replace(" +0700", "+07:00")) + expiry.duration * 60_000;
      expect(batasDiGateway).toBeLessThanOrEqual(kedaluwarsaPada.getTime());
    }
  });

  it("P-06: start_time ditulis dalam WIB, termasuk saat tanggalnya berbeda dari UTC", async () => {
    const { gerbang, panggilan } = pasang(snapBerhasil);
    await gerbang.buatTransaksi(permintaan({ sekarang: new Date("2026-12-31T17:30:45.999Z"), kedaluwarsaPada: new Date("2026-12-31T17:45:45.999Z") }));
    expect(badanTerkirim(satuSatunya(panggilan)).expiry).toEqual({ start_time: "2027-01-01 00:30:45 +0700", unit: "minute", duration: 15 });
  });

  it("P-06: sisa waktu kurang dari satu menit ditolak tanpa menghubungi Midtrans", async () => {
    const { gerbang, panggilan } = pasang(snapBerhasil);
    const sekarang = new Date("2026-12-23T07:00:00.000Z");
    for (const sisaMs of [59_999, 1, 0, -60_000, Number.NaN]) {
      const e = await galatGateway(gerbang.buatTransaksi(permintaan({ sekarang, kedaluwarsaPada: new Date(sekarang.getTime() + sisaMs) })));
      expect(e.sementara).toBe(false);
      expect(e.message).toMatch(/kurang dari satu menit/);
    }
    expect(panggilan).toHaveLength(0);
  });

  it("P-06: jumlah harga butir yang tidak sama dengan nilai ditolak tanpa menghubungi Midtrans", async () => {
    const { gerbang, panggilan } = pasang(snapBerhasil);
    const salah: Partial<PermintaanTransaksi>[] = [
      { nilai: 300_000 },
      { butir: [] },
      // 2 x 152.000 = 304.000, kurang seribu dari nilai.
      { butir: [{ id: "TIKET-1", nama: "Tiket", harga: 152_000, jumlah: 2 }] },
      { butir: [{ id: "TIKET-1", nama: "Tiket", harga: 305_000, jumlah: 0 }] },
      { butir: [{ id: "TIKET-1", nama: "Tiket", harga: 152_500.5, jumlah: 2 }] },
      // Jumlahnya pas dengan nilai, tetapi kuantitas butir harus bilangan bulat paling sedikit 1.
      { butir: [...permintaan().butir, { id: "KOSONG", nama: "Butir kosong", harga: 5_000, jumlah: 0 }] },
      { butir: [{ id: "TIKET-1", nama: "Tiket", harga: 305_000, jumlah: 2 }, { id: "BALIK", nama: "Pembalik", harga: 305_000, jumlah: -1 }] },
      { butir: [{ id: "TIKET-1", nama: "Tiket", harga: 122_000, jumlah: 2.5 }] },
      { nilai: 0, butir: [] },
      { nilai: 305_000.5 },
    ];
    for (const ubah of salah) {
      const e = await galatGateway(gerbang.buatTransaksi(permintaan(ubah)));
      expect(e.sementara).toBe(false);
    }
    expect(panggilan).toHaveLength(0);
  });

  it("P-06: butir berharga negatif (potongan) diterima selama jumlahnya tetap sama dengan nilai", async () => {
    const { gerbang, panggilan } = pasang(snapBerhasil);
    const butir = [
      { id: "TIKET-1", nama: "Tiket bus Horas Trans", harga: 150_000, jumlah: 2 },
      { id: "POTONGAN", nama: "Potongan", harga: -20_000, jumlah: 1 },
    ];
    await gerbang.buatTransaksi(permintaan({ nilai: 280_000, butir }));
    expect(badanTerkirim(satuSatunya(panggilan)).transaction_details).toEqual({ order_id: REFERENSI, gross_amount: 280_000 });
  });

  it("P-06: referensi yang melanggar aturan order_id Midtrans ditolak tanpa menghubungi Midtrans", async () => {
    const { gerbang, panggilan } = pasang(snapBerhasil);
    for (const referensi of ["", "HT 7K2M9Q", "HT/7K2M9Q", "HT-7K2M9Q?x=1", "..", ".", "A".repeat(51), "HT-ÄÖ"]) {
      const e = await galatGateway(gerbang.buatTransaksi(permintaan({ referensi })));
      expect(e.sementara).toBe(false);
    }
    expect(panggilan).toHaveLength(0);
    // Batas yang masih sah: 50 karakter, dengan semua simbol yang diizinkan.
    await gerbang.buatTransaksi(permintaan({ referensi: `HT-7K2M9Q_1.a~${"B".repeat(36)}` }));
    expect(panggilan).toHaveLength(1);
  });

  it("P-06: teks yang melewati batas panjang Midtrans dipotong, nama pemesan 30 karakter untuk VA", async () => {
    const namaPanjang = "Maruli Hamonangan Parlindungan Sitanggang Simanjuntak";
    const butir = [{ id: "T".repeat(60), nama: "N".repeat(60), harga: 305_000, jumlah: 1 }];
    for (const metode of ["va", "qris"] as const) {
      const { gerbang, panggilan } = pasang(snapBerhasil);
      await gerbang.buatTransaksi(permintaan({ metode, butir, pemesan: { nama: namaPanjang, email: "maruli@contoh.com", telepon: "+6281234567890" } }));
      const badan = badanTerkirim(satuSatunya(panggilan));
      expect(badan.item_details).toEqual([{ id: "T".repeat(50), price: 305_000, quantity: 1, name: "N".repeat(50) }]);
      const pemesan = badan.customer_details as { first_name: string };
      expect(pemesan.first_name).toBe(metode === "va" ? namaPanjang.slice(0, 30) : namaPanjang);
    }
  });

  it("P-06: jawaban 201 menjadi instruksi alih ke redirect_url, tanpa id transaksi", async () => {
    const { gerbang } = pasang(snapBerhasil);
    await expect(gerbang.buatTransaksi(permintaan())).resolves.toEqual({ idTransaksiGateway: null, instruksi: { jenis: "alih", url: URL_BAYAR } });
  });

  it("P-06: jawaban berhasil tanpa redirect_url, atau dengan alamat bukan https, ditolak", async () => {
    const rusak: Penjawab[] = [
      () => json(201, { token: "abc" }),
      () => json(201, { token: "abc", redirect_url: "" }),
      () => json(201, { token: "abc", redirect_url: 123 }),
      () => json(201, { token: "abc", redirect_url: "http://app.sandbox.midtrans.com/snap/v3/redirection/abc" }),
      () => json(201, { token: "abc", redirect_url: "javascript:alert(1)" }),
      () => json(201, ["bukan", "objek"]),
      () => new Response("<html>bukan JSON</html>", { status: 200 }),
    ];
    for (const jawab of rusak) {
      const e = await galatGateway(pasang(jawab).gerbang.buatTransaksi(permintaan()));
      expect(e.sementara).toBe(false);
    }
  });

  it("P-06: header X-Override-Notification hanya dikirim bila urlNotifikasi diisi, dan hanya saat membuat transaksi", async () => {
    const urlNotifikasi = "https://horastrans.contoh/api/webhook/pembayaran/midtrans";
    const dengan = pasang((p) => (p.url === URL_SNAP ? snapBerhasil(p) : json(200, jawabanStatus())), { urlNotifikasi });
    await dengan.gerbang.buatTransaksi(permintaan());
    await dengan.gerbang.cekStatus(REFERENSI);
    expect(dengan.panggilan.map((p) => new Headers(p.init.headers).get("x-override-notification"))).toEqual([urlNotifikasi, null]);

    for (const kosong of [undefined, null, "  "]) {
      const tanpa = pasang(snapBerhasil, { urlNotifikasi: kosong });
      await tanpa.gerbang.buatTransaksi(permintaan());
      expect(new Headers(satuSatunya(tanpa.panggilan).init.headers).has("x-override-notification")).toBe(false);
    }
  });

  it("P-06: 5xx, 429, galat jaringan, dan batas waktu pada buatTransaksi menjadi GalatGateway sementara", async () => {
    const sementara: Penjawab[] = [
      () => json(500, { error_messages: ["Sorry, we encountered internal server error. We will fix this soon."] }),
      () => json(503, { error_messages: ["Service unavailable"] }),
      () => new Response("<html>502 Bad Gateway</html>", { status: 502 }),
      () => json(429, { message: "API rate limit exceeded" }),
      () => {
        throw new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED") });
      },
      () => {
        throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      },
      // Sambungan putus saat badan jawaban sedang dibaca.
      () => new Response(new ReadableStream({ start: (pengendali) => pengendali.error(new TypeError("terminated")) }), { status: 201 }),
    ];
    for (const jawab of sementara) {
      const e = await galatGateway(pasang(jawab).gerbang.buatTransaksi(permintaan()));
      expect(e.sementara).toBe(true);
      expect(e.name).toBe("GalatGateway");
    }
    const habisWaktu = await galatGateway(pasang(() => Promise.reject(new DOMException("timeout", "TimeoutError"))).gerbang.buatTransaksi(permintaan()));
    expect(habisWaktu.message).toMatch(/tidak menjawab dalam 10 detik/);
  });

  it("P-06: 4xx pada buatTransaksi menjadi GalatGateway tidak sementara dan memuat keterangan Midtrans", async () => {
    const tetap: [Penjawab, RegExp][] = [
      [() => json(400, { error_messages: ["transaction_details.gross_amount is not equal to the sum of item_details"] }), /HTTP 400.*not equal to the sum of item_details/],
      [() => json(401, { error_messages: ["Access denied due to unauthorized transaction, please check client or server key"] }), /HTTP 401.*Access denied/],
      [() => json(403, {}), /HTTP 403.*tanpa keterangan/],
      [() => json(406, { error_messages: ["transaction_details.order_id sudah digunakan"] }), /HTTP 406.*sudah digunakan/],
      [() => new Response(null, { status: 302, headers: { location: "https://tempat-lain.contoh/" } }), /HTTP 302/],
    ];
    for (const [jawab, pola] of tetap) {
      const e = await galatGateway(pasang(jawab).gerbang.buatTransaksi(permintaan()));
      expect(e.sementara).toBe(false);
      expect(e.message).toMatch(pola);
    }
  });
});

describe("P-06 Midtrans: tanda tangan notifikasi", () => {
  it("P-06: notifikasi sah diterima; tanda tangan dihitung dengan rumus dokumentasi", () => {
    const { gerbang, panggilan } = pasang(takBolehDipanggil);
    expect(urai(gerbang, notifikasi())).toEqual({
      referensi: REFERENSI,
      status: "lunas",
      nilai: 305_000,
      idTransaksiGateway: ID_TRANSAKSI,
      statusMentah: "settlement",
      jenisMentah: "qris",
    });
    // Memeriksa notifikasi tidak pernah menghubungi Midtrans.
    expect(panggilan).toHaveLength(0);
  });

  it("P-06: tanda tangan cocok dengan vektor yang dihitung di luar Node (sha512sum)", () => {
    // printf '%s' 'HT-7K2M9Q-1200305000.00SB-Mid-server-KUNCI_PALSU_UNTUK_TES' | sha512sum
    const vektor = "bb9181cce4441c7ef648864c1c9075f0b4829de13ad4f47f15895544a090ea6a66de37035cebbfdc385b1944c04d573e64df651a5fcdf7060e9e943ac983d77c";
    expect(tandaTangan(REFERENSI, "200", "305000.00", KUNCI)).toBe(vektor);
    const { gerbang } = pasang(takBolehDipanggil);
    expect(urai(gerbang, { ...notifikasi(), signature_key: vektor }).status).toBe("lunas");
  });

  it("P-06: tanda tangan salah ditolak", () => {
    const { gerbang } = pasang(takBolehDipanggil);
    const sah = notifikasi();
    const asli = String(sah.signature_key);
    const palsu = [
      "0".repeat(128),
      "",
      "bukan-heksadesimal",
      asli.slice(0, -1),
      `${asli}0`,
      // Satu karakter terakhir diganti.
      asli.slice(0, -1) + (asli.endsWith("0") ? "1" : "0"),
      // Ditandatangani dengan kunci lain.
      tandaTangan(REFERENSI, "200", "305000.00", "SB-Mid-server-KUNCI_LAIN_PALSU"),
      // Urutan bahan tertukar.
      tandaTangan("200", REFERENSI, "305000.00", KUNCI),
      // SHA-512 tanpa kunci.
      tandaTangan(REFERENSI, "200", "305000.00", ""),
    ];
    for (const signature_key of palsu) {
      expect(() => urai(gerbang, { ...sah, signature_key })).toThrow(GalatTandaTangan);
    }
  });

  it("P-06: nilai yang diubah setelah ditandatangani ditolak", () => {
    const { gerbang } = pasang(takBolehDipanggil);
    const sah = notifikasi();
    for (const gross_amount of ["1000.00", "305000", "305000.0", "3050000.00", " 305000.00"]) {
      expect(() => urai(gerbang, { ...sah, gross_amount })).toThrow(GalatTandaTangan);
    }
  });

  it("P-06: order_id atau status_code yang diubah setelah ditandatangani ditolak", () => {
    const { gerbang } = pasang(takBolehDipanggil);
    // Notifikasi pending milik pesanan lain tidak bisa dipakai untuk pesanan ini, dan sebaliknya.
    expect(() => urai(gerbang, { ...notifikasi(), order_id: "HT-LAIN99-1" })).toThrow(GalatTandaTangan);
    // Notifikasi pending (201) tidak bisa dinaikkan menjadi berhasil (200).
    expect(() => urai(gerbang, { ...notifikasi({ transaction_status: "pending", status_code: "201" }), status_code: "200", transaction_status: "settlement" })).toThrow(
      GalatTandaTangan,
    );
  });

  it("P-06: transaction_status tidak ikut ditandatangani, jadi pending yang diubah menjadi settlement tetap bukan lunas", () => {
    const { gerbang } = pasang(takBolehDipanggil);
    // Tanda tangannya masih sah (status_code tetap 201), tetapi syarat status_code 200 tidak terpenuhi.
    const diubah = { ...notifikasi({ transaction_status: "pending", status_code: "201" }), transaction_status: "settlement" };
    expect(urai(gerbang, diubah).status).toBe("menunggu");
  });

  it("P-06: JSON rusak, bukan objek, atau field wajib hilang ditolak", () => {
    const { gerbang } = pasang(takBolehDipanggil);
    for (const badan of ["", "{", "bukan json", "null", "[]", '"teks"', "123", `{"order_id":"${REFERENSI}"`]) {
      expect(() => gerbang.uraiNotifikasi(badan, HEADER)).toThrow(GalatTandaTangan);
    }
    for (const hilang of ["order_id", "status_code", "gross_amount", "signature_key", "transaction_status"]) {
      const isi = notifikasi();
      delete isi[hilang];
      expect(() => urai(gerbang, isi)).toThrow(GalatTandaTangan);
    }
  });

  it("P-06: field tanda tangan yang bukan string ditolak, tidak ditebak bentuk aslinya", () => {
    const { gerbang } = pasang(takBolehDipanggil);
    const sah = notifikasi();
    // 305000.00 sebagai angka JSON kehilangan desimalnya, jadi tidak bisa ditandatangani ulang dengan pasti.
    const salahTipe: Isi[] = [{ gross_amount: 305_000 }, { status_code: 200 }, { order_id: 123 }, { signature_key: null }, { transaction_status: null }, { order_id: "" }];
    for (const ubah of salahTipe) {
      expect(() => urai(gerbang, { ...sah, ...ubah })).toThrow(GalatTandaTangan);
    }
    // Tetap ditolak walau tanda tangannya dihitung dari bentuk teks angka itu ("305000", "200", "123456").
    const angkaBertandaTangan: Isi[] = [{ gross_amount: 305_000 }, { status_code: 200 }, { order_id: 123_456 }];
    for (const ubah of angkaBertandaTangan) {
      expect(() => urai(gerbang, notifikasi(ubah))).toThrow(GalatTandaTangan);
    }
  });

  it("P-06: Signature Secret Key yang terpisah dipakai bila diisi; tanpa itu server key yang dipakai", () => {
    const denganKunciTtd = pasang(takBolehDipanggil, { kunciTandaTangan: KUNCI_TTD }).gerbang;
    expect(urai(denganKunciTtd, notifikasi({}, KUNCI_TTD)).status).toBe("lunas");
    // Setelah kunci dipisah, tanda tangan yang dibuat dengan server key tidak berlaku lagi.
    expect(() => urai(denganKunciTtd, notifikasi({}, KUNCI))).toThrow(GalatTandaTangan);

    for (const kosong of [undefined, null, "", "  ", []]) {
      const tanpa = pasang(takBolehDipanggil, { kunciTandaTangan: kosong }).gerbang;
      expect(urai(tanpa, notifikasi({}, KUNCI)).status).toBe("lunas");
      expect(() => urai(tanpa, notifikasi({}, KUNCI_TTD))).toThrow(GalatTandaTangan);
    }
  });

  it("P-06: selama pergantian kunci, tanda tangan kunci lama dan kunci baru sama-sama diterima", () => {
    const { gerbang } = pasang(takBolehDipanggil, { kunciTandaTangan: [KUNCI_TTD, KUNCI_TTD_LAMA] });
    expect(urai(gerbang, notifikasi({}, KUNCI_TTD)).status).toBe("lunas");
    expect(urai(gerbang, notifikasi({}, KUNCI_TTD_LAMA)).status).toBe("lunas");
    expect(() => urai(gerbang, notifikasi({}, KUNCI))).toThrow(GalatTandaTangan);
  });
});

describe("P-06 Midtrans: pemetaan status", () => {
  /** Semua nilai transaction_status yang ada di dokumentasi. */
  const SEMUA_STATUS = ["capture", "settlement", "pending", "deny", "cancel", "expire", "failure", "refund", "partial_refund", "chargeback", "partial_chargeback", "authorize"];

  it("P-06: tabel pemetaan transaction_status, status_code, dan fraud_status lengkap", () => {
    const { gerbang } = pasang(takBolehDipanggil);
    const tabel: [status: string, kode: string, fraud: string | undefined, harapan: StatusGateway][] = [
      // Dana sudah diterima.
      ["settlement", "200", "accept", "lunas"],
      ["settlement", "200", undefined, "lunas"],
      ["capture", "200", "accept", "lunas"],
      // Belum pasti: tidak boleh menjadi lunas.
      ["capture", "201", "challenge", "menunggu"],
      ["capture", "200", "challenge", "menunggu"],
      ["settlement", "200", "challenge", "menunggu"],
      ["settlement", "200", "nilai_fraud_baru", "menunggu"],
      ["settlement", "201", "accept", "menunggu"],
      ["capture", "202", "accept", "menunggu"],
      ["authorize", "200", "accept", "menunggu"],
      ["pending", "201", "accept", "menunggu"],
      ["pending", "201", undefined, "menunggu"],
      ["pending", "200", "accept", "menunggu"],
      // Ditolak atau gagal.
      ["settlement", "200", "deny", "gagal"],
      ["capture", "200", "deny", "gagal"],
      ["deny", "202", "accept", "gagal"],
      ["deny", "202", "deny", "gagal"],
      ["deny", "200", "accept", "gagal"],
      ["failure", "202", undefined, "gagal"],
      // Tertutup tanpa dibayar.
      ["cancel", "202", "accept", "dibatalkan"],
      ["cancel", "200", "accept", "dibatalkan"],
      ["expire", "202", "accept", "kedaluwarsa"],
      ["expire", "407", undefined, "kedaluwarsa"],
      // Dana kembali ke pembayar.
      ["refund", "200", "accept", "dikembalikan"],
      ["partial_refund", "200", "accept", "dikembalikan"],
      ["chargeback", "200", "accept", "dikembalikan"],
      ["partial_chargeback", "200", "accept", "dikembalikan"],
      // Huruf besar muncul di sebagian contoh dokumentasi ("PENDING", "ACCEPT").
      ["PENDING", "201", undefined, "menunggu"],
      ["SETTLEMENT", "200", "ACCEPT", "lunas"],
      ["Settlement", "200", "CHALLENGE", "menunggu"],
      // Status yang belum dikenal tidak menggerakkan apa pun.
      ["status_baru_yang_belum_dikenal", "200", "accept", "menunggu"],
      ["constructor", "200", "accept", "menunggu"],
    ];
    for (const [status, kode, fraud, harapan] of tabel) {
      const kabar = urai(gerbang, notifikasi({ transaction_status: status, status_code: kode, fraud_status: fraud }));
      expect(kabar.status, `${status} / ${kode} / ${fraud ?? "tanpa fraud_status"}`).toBe(harapan);
      expect(kabar.statusMentah).toBe(status);
    }
    // Tabel di atas mencakup semua status yang ada di dokumentasi.
    const tercakup = new Set(tabel.map(([status]) => status));
    expect(SEMUA_STATUS.filter((status) => !tercakup.has(status))).toEqual([]);
  });

  it("P-06: dari semua status di dokumentasi, hanya settlement dan capture yang bisa menjadi lunas", () => {
    const { gerbang } = pasang(takBolehDipanggil);
    const lunas = SEMUA_STATUS.filter((status) => urai(gerbang, notifikasi({ transaction_status: status })).status === "lunas");
    expect(lunas).toEqual(["capture", "settlement"]);
    // Tanpa status_code 200, tidak satu pun yang lunas.
    for (const kode of ["201", "202", "407", "", "0200", "200 "]) {
      expect(SEMUA_STATUS.filter((status) => urai(gerbang, notifikasi({ transaction_status: status, status_code: kode })).status === "lunas")).toEqual([]);
    }
  });

  it("P-06: nilai diambil dari gross_amount sebagai rupiah bulat; yang bukan rupiah bulat menjadi null dan tidak lunas", () => {
    const { gerbang } = pasang(takBolehDipanggil);
    const sah: [string, number][] = [
      ["305000.00", 305_000],
      ["305000", 305_000],
      ["305000.0", 305_000],
      ["1.00", 1],
      ["999999999999999.00", 999_999_999_999_999],
      // Titik adalah tanda desimal, bukan pemisah ribuan: ini 305 rupiah, yang lalu tidak cocok dengan tagihan.
      ["305.000", 305],
    ];
    for (const [gross_amount, nilai] of sah) {
      expect(urai(gerbang, notifikasi({ gross_amount }))).toMatchObject({ status: "lunas", nilai });
    }
    for (const gross_amount of ["305000.50", "305000.01", "305,000.00", "-305000.00", "3.05e5", "0x4A768", "", " ", "abc", "305000.", "1234567890123456.00"]) {
      const kabar = urai(gerbang, notifikasi({ gross_amount }));
      expect(kabar.nilai, gross_amount).toBeNull();
      // Lunas tanpa nilai yang terbaca tidak bisa dicocokkan dengan tagihan.
      expect(kabar.status, gross_amount).toBe("menunggu");
    }
    // Status selain lunas tetap dilaporkan apa adanya walau nilainya tidak terbaca.
    expect(urai(gerbang, notifikasi({ transaction_status: "expire", status_code: "202", gross_amount: "abc" }))).toMatchObject({ status: "kedaluwarsa", nilai: null });
  });

  it("P-06: transaction_id dan payment_type yang tidak dikirim menjadi null", () => {
    const { gerbang } = pasang(takBolehDipanggil);
    expect(urai(gerbang, notifikasi({ transaction_id: undefined, payment_type: undefined, fraud_status: undefined }))).toEqual({
      referensi: REFERENSI,
      status: "lunas",
      nilai: 305_000,
      idTransaksiGateway: null,
      statusMentah: "settlement",
      jenisMentah: null,
    });
  });
});

describe("P-06 Midtrans: cek status", () => {
  it("P-06: cekStatus bertanya ke GET /v2/{order_id}/status di sandbox dengan Basic Auth", async () => {
    const { gerbang, panggilan } = pasang(() => json(200, jawabanStatus()));
    await gerbang.cekStatus(REFERENSI);
    const p = satuSatunya(panggilan);
    expect(p.url).toBe(`${URL_CORE}/${REFERENSI}/status`);
    expect(p.init.method).toBe("GET");
    expect(p.init.body).toBeUndefined();
    expect(new Headers(p.init.headers).get("authorization")).toBe(`Basic ${BASIC}`);
    expect(new Headers(p.init.headers).get("accept")).toBe("application/json");
    expect(p.init.signal).toBeInstanceOf(AbortSignal);
    expect(p.init.cache).toBe("no-store");
  });

  it("P-06: cekStatus untuk order yang tidak dikenal Midtrans mengembalikan null", async () => {
    const takDikenal: Penjawab[] = [
      // Dokumentasi menulis status_code 404 di badan; kode HTTP-nya tidak disebut tegas, jadi keduanya diterima.
      () => json(404, TIDAK_DIKENAL),
      () => json(200, TIDAK_DIKENAL),
      () => json(404, { status_code: "404", status_message: "The requested resource is not found", id: "788e20d7-8fe7-4068-98a8-9bc4139bcd87" }),
      () => json(404, { status_code: 404, status_message: "Transaction doesn't exist." }),
    ];
    for (const jawab of takDikenal) {
      await expect(pasang(jawab).gerbang.cekStatus(REFERENSI)).resolves.toBeNull();
    }
  });

  it("P-06: cekStatus transaksi lunas mengembalikan status lunas dengan nilai rupiah bulat", async () => {
    const { gerbang } = pasang(() => json(200, jawabanStatus()));
    await expect(gerbang.cekStatus(REFERENSI)).resolves.toEqual({
      referensi: REFERENSI,
      status: "lunas",
      nilai: 305_000,
      idTransaksiGateway: ID_TRANSAKSI,
      statusMentah: "settlement",
      jenisMentah: "qris",
    });
  });

  it("P-06: cekStatus memakai pemetaan yang sama: yang belum pasti tidak lunas", async () => {
    const kasus: [Isi, StatusGateway][] = [
      [{ transaction_status: "pending", status_code: "201" }, "menunggu"],
      [{ transaction_status: "capture", status_code: "201", fraud_status: "challenge" }, "menunggu"],
      [{ transaction_status: "authorize", status_code: "200" }, "menunggu"],
      [{ transaction_status: "settlement", status_code: "200", fraud_status: "deny" }, "gagal"],
      [{ transaction_status: "settlement", status_code: "200", gross_amount: "305000.50" }, "menunggu"],
      [{ transaction_status: "deny", status_code: "202" }, "gagal"],
      [{ transaction_status: "cancel", status_code: "200" }, "dibatalkan"],
      [{ transaction_status: "expire", status_code: "407" }, "kedaluwarsa"],
      [{ transaction_status: "refund", status_code: "200" }, "dikembalikan"],
      // gross_amount sebagai angka JSON masih terbaca di jawaban API.
      [{ transaction_status: "settlement", status_code: "200", gross_amount: 305_000 }, "lunas"],
    ];
    for (const [ubah, harapan] of kasus) {
      const kabar = await pasang(() => json(200, jawabanStatus(ubah))).gerbang.cekStatus(REFERENSI);
      expect(kabar?.status, JSON.stringify(ubah)).toBe(harapan);
    }
    // Kode HTTP untuk transaksi kedaluwarsa tidak disebut dokumentasi; isi badan yang menentukan.
    const kedaluwarsa = await pasang(() => json(407, jawabanStatus({ transaction_status: "expire", status_code: "407" }))).gerbang.cekStatus(REFERENSI);
    expect(kedaluwarsa?.status).toBe("kedaluwarsa");
  });

  it("P-06: cekStatus menolak jawaban untuk order_id lain", async () => {
    for (const order_id of ["HT-LAIN99-1", undefined, 123]) {
      const e = await galatGateway(pasang(() => json(200, jawabanStatus({ order_id }))).gerbang.cekStatus(REFERENSI));
      expect(e.sementara).toBe(false);
    }
  });

  it("P-06: cekStatus 5xx, 429, dan galat jaringan sementara; 4xx lain tidak sementara dan bukan 'tidak dikenal'", async () => {
    const sementara: Penjawab[] = [
      () => json(500, { status_code: "500", status_message: "Internal Server Error." }),
      () => json(503, {}),
      () => json(200, { status_code: "503", status_message: "Bank/partner is experiencing connection issue." }),
      () => json(429, { message: "API rate limit exceeded" }),
      () => {
        throw new TypeError("fetch failed");
      },
      // Jawaban 5xx tidak dipercaya walau badannya tampak seperti "tidak dikenal" atau seperti jawaban status.
      () => json(500, TIDAK_DIKENAL),
      () => json(502, jawabanStatus()),
      () => json(429, jawabanStatus()),
    ];
    for (const jawab of sementara) {
      expect((await galatGateway(pasang(jawab).gerbang.cekStatus(REFERENSI))).sementara).toBe(true);
    }
    const tetap: Penjawab[] = [
      () => json(401, { status_code: "401", status_message: "Transaction cannot be authorized with the current client/server key." }),
      () => json(403, {}),
      // 404 dari proxy atau alamat yang salah, bukan dari Midtrans: tidak boleh dibaca sebagai "order tak dikenal".
      () => new Response("<html>404 Not Found</html>", { status: 404 }),
      () => json(404, {}),
      () => json(200, {}),
      () => new Response("bukan json", { status: 200 }),
    ];
    for (const jawab of tetap) {
      expect((await galatGateway(pasang(jawab).gerbang.cekStatus(REFERENSI))).sementara).toBe(false);
    }
    const ditolak = await galatGateway(pasang(() => json(401, { status_code: "401", status_message: "Transaction cannot be authorized with the current client/server key." })).gerbang.cekStatus(REFERENSI));
    expect(ditolak.message).toMatch(/HTTP 401.*cannot be authorized/);
  });

  it("P-06: cekStatus untuk referensi yang tidak mungkin dibuat adapter ini mengembalikan null tanpa menghubungi Midtrans", async () => {
    const { gerbang, panggilan } = pasang(takBolehDipanggil);
    for (const referensi of ["", "..", "HT 7K2M9Q", "a/../b", "A".repeat(51)]) {
      await expect(gerbang.cekStatus(referensi)).resolves.toBeNull();
    }
    expect(panggilan).toHaveLength(0);
  });
});

describe("P-06 Midtrans: menutup transaksi", () => {
  it("P-06: tutup memanggil POST /v2/{order_id}/expire di sandbox", async () => {
    const { gerbang, panggilan } = pasang(() => json(200, BERHASIL_DITUTUP));
    await gerbang.tutup(REFERENSI);
    const p = satuSatunya(panggilan);
    expect(p.url).toBe(`${URL_CORE}/${REFERENSI}/expire`);
    expect(p.init.method).toBe("POST");
    expect(p.init.body).toBeUndefined();
    expect(new Headers(p.init.headers).get("authorization")).toBe(`Basic ${BASIC}`);
    expect(new Headers(p.init.headers).has("x-override-notification")).toBe(false);
  });

  it("P-06: tutup tidak melempar bila berhasil, sudah tertutup atau dibayar (412), atau tidak dikenal (404)", async () => {
    const diam: Penjawab[] = [
      () => json(200, BERHASIL_DITUTUP),
      () => json(407, BERHASIL_DITUTUP),
      () => json(200, { status_code: "200", transaction_status: "expire", order_id: REFERENSI }),
      () => json(412, SUDAH_TERTUTUP),
      () => json(200, SUDAH_TERTUTUP),
      () => json(404, TIDAK_DIKENAL),
      () => json(200, TIDAK_DIKENAL),
    ];
    for (const jawab of diam) {
      await expect(pasang(jawab).gerbang.tutup(REFERENSI)).resolves.toBeUndefined();
    }
  });

  it("P-06: tutup untuk referensi yang tidak mungkin dibuat adapter ini tidak melempar dan tidak menghubungi Midtrans", async () => {
    const { gerbang, panggilan } = pasang(takBolehDipanggil);
    for (const referensi of ["", "..", "HT 7K2M9Q", "A".repeat(51)]) {
      await expect(gerbang.tutup(referensi)).resolves.toBeUndefined();
    }
    expect(panggilan).toHaveLength(0);
  });

  it("P-06: tutup 5xx, 429, galat jaringan, dan batas waktu menjadi GalatGateway sementara", async () => {
    const sementara: Penjawab[] = [
      () => json(500, { status_code: "500", status_message: "Internal Server Error." }),
      () => new Response("<html>504</html>", { status: 504 }),
      () => json(200, { status_code: "500", status_message: "Internal Server Error." }),
      () => json(429, { message: "API rate limit exceeded" }),
      () => {
        throw new TypeError("fetch failed", { cause: new Error("getaddrinfo ENOTFOUND") });
      },
      () => {
        throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      },
      // Jawaban 5xx tidak dianggap "sudah tertutup" walau badannya berkata begitu.
      () => json(500, SUDAH_TERTUTUP),
      () => json(503, TIDAK_DIKENAL),
      () => json(502, BERHASIL_DITUTUP),
    ];
    for (const jawab of sementara) {
      expect((await galatGateway(pasang(jawab).gerbang.tutup(REFERENSI))).sementara).toBe(true);
    }
  });

  it("P-06: tutup yang ditolak karena kunci atau izin menjadi GalatGateway tidak sementara", async () => {
    const tetap: Penjawab[] = [
      () => json(401, { status_code: "401", status_message: "Transaction cannot be authorized with the current client/server key." }),
      // Server key tanpa izin "Expire transaction" dijawab 403.
      () => json(403, {}),
      () => new Response("<html>404 Not Found</html>", { status: 404 }),
      () => json(200, {}),
      // Jawaban yang tidak dikenali tidak dianggap berhasil.
      () => json(200, { status_code: "200", transaction_status: "settlement", order_id: REFERENSI }),
    ];
    for (const jawab of tetap) {
      expect((await galatGateway(pasang(jawab).gerbang.tutup(REFERENSI))).sementara).toBe(false);
    }
  });
});

describe("P-06 Midtrans: kerahasiaan kunci", () => {
  it("P-06: server key dan kunci tanda tangan tidak pernah muncul di pesan galat", async () => {
    // Skenario terburuk: teks galat dari luar (jaringan, proxy, Midtrans) justru memuat kuncinya.
    const bocor = `header Authorization: Basic ${BASIC} ditolak (server key ${KUNCI}, kunci tanda tangan ${KUNCI_TTD})`;
    const penjawab: Penjawab[] = [
      () => {
        throw new TypeError(bocor);
      },
      () => {
        throw new TypeError("fetch failed", { cause: new Error(bocor) });
      },
      () => json(401, { error_messages: [bocor] }),
      () => json(400, { status_code: "400", status_message: bocor }),
      () => json(500, { status_code: "500", status_message: bocor }),
      () => json(429, { message: bocor }),
      () => json(201, { redirect_url: `http://contoh.test/?kunci=${KUNCI}` }),
    ];
    for (const jawab of penjawab) {
      const { gerbang } = pasang(jawab, { kunciTandaTangan: KUNCI_TTD });
      const aksi = [() => gerbang.buatTransaksi(permintaan()), () => gerbang.cekStatus(REFERENSI), () => gerbang.tutup(REFERENSI)];
      for (const jalankan of aksi) {
        const e = await galatGateway(jalankan());
        const terlihat = `${e.message}\n${e.stack ?? ""}\n${JSON.stringify(e)}\n${String(e.cause)}`;
        for (const rahasia of [KUNCI, BASIC, KUNCI_TTD, "KUNCI_PALSU", "KUNCI_TANDA_TANGAN_PALSU"]) {
          expect(terlihat).not.toContain(rahasia);
        }
      }
    }
  });

  it("P-06: pesan penolakan notifikasi tidak memuat kunci atau tanda tangan yang diharapkan", () => {
    const { gerbang } = pasang(takBolehDipanggil, { kunciTandaTangan: KUNCI_TTD });
    const harapan = tandaTangan(REFERENSI, "200", "305000.00", KUNCI_TTD);
    let pesan = "";
    try {
      urai(gerbang, { ...notifikasi(), signature_key: "0".repeat(128) });
    } catch (e) {
      pesan = e instanceof Error ? `${e.message}\n${e.stack ?? ""}` : String(e);
    }
    expect(pesan).toMatch(/Tanda tangan notifikasi tidak sah/);
    for (const rahasia of [KUNCI, KUNCI_TTD, harapan]) {
      expect(pesan).not.toContain(rahasia);
    }
  });
});
