import type { DefaultSession } from "next-auth";
import type { Peran } from "@/db/skema";

declare module "next-auth" {
  interface User {
    peran?: Peran;
    versiSesi?: number;
  }
  interface Session {
    user: { id: string; peran?: Peran } & DefaultSession["user"];
    versiSesi?: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    peran?: Peran;
    versiSesi?: number;
  }
}
