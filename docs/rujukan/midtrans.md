# Rujukan Midtrans untuk adapter pembayaran (mode sandbox)

Catatan ini merangkum fakta dari dokumentasi resmi Midtrans yang dipakai `src/server/adapter/midtrans.ts`
(kebutuhan P-06). Tiap butir menyebut URL halaman sumber dan kutipan pendek nama field atau kalimat aslinya.

- Dibaca pada 23 Desember 2026 dari `https://docs.midtrans.com`, sebagai halaman mentah (URL halaman ditambah `.md`).
  `https://api-docs.midtrans.com` dan `https://snap-docs.midtrans.com` sekarang mengalihkan ke
  `/reference/core-api-overview` dan `/reference/snap-api-overview` di situs yang sama.
- Adapter ini **belum pernah dijalankan terhadap sandbox Midtrans sungguhan**. Tes unitnya memakai `fetch` tiruan.
  Semua isi catatan ini hasil membaca dokumentasi, bukan hasil percobaan.
- Kutipan disalin apa adanya dalam bahasa aslinya. Yang dibuang hanya tag baris baru HTML dan markah tautan;
  `...` menandai bagian kalimat yang dilewati.
- Perilaku Snap yang berakibat ke lapisan layanan ada di bagian 15, butir yang belum terverifikasi di bagian 16,
  dan daftar halaman yang benar-benar dibaca di bagian 17.

Tanda yang dipakai:

| Tanda | Arti |
| --- | --- |
| **[Tertulis]** | Dinyatakan tertulis di dokumentasi; kalimatnya dikutip. |
| **[Contoh]** | Hanya terlihat di contoh permintaan atau jawaban, bukan aturan tertulis. |
| **[Belum]** | Tidak ditemukan di dokumentasi. Adapter memilih perilaku paling aman. |
| **[Keputusan]** | Pilihan adapter, bukan fakta Midtrans. |

## 1. Alamat dasar

| Layanan | Sandbox (bawaan adapter) | Produksi (hanya dengan `MIDTRANS_LINGKUNGAN=produksi`, belum pernah dijalankan; K-382) |
| --- | --- | --- |
| Snap, membuat transaksi | `POST https://app.sandbox.midtrans.com/snap/v1/transactions` | `POST https://app.midtrans.com/snap/v1/transactions` |
| Core API | `https://api.sandbox.midtrans.com` | `https://api.midtrans.com` |

- **[Tertulis]** Snap: tabel "Sandbox | POST | `https://app.sandbox.midtrans.com/snap/v1/transactions`" dan
  "Production | POST | `https://app.midtrans.com/snap/v1/transactions`".
  Sumber: https://docs.midtrans.com/docs/snap-snap-integration-guide
- **[Tertulis]** Core API: "**API Base URL:**", "Sandbox Environment : `https://api.sandbox.midtrans.com`",
  "Production Environment : `https://api.midtrans.com`". Sumber: https://docs.midtrans.com/docs/transaction-status-cycle
- **[Tertulis]** "Replace API domain destination to Production API on Backend by removing `.sandbox` from the domain."
  Sumber: https://docs.midtrans.com/docs/switching-to-production-mode
- **[Tertulis]** Kunci kedua lingkungan berbeda: "Server Key, Client Key, and Signature Secret Key for *Production*
  environment and *Sandbox* environment are different." Sumber: halaman yang sama.

## 2. Autentikasi

- **[Tertulis]** "Snap validates HTTP requests by using the Basic Authentication method. The username is your
  `SERVER_KEY` while the password is empty. ... `AUTH_STRING` = Base64(`SERVER_KEY` + `:`)".
  Sumber: https://docs.midtrans.com/reference/backend-integration
- **[Tertulis]** Core API sama: "`Authorization: Basic [Base64({Your_Server_Key}:)]`".
  Sumber: https://docs.midtrans.com/reference/authorization
- **[Tertulis]** Tiga header: "`Content-Type: application/json`", "`Accept: application/json`", dan
  "`Authorization` | base64Encode(Server Key+":") | The Authorization field in *Basic Auth* format, Server Key is used
  as username, and the password is blank.", dengan "Add the word `Basic ` as prefix."
  Sumber: https://docs.midtrans.com/docs/api-authorization-headers
- **[Contoh]** Vektor uji dari halaman itu: "if your *Server Key* is `SB-Mid-server-abc123cde456`, then
  `Username:Password` would be `SB-Mid-server-abc123cde456:`" dan "base64 of `SB-Mid-server-abc123cde456:` is
  `U0ItTWlkLXNlcnZlci1hYmMxMjNjZGU0NTY6`". Dipakai di tes unit.

## 3. Kunci

### 3.1 Server key dan Signature Secret Key adalah dua kunci berbeda

Ini berbeda dari kebiasaan lama (tanda tangan notifikasi dihitung dengan server key).
Sumber: https://docs.midtrans.com/docs/access-keys (diperbarui 3 November 2026).

- **[Tertulis]** "What changed on 28 October 2026 ... The key that verifies HTTP notifications is now a separate key,
  the **Signature Secret Key**."
- **[Tertulis]** Tabel kunci: Server Key "Authorizes server-side API requests to Snap, Core API, Payment Link,
  Invoicing, and Subscriptions"; Signature Secret Key "Verifies the `signature_key` field in HTTP notifications and
  API responses".
- **[Tertulis]** "Before 28 October 2026, this calculation used your Server Key. It now uses the **Signature Secret
  Key**."
- **[Tertulis]** Akun lama: "Your Signature Secret Key has the **same value** as this key, so you do not need to change
  your notification verification code yet." Tetapi: "**When you generate a new Server Key and use it, or regenerate
  the Signature Secret Key, your Server Key and Signature Secret Key become different.**" dan "If your notification
  handler still calculates the signature with the Server Key, the check fails."
- **[Tertulis]** Pergantian kunci: "Update your notification handler to accept a signature that matches **either** the
  old or the new Signature Secret Key."
- **[Tertulis]** "You can now have up to **10 Server Keys**." dan "A Server Key is shown **only once**, when you
  generate it."
