import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { peranPengguna, type Peran } from "@/db/skema";
import { tukarTantangan } from "@/server/auth/masuk";

/** Sesi staf berumur satu giliran kerja. */
const JAM_SESI = 12;

function sebagaiPeran(nilai: unknown): Peran | undefined {
  return peranPengguna.enumValues.find((p) => p === nilai);
}

function ipDari(permintaan: Request): string | null {
  const terusan = permintaan.headers.get("x-forwarded-for");
  return terusan?.split(",")[0]?.trim() || permintaan.headers.get("x-real-ip");
}

/**
 * Auth.js dengan sesi JWT. Satu-satunya cara membuat sesi adalah menukar
 * tantangan login yang sudah lulus verifikasi dua langkah
 * (lihat src/server/auth/masuk.ts). Login Google untuk penumpang ditambahkan di Tahap 2.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: JAM_SESI * 60 * 60 },
  pages: { signIn: "/staf/masuk" },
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
  ],
  callbacks: {
    jwt({ token, user }) {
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
