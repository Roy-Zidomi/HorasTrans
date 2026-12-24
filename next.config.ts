import type { NextConfig } from "next";

const pengembangan = process.env.NODE_ENV === "development";

/**
 * Content-Security-Policy tanpa nonce. Nonce mengharuskan semua halaman dirender dinamis dan tidak
 * bisa dipakai bersama Cache Components (node_modules/next/dist/docs/app/guides/content-security-policy.md),
 * jadi skrip sebaris tetap diizinkan. Yang ditutup: skrip, gaya, huruf, bingkai, dan sambungan
 * ke asal lain; halaman ini dibingkai situs lain; `<base>` yang diganti; dan formulir yang dikirim
 * ke luar. Formulir hanya boleh berakhir di halaman bayar Midtrans atau halaman masuk Google,
 * dua tempat yang memang dituju pengalihan setelah formulir dikirim tanpa JavaScript.
 */
const kebijakanIsi = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${pengembangan ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${pengembangan ? " ws:" : ""}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com https://app.sandbox.midtrans.com https://app.midtrans.com",
].join("; ");

const headerKeamanan = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(), microphone=()" },
  { key: "Content-Security-Policy", value: kebijakanIsi },
  // Peramban mengabaikan kepala ini lewat http biasa, jadi aman dikirim juga saat dicoba di mesin sendiri.
  // Caddy mengirim nilai yang sama; di sini supaya tetap ada bila aplikasi kelak ditaruh di belakang proxy lain.
  ...(pengembangan ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Saat pengembangan Next.js mencetak argumen setiap server action ke terminal.
  // Argumen itu memuat kata sandi dan kode verifikasi, jadi pencatatannya dimatikan.
  logging: { serverFunctions: false },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: headerKeamanan },
      {
        // Service worker pindai tanpa sinyal (O-06): selalu diperiksa ulang, dan hanya boleh memuat dari asal sendiri.
        source: "/sw-luring.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