- **[Keputusan]** `KonfigMidtrans.kunciTandaTangan` menampung Signature Secret Key (satu nilai, atau beberapa selama
  pergantian kunci). Bila kosong, adapter memakai `serverKey`; itu hanya benar untuk akun lama yang kuncinya belum
  pernah diganti. Pada akun baru tanpa `kunciTandaTangan`, semua notifikasi ditolak (gagal dengan aman), dan
  pembayaran masih bisa dikonfirmasi lewat `cekStatus`.

### 3.2 Izin server key

Sumber: https://docs.midtrans.com/docs/access-keys

- **[Tertulis]** "All permissions are **None** by default." Per produk: "**Read**: the key can only get data, for
  example transaction details or status." dan "**Write**: the key can create and change data, for example create a
  transaction." Produknya antara lain "Snap Checkout | Create and configure the Snap Checkout page, and get
  transaction details" dan "Core API | Call payment APIs such as charge, get transaction details, and more".
- **[Tertulis]** Per kemampuan (None atau Write): "Expire transaction | Expire pending transactions with the `/expire`
  API", "Cancel transaction | Cancel pending transactions with the `/cancel` API".
- **[Tertulis]** "If a key calls an API that it has no permission for, Midtrans rejects the request with HTTP status
  **403 Forbidden**."
- Adapter butuh: membuat transaksi Snap (Snap Checkout, Write), membaca status lewat Core API, dan kemampuan
  "Expire transaction". Izin produk mana persisnya yang membuka `GET /v2/{order_id}/status` (Core API Read, Snap
  Checkout Read, atau keduanya) tidak dinyatakan: **[Belum]**.

### 3.3 Awalan kunci sandbox

