/**
 * Aturan layanan (PRD "Aturan bisnis" dan "Panel admin").
 * Tidak bisa ditambah atau dihapus; hanya nilainya yang diubah, tanpa rilis kode.
 */
import { asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, type DbAtauTx } from "@/db/klien";
import { aturanLayanan, kota, masaJualKhusus, type AturanLayanan } from "@/db/skema";
import { GalatValidasi, type GalatKolom } from "@/lib/galat";
import { catatAudit } from "../audit";
import { wajibIzin } from "../izin";
import { bilangan, idPilihan, urai, z } from "../validasi";
import type { AktorMungkin } from "./bersama";

const persen = (label: string) => bilangan(label, 0, 100);

const skemaAturan = z
  .object({
    menitKunciKursi: bilangan("Kunci kursi", 1, 120),
    maksPesananBelumBayar: bilangan("Batas pesanan belum dibayar", 1, 20),
    hariMasaJual: bilangan("Masa jual", 1, 365),
    menitTutupPenjualanWeb: bilangan("Batas penjualan web", 0, 1440),
    jamRefundAtas: bilangan("Batas jam atas", 1, 720),
    jamRefundBawah: bilangan("Batas jam bawah", 0, 719),
    persenRefundAtas: persen("Refund"),
    persenRefundTengah: persen("Refund"),
    persenRefundBawah: persen("Refund"),
    persenRefundDibatalkanPo: persen("Refund"),
    masaJualKhusus: z
      .array(z.object({ kotaAsalId: idPilihan("kota asal"), kotaTujuanId: idPilihan("kota tujuan"), hari: bilangan("Masa jual", 1, 365) }))
      .max(100, "Pengecualian terlalu banyak.")
      .default([]),
  })
  .superRefine((v, ctx) => {
    if (v.jamRefundAtas <= v.jamRefundBawah) {
      ctx.addIssue({ code: "custom", path: ["jamRefundAtas"], message: "Batas atas harus lebih besar dari batas bawah." });
    }
    // Membatalkan lebih awal tidak boleh dirugikan dibanding membatalkan mepet.
    if (v.persenRefundAtas < v.persenRefundTengah) {
      ctx.addIssue({ code: "custom", path: ["persenRefundTengah"], message: "Tidak boleh lebih besar dari refund untuk pembatalan yang lebih awal." });
    }
    if (v.persenRefundTengah < v.persenRefundBawah) {
      ctx.addIssue({ code: "custom", path: ["persenRefundBawah"], message: "Tidak boleh lebih besar dari refund untuk pembatalan yang lebih awal." });
    }
    const terlihat = new Set<string>();
    v.masaJualKhusus.forEach((m, i) => {
      if (m.kotaAsalId === m.kotaTujuanId) ctx.addIssue({ code: "custom", path: ["masaJualKhusus", i, "kotaTujuanId"], message: "Kota tujuan harus berbeda dari kota asal." });
      const kunci = `${m.kotaAsalId}:${m.kotaTujuanId}`;
      if (terlihat.has(kunci)) ctx.addIssue({ code: "custom", path: ["masaJualKhusus", i, "kotaTujuanId"], message: "Pasangan kota ini sudah ada di daftar." });
      terlihat.add(kunci);
    });
  });

export type MasaJualKhusus = { kotaAsalId: number; kotaTujuanId: number; hari: number; namaAsal: string; namaTujuan: string };
export type RincianAturan = { aturan: AturanLayanan; masaJualKhusus: MasaJualKhusus[] };

const asal = alias(kota, "asal");
const tujuan = alias(kota, "tujuan");

