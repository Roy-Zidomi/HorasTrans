import { Diff } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Tabel, Td, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { Bagian, KepalaHalaman, KerangkaDaftar } from "@/komponen/ui/tata";
import { idDari } from "@/lib/daftar";
import { GalatTidakDitemukan } from "@/lib/galat";
import { gabung } from "@/lib/kelas";
import { formatTanggalJam } from "@/lib/waktu";
import { ambilAudit } from "@/server/layanan/audit";
import { wajibHalaman } from "@/server/sesi";
import { labelAksi, labelEntitas, labelPeranPelaku } from "../label";

export const metadata: Metadata = { title: "Rincian catatan" };

const KEMBALI = { href: "/admin/audit", label: "Log audit" };

type IsiData = Record<string, unknown> | null;
type BarisBanding = { kunci: string; label: string; sebelum: unknown; sesudah: unknown; berubah: boolean };

const SINGKATAN: Record<string, string> = { id: "ID", ip: "IP", po: "PO", qr: "QR" };

/** Nama kunci di log menjadi label yang terbaca admin: "persenRefundDibatalkanPo" menjadi "Persen refund dibatalkan PO". */
function labelKunci(kunci: string): string {
  const teks = kunci
    .replace(/_/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((kata) => SINGKATAN[kata] ?? kata)
    .join(" ");
  return teks ? teks.charAt(0).toUpperCase() + teks.slice(1) : kunci;
}

/**
 * Menggabungkan kunci `sebelum` dan `sesudah` menjadi baris perbandingan.
 * "Berubah" hanya bermakna bila kedua sisi ada: pada tambah dan hapus, semua isian memang hanya ada di satu sisi.
 * Isian yang berubah ditaruh di atas supaya langsung terlihat.
 */
function susunBanding(sebelum: IsiData, sesudah: IsiData): BarisBanding[] {
  const duaSisi = sebelum !== null && sesudah !== null;
  const kunci = [...new Set([...Object.keys(sebelum ?? {}), ...Object.keys(sesudah ?? {})])];
  return kunci
    .map((k) => ({
      kunci: k,
      label: labelKunci(k),
      sebelum: nilaiTampil(k, sebelum?.[k]),
      sesudah: nilaiTampil(k, sesudah?.[k]),
      berubah: duaSisi && JSON.stringify(sebelum?.[k]) !== JSON.stringify(sesudah?.[k]),
    }))
    .sort((a, b) => Number(b.berubah) - Number(a.berubah) || a.label.localeCompare(b.label, "id"));
}

/** Peran tersimpan sebagai kata kunci ("loket"); di sini ditulis dengan labelnya. Nilai lain apa adanya. */
function nilaiTampil(kunci: string, nilai: unknown): unknown {
  return kunci === "peran" && typeof nilai === "string" ? labelPeranPelaku(nilai) : nilai;
}

function TanpaIsi() {
  return (
    <>
      <span aria-hidden className="text-tinta-redup">
        –
      </span>
      <span className="sr-only">Kosong</span>
    </>
  );
}

/** Satu nilai dari log. Objek dan larik ditulis ringkas apa adanya; yang tidak berisi ditulis sebagai kosong. */
function Nilai({ nilai }: { nilai: unknown }) {
  if (nilai === undefined || nilai === null || nilai === "") return <TanpaIsi />;
  if (typeof nilai === "boolean") return nilai ? "Ya" : "Tidak";
  if (typeof nilai === "number") return <span className="font-mono">{nilai}</span>;
  if (typeof nilai === "string") return nilai;
  if (typeof nilai === "object" && Object.keys(nilai).length === 0) return <TanpaIsi />;
  return <span className="font-mono text-xs">{JSON.stringify(nilai)}</span>;
}

/** Satu pasang label dan nilai untuk tampilan ponsel, tempat kolom Sebelum dan Sesudah ditumpuk. */
function Pasang({ label, nilai, nada }: { label: string; nilai: unknown; nada?: string }) {
  return (
    <>
      <dt className="text-tinta-kedua">{label}</dt>
      <dd className="wrap-anywhere">
        <span className={nada}>
          <Nilai nilai={nilai} />
        </span>
      </dd>
    </>
  );
}

function Butir({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={gabung("flex min-w-0 flex-col gap-1", className)}>
      <dt className="text-xs text-tinta-kedua">{label}</dt>
      <dd className="wrap-anywhere text-tinta">{children}</dd>
    </div>
  );
}

async function Isi({ params }: Pick<PageProps<"/admin/audit/[id]">, "params">) {
  const id = idDari((await params).id);
  const aktor = await wajibHalaman("audit:lihat", `/admin/audit/${id ?? ""}`);
  if (!id) notFound();
  const c = await ambilAudit(aktor, id).catch((e) => {
    if (e instanceof GalatTidakDitemukan) notFound();
    throw e;
  });

  const banding = susunBanding(c.sebelum, c.sesudah);
  const adaYangBerubah = banding.some((b) => b.berubah);
  // Sisi yang tidak tercatat (sebelum pada tambah, sesudah pada hapus) tidak ditampilkan sebagai kolom kosong.
  const adaSebelum = c.sebelum !== null;
  const adaSesudah = c.sesudah !== null;
  const duaSisi = adaSebelum && adaSesudah;
  // Halaman rincian lain bisa masih tersimpan tersembunyi di dokumen, jadi id judul dibuat khas per catatan.
  const idJudul = `judul-perubahan-${c.id}`;

  return (
    <>
      <KepalaHalaman judul="Rincian catatan" kembali={KEMBALI} keterangan={c.ringkasan} />
      <div className="flex max-w-4xl flex-col gap-6">
        <Bagian judul="Kejadian">
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            <Butir label="Waktu">
              <span className="font-mono text-sm">{formatTanggalJam(c.waktu)}</span>
            </Butir>
            <Butir label="Pelaku">{c.pelakuNama}</Butir>
            <Butir label="Peran">{labelPeranPelaku(c.pelakuPeran)}</Butir>
            <Butir label="Alamat IP">{c.alamatIp ? <span className="font-mono text-sm">{c.alamatIp}</span> : <TanpaIsi />}</Butir>
            <Butir label="Aksi">{labelAksi(c.aksi)}</Butir>
            <Butir label="Data">{labelEntitas(c.entitas)}</Butir>
            {/* Id akun adalah UUID yang panjang, jadi diberi dua kolom supaya tidak terpotong di tengah. */}
            {c.entitasId && (
              <Butir label="ID data" className="sm:col-span-2">
                <span className="font-mono text-sm">{c.entitasId}</span>
              </Butir>
            )}
          </dl>
        </Bagian>

        {banding.length === 0 ? (
          <Bagian judul="Perubahan">
            <p className="text-sm text-tinta-kedua">Tidak ada rincian perubahan</p>
          </Bagian>
        ) : (
          <section aria-labelledby={idJudul} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 id={idJudul} className="text-base font-medium text-tinta">
                Perubahan
              </h2>
              <p className="text-sm text-tinta-kedua">
                {!adaSebelum
                  ? "Hanya isi sesudah aksi yang tercatat"
                  : !adaSesudah
                    ? "Hanya isi sebelum aksi yang tercatat"
                    : "Isian yang nilainya berubah ditulis lebih dulu"}
              </p>
            </div>
            <Tabel keterangan="Isi data sebelum dan sesudah aksi" className="md:table-fixed">
              <Thead>
                <tr>
                  <Th className="md:w-64">Isian</Th>
                  {adaSebelum && <Th className="hidden md:table-cell">Sebelum</Th>}
                  {adaSesudah && <Th className="hidden md:table-cell">Sesudah</Th>}
                </tr>
              </Thead>
              <tbody>
                {banding.map((b) => {
                  // Bila ada isian yang berubah, isian yang tetap ditulis lebih redup. Penandanya tetap teks dan ikon, bukan warna saja.
                  const nada = adaYangBerubah && !b.berubah ? "text-tinta-kedua" : undefined;
                  return (
                    <Tr key={b.kunci}>
                      <Td className="md:align-top">
                        <span className="block wrap-anywhere font-medium">{b.label}</span>
                        {b.berubah && (
                          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-tinta-kedua">
                            <Diff size={16} strokeWidth={1.75} className="shrink-0" aria-hidden />
                            berubah
                          </span>
                        )}
                        {/* Ponsel: nilainya ditumpuk di bawah nama isian. Isian yang tidak berubah cukup ditulis sekali. */}
                        <dl className="mt-2 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 md:hidden">
                          {duaSisi && !b.berubah ? (
                            <Pasang label="Tetap" nilai={b.sesudah} nada={nada} />
                          ) : (
                            <>
                              {adaSebelum && <Pasang label="Sebelum" nilai={b.sebelum} nada={nada} />}
                              {adaSesudah && <Pasang label="Sesudah" nilai={b.sesudah} nada={nada} />}
                            </>
                          )}
                        </dl>
                      </Td>
                      {adaSebelum && (
                        <Td className="hidden wrap-anywhere md:table-cell md:align-top">
                          <span className={nada}>
                            <Nilai nilai={b.sebelum} />
                          </span>
                        </Td>
                      )}
                      {adaSesudah && (
                        <Td className="hidden wrap-anywhere md:table-cell md:align-top">
                          <span className={nada}>
                            <Nilai nilai={b.sesudah} />
                          </span>
                        </Td>
                      )}
                    </Tr>
                  );
                })}
              </tbody>
            </Tabel>
          </section>
        )}
      </div>
    </>
  );
}

export default function HalamanRincianAudit({ params }: PageProps<"/admin/audit/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <KepalaHalaman judul="Rincian catatan" kembali={KEMBALI} />
          <KerangkaDaftar baris={5} />
        </>
      }
    >
      <Isi params={params} />
    </Suspense>
  );
}
