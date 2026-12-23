import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/skema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://horastrans:horastrans_lokal@127.0.0.1:54329/horastrans",
  },
  strict: true,
  verbose: true,
});
