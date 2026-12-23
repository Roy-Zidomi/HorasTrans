import { ChevronRight, ScrollText, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BilahFilter, KerangkaFilter, type Saringan } from "@/komponen/ui/bilah-filter";
import { Penomoran } from "@/komponen/ui/penomoran";
import { Tabel, Td, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { nomorHalaman, satu } from "@/lib/daftar";
import { formatTanggalJam } from "@/lib/waktu";
import { AKSI_AUDIT, ENTITAS_AUDIT, LABEL_AKSI, LABEL_ENTITAS } from "@/server/audit";
import { daftarAudit } from "@/server/layanan/audit";
import { wajibHalaman } from "@/server/sesi";
import { labelAksi, labelEntitas, labelPeranPelaku } from "./label";

export const metadata: Metadata = { title: "Log audit" };

const SARINGAN: Saringan[] = [
  { jenis: "pilihan", nama: "entitas", label: "Data", opsi: [{ nilai: "", label: "Semua data" }, ...ENTITAS_AUDIT.map((e) => ({ nilai: e, label: LABEL_ENTITAS[e] }))] },
  { jenis: "pilihan", nama: "aksi", label: "Aksi", opsi: [{ nilai: "", label: "Semua aksi" }, ...AKSI_AUDIT.map((a) => ({ nilai: a, label: LABEL_AKSI[a] }))] },
  { jenis: "tanggal", nama: "dari", label: "Dari tanggal" },
  { jenis: "tanggal", nama: "sampai", label: "Sampai tanggal" },
];

const KELAS_TAUTAN = "text-tinta underline-offset-4 hover:underline";

async function Daftar({ searchParams }: Pick<PageProps<"/admin/audit">, "searchParams">) {
  const aktor = await wajibHalaman("audit:lihat", "/admin/audit");
  const sp = await searchParams;
  const saring = { q: satu(sp.q), entitas: satu(sp.entitas), aksi: satu(sp.aksi), dari: satu(sp.dari), sampai: satu(sp.sampai) };
  const hasil = await daftarAudit(aktor, { ...saring, halaman: nomorHalaman(sp.hal) });

  if (hasil.total === 0) {
    return Object.values(saring).some(Boolean) ? (
      <Kosong ikon={SearchX} judul="Tidak ada catatan yang cocok" keterangan="Ubah kata pencarian, saringan, atau rentang tanggal." />
    ) : (
      <Kosong ikon={ScrollText} judul="Belum ada catatan" keterangan="Setiap tambah, ubah, dan hapus oleh staf akan tercatat di sini." />
    );
  }

  return (
    <>
      <Tabel keterangan="Log audit">
        <Thead>
          <tr>
            <Th>
              <span className="md:hidden">Catatan</span>
              <span className="max-md:hidden">Waktu</span>
            </Th>
            <Th className="hidden md:table-cell">Pelaku</Th>
            <Th className="hidden 2xl:table-cell">Aksi</Th>
            <Th className="hidden 2xl:table-cell">Data</Th>
            <Th className="hidden md:table-cell">Ringkasan</Th>
          </tr>
        </Thead>
        <tbody>
          {hasil.baris.map((c) => {
            const rincian = `/admin/audit/${c.id}`;
            const peran = labelPeranPelaku(c.pelakuPeran);
            return (
              <Tr key={c.id}>
                {/* Ponsel: seluruh catatan ada di sel ini, dan seluruh selnya bisa diketuk untuk membuka rincian. */}
                <Td className="max-md:relative md:align-top md:whitespace-nowrap">
                  <span className="flex items-center gap-3 md:block">
                    <span className="flex min-w-0 flex-1 flex-col gap-1 md:block">
                      <span className="font-mono text-xs text-tinta-kedua md:text-sm md:text-tinta">{formatTanggalJam(c.waktu)}</span>
                      <Link href={rincian} className={`${KELAS_TAUTAN} after:absolute after:inset-0 md:hidden`}>
                        {c.ringkasan}
                      </Link>
                      <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-tinta-kedua md:hidden">
                        <span>{c.pelakuNama}</span>
                        <span>{labelAksi(c.aksi)}</span>
                        <span>{labelEntitas(c.entitas)}</span>
                      </span>
                    </span>
                    <ChevronRight size={16} strokeWidth={1.5} className="shrink-0 text-tinta-redup md:hidden" aria-hidden />
                  </span>
                </Td>
                <Td className="hidden md:table-cell md:align-top">
                  <span className="block whitespace-nowrap">{c.pelakuNama}</span>
                  {/* Aksi sistem bernama "Sistem" dan berperan "Sistem": cukup ditulis sekali. */}
                  {peran !== c.pelakuNama && <span className="block text-xs text-tinta-kedua">{peran}</span>}
                </Td>
                <Td className="hidden whitespace-nowrap 2xl:table-cell 2xl:align-top">{labelAksi(c.aksi)}</Td>
                <Td className="hidden whitespace-nowrap 2xl:table-cell 2xl:align-top">{labelEntitas(c.entitas)}</Td>
                <Td className="hidden md:table-cell md:align-top">
                  <Link href={rincian} className={KELAS_TAUTAN}>
                    {c.ringkasan}
                  </Link>
                  {/* Sebelum kolom Aksi dan Data muat, keduanya ditulis kecil di bawah ringkasan. */}
                  <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-tinta-kedua 2xl:hidden">
                    <span>{labelAksi(c.aksi)}</span>
                    <span>{labelEntitas(c.entitas)}</span>
                  </span>
                </Td>
              </Tr>
            );
          })}
        </tbody>
      </Tabel>
      <Penomoran hasil={hasil} dasar="/admin/audit" kueri={saring} satuan="catatan" />
    </>
  );
}

export default function HalamanAudit({ searchParams }: PageProps<"/admin/audit">) {
  return (
    <>
      <KepalaHalaman
        judul="Log audit"
        keterangan="Catatan setiap tambah, ubah, dan hapus oleh staf, juga setiap masuk ke area staf. Catatan tidak bisa diubah atau dihapus."
      />
      <Suspense fallback={<KerangkaFilter />}>
        <BilahFilter labelCari="Cari ringkasan atau pelaku" saringan={SARINGAN} />
      </Suspense>
      <Suspense fallback={<KerangkaDaftar baris={8} />}>
        <Daftar searchParams={searchParams} />
      </Suspense>
    </>
  );
}