- **[Contoh]** `SB-Mid-server-` hanya muncul di contoh: "if your *Server Key* is `SB-Mid-server-abc123cde456`"
  (https://docs.midtrans.com/docs/api-authorization-headers), dan contoh curl sandbox yang dibaca memuat Basic Auth
  yang bila didekode berawalan `SB-Mid-server-`. Contoh di https://docs.midtrans.com/reference/authorization
  menulis `Mid-server-abc123cde456` (tanpa `SB-`).
- **[Belum]** Tidak ada kalimat yang menyatakan semua kunci sandbox berawalan itu, dan halaman Access Keys tidak
  menjelaskan format kunci yang dibuat setelah 28 Oktober 2026 maupun format Signature Secret Key.
- **[Keputusan]** `buatGerbangMidtrans` menolak server key yang tidak berawalan `SB-Mid-server-`. Bila kunci sandbox
  yang baru ternyata berformat lain, pemeriksaan ini perlu dilonggarkan. Pengaman utamanya tetap alamat sandbox
  yang ditanam di kode.

## 4. Permintaan Snap yang dikirim adapter

Sumber field: https://docs.midtrans.com/reference/request-body-json-parameter dan
https://docs.midtrans.com/reference/json-objects (diperbarui 29 September 2026).

| Field | Isi dari adapter | Aturan di dokumentasi |
| --- | --- | --- |
| `transaction_details.order_id` | `permintaan.referensi` | **[Tertulis]** "(required) String(50) for Snap Checkout", "Unique transaction ID. A single ID could be used only once by a Merchant. **NOTE:** Allowed Symbols are dash(-), underscore(\_), tilde (\~), and dot (.)" |
| `transaction_details.gross_amount` | `permintaan.nilai` | **[Tertulis]** "Integer (required)", "Amount to be charged" |
| `item_details[].id` | `butir.id`, dipotong 50 karakter | **[Tertulis]** "String(50) (optional)" |
| `item_details[].price` | `butir.harga` | **[Tertulis]** "Integer (required)", "**NOTE:** Don't add decimal" |
| `item_details[].quantity` | `butir.jumlah` | **[Tertulis]** "Integer (required)", "**NOTE:** Must be greater than or equal 1" |
| `item_details[].name` | `butir.nama`, dipotong 50 karakter | **[Tertulis]** "String(50) (required)" |
| `customer_details.first_name` | `pemesan.nama` (30 karakter untuk VA, selain itu 255) | **[Tertulis]** "For BCA VA, limit the customer names (**first\_name** and **last\_name**), to only 30 characters." |
| `customer_details.email` | `pemesan.email` | opsional |
| `customer_details.phone` | `pemesan.telepon` (E.164, `+62...`) | **[Tertulis]** "For BNI VA, phone number format should start with +62 or 0 +\[area code] with max char = 30. If passed incorrectly, trx will be rejected." |
| `enabled_payments` | lihat bagian 5 | lihat bagian 5 |
| `expiry` | lihat bagian 6 | lihat bagian 6 |
| `callbacks`, `gopay` | lihat bagian 7 | lihat bagian 7 |

- **[Tertulis]** Jumlah butir harus sama dengan nilai: "Subtotal (item price multiplied by quantity) of all the item
  details needs to be exactly the same as the gross_amount inside transaction_details object". Galatnya (HTTP 400):
  "transaction_details.gross_amount is not equal to the sum of item_details"
  (https://docs.midtrans.com/reference/sample-response).
- **[Tertulis]** Harga negatif boleh: "You can actually make an item with minus price to be presented as discount".
- **[Tertulis]** Tanpa desimal: "No. IDR standard does not have decimal denomination."
  Sumber: https://docs.midtrans.com/docs/can-midtrans-process-transaction-amount-with-decimals
- **[Tertulis]** Batasan `order_id` juga ditulis di panduan integrasi: "Allowed character are Alphanumeric, dash(-),
  underscore(\_), tilde (\~), and dot (.) String, max 50." Sumber: https://docs.midtrans.com/docs/snap-snap-integration-guide
- **[Tertulis]** Ukuran permintaan: "Midtrans API allows maximum size of **16kb** per request".
  Sumber: https://docs.midtrans.com/docs/snap-advanced-feature
- **[Keputusan]** Adapter menolak lebih dulu, tanpa menghubungi Midtrans (`GalatGateway(..., false)`), bila:
  referensi tidak cocok dengan `^[A-Za-z0-9._~-]{1,50}$` atau persis `.` dan `..` (keduanya akan mengubah jalur URL
  Core API); nilai bukan rupiah bulat positif; metode tidak dikenal; harga butir bukan bilangan bulat atau
  kuantitasnya bukan bilangan bulat paling sedikit 1; jumlah butir tidak sama dengan nilai.

## 5. `enabled_payments`

- **[Tertulis]** "List of payment types that should be enabled. If `enabled_payments:` field is not passed, all active
  payment types are included. **Card Payment**: `credit_card`. **VA**: `echannel` (Mandiri Bill Payment),
  `permata_va`, `bca_va`, `bni_va`, `bri_va`, `cimb_va`, `danamon_va` ,`bsi_va`, `seabank_va`, and `saqu_va`.
  **E-wallets**: `gopay`, `ovo`, `dana` and `shopeepay`. **Other QRIS**: `other_qris` **Over The Counter**:
  `alfamart`, and `indomaret`. **Cardless Credit/BNPL**: `akulaku`, and `kredivo`."
  Sumber: https://docs.midtrans.com/reference/request-body-json-parameter
- **[Tertulis]** "If you only specify 1 payment method in the `enabled_payments` parameter, **Snap Checkout will not
  show the payment list page, and go directly to respective payment method's flow instead.**"
  Sumber: https://docs.midtrans.com/docs/snap-advanced-feature
- **[Tertulis]** Isi alias `bank_transfer` ditulis berbeda di dua halaman: "`bank_transfer` => e.g. `permata_va`,
  `bca_va`, `bni_va`" (halaman referensi) dan "`bank_transfer` = `permata_va, bca_va, bni_va, bri_va, echannel`"
  (https://docs.midtrans.com/docs/snap-advanced-feature). Karena itu adapter tidak memakai alias.

Pemetaan adapter (**[Keputusan]**, konstanta `METODE_SNAP`):

| Metode web | Nilai yang dikirim | Alasan dan sumber |
| --- | --- | --- |
| `qris` | `other_qris` | **[Tertulis]** "Other QRIS is a QRIS payment method presented as generic QRIS to customer."; "make sure that you have at least GoPay or Shopeepay QRIS active in your merchant account"; "If you specify Other QRIS explicitly in `enabled_payments`, Other QRIS will always show up in Snap Checkout page regardless of customer's screen size." https://docs.midtrans.com/reference/other-qris |
| `va` | `bca_va`, `bni_va`, `bri_va`, `cimb_va`, `danamon_va`, `bsi_va`, `seabank_va`, `saqu_va` | Nilai resmi kelompok VA. Tiga nilai sengaja tidak dipakai, lihat di bawah. |
| `ewallet` | `gopay`, `shopeepay`, `ovo` | Nilai resmi kelompok e-wallet tanpa `dana`, lihat di bawah. |

Yang sengaja tidak diaktifkan:

- `permata_va`, `echannel` (Mandiri Bill Payment), `other_va`. **[Tertulis]** "Known specific to payment methods of
  *Permata Bank Transfer, Mandiri Bill Payment,* and *Indomaret*; In some **very rare cases**, there is a possibility
  where `settlement` can later change into `deny`, also known as *Reversal*. It may happen usually within the span of
  1-5 minutes." dan "So merchants should treat the transaction as "not paid" (or rejected) and should not proceed the
  customer's order". Sumber: https://docs.midtrans.com/docs/transaction-status-cycle. Tiket kita terbit seketika saat
  `settlement`, dan layanan belum punya penanganan pembalikan. `other_va` ikut ditinggalkan karena diproses lewat
  VA bank lain, bisa Permata: "If you want to use `other_va`, either `permata_va` or `bni_va` or `bri_va`, or
  `cimb_va`, or`danamon_va` because Midtrans handles other bank transfer as either Permata or BNI VA or BRI VA or
  Danamon VA." (halaman referensi di atas) dan "make sure that you have at least BNI or Permata VA active in your
  merchant account" (https://docs.midtrans.com/reference/other-banks).
- `dana`. **[Tertulis]** "DANA supports only three API operations: **Get Status**, **Refund**, and **Cancel**. These
  operations use the **transaction\_id** as the identifier to process the payment."
  (https://docs.midtrans.com/reference/dana) dan "If you're using BI SNAP and DANA payment methods, please only use
  Transaction ID to get status. Otherwise it won't work." (https://docs.midtrans.com/reference/get-transaction-status).
  `cekStatus` dan `tutup` kita bekerja dengan `order_id`. Selain itu masa berlakunya "minimum 15 minutes, maximum 1
  days".
- `credit_card`, gerai (`alfamart`, `indomaret`), dan paylater: bukan metode di PRD.

Catatan lain:

- **[Tertulis]** GoPay tampil sebagai QR di layar lebar dan sebagai tautan aplikasi di layar kecil: "wide screen will
  get QRIS, while small screen will get deeplink". Sumber: https://docs.midtrans.com/reference/gopay
- **[Tertulis]** "OVO's transaction expiry is set to 65 seconds, and customers have 55 seconds to complete purchase."
  Sumber: https://docs.midtrans.com/reference/ovo
- **[Tertulis]** Metode yang belum aktif di akun tidak tampil: "You will only see a list of payment methods that are
  already activated in your business. If you specify the available payment methods via the `enabled_payments` param
  when creating a Snap Token, the payment methods shown up will be a subset of the payment methods specified in the
  `enabled_payments`". Sumber: https://docs.midtrans.com/docs/snap-preference-snap-checkout-settings (hanya kalimat
  ini yang dibaca). Apakah API menolak nilai yang tidak aktif: **[Belum]**.

## 6. Masa berlaku (`expiry`)

Sumber: https://docs.midtrans.com/reference/json-objects, https://docs.midtrans.com/reference/expire-a-snap-session,
https://docs.midtrans.com/docs/snap-advanced-feature

- **[Tertulis]** `start_time`: "String(255) (optional)", "Timestamp in `yyyy-MM-dd HH:mm:ss Z` format. If not
  specified, transaction time will be used as start time (when customer charge)". Halaman sesi Snap menulis
  "Timestamp in `YYYY-MM-DD HH:MM:SS +0700`. ... Time Zone is Western Indonesian Time (WIT)."
  **[Contoh]** `"start_time": "2018-12-13 18:11:08 +0700"`.
- **[Tertulis]** `duration`: "Integer (required for expiry)". `unit`: "Expiry unit. Options: `day`, `hour`, `minute`
  (plural term also accepted)". Satuan terkecil adalah menit.
- **[Tertulis]** Cakupannya: "Configure blanket expiry (for both Snap page and payment methods) for a specific
  transaction." dan "When the time elapses, customer will no longer be able to pay the transaction."
- **[Tertulis]** `start_time` perlu dikirim: "if you don't include it, asynchronous payment methods like Bank
  Transfer, GoPay, etc. ... will start the expiry duration only when the customer has proceeded to select & confirm
  payment on Snap payment screen. ... To avoid this, it is recommended to include the `start_time` on the API
  request."
- **[Tertulis]** Batas: "The Maximum expiry for the Snap token is 7 days." dan "The minimum expiry for the Snap token
  is 20 seconds. If the expiry sent is less than 20 seconds. The Snap will respond to validation errors."
  (json-objects). Halaman sesi Snap menulis lain: "Minimum accepted expiry is 5 mins, max is 7 days."
  Mana yang berlaku: **[Belum]**.
- **[Tertulis]** Urutan prioritas: "a. `page_expiry` object in API", "b. `expiry` object in API (custom expiry)",
  "c. Page expiry settings in Snap Preference". Adapter tidak mengirim `page_expiry`.
- **[Tertulis]** "**Note** : Snap does not send any webhook upon page expiry."
- **[Keputusan]** Adapter mengirim `start_time` = `permintaan.sekarang` dalam WIB, `unit: "minute"`, dan `duration` =
  sisa waktu sampai `kedaluwarsaPada` dibulatkan KE BAWAH ke menit penuh, sehingga batas di Midtrans tidak pernah
  melewati batas kunci kursi. Sisa waktu kurang dari satu menit ditolak dengan `GalatGateway(..., false)`.
  Bila batas 5 menit yang berlaku, transaksi yang dibuat saat sisa waktu di bawah 5 menit akan ditolak Midtrans
  (gagal dengan aman).
- **[Belum]** Apakah `start_time` yang sudah lewat beberapa detik (jeda antara `sekarang` dan sampainya permintaan)
  diterima, dan apakah `expiry` memendekkan batas bawaan tiap metode (misalnya OVO 65 detik) tidak dinyatakan.

## 7. Alamat kembali (`callbacks`, `gopay`)

- **[Tertulis]** `callbacks.finish`: "String(255) (optional)", "Redirect URL after transaction is successfully paid.
  ... For GoPay, use the finish parameter in the GoPay object." `callbacks.error`: "Redirect URL after transaction
  failed to be paid by customer. ... (except for BNPL and GoPay payment method)".
  Sumber: https://docs.midtrans.com/reference/json-objects
- **[Tertulis]** "But you can override that configuration by specifying `callbacks.finish` parameter." dan "The final
  redirect URL is appended with query parameter like `?order_id=xxx&status_code=xxx&transaction_status=xxx`."
  Penumpang bisa sampai ke alamat ini sebelum membayar: "after generating a payment code or making a payment".
  Sumber: https://docs.midtrans.com/docs/snap-advanced-feature
- **[Tertulis]** GoPay: `enable_callback` "Enable redirect back to merchant from GoJek apps. Default: false";
  `callback_url` "Default: same value as finish url". ShopeePay: `callback_url` "Default: same value as finish url."
- **[Keputusan]** Adapter mengirim `callbacks.finish` dan `callbacks.error` ke `permintaan.urlSelesai`, dan untuk
  e-wallet menambah `gopay: { enable_callback: true, callback_url: urlSelesai }`. Parameter di URL kembali tidak
  boleh dipercaya; halaman pesanan harus bertanya ke server.

## 8. Menimpa alamat notifikasi

- **[Tertulis]** "`X-Append-Notification` : to add new notification url(s) and use it alongside the settings on
  dashboard" dan "`X-Override-Notification` : to use new notification url(s) disregarding the settings on dashboard".
  Sumber: https://docs.midtrans.com/docs/https-notification-webhooks
- **[Tertulis]** Jumlah alamat ditulis berbeda: "Both header can support up to maximum of 3 URLs, separated by
  coma(`,`)." (halaman di atas) dan "Both header can only receive up to **maximum of 2 URLs**."
  (https://docs.midtrans.com/reference/handle-notifications). Adapter hanya mengirim satu.
- **[Contoh]** Header dipasang pada `POST https://app.sandbox.midtrans.com/snap/v1/transactions`
  ("Sample API request of Snap trx with override-notification url").
- **[Keputusan]** Bila `urlNotifikasi` diisi, adapter mengirim `X-Override-Notification` hanya saat membuat
  transaksi. Nilainya harus satu alamat http(s) tanpa koma; selain itu `buatGerbangMidtrans` melempar galat.

## 9. Jawaban Snap

Sumber: https://docs.midtrans.com/reference/sample-response dan https://docs.midtrans.com/docs/snap-snap-integration-guide

- **[Tertulis]** Berhasil: "HTTP status code: `201`" dengan `token` "String(36)" dan `redirect_url` "String(75)".
  Tabel jawabannya hanya memuat dua field itu; tidak ada `transaction_id`, jadi `idTransaksiGateway` dari
  `buatTransaksi` selalu `null`.
- **[Contoh]** `"redirect_url": "https://app.sandbox.midtrans.com/snap/v3/redirection/<token>"`; panduan integrasi
  mencontohkan `/snap/v2/vtweb/<token>`. Adapter hanya mensyaratkan alamat https.
- **[Tertulis]** Galat memakai `error_messages` (larik): 401 "Access denied due to unauthorized transaction, please
  check client or server key"; 400 validasi; "5xx | Failed to create a token, because of Midtrans internal error.
  Most of the time this is temporary, you can retry later."
- **[Tertulis]** Membuat ulang dengan `order_id` yang sama aman selama penumpang belum memilih metode: "New Snap token
  & url will be generated, and the older token & url will no longer be valid." Setelah itu: "You will get API error
  message `transaction_details.order_id sudah digunakan`." Sumber: https://docs.midtrans.com/docs/snap-advanced-feature
- **[Keputusan]** 5xx, 429, galat jaringan, dan batas waktu 10 detik menjadi `GalatGateway(..., true)`; 4xx lain dan
  jawaban 2xx tanpa `redirect_url` https menjadi `GalatGateway(..., false)`. 429 diperlakukan sementara karena
  artinya "API rate limit exceeded." (https://docs.midtrans.com/reference/code-4xx). Kode 408 di tabel yang sama
  berarti "Wrong data type.", bukan habis waktu, jadi tidak sementara.

## 10. Notifikasi HTTP

Sumber: https://docs.midtrans.com/docs/https-notification-webhooks (diperbarui 7 Desember 2026) dan
https://docs.midtrans.com/reference/handle-notifications

- **[Tertulis]** Dikirim dengan POST berbadan JSON. Field yang dipakai adapter, semuanya bertipe String:
  `order_id`, `status_code`, `gross_amount`, `signature_key`, `transaction_status`, `fraud_status`,
  `transaction_id`, `payment_type`. **[Contoh]** `"gross_amount": "10000.00"`, header `User-Agent: Veritrans`.
- **[Tertulis]** `fraud_status` bisa tidak ada: "not every payment methods may return `fraud_status` field."
- **[Tertulis]** Field bisa bertambah atau hilang: "Your implementation **should allow new fields to be later
  added**"; dan field tanpa nilai dihilangkan: "It means the value is `null` for that field or property."
  (https://docs.midtrans.com/docs/technical-faq).

### Rumus `signature_key`

- **[Tertulis]** "`SHA512(order_id+status_code+gross_amount+SignatureSecretKey)`" dan "It basically means append the
  value of `order_id`,`status_code`,`gross_amount`,`SignatureSecretKey` into one string, then use it as input to
  SHA512 hash function. Then the output should match with `signature_key` from notification."
- **[Contoh]** Contoh PHP memakai nilai mentah berdesimal dan heksadesimal huruf kecil:
  `$grossAmount = "100000.00";`, `$input = $orderId.$statusCode.$grossAmount.$signatureSecretKey;`,
  `$signature = openssl_digest($input, 'sha512');`.
- **[Tertulis]** Kuncinya Signature Secret Key, bukan server key (bagian 3.1): "*Signature Secret Key* is used to
  verify the signature, which only Midtrans and you should have the access to it."
- **[Keputusan]** Adapter mewajibkan `order_id`, `status_code`, `gross_amount`, `signature_key`, dan
  `transaction_status` berupa string. `gross_amount` yang datang sebagai angka JSON ditolak, karena `305000.00`
  kehilangan desimalnya saat diurai dan tidak bisa ditandatangani ulang dengan pasti. Perbandingan memakai
  `timingSafeEqual`. JSON rusak, field hilang, atau tanda tangan tidak cocok menjadi `GalatTandaTangan`.
- Yang perlu diingat: `transaction_status` dan `fraud_status` TIDAK ikut ditandatangani. Yang mengikat status ke
  tanda tangan hanya `status_code`. Karena itu syarat `status_code` 200 di bawah bukan formalitas.

### Kapan dianggap berhasil

- **[Tertulis]** "Transaction can be considered **success** if `transaction_status` value is `settlement` (or `capture`
  in case of card transaction) **and if** `fraud_status` exists ensure the value is `accept`."
- **[Tertulis]** "Check the following three fields when confirming success transactions: - `status_code`: Should be 200
  for successful transactions. - `fraud_status`: If exists, the value should be ACCEPT. If not exists then you can
  ignore it. - `transaction_status` : *settlement* or *capture* for successful transactions."
- **[Tertulis]** Arti `status_code` untuk metode selain kartu: "`200` ... `Success`. The transaction status is
  settlement or cancel.", "`201` ... `Pending`.", "`202` ... `Denied`.", dengan catatan "Cancel notification payload
  has status code 202 instead of 200." Sumber: https://docs.midtrans.com/reference/code-2xx.
  **[Contoh]** Contoh notifikasi `expire` dan `cancel` memuat `"status_code": "202"`
  (https://docs.midtrans.com/reference/expire-transaction, https://docs.midtrans.com/reference/cancel-transaction).
- **[Keputusan]** Kabar "lunas" yang `gross_amount`-nya bukan rupiah bulat diturunkan menjadi "menunggu" dengan
  `nilai: null`, supaya tidak ada tiket yang terbit tanpa nilai yang bisa dicocokkan dengan tagihan.

## 11. Arti status dan pemetaannya

Sumber: tabel berkolom "Fund Received" di https://docs.midtrans.com/docs/https-notification-webhooks; dua baris
chargeback dari https://docs.midtrans.com/reference/transaction-status (nilai itu juga tercantum di
https://docs.midtrans.com/docs/transaction-status-cycle).

| `transaction_status` | Kalimat dokumentasi | Dana diterima | Status kita |
| --- | --- | --- | --- |
| `settlement` | "The transaction is successfully settled. Funds have been credited to your account." | ya | `lunas`, bila `status_code` 200 dan `fraud_status` kosong atau `accept` |
| `capture` | "Transaction is successful and card balance is captured successfully. ... It is safe to assume a successful payment." | ya | sama dengan `settlement` |
| `pending` | "The transaction is created and is waiting to be paid by the customer at the payment providers like Bank Transfer, E-Wallet, and so on." | belum | `menunggu` |
| `authorize` | "Transaction is successful and card balance is reserved (authorized) successfully. ... Depending on your business use case, you may assume `authorize` status as a successful transaction." | belum | `menunggu` (dana baru ditahan) |
| `deny` | "The credentials used for payment are rejected by the payment provider or Midtrans Fraud Detection System (FDS)." | tidak | `gagal` |
| `failure` | "Unexpected error occurred during transaction processing." | tidak | `gagal` |
| `cancel` | "The transaction is canceled. It can be triggered by merchant." | tidak | `dibatalkan` |
| `expire` | "Transaction is not available for processing, because the payment was delayed." | tidak | `kedaluwarsa` |
| `refund` | "Transaction is marked to be refunded. Refund status can be triggered by merchant." | dikembalikan | `dikembalikan` |
| `partial_refund` | "Transaction is marked to be refunded partially (if you choose to refund in amount less than the paid amount)." | dikembalikan | `dikembalikan` |
| `chargeback` | "The transaction is marked to be charged back. **Note**: Applicable for payment card only." | tidak ada di tabel itu | `dikembalikan` |
| `partial_chargeback` | "The transaction is marked to be partially charged back." | tidak ada di tabel itu | `dikembalikan` |
| nilai lain | tidak dikenal | | `menunggu` (tidak pernah `lunas`) |

| `fraud_status` | Kalimat dokumentasi | Akibat pada `settlement` atau `capture` |
| --- | --- | --- |
| `accept` | "Transaction is safe to proceed. It is not considered as a fraud." | boleh `lunas` |
| `challenge` | "Questioned by FDS. **Note**: Approve transaction to accept it or transaction gets automatically canceled during settlement." (https://docs.midtrans.com/reference/get-transaction-status) | `menunggu` |
| `deny` | "Transaction is considered as fraud. It is rejected by Midtrans FDS." | `gagal` |
| tidak dikirim | "If not exists then you can ignore it." | boleh `lunas` |
| nilai lain | tidak dikenal | `menunggu` |

- **[Contoh]** Sebuah contoh jawaban Get Status memuat `"transaction_status": "PENDING"`, dan dokumentasi menulis
  "the value should be ACCEPT". Adapter membandingkan tanpa membedakan huruf besar dan kecil.

## 12. Saran Midtrans untuk penangan notifikasi

Sumber: https://docs.midtrans.com/docs/https-notification-webhooks (bagian "Responding HTTP Notification from
Midtrans" dan "Best Practice to Handle Notification")

- **[Tertulis]** Idempoten: "**Implement notification handling in an idempotent way.** In extremely rare cases, we may
  send multiple notifications for the same transaction event. ... one way of achieving this is to use *order\_id* as
  the key to track the entries."
- **[Tertulis]** Jawaban: "your notification URL or backend must respond to the HTTP notification with HTTP
  `status code: 200`."
- **[Tertulis]** Kirim ulang menurut kode jawaban kita:

  | Jawaban kita | Yang dilakukan Midtrans |
  | --- | --- |
  | 2XX | "No retries, it is considered successful." |
  | 500 | "Retry only *once*." |
  | 503 | "Retry *four* times." |
  | 400/404 | "Retry *two* times." |
  | 301/302/303 | "No retries." |
  | 307/308 | "Follow the new URL with POST method and the same notification body." |
  | Other | "Retry five times." |

  Jeda: "First time - 2 minutes", "Second time - 10 minutes", "Third time - 30 minutes", "Fourth time - 90 minutes",
  "Fifth time - 210 minutes", dengan pergeseran acak ("Midtrans put a random time shift for each attempt").
- **[Tertulis]** Batas waktu: "Midtrans will wait for up-to **15 seconds** when sending notification ... Your endpoint
  should **respond as soon as possible, ideally within 5 seconds**". Halaman referensi Snap menulis 30 detik:
  "We set the HTTP timeout to 30 seconds." (https://docs.midtrans.com/reference/handle-notifications).
- **[Tertulis]** Urutan bisa tertukar: "`settlement` status comes before `pending` status. You should call GET Status
  API to get the latest/actual status of the transaction." Waktu sampai: "Settlement notification : up to 20s",
  "Expiry notification : up to 90s".
- **[Tertulis]** "**Use HTTPS endpoint**" dan "**Use standard port (80/443)** for notification URL."
- **[Tertulis]** Memeriksa lewat API status juga cara resmi: "You can verify authenticity using the GET status API
  Request. This means the request is directly responded by Midtrans. The JSON response will be the same as the
  notification status." Pustaka resmi Midtrans memakai cara itu dan tidak memeriksa `signature_key`
  (https://docs.midtrans.com/docs/access-keys). Jawaban API dari server ke server "should already be trustworthy".

## 13. API status

Sumber: https://docs.midtrans.com/reference/get-transaction-status dan https://docs.midtrans.com/docs/get-status-api-requests

- **[Tertulis]** "GET | BASE\_URL/v2/`{order_id OR transaction_id}`/status | Get the status of transaction." Isinya
  memakai nama field yang sama dengan notifikasi (kalimat "The JSON response will be the same as the notification
  status" di bagian 12).
- **[Contoh]** Order tak dikenal: `{"status_code": "404", "status_message": "Transaction doesn't exist.", "id": "..."}`
  (contoh OpenAPI di halaman referensi, dicantumkan di bawah jawaban "200") dan
  `{"status_code": "404", "status_message": "The requested resource is not found", "id": "..."}` (halaman panduan).
  **[Tertulis]** Tabel kodenya: "404 | The requested resource is not found."
- **[Tertulis]** Transaksi Snap yang belum dipilih metodenya juga dijawab 404: "When a transaction is created on Snap
  API, it does not immediately assign any payment status on *Core API GET Status* response. Even if the payment page
  is activated on Snap API, you might encounter `404` or *Payment not found* response while calling *Core API GET
  Status*." dan "This is because the customer is yet to choose any payment method within the Snap payment page."
  Sumber: https://docs.midtrans.com/docs/https-notification-webhooks ("Notes When Using Snap API"), juga
  https://docs.midtrans.com/docs/transaction-status-cycle
- **[Tertulis]** `status_code` bukan status pembayaran: "`status_code` only refers to the result of current API
  action." dan "it is recommended to check the `transaction_status` instead of `status_code`"
  (https://docs.midtrans.com/docs/technical-faq).
- **[Keputusan]** `cekStatus` lebih dulu melempar `GalatGateway(..., true)` untuk HTTP 5xx dan 429 tanpa
  mempercayai badannya. Sesudah itu: jawaban yang memuat `transaction_status` dipetakan seperti notifikasi, asalkan
  `order_id`-nya sama dengan yang ditanyakan; badan JSON dengan `status_code` 404 menjadi `null`, apa pun kode
  HTTP-nya; HTTP 404 tanpa badan seperti itu (misalnya dari proxy) menjadi `GalatGateway(..., false)`.
  `null` BUKAN berarti transaksi tidak bisa dibayar lagi.

## 14. Menutup transaksi: cancel atau expire

Sumber: https://docs.midtrans.com/reference/expire-transaction, https://docs.midtrans.com/reference/cancel-transaction,
https://docs.midtrans.com/docs/transaction-status-cycle, https://docs.midtrans.com/reference/code-4xx

- **[Tertulis]** Expire: "POST | BASE\_URL/v2/\{order\_id **OR** transaction\_id}/expire | Expire the transaction.";
  "Expire transaction is triggered to update the `transaction_status` to `expire`, when the customer fails to
  complete the payment. The expired `order_id` can be reused for the same or different payment methods."; "Expire API
  can be used in both Core API and Snap integrations."; "Update `order_id` with pending status to be marked as
  `expired`."
- **[Contoh]** Jawaban berhasil: `{"status_code": "407", "status_message": "Success, transaction has expired", ...,
  "transaction_status": "expire"}`. Jawaban galat: `{"status_code": "412", "status_message": "Merchant cannot modify
  the status of the transaction"}`.
- **[Tertulis]** Arti kode: "`404` | The requested resource/transaction is not found.", "`407` | Expired
  transaction.", "`412` | Transaction status cannot be updated."
- **[Tertulis]** Cancel: "Cancel transaction is triggered to void the transaction. If transaction is already settled
  (status : `settlement`) you should perform `refund` instead"; "Card payment can be voided with Cancel method if the
  transaction has not been settled."; "Payment with `transaction_status:pending` can be voided with cancel method if
  the transaction has not expired or has not been completed."; "Cancelation can only be done before `settlement`."
- **[Keputusan]** `tutup` memakai **expire**: ia khusus untuk transaksi yang belum dibayar, sedangkan cancel adalah
  void yang juga bisa membatalkan pembayaran kartu yang sudah `capture`. Badan 407 (atau `transaction_status`
  `expire`) berarti berhasil; 412 dan 404 tidak melempar; 401, 403, dan jawaban tak dikenal menjadi
  `GalatGateway(..., false)`; 5xx, 429, dan galat jaringan menjadi `GalatGateway(..., true)`.
- **[Contoh]** Sesi Snap punya API sendiri: `POST https://app.midtrans.com/snap/v1/transactions/{token}/cancel`
  (https://docs.midtrans.com/reference/cancel-a-snap-session; contohnya hanya memakai alamat produksi). Ia butuh token
  Snap, yang tidak diterima `tutup(referensi)`. Akibatnya sesi Snap yang penumpangnya belum memilih metode tidak bisa
  ditutup adapter; halaman itu tetap bisa dibayar sampai `expiry`-nya habis. Cara lain menurut dokumentasi: "Do
  another `createTransaction()` with **same order ID** to obtain another token. This will revoke the old token and
  only the latest token is activated." (https://docs.midtrans.com/docs/technical-faq). Belum dipakai adapter.

## 15. Perilaku Snap yang perlu diketahui lapisan layanan

- **Satu order bisa dicoba berkali-kali.** **[Tertulis]** "**1 Snap order-id is allowed to be retried multiple
  times** by the customer as long as it is not yet finally paid or expired." dan "You should implement your
  backend/system **to allow early failed payment attempts & eventually accept notification of payment success**."
  Jadi kabar `gagal` (dari `deny`) bisa disusul kabar `lunas` untuk referensi yang sama.
  Sumber: https://docs.midtrans.com/docs/snap-advanced-feature
- **Pembalikan.** `settlement` bisa berubah menjadi `deny` pada Permata, Mandiri Bill, dan Indomaret (bagian 5).
  Metode itu tidak diaktifkan adapter.
- **Status di notifikasi tidak ditandatangani** (bagian 10). Adapter menutup celah yang bisa ditutupnya dengan
  mensyaratkan `status_code` 200 untuk `lunas`. Untuk kepastian penuh, layanan bisa memanggil `cekStatus` sebelum
  menerbitkan tiket; itu cara yang juga disebut dokumentasi (bagian 12).
- **Sebelum metode dipilih, Core API belum mengenal transaksinya** (bagian 13), dan halaman Snap yang habis masa
  berlakunya tidak mengirim notifikasi (bagian 6). Batas waktu pesanan tetap harus dijaga aplikasi sendiri.
- **Jawaban kita ke notifikasi menentukan kirim ulang** (bagian 12): jawaban 500 hanya diulang sekali, 503 empat
  kali, 400/404 dua kali, kode lain lima kali.
- **Batas nominal per metode** (dalam rupiah). **[Tertulis]** QRIS 1 sampai 10.000.000; GoPay dan ShopeePay sampai
  20.000.000 ("verified user") atau 2.000.000 ("non verified user"); OVO sampai 99.999.999; BCA VA paling sedikit
  10.000; BSI paling sedikit 1.000; Seabank 10.000 sampai 100.000.000; CIMB sampai 250.000.000. Sumber:
  https://docs.midtrans.com/docs/is-there-a-minimum-and-maximum-transaction-value-that-i-can-charge-with-midtrans.
  Adapter tidak memeriksa batas ini.
- **Alamat sumber notifikasi sandbox.** **[Tertulis]** "**Sandbox Environment:** **103.58.103.177**". Sumber:
  https://docs.midtrans.com/docs/why-did-i-not-receive-any-http-notification-from-midtrans-system

## 16. Yang belum terverifikasi atau hanya dari contoh

| No | Butir | Keadaan | Yang dilakukan adapter |
| --- | --- | --- | --- |
| 1 | Awalan `SB-Mid-server-` untuk semua server key sandbox; format kunci setelah 28 Oktober 2026 | hanya dari contoh | menolak kunci tanpa awalan itu |
| 2 | Kode HTTP sebenarnya untuk jawaban berbadan `status_code` 404, 407, 412 | contoh OpenAPI menaruhnya di bawah "200" | membaca `status_code` di badan, apa pun kode HTTP-nya |
| 3 | Bentuk jawaban Get Status untuk transaksi yang sudah `expire`, `deny`, atau `cancel` | tidak dicontohkan | memetakan `transaction_status`, tidak bergantung pada `status_code` |
| 4 | Percobaan mana yang dikembalikan Get Status bila satu `order_id` Snap punya beberapa percobaan | tidak dinyatakan | memakai jawaban apa adanya |
| 5 | Masa berlaku paling singkat: 20 detik atau 5 menit | dua halaman berbeda | paling singkat 1 menit; selebihnya diserahkan ke validasi Midtrans |
| 6 | `start_time` yang sudah lewat beberapa detik | tidak dinyatakan | tetap mengirim `sekarang` |
| 7 | Apakah `expiry` berlaku juga pada metode berbatas sendiri (OVO 65 detik) | tidak dinyatakan | tidak ada penanganan khusus |
| 8 | Jawaban API bila nilai `enabled_payments` tidak aktif di akun | hanya tersirat ("subset") | tidak ada penanganan khusus |
| 9 | Apakah halaman Snap mati setelah transaksinya di-expire lewat Core API | tidak dinyatakan | tidak diandalkan |
| 10 | Jumlah alamat di header penimpa: 2 atau 3 | dua halaman berbeda | hanya satu alamat |
| 11 | Batas waktu jawaban notifikasi: 15 atau 30 detik | dua halaman berbeda | di luar adapter |
| 12 | `status_code` yang menyertai notifikasi `failure`, `refund`, dan `chargeback` | tidak dicontohkan | tidak dipakai untuk status selain `lunas` |
| 13 | Izin server key yang membuka `GET /v2/{order_id}/status` | tidak dinyatakan | galat 403 diteruskan sebagai `GalatGateway(..., false)` |
| 14 | Bentuk `redirect_url` (`/snap/v3/redirection/` atau `/snap/v2/vtweb/`) | dua contoh berbeda | hanya mensyaratkan https |
| 15 | Alamat sandbox dan bentuk header Authorization untuk API pembatalan sesi Snap | contoh hanya alamat produksi | API itu tidak dipakai |
| 16 | Perilaku simulator sandbox | halamannya tidak dibaca | tidak ada |

## 17. Halaman yang dibaca

Semua di bawah `https://docs.midtrans.com`. "Sebagian" berarti hanya bagian yang relevan yang dibaca.

- Indeks: `/llms.txt`
- Snap: `/reference/snap-api-overview`, `/reference/getting-started-with-snap`, `/reference/on-board-with-snap`,
  `/reference/backend-integration`, `/reference/request-body-json-parameter`, `/reference/json-objects`,
  `/reference/sample-response`, `/reference/status-code-2xx`, `/reference/status-code-3xx`,
  `/reference/status-code-4xx`, `/reference/status-code-5xx`, `/reference/window-redirection`,
  `/reference/expire-a-snap-session`, `/reference/cancel-a-snap-session`, `/reference/handle-notifications`,
  `/reference/gopay` (sebagian), `/reference/other-qris`, `/reference/dana`, `/reference/ovo`,
  `/reference/bca-virtual-account`, `/reference/other-banks`
- Core API: `/reference/core-api-overview`, `/reference/authorization`, `/reference/api-headers`,
  `/reference/get-transaction-status`, `/reference/cancel-transaction`, `/reference/expire-transaction`,
  `/reference/transaction-status`, `/reference/fraud-status`, `/reference/code-2xx`, `/reference/code-3xx`,
  `/reference/code-4xx`, `/reference/code-5xx`, `/reference/notifications-handling`,
  `/reference/best-practices-to-handle-notification`, `/reference/override-notification-url`,
  `/reference/shopeepay-1` (sebagian)
- Panduan: `/docs/access-keys`, `/docs/whats-the-difference-between-server-key-and-client-key-how-do-i-access-them`,
  `/docs/api-authorization-headers`, `/docs/midtrans-account`, `/docs/switching-to-production-mode`,
  `/docs/ip-address`, `/docs/snap-snap-integration-guide`, `/docs/snap-advanced-feature` (sebagian),
  `/docs/https-notification-webhooks`, `/docs/get-status-api-requests`, `/docs/transaction-status-cycle`,
  `/docs/error-code-and-response-code`, `/docs/how-can-i-cancel-a-transaction`,
  `/docs/can-i-cancel-a-transaction-that-has-been-settled`,
  `/docs/can-midtrans-process-transaction-amount-with-decimals`, `/docs/technical-faq` (sebagian),
  `/docs/is-there-a-minimum-and-maximum-transaction-value-that-i-can-charge-with-midtrans`,
  `/docs/is-there-any-restriction-format-for-email-parameter-that-being-sent-to-midtrans`,
  `/docs/what-is-the-difference-between-payment-notification-url-finish-redirect-url-unfinish-redirect-url-and-error-url`,
  `/docs/why-did-i-not-receive-any-http-notification-from-midtrans-system`,
  `/docs/snap-preference-snap-checkout-settings` (satu kalimat)
- Hampir kosong atau hanya gambar: `/reference/payment-channels`, `/reference/status-code`,
  `/docs/default-expiry-time-for-each-payment-method`

Terunduh tetapi tidak dibaca, jadi tidak dipakai sebagai sumber: `/docs/testing-payment-on-sandbox`,
`/docs/payment-settings`, `/docs/snap`, `/docs/snap-preparation`, `/docs/coreapi-advanced-features`,
`/docs/handle-after-payment`, `/docs/midtrans-notification-features`,
`/docs/why-transaction-status-is-pendingfailure-while-the-fund-has-been-deducted`, `/reference/qris`,
`/reference/charge-transactions-1`, `/reference/refund-transaction`, `/reference/item-details-object`,
`/reference/customer-details-object`, dan lima halaman resep (`/recipes/...`).
