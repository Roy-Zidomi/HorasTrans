import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { peranPengguna, type Peran } from "@/db/skema";
import { ipDariTerusan } from "@/lib/ip";
import { tukarTantangan } from "@/server/auth/masuk";
import { akunDariGoogle, googleAktif, masukGoogle, tukarBuktiMasuk } from "@/server/auth/penumpang";
import { log } from "@/server/log";

/** Sesi berumur satu giliran kerja. Berlaku juga untuk penumpang. */
const JAM_SESI = 12;

function sebagaiPeran(nilai: unknown): Peran | undefined {
  return peranPengguna.enumValues.find((p) => p === nilai);
}

function ipDari(permintaan: Request): string | null {
  return ipDariTerusan(permintaan.headers.get("x-forwarded-for"));
}

/**
 * Auth.js dengan sesi JWT. Tiga jalan membuat sesi:
 * - `tantangan`: staf, setelah lulus verifikasi dua langkah (src/server/auth/masuk.ts);
 * - `penumpang`: penumpang, setelah kata sandinya diperiksa (src/server/auth/penumpang.ts);
 * - `google`: penumpang, hanya bila AUTH_GOOGLE_ID dan AUTH_GOOGLE_SECRET diisi.
 * Akun staf tidak pernah bisa masuk lewat dua jalan terakhir.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: JAM_SESI * 60 * 60 },
  pages: { signIn: "/masuk", error: "/masuk" },
  // Auth.js mencetak galatnya sendiri ke console, lengkap dengan `cause` dan `details`. Di sini
  // galat itu masuk log terstruktur yang menyaring data pribadi (src/server/log.ts).
  logger: {
    error(galat) {
      // Cookie sesi yang rusak atau kedaluwarsa dan login yang ditolak adalah ulah pengunjung, bukan gangguan server.
      const ulahPengunjung = ["JWTSessionError", "CredentialsSignin", "AccessDenied", "MissingCSRF", "InvalidCheck", "OAuthCallbackError"].includes(galat.name);
      log[ulahPengunjung ? "waspada" : "galat"]("auth.galat", "Auth.js menolak atau gagal memproses permintaan", { jenis: galat.name }, galat);
    },
    warn(kode) {
      log.waspada("auth.peringatan", `peringatan Auth.js: ${kode}`);
    },
    debug() {},
  },
  providers: [
    Credentials({
      id: "tantangan",
      name: "Tantangan login staf",
      credentials: { token: { type: "text" } },
      async authorize(kredensial, permintaan) {
        const token = typeof kredensial?.token === "string" ? kredensial.token : "";
        const akun = await tukarTantangan(token, { ip: ipDari(permintaan) });
        if (!akun) return null;
        return { id: akun.id, name: akun.nama, email: akun.email, peran: akun.peran, versiSesi: akun.versiSesi };
      },
    }),
    Credentials({
      id: "penumpang",
      name: "Bukti masuk penumpang",
      credentials: { bukti: { type: "text" } },
      async authorize(kredensial) {
        const akun = await tukarBuktiMasuk(typeof kredensial?.bukti === "string" ? kredensial.bukti : "");
        if (!akun) return null;
        return { id: akun.id, name: akun.nama, email: akun.email, peran: akun.peran, versiSesi: akun.versiSesi };
      },
    }),
    ...(googleAktif() ? [Google({ clientId: process.env.AUTH_GOOGLE_ID, clientSecret: process.env.AUTH_GOOGLE_SECRET })] : []),
  ],
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return true;
      const hasil = await masukGoogle({
        sub: account.providerAccountId,
        email: typeof profile?.email === "string" ? profile.email : "",
        emailTerverifikasi: profile?.email_verified === true,
        nama: typeof profile?.name === "string" ? profile.name : null,
      });
      // Ditolak: kembali ke halaman masuk dengan alasan yang bisa ditampilkan.
      return hasil.ok ? true : `/masuk?galat=${hasil.kode}`;
    },
    async jwt({ token, user, account }) {
      if (account?.provider === "google") {
        // Id dari Google bukan id akun kita; ambil akun penumpang yang tersambung.
        const akun = await akunDariGoogle(account.providerAccountId);
        if (!akun) return null;
        token.sub = akun.id;
        token.name = akun.nama;
        token.email = akun.email;
        token.picture = null;
        token.peran = akun.peran;
        token.versiSesi = akun.versiSesi;
        return token;
      }
      if (user) {
        token.sub = user.id;
        token.peran = user.peran;
        token.versiSesi = user.versiSesi;
      }
      return token;
    },
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      session.user.peran = sebagaiPeran(token.peran);
      session.versiSesi = typeof token.versiSesi === "number" ? token.versiSesi : undefined;
      return session;
    },
  },
});
