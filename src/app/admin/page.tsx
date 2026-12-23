import { Bus, CircleCheck, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { Kartu, KepalaHalaman, Kosong, Memuat } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { gabung } from "@/lib/kelas";
import { formatHariTanggal, formatJam, formatTanggalJam, formatTanggalPanjang, hariIniWib, lewatHari, tanggalWib } from "@/lib/waktu";
import { LABEL_AKSI, type AksiAudit } from "@/server/audit";
import { ambilRingkasan } from "@/server/layanan/ringkasan";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Ringkasan" };

const ANGKA: { kunci: "kota" | "rute" | "jadwal" | "bus"; label: string; href: string }[] = [
  { kunci: "kota", label: "Kota aktif", href: "/admin/kota" },
  { kunci: "rute", label: "Rute aktif", href: "/admin/rute" },
  { kunci: "jadwal", label: "Jadwal aktif", href: "/admin/jadwal" },
  { kunci: "bus", label: "Bus aktif", href: "/admin/bus" },
];

async function Isi() {
  const aktor = await wajibHalaman("master:lihat", "/admin");
  const r = await ambilRingkasan(aktor);
  const hariIni = hariIniWib();

  return (
    <>
      <p className="-mt-4 text-tinta-kedua">{formatTanggalPanjang(hariIni)}</p>

      <ul aria-label="Data aktif" className="grid grid-cols-2 overflow-hidden rounded-kartu border border-garis bg-permukaan md:grid-cols-4">
        {ANGKA.map((a, i) => (
          <li key={a.kunci} className={gabung("border-garis", i % 2 === 1 && "border-l", i >= 2 && "border-t md:border-t-0", i === 2 && "md:border-l")}>
            <Link href={a.href} className="flex flex-col gap-1 px-5 py-4 transition-colors duration-150 ease-keluar hover:bg-timbul/60">
              <span className="text-sm text-tinta-kedua">{a.label}</span>
              <span className="font-mono text-angka font-medium text-tinta">{r.hitung[a.kunci]}</span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Papan keberangkatan: bagian yang paling sering dilihat */}
        <Kartu aria-labelledby="judul-berangkat" className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-garis px-5 py-4">
            <h2 id="judul-berangkat" className="text-base font-medium">
              Keberangkatan berikutnya
            </h2>
            <Link href="/admin/perjalanan" className="text-sm text-tinta-kedua underline underline-offset-4 hover:text-tinta">
              Semua perjalanan
            </Link>
          </div>
          {r.keberangkatan.length === 0 ? (
            <div className="p-5">
              <Kosong
                ikon={Bus}
                judul="Belum ada keberangkatan"
                keterangan="Perjalanan muncul di sini begitu ada jadwal aktif."
                aksi={
                  <TautanTombol href="/admin/jadwal/baru" varian="kedua">
                    Tambah jadwal
                  </TautanTombol>
                }
              />
            </div>
          ) : (
            <ol className="flex flex-col">
              {r.keberangkatan.map((p) => {
                const besok = tanggalWib(p.berangkat) !== hariIni;
                const lewat = lewatHari(p.berangkat, p.tiba);
                return (
                  <li key={p.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1 border-b border-garis px-5 py-3.5 last:border-b-0 md:grid-cols-[5rem_minmax(0,1fr)_auto]">
                    <div className="flex flex-col">
                      <span className="font-mono text-xl leading-7 font-medium text-tinta">{formatJam(p.berangkat)}</span>
                      <span className="text-xs text-tinta-redup">{besok ? formatHariTanggal(tanggalWib(p.berangkat)) : "Hari ini"}</span>
                    </div>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <PasanganKota asal={p.kota[0]?.nama ?? ""} tujuan={p.kota.at(-1)?.nama ?? ""} className="font-medium" />
                      <span className="text-sm text-tinta-kedua">
                        {p.namaJadwal}, tiba <span className="font-mono">{formatJam(p.tiba)}</span>
                        {lewat > 0 && <span className="text-waspada"> +{lewat} hari</span>}
                      </span>
                    </div>
                    <div className="col-start-2 flex flex-wrap gap-x-4 text-sm text-tinta-kedua md:col-start-3 md:flex-col md:items-end md:gap-0.5">
                      <span className="font-mono whitespace-nowrap text-tinta">{p.nomorPolisi}</span>
                      <span className="whitespace-nowrap">
                        <span className="font-mono">
                          {p.terisi}/{p.kursi}
                        </span>{" "}
                        kursi terisi
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </Kartu>

        <div className="flex flex-col gap-6">
          <Kartu aria-labelledby="judul-perhatian" className="flex flex-col gap-4 p-5">
            <h2 id="judul-perhatian" className="text-base font-medium">
              Perlu perhatian
            </h2>
            {r.perhatian.length === 0 ? (
              <p className="flex items-start gap-2 text-sm text-tinta-kedua">
                <CircleCheck size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-aksen" aria-hidden />
                Semua jadwal aktif bertarif lengkap dan tidak ada yang segera berakhir
              </p>
            ) : (
              <ul className="flex flex-col gap-4">
                {r.perhatian.map((p) => (
                  <li key={p.pesan} className="flex items-start gap-2 text-sm">
                    <TriangleAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-waspada" aria-hidden />
                    <span className="flex flex-col gap-1">
                      <span className="text-tinta">{p.pesan}</span>
                      <Link href={p.href} className="self-start text-tinta-kedua underline underline-offset-4 hover:text-tinta">
                        {p.tautan}
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Kartu>

          <Kartu aria-labelledby="judul-aktivitas" className="flex flex-col gap-4 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 id="judul-aktivitas" className="text-base font-medium">
                Perubahan terakhir
              </h2>
              <Link href="/admin/audit" className="text-sm text-tinta-kedua underline underline-offset-4 hover:text-tinta">
                Log audit
              </Link>
            </div>
            {r.aktivitas.length === 0 ? (
              <p className="text-sm text-tinta-kedua">Belum ada perubahan data</p>
            ) : (
              <ol className="flex flex-col gap-4">
                {r.aktivitas.map((c) => (
                  <li key={c.id} className="flex flex-col gap-0.5 text-sm">
                    <Link href={`/admin/audit/${c.id}`} className="text-tinta underline-offset-4 hover:underline">
                      {c.ringkasan}
                    </Link>
                    <span className="text-xs text-tinta-redup">
                      {LABEL_AKSI[c.aksi as AksiAudit] ?? c.aksi} oleh {c.pelakuNama}, <span className="font-mono">{formatTanggalJam(c.waktu)}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Kartu>
        </div>
      </div>
    </>
  );
}

export default function HalamanRingkasan() {
  return (
    <>
      <KepalaHalaman judul="Ringkasan" />
      <Suspense fallback={<Memuat label="Memuat ringkasan" />}>
        <Isi />
      </Suspense>
    </>
  );
}
