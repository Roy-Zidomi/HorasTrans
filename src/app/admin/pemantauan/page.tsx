import { Check, CircleCheck } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { TombolAksi } from "@/komponen/ui/hapus";
import { Catatan, Status } from "@/komponen/ui/status";
import { Tabel, Td, Th, Thead, Tr } from "@/komponen/ui/tabel";
import { Kartu, KepalaHalaman, KerangkaDaftar, Kosong } from "@/komponen/ui/tata";
import { gabung } from "@/lib/kelas";
import { formatTanggalJam } from "@/lib/waktu";
import { ambilPemantauan, type Pemantauan } from "@/server/layanan/pemantauan";
import { labelPeringatan } from "@/server/pemantauan";
import { wajibHalaman } from "@/server/sesi";
import { aksiTanganiPeringatan } from "./aksi";

export const metadata: Metadata = { title: "Pemantauan" };

function tulisJeda(detik: number): string {
  if (detik % 3600 === 0) return `${detik / 3600} jam`;
  return detik % 60 === 0 ? `${detik / 60} menit` : `${detik} detik`;
}

function Petak({ judul, baik, keadaan, children }: { judul: string; baik: boolean | null; keadaan: string; children: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-2 px-5 py-4">
      <span className="text-sm text-tinta-kedua">{judul}</span>
      <Status jenis={baik === null ? "info" : baik ? "aktif" : "batal"} className="text-base font-medium">
        {keadaan}
      </Status>
      <span className="text-sm text-tinta-kedua">{children}</span>
    </li>
  );
}

const Angka = ({ children }: { children: React.ReactNode }) => <span className="font-mono text-tinta">{children}</span>;

function Keadaan({ p }: { p: Pemantauan }) {
  const terakhirDetak = p.worker.tugas.map((t) => t.terakhirSelesaiPada).filter((t): t is Date => t !== null).sort((a, b) => b.getTime() - a.getTime())[0];
  const terlambat = p.worker.tugas.filter((t) => t.terlambat).length;
  const webhookBaik = p.webhook.galat === 0 && p.webhook.ditolak === 0;
  return (
    <ul aria-label="Keadaan sistem" className="grid grid-cols-1 divide-y divide-garis overflow-hidden rounded-kartu border border-garis bg-permukaan sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4 [&>li]:border-garis sm:[&>li:nth-child(even)]:border-l sm:[&>li:nth-child(n+3)]:border-t xl:[&>li:nth-child(n+3)]:border-t-0 xl:[&>li:nth-child(n+2)]:border-l">
      <Petak judul="Worker" baik={p.worker.sehat} keadaan={p.worker.tugas.length === 0 ? "Belum pernah jalan" : p.worker.sehat ? "Berjalan" : "Terganggu"}>
        {p.worker.tugas.length === 0 ? (
          "Jalankan proses worker di server"
        ) : (
          <>
            {terlambat > 0 && (
              <>
                <Angka>{terlambat}</Angka> tugas terlambat.{" "}
              </>
            )}
            {terakhirDetak ? <>Terakhir berdetak {formatTanggalJam(terakhirDetak)}</> : "Belum ada tugas yang selesai"}
          </>
        )}
      </Petak>
      <Petak judul="Pesan ke penumpang" baik={p.pesan.gagal24Jam === 0} keadaan={p.pesan.gagal24Jam === 0 ? "Lancar" : `${p.pesan.gagal24Jam} gagal dalam 24 jam`}>
        <Angka>{p.pesan.terkirim24Jam}</Angka> terkirim dalam 24 jam, <Angka>{p.pesan.antre}</Angka> antre
        {p.pesan.antreTertuaPada && <> sejak {formatTanggalJam(p.pesan.antreTertuaPada)}</>}
      </Petak>
      <Petak
        judul="Webhook pembayaran"
        baik={webhookBaik}
        keadaan={p.webhook.galat > 0 ? `${p.webhook.galat} gagal diproses` : p.webhook.ditolak > 0 ? `${p.webhook.ditolak} ditolak` : "Lancar"}
      >
        <Angka>{p.webhook.diterima}</Angka> diterima dalam 24 jam
        {p.webhook.terakhirPada && <>, terakhir {formatTanggalJam(p.webhook.terakhirPada)}</>}
      </Petak>
      <Petak judul="Arsip cadangan" baik={p.arsip ? !p.arsip.gagal : null} keadaan={!p.arsip ? "Tidak aktif di sini" : p.arsip.gagal ? "Gagal atau terlambat" : "Berjalan"}>
        {!p.arsip ? "Basis data ini tidak mengarsipkan WAL. Wajib aktif di server produksi" : p.arsip.terakhirArsipPada ? <>Arsip terakhir {formatTanggalJam(p.arsip.terakhirArsipPada)}</> : "Belum ada arsip"}
      </Petak>
    </ul>
  );
}

