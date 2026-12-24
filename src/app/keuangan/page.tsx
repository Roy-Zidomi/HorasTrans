import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { FormSetoran, FormTutupHari, HapusSetoran, TombolBukaHari } from "@/komponen/keuangan/rekonsiliasi";
import { PilihTanggal } from "@/komponen/staf/pilih-tanggal";
import { Catatan, Status } from "@/komponen/ui/status";
import { KepalaHalaman, Memuat } from "@/komponen/ui/tata";
import { satu } from "@/lib/daftar";
import { gabung } from "@/lib/kelas";
import { LABEL_CARA_GATEWAY } from "@/lib/keuangan";
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggal, formatTanggalJam, formatTanggalPanjang, hariIniWib, tanggalSah } from "@/lib/waktu";
import { rekonsiliasiHari, riwayatTutup, type Rekonsiliasi } from "@/server/layanan/keuangan";
import { wajibHalaman } from "@/server/sesi";

export const metadata: Metadata = { title: "Rekonsiliasi harian" };

function Rp({ nilai, className }: { nilai: number; className?: string }) {
  return <span className={gabung("font-mono", className)}>{formatRupiah(nilai)}</span>;
}

/** Selisih selalu ditulis dengan kata, bukan warna saja: "cocok" atau besarnya. */
function Selisih({ nilai, uji }: { nilai: number; uji?: string }) {
  return nilai === 0 ? (
    <Status jenis="aktif">
      <span data-uji={uji}>Cocok</span>
    </Status>
  ) : (
    <Status jenis="waspada">
      Selisih{" "}
      <span data-uji={uji} className="font-mono font-medium">
        {formatRupiah(Math.abs(nilai))}
      </span>
    </Status>
  );
}

function Panel({ id, judul, keterangan, selisih, uji, children }: { id: string; judul: string; keterangan: string; selisih: number; uji: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} data-uji={`panel-${uji}`} className="flex flex-col gap-4 rounded-kartu border border-garis bg-permukaan p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex max-w-xl flex-col gap-1">
          <h2 id={id} className="text-base font-medium text-tinta">
            {judul}
          </h2>
          <p className="text-sm text-tinta-kedua">{keterangan}</p>
        </div>
        <Selisih nilai={selisih} uji={`selisih-${uji}`} />
      </div>
      {children}
    </section>
  );
}