async function muat(dbx: DbAtauTx): Promise<RincianAturan> {
  const [[aturan], khusus] = await Promise.all([
    dbx.select().from(aturanLayanan).where(eq(aturanLayanan.id, 1)),
    dbx
      .select({ kotaAsalId: masaJualKhusus.kotaAsalId, kotaTujuanId: masaJualKhusus.kotaTujuanId, hari: masaJualKhusus.hari, namaAsal: asal.nama, namaTujuan: tujuan.nama })
      .from(masaJualKhusus)
      .innerJoin(asal, eq(asal.id, masaJualKhusus.kotaAsalId))
      .innerJoin(tujuan, eq(tujuan.id, masaJualKhusus.kotaTujuanId))
      .orderBy(asc(asal.nama), asc(tujuan.nama)),
  ]);
  if (!aturan) throw new Error("Baris aturan_layanan tidak ada. Jalankan migrasi.");
  return { aturan, masaJualKhusus: khusus };
}

export async function ambilAturan(aktor: AktorMungkin): Promise<RincianAturan> {
  wajibIzin(aktor, "master:lihat");
  return muat(db);
}

/** Dipakai kode aplikasi (tahap berikutnya) untuk membaca aturan yang berlaku. */
export function aturanBerlaku(dbx: DbAtauTx = db): Promise<RincianAturan> {
  return muat(dbx);
}

function ringkas(r: RincianAturan) {
  const a = r.aturan;
  return {
    menitKunciKursi: a.menitKunciKursi,
    maksPesananBelumBayar: a.maksPesananBelumBayar,
    hariMasaJual: a.hariMasaJual,
    menitTutupPenjualanWeb: a.menitTutupPenjualanWeb,
    jamRefundAtas: a.jamRefundAtas,
    jamRefundBawah: a.jamRefundBawah,
    persenRefundAtas: a.persenRefundAtas,
    persenRefundTengah: a.persenRefundTengah,
    persenRefundBawah: a.persenRefundBawah,
    persenRefundDibatalkanPo: a.persenRefundDibatalkanPo,
    masaJualKhusus: r.masaJualKhusus.map((m) => `${m.namaAsal} ke ${m.namaTujuan}: ${m.hari} hari`),
  };
}

export async function ubahAturan(aktor: AktorMungkin, masukan: unknown): Promise<{ pesan: string }> {
  wajibIzin(aktor, "aturan:ubah");
  const { masaJualKhusus: khusus, ...nilai } = urai(skemaAturan, masukan);
  return db.transaction(async (tx) => {
    await tx.select().from(aturanLayanan).where(eq(aturanLayanan.id, 1)).for("update");
    const sebelum = await muat(tx);

    const idKota = [...new Set(khusus.flatMap((m) => [m.kotaAsalId, m.kotaTujuanId]))];
    const adaKota = new Set((await tx.select({ id: kota.id }).from(kota)).map((k) => k.id));
    const galat: GalatKolom = {};
    khusus.forEach((m, i) => {
      if (!adaKota.has(m.kotaAsalId)) galat[`masaJualKhusus.${i}.kotaAsalId`] = ["Kota tidak ditemukan."];
      if (!adaKota.has(m.kotaTujuanId)) galat[`masaJualKhusus.${i}.kotaTujuanId`] = ["Kota tidak ditemukan."];
    });
    if (idKota.length > 0 && Object.keys(galat).length > 0) throw new GalatValidasi(galat);

    await tx.update(aturanLayanan).set({ ...nilai, diubahPada: new Date(), diubahOleh: aktor.id }).where(eq(aturanLayanan.id, 1));
    await tx.delete(masaJualKhusus);
    if (khusus.length > 0) await tx.insert(masaJualKhusus).values(khusus);

    const sesudah = await muat(tx);
    const a = ringkas(sebelum);
    const b = ringkas(sesudah);
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      await catatAudit(tx, aktor, {
        aksi: "ubah",
        entitas: "aturan_layanan",
        entitasId: 1,
        ringkasan: "Mengubah aturan layanan.",
        sebelum: a,
        sesudah: b,
      });
    }
    return { pesan: "Aturan layanan disimpan. Berlaku untuk pesanan baru" };
  });
}