async function Isi() {
  const aktor = await wajibHalaman("pemantauan:lihat", "/admin/pemantauan");
  const p = await ambilPemantauan(aktor);

  return (
    <>
      {p.adapter.tiruan.length > 0 && (
        <Catatan jenis="bahaya" judul="Belum siap untuk penumpang sungguhan">
          <p>
            Bagian ini masih tiruan: <span className="font-medium">{p.adapter.tiruan.join(", ")}</span>.{" "}
            {p.adapter.pembayaran === "tiruan" || p.adapter.lingkunganPembayaran === "sandbox"
              ? "Tiket yang terbit tidak dibayar dengan uang, dan refund yang tercatat darinya tidak boleh dibayarkan. "
              : ""}
            Pesan dari pengirim tiruan tidak sampai ke penumpang. Jangan membuka penjualan untuk umum sebelum daftar ini kosong.
          </p>
        </Catatan>
      )}
      <Keadaan p={p} />

      <section aria-labelledby="judul-terbuka" className="flex flex-col gap-3">
        <h2 id="judul-terbuka" className="text-base font-medium">
          Belum ditangani <span className="font-mono font-normal text-tinta-kedua">{p.terbuka.length}</span>
        </h2>
        {p.terbuka.length === 0 ? (
          <Kosong ikon={CircleCheck} judul="Tidak ada peringatan" keterangan="Webhook yang ditolak atau gagal, pesan yang tidak terkirim, tugas worker yang gagal, dan galat server muncul di sini." />
        ) : (
          <ul className="flex flex-col gap-3">
            {p.terbuka.map((w) => (
              <li key={w.id} data-uji="peringatan" className="flex flex-col gap-3 rounded-kartu border border-garis bg-permukaan p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6 md:p-5">
                <div className="flex min-w-0 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Status jenis={w.tingkat === "tinggi" ? "batal" : "waspada"}>{w.tingkat === "tinggi" ? "Perlu segera" : "Perlu dilihat"}</Status>
                    <span className="font-medium text-tinta">{labelPeringatan(w.jenis)}</span>
                  </div>
                  <p className="text-tinta wrap-break-word">{w.ringkasan}</p>
                  <p className="text-sm text-tinta-kedua">
                    {w.jumlah > 1 ? (
                      <>
                        <Angka>{w.jumlah}</Angka> kali, pertama {formatTanggalJam(w.pertamaPada)}, terakhir {formatTanggalJam(w.terakhirPada)}
                      </>
                    ) : (
                      formatTanggalJam(w.pertamaPada)
                    )}
                    {w.diberitahukanPada ? " · sudah diteruskan ke saluran jaga" : ""}
                  </p>
                </div>
                <div className="shrink-0">
                  <TombolAksi
                    label="Tandai ditangani"
                    varian="kedua"
                    ukuran="sedang"
                    ikon={<Check size={16} strokeWidth={1.75} aria-hidden />}
                    nama={labelPeringatan(w.jenis)}
                    jalankan={aksiTanganiPeringatan.bind(null, w.id)}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="judul-worker" className="flex flex-col gap-3">
        <h2 id="judul-worker" className="text-base font-medium">
          Tugas worker
        </h2>
        {p.worker.tugas.length === 0 ? (
          <Catatan jenis="waspada" judul="Worker belum pernah jalan di basis data ini">
            Tanpa worker, kunci kursi kedaluwarsa tetap dilepas saat ada pemesanan baru, tetapi cek ulang pembayaran, pengiriman ulang tiket, dan pengingat keberangkatan tidak berjalan.
          </Catatan>
        ) : (
          <Tabel keterangan="Tugas worker">
            <Thead>
              <tr>
                <Th>Tugas</Th>
                <Th className="hidden sm:table-cell">Jeda</Th>
                <Th>Terakhir selesai</Th>
                <Th className="hidden md:table-cell">Keadaan</Th>
              </tr>
            </Thead>
            <tbody>
              {p.worker.tugas.map((t) => (
                <Tr key={t.tugas}>
                  <Td>
                    <span className="font-mono">{t.tugas}</span>
                    <span className="mt-0.5 block text-xs text-tinta-kedua sm:hidden">tiap {tulisJeda(t.tiapDetik)}</span>
                    <span className={gabung("mt-0.5 block text-xs md:hidden", t.terlambat ? "text-bahaya" : "text-tinta-kedua")}>{t.terlambat ? "Terlambat" : "Tepat waktu"}</span>
                  </Td>
                  <Td className="hidden sm:table-cell">{tulisJeda(t.tiapDetik)}</Td>
                  <Td>
                    {t.terakhirSelesaiPada ? formatTanggalJam(t.terakhirSelesaiPada) : "Belum pernah"}
                    {t.galatTerakhir && t.terakhirGagalPada && (!t.terakhirSelesaiPada || t.terakhirGagalPada > t.terakhirSelesaiPada) && (
                      <span className="mt-0.5 block text-xs text-bahaya wrap-break-word">
                        Gagal {formatTanggalJam(t.terakhirGagalPada)}: {t.galatTerakhir}
                      </span>
                    )}
                  </Td>
                  <Td className="hidden md:table-cell">
                    <Status jenis={t.terlambat ? "batal" : "aktif"}>{t.terlambat ? "Terlambat" : "Tepat waktu"}</Status>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Tabel>
        )}
      </section>

      {p.ditangani.length > 0 && (
        <Kartu aria-labelledby="judul-ditangani" className="flex flex-col">
          <h2 id="judul-ditangani" className="border-b border-garis px-5 py-4 text-base font-medium">
            Sudah ditangani
          </h2>
          <ul className="flex flex-col">
            {p.ditangani.map((w) => (
              <li key={w.id} className="flex flex-col gap-1 border-b border-garis px-5 py-3 last:border-b-0">
                <p className="text-sm text-tinta">
                  <span className="font-medium">{labelPeringatan(w.jenis)}</span> · {w.ringkasan}
                </p>
                <p className="text-xs text-tinta-kedua">
                  {w.jumlah} kali · ditangani {w.ditanganiPada ? formatTanggalJam(w.ditanganiPada) : ""}
                  {w.namaPenangan ? ` oleh ${w.namaPenangan}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </Kartu>
      )}
    </>
  );
}

export default function HalamanPemantauan() {
  return (
    <>
      <KepalaHalaman judul="Pemantauan" keterangan="Hal yang perlu dilihat orang: webhook pembayaran, pesan ke penumpang, worker, dan arsip cadangan. Tanpa data pribadi penumpang." />
      <Suspense fallback={<KerangkaDaftar />}>
        <Isi />
      </Suspense>
    </>
  );
}