/** Dua angka yang dibandingkan, berdampingan. */
function Banding({ kiri, kanan }: { kiri: { label: string; nilai: number; jumlah?: number }; kanan: { label: string; nilai: number; jumlah?: number } }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6">
      {[kiri, kanan].map((s) => (
        <div key={s.label} className="flex flex-col gap-0.5">
          <dt className="text-sm text-tinta-kedua">{s.label}</dt>
          <dd className="font-mono text-lg font-medium text-tinta">{formatRupiah(s.nilai)}</dd>
          {s.jumlah !== undefined && (
            <dd className="text-xs text-tinta-redup">
              <span className="font-mono">{s.jumlah}</span> transaksi
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

function Gateway({ r }: { r: Rekonsiliasi }) {
  return (
    <Panel id="judul-gateway" uji="gateway" judul="Gateway pembayaran" keterangan="Pembayaran web yang lunas menurut sistem, dibandingkan satu per satu dengan catatan gateway." selisih={r.gateway.selisih}>
      {r.gateway.baris.length === 0 ? (
        <p className="text-sm text-tinta-kedua">Tidak ada pembayaran lewat gateway pada hari ini</p>
      ) : (
        r.gateway.baris.map((b) => (
          <div key={b.penyedia} className="flex flex-col gap-3 border-t border-garis pt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="text-sm font-medium text-tinta">
                Gateway <span className="font-mono">{b.penyedia}</span>
              </p>
              <p className="text-xs text-tinta-redup">{LABEL_CARA_GATEWAY[b.cara]}</p>
            </div>
            <Banding kiri={{ label: "Menurut sistem", nilai: b.sistem.nilai, jumlah: b.sistem.jumlah }} kanan={{ label: "Menurut gateway", nilai: b.gateway.nilai, jumlah: b.gateway.jumlah }} />
            {b.catatan && <p className="text-sm text-waspada">{b.catatan}</p>}
            {b.beda.length > 0 && (
              <ul className="flex flex-col divide-y divide-garis rounded-kontrol border border-garis">
                {b.beda.map((d) => (
                  <li key={`${d.referensi}-${d.keterangan}`} data-uji="beda-gateway" className="flex flex-col gap-1 px-3 py-2.5 text-sm">
                    <span className="font-medium text-tinta">{d.keterangan}</span>
                    <span className="text-tinta-kedua">
                      {d.kode ? (
                        <>
                          Pesanan <span className="font-mono text-tinta">{d.kode}</span> ·{" "}
                        </>
                      ) : null}
                      <span className="font-mono break-all">{d.referensi}</span>
                    </span>
                    <span className="text-tinta-kedua">
                      Sistem {d.sistem === null ? "tidak mencatat lunas" : <Rp nilai={d.sistem} className="text-tinta" />} · gateway {d.gateway === null ? "tidak mencatat lunas" : <Rp nilai={d.gateway} className="text-tinta" />}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))
      )}
    </Panel>
  );
}

function Kas({ r }: { r: Rekonsiliasi }) {
  const kurang = new Map(r.kas.baris.map((b) => [b.petugasId, Math.max(0, b.selisih)]));
  return (
    <Panel id="judul-kas" uji="kas" judul="Kas loket" keterangan="Uang tunai yang dicatat tiap petugas loket, dibandingkan dengan setoran yang diterima bagian keuangan." selisih={r.kas.selisih}>
      {r.kas.baris.length === 0 ? (
        <p className="text-sm text-tinta-kedua">Tidak ada penjualan tunai atau setoran pada hari ini</p>
      ) : (
        <ul className="flex flex-col divide-y divide-garis border-t border-garis">
          {r.kas.baris.map((b) => (
            <li key={b.petugasId} data-uji="baris-kas" className="flex flex-col gap-3 py-4 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-sm font-medium text-tinta">{b.nama}</p>
                {b.selisih === 0 ? (
                  <Status jenis="aktif">Setoran cocok</Status>
                ) : (
                  <Status jenis="waspada">
                    {b.selisih > 0 ? "Kurang setor" : "Lebih setor"} <Rp nilai={Math.abs(b.selisih)} className="font-medium" />
                  </Status>
                )}
              </div>
              <Banding kiri={{ label: "Tunai menurut sistem", nilai: b.tunai, jumlah: b.jumlah }} kanan={{ label: "Sudah disetor", nilai: b.setoran }} />
              {b.daftarSetoran.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {b.daftarSetoran.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 text-sm text-tinta-kedua">
                      <span className="min-w-0">
                        Setoran <Rp nilai={s.nilai} className="text-tinta" /> · dicatat {formatJam(s.dibuatPada)}
                        {s.catatan ? ` · ${s.catatan}` : ""}
                      </span>
                      {!r.tutup && <HapusSetoran id={s.id} nilai={s.nilai} petugas={b.nama} />}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {!r.tutup && r.pilihanPetugas.length > 0 && (
        <div className="flex flex-col gap-3 border-t border-garis pt-4">
          <h3 className="text-sm font-medium text-tinta">Catat setoran</h3>
          <FormSetoran tanggal={r.tanggal} petugas={r.pilihanPetugas.map((p) => ({ ...p, kurang: kurang.get(p.id) ?? 0 }))} />
        </div>
      )}
    </Panel>
  );
}

function Sistem({ r }: { r: Rekonsiliasi }) {
  const s = r.sistem;
  const urai: [string, number][] = [
    ["Tiket yang masih berlaku", s.tiketBerlaku],
    ["Potongan pembatalan", s.potongan],
    ["Refund sudah dikirim", s.refundDikirim],
    ["Refund belum dikirim", s.refundBelumDikirim],
  ];
  return (
    <Panel id="judul-sistem" uji="sistem" judul="Sistem" keterangan="Uang yang masuk pada hari ini, diurai habis: tiket yang berlaku, potongan pembatalan, dan refund. Yang tidak terurai adalah selisih." selisih={s.selisih}>
      <dl className="flex flex-col divide-y divide-garis border-t border-garis">
        <div className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-sm font-medium text-tinta">Uang masuk</dt>
          <dd className="font-mono text-lg font-medium text-tinta">{formatRupiah(s.masuk)}</dd>
        </div>
        {urai.map(([label, nilai]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 py-2.5">
            <dt className="text-sm text-tinta-kedua">{label}</dt>
            <dd className="font-mono text-tinta">{formatRupiah(nilai)}</dd>
          </div>
        ))}
      </dl>
      {s.anomali.length > 0 && (
        <ul className="flex flex-col divide-y divide-garis rounded-kontrol border border-garis">
          {s.anomali.map((a) => (
            <li key={`${a.kode}-${a.keterangan}`} data-uji="anomali" className="flex flex-col gap-0.5 px-3 py-2.5 text-sm">
              <span className="font-medium text-tinta">{a.keterangan}</span>
              <span className="text-tinta-kedua">
                Pesanan <span className="font-mono text-tinta">{a.kode}</span> · <Rp nilai={a.nilai} className="text-tinta" />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

async function Isi({ searchParams }: Pick<PageProps<"/keuangan">, "searchParams">) {
  const aktor = await wajibHalaman("keuangan:kelola", "/keuangan");
  const hariIni = hariIniWib();
  const diminta = satu((await searchParams).tanggal);
  const tanggal = tanggalSah(diminta) && diminta <= hariIni ? diminta : hariIni;
  const [r, riwayat] = await Promise.all([rekonsiliasiHari(aktor, tanggal), riwayatTutup(aktor)]);
  const label = formatTanggal(r.tanggal);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <PilihTanggal tanggal={r.tanggal} hariIni={hariIni} />
        <p className="text-tinta-kedua">{formatTanggalPanjang(r.tanggal)}</p>
      </div>

      {/* Angka yang paling penting pada hari itu: berapa selisih yang masih harus dijelaskan. */}
      <section aria-label="Ringkasan hari" className="grid gap-x-8 gap-y-5 rounded-kartu border border-garis bg-permukaan p-5 sm:grid-cols-[minmax(0,1fr)_auto] md:p-6">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-tinta-kedua">Selisih yang belum dijelaskan</p>
          <p data-uji="selisih-total" className="font-mono text-[2.25rem] leading-10 font-medium text-tinta">
            {formatRupiah(r.selisihTotal)}
          </p>
          {r.selisihTotal === 0 ? <Status jenis="aktif">Uang di gateway, kas loket, dan sistem cocok</Status> : <Status jenis="waspada">Lihat panel yang berselisih di bawah</Status>}
        </div>
        <dl className="grid grid-cols-3 gap-x-6 self-end sm:text-right">
          {(
            [
              ["Lewat gateway", r.masuk.gateway],
              ["Tunai di loket", r.masuk.loket],
              ["Uang masuk", r.masuk.total],
            ] as const
          ).map(([l, n]) => (
            <div key={l} className="flex flex-col gap-0.5">
              <dt className="text-sm text-tinta-kedua">{l}</dt>
              <dd className="font-mono font-medium text-tinta">{formatRupiah(n)}</dd>
            </div>
          ))}
        </dl>
      </section>

      {r.tutup && (
        <Catatan jenis="info" judul={`Ditutup ${formatTanggalJam(r.tutup.ditutupPada)}${r.tutup.oleh ? ` oleh ${r.tutup.oleh}` : ""}`}>
          {r.tutup.penjelasan ? <p>Penjelasan selisih: {r.tutup.penjelasan}</p> : <p>Ditutup tanpa selisih.</p>}
        </Catatan>
      )}

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <Gateway r={r} />
        <Kas r={r} />
        <Sistem r={r} />
        <section aria-labelledby="judul-refund-hari" className="flex flex-col gap-4 rounded-kartu border border-garis bg-permukaan p-5 md:p-6">
          <div className="flex flex-col gap-1">
            <h2 id="judul-refund-hari" className="text-base font-medium text-tinta">
              Refund
            </h2>
            <p className="text-sm text-tinta-kedua">Dana yang harus dikembalikan ke penumpang.</p>
          </div>
          <dl className="flex flex-col divide-y divide-garis border-t border-garis">
            {(
              [
                ["Ditandai pada hari ini", r.refund.ditandai],
                ["Dikirim pada hari ini", r.refund.dikirim],
                ["Belum dikirim sampai sekarang", r.refund.belumDikirim],
              ] as const
            ).map(([l, n]) => (
              <div key={l} className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="text-sm text-tinta-kedua">
                  {l} · <span className="font-mono">{n.jumlah}</span>
                </dt>
                <dd className="font-mono text-tinta">{formatRupiah(n.nilai)}</dd>
              </div>
            ))}
          </dl>
          <Link href="/keuangan/refund" className="self-start text-sm font-medium text-tinta underline underline-offset-4">
            Buka daftar refund
          </Link>
        </section>
      </div>

      <section aria-labelledby="judul-tutup" className="flex flex-col gap-4 rounded-kartu border border-garis bg-permukaan p-5 md:p-6">
        <h2 id="judul-tutup" className="text-base font-medium text-tinta">
          Penutupan hari
        </h2>
        {r.tutup ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-tinta-kedua">Hari ini sudah ditutup. Setorannya tidak bisa diubah sampai dibuka lagi.</p>
            <TombolBukaHari tanggal={r.tanggal} label={label} />
          </div>
        ) : r.hariBerakhir ? (
          <FormTutupHari key={`${r.tanggal}-${r.selisihTotal}`} tanggal={r.tanggal} selisih={r.selisihTotal} label={label} />
        ) : (
          <p className="text-sm text-tinta-kedua">Hari ini belum berakhir, jadi uang masih bisa masuk. Rekonsiliasinya bisa ditutup mulai besok.</p>
        )}
      </section>

      {riwayat.length > 0 && (
        <section aria-labelledby="judul-riwayat" className="flex flex-col gap-3">
          <h2 id="judul-riwayat" className="text-base font-medium text-tinta">
            Hari yang sudah ditutup
          </h2>
          <ul className="flex flex-col divide-y divide-garis rounded-kartu border border-garis bg-permukaan px-4">
            {riwayat.map((h) => (
              <li key={h.tanggal} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-sm">
                <Link href={`/keuangan?tanggal=${h.tanggal}`} className="font-medium text-tinta underline-offset-4 hover:underline">
                  {formatTanggal(h.tanggal)}
                </Link>
                <span className="text-tinta-kedua">
                  {h.selisih === 0 ? "Tanpa selisih" : <>Selisih <Rp nilai={h.selisih} className="text-tinta" /></>}
                  {h.oleh ? ` · ${h.oleh}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function HalamanRekonsiliasi({ searchParams }: PageProps<"/keuangan">) {
  return (
    <>
      <KepalaHalaman judul="Rekonsiliasi harian" keterangan="Uang di gateway, kas loket, dan sistem dibandingkan per hari (WIB)." />
      <Suspense fallback={<Memuat label="Menghitung rekonsiliasi" />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </>
  );
}
