"use client";

import { Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { GarisRute, PasanganKota } from "@/komponen/merek/garis-rute";
import { Isian, KotakCentang, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, SegarSaatKembali, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Catatan } from "@/komponen/ui/status";
import { Bagian, Memuat } from "@/komponen/ui/tata";
import { TautanTombol, Tombol } from "@/komponen/ui/tombol";
import { gabung } from "@/lib/kelas";
import { formatJam, formatTanggal, lewatHari, NAMA_HARI, NAMA_HARI_PENDEK } from "@/lib/waktu";
import type { PratinjauJadwal } from "@/server/layanan/jadwal";
import { aksiPratinjauJadwal, aksiSimpanJadwal } from "./aksi";

export type RutePilihan = { id: number; nama: string; aktif: boolean; kota: string[] };
export type BusPilihan = { id: number; nomorPolisi: string; aktif: boolean; namaKelas: string };
export type JadwalAwal = {
  id: number;
  nama: string;
  ruteId: number;
  jamBerangkat: string;
  hariOperasi: number[];
  berlakuDari: string;
  berlakuSampai: string | null;
  busIds: number[];
  /** Rute tidak bisa diganti setelah perjalanan dibuat. */
  ruteTerkunci: boolean;
};

const SEMUA_HARI = [1, 2, 3, 4, 5, 6, 7];
const MAKS_BUS = 7;

type Isi = { nama: string; ruteId: string; jam: string; hari: number[]; dari: string; sampai: string; tanpaAkhir: boolean; bus: string[] };

function susun(isi: Isi, id?: number) {
  return {
    id,
    nama: isi.nama,
    ruteId: isi.ruteId ? Number(isi.ruteId) : null,
    jamBerangkat: isi.jam,
    hariOperasi: isi.hari,
    berlakuDari: isi.dari,
    berlakuSampai: isi.tanpaAkhir ? null : isi.sampai,
    busIds: isi.bus.filter(Boolean).map(Number),
  };
}

function cukupUntukPratinjau(isi: Isi): boolean {
  return Boolean(isi.ruteId && isi.jam && isi.hari.length && isi.dari && (isi.tanpaAkhir || isi.sampai) && isi.bus.some(Boolean));
}

/** Panel pratinjau: apa yang terjadi bila form ini disimpan. */
function Pratinjau({ data, memuat, siap, ubah }: { data: PratinjauJadwal | null; memuat: boolean; siap: boolean; ubah: boolean }) {
  return (
    <aside aria-label="Pratinjau jadwal" aria-busy={memuat} className="flex flex-col gap-4 rounded-kartu border border-garis bg-permukaan p-5 lg:sticky lg:top-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-medium">Pratinjau</h2>
        {memuat && <Memuat label="Menghitung" />}
      </div>
      {!data ? (
        <p className="text-sm text-tinta-kedua">
          {siap ? "Periksa isian yang ditandai untuk melihat pratinjau" : "Isi rute, jam, hari operasi, masa berlaku, dan bus untuk melihat perjalanan yang akan dibuat"}
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <p>
              <span className="font-mono text-angka font-medium text-tinta" data-uji="jumlah-perjalanan">
                {data.jumlahPerjalanan}
              </span>{" "}
              <span className="text-tinta-kedua">perjalanan</span>
            </p>
            {data.tanggalPertama && data.tanggalTerakhir && (
              <p className="text-sm text-tinta-kedua">
                {formatTanggal(data.tanggalPertama)} sampai {formatTanggal(data.tanggalTerakhir)}
              </p>
            )}
            {data.bergulir && (
              <p className="text-sm text-tinta-kedua">
                Tanpa batas akhir: disiapkan <span className="font-mono">{data.hariCakrawala}</span> hari ke depan, lalu bertambah sendiri tiap hari
              </p>
            )}
            {ubah && (
              <p className="text-sm text-tinta-kedua">
                <span className="font-mono">{data.dibuat}</span> dibuat, <span className="font-mono">{data.diubah}</span> diubah, <span className="font-mono">{data.dihapus}</span> dihapus
              </p>
            )}
          </div>

          {data.dibiarkan > 0 && (
            <Catatan jenis="waspada" judul={`${data.dibiarkan} perjalanan tidak diubah`}>
              Perjalanan itu sudah punya <span className="font-mono">{data.tiketDibiarkan}</span> tiket aktif, jadi jam dan busnya tetap seperti semula.
            </Catatan>
          )}
          {data.bentrok && (
            <Catatan jenis="bahaya" judul="Bus bentrok" peran="alert">
              {data.bentrok}. Pilih bus lain atau ubah jamnya.
            </Catatan>
          )}
          {data.tanpaTarif.length > 0 && (
            <Catatan jenis="waspada" judul={`${data.tanpaTarif.length} pasangan kota belum bertarif`}>
              <ul className="flex flex-col gap-1">
                {data.tanpaTarif.slice(0, 6).map((p) => (
                  <li key={`${p.kotaAsalId}-${p.kotaTujuanId}-${p.kelasId}`}>
                    <PasanganKota asal={p.namaAsal} tujuan={p.namaTujuan} /> <span>({p.namaKelas})</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2">
                Jadwal tetap bisa disimpan, tetapi pasangan itu belum bisa dijual. <Link href="/admin/tarif/baru">Tambah tarif</Link>
              </p>
            </Catatan>
          )}

          <div className="flex flex-col gap-3 border-t border-garis pt-4">
            <p className="text-sm text-tinta-kedua">Jam di tiap kota</p>
            <GarisRute
              perhentian={data.contoh.map((k) => {
                const awal = new Date(data.contoh[0]!.berangkat!);
                const saat = k.berangkat ?? k.tiba;
                return {
                  nama: k.nama,
                  tiba: k.tiba ? formatJam(new Date(k.tiba)) : null,
                  berangkat: k.berangkat ? formatJam(new Date(k.berangkat)) : null,
                  lewatHari: saat ? lewatHari(awal, new Date(saat)) : 0,
                };
              })}
            />
          </div>
        </>
      )}
    </aside>
  );
}

/**
 * Form jadwal berulang: jam, hari operasi, masa berlaku, bus (PRD "Panel admin").
 * Pratinjau di samping menghitung di server berapa perjalanan yang akan dibuat,
 * bus yang bentrok, dan pasangan kota yang belum bertarif, sebelum admin menyimpan.
 */
function IsiFormJadwal({ rute, bus, awal, hariIni }: { rute: RutePilihan[]; bus: BusPilihan[]; awal?: JadwalAwal; hariIni: string }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [isi, setIsi] = useState<Isi>(() => ({
    nama: awal?.nama ?? "",
    ruteId: awal ? String(awal.ruteId) : "",
    jam: awal?.jamBerangkat.slice(0, 5) ?? "",
    hari: awal?.hariOperasi ?? SEMUA_HARI,
    dari: awal?.berlakuDari ?? hariIni,
    sampai: awal?.berlakuSampai ?? "",
    tanpaAkhir: awal ? awal.berlakuSampai === null : false,
    bus: awal?.busIds.map(String) ?? [""],
  }));
  const set = (ubah: Partial<Isi>) => setIsi((s) => ({ ...s, ...ubah }));

  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiSimpanJadwal, {
    onBerhasil: (d) => {
      tampil(d.pesan);
      router.push(`/admin/perjalanan?jadwal=${d.id}`);
    },
  });

  // Pratinjau dihitung ulang sesaat setelah isian berhenti berubah.
  const [pratinjau, setPratinjau] = useState<PratinjauJadwal | null>(null);
  const [memuat, setMemuat] = useState(false);
  const permintaan = useRef(0);
  const siap = cukupUntukPratinjau(isi);
  const kunciIsi = JSON.stringify(susun(isi, awal?.id));
  useEffect(() => {
    if (!siap) return;
    const nomor = ++permintaan.current;
    const jeda = window.setTimeout(async () => {
      setMemuat(true);
      const hasil = await aksiPratinjauJadwal(JSON.parse(kunciIsi)).catch(() => null);
      if (nomor !== permintaan.current) return; // sudah ada isian yang lebih baru
      setPratinjau(hasil?.ok ? hasil.data : null);
      setMemuat(false);
    }, 400);
    return () => window.clearTimeout(jeda);
  }, [kunciIsi, siap]);

  const busDipilih = new Set(isi.bus.filter(Boolean));
  const ubahBus = (i: number, nilai: string) => set({ bus: isi.bus.map((b, j) => (j === i ? nilai : b)) });

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
      onSubmit={(e) => {
        e.preventDefault();
        kirim(susun(isi, awal?.id));
      }}
    >
      <div className="flex min-w-0 flex-col gap-6 lg:col-start-1 lg:row-start-1">
        <GalatForm pesan={galat.busIds ? null : pesan} />

        <Bagian judul="Jadwal">
          <Isian
            label="Nama jadwal"
            value={isi.nama}
            onChange={(e) => set({ nama: e.target.value })}
            required
            maxLength={60}
            placeholder="Pagi dari Kualanamu"
            petunjuk="Nama yang dikenali staf, misalnya waktu dan kota berangkatnya"
            galat={galat.nama}
          />
          <Pilihan
            label="Rute"
            value={isi.ruteId}
            onChange={(e) => set({ ruteId: e.target.value })}
            required
            disabled={awal?.ruteTerkunci}
            petunjuk={awal?.ruteTerkunci ? "Rute tidak bisa diganti setelah perjalanan dibuat. Buat jadwal baru untuk rute lain" : undefined}
            galat={galat.ruteId}
          >
            <option value="">Pilih rute</option>
            {rute
              .filter((r) => r.aktif || String(r.id) === isi.ruteId)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nama}
                  {r.aktif ? "" : " (nonaktif)"}
                </option>
              ))}
          </Pilihan>
          <Isian
            label="Jam berangkat dari kota pertama"
            type="time"
            value={isi.jam}
            onChange={(e) => set({ jam: e.target.value })}
            required
            petunjuk="Waktu Indonesia Barat (WIB)"
            galat={galat.jamBerangkat}
            kelasBungkus="sm:w-56"
            className="font-mono"
          />
        </Bagian>

        <Bagian judul="Hari operasi dan masa berlaku">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium text-tinta">Hari operasi</legend>
            <div className="flex flex-wrap gap-2">
              {SEMUA_HARI.map((h) => {
                const dipilih = isi.hari.includes(h);
                return (
                  <label
                    key={h}
                    className={gabung(
                      "inline-flex h-11 min-w-12 cursor-pointer items-center justify-center rounded-kontrol border px-3 text-sm font-medium transition-colors duration-150 ease-keluar has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-aksen md:h-10",
                      dipilih ? "border-tinta bg-tinta text-white" : "border-garis-isian bg-permukaan text-tinta-kedua hover:border-tinta-kedua",
                    )}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={dipilih}
                      onChange={() => set({ hari: dipilih ? isi.hari.filter((x) => x !== h) : [...isi.hari, h].sort((a, b) => a - b) })}
                    />
                    <span aria-hidden>{NAMA_HARI_PENDEK[h - 1]}</span>
                    <span className="sr-only">{NAMA_HARI[h - 1]}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              <Tombol varian="halus" ukuran="kecil" onClick={() => set({ hari: SEMUA_HARI })}>
                Setiap hari
              </Tombol>
              <Tombol varian="halus" ukuran="kecil" onClick={() => set({ hari: [1, 2, 3, 4, 5] })}>
                Senin sampai Jumat
              </Tombol>
              <Tombol varian="halus" ukuran="kecil" onClick={() => set({ hari: [6, 7] })}>
                Akhir pekan
              </Tombol>
            </div>
            {galat.hariOperasi && <p className="text-sm text-bahaya">{galat.hariOperasi.join(" ")}</p>}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Isian label="Mulai berlaku" type="date" value={isi.dari} onChange={(e) => set({ dari: e.target.value })} required galat={galat.berlakuDari} className="font-mono" />
            <Isian
              label="Berlaku sampai"
              type="date"
              value={isi.tanpaAkhir ? "" : isi.sampai}
              min={isi.dari || undefined}
              onChange={(e) => set({ sampai: e.target.value })}
              disabled={isi.tanpaAkhir}
              required={isi.tanpaAkhir ? undefined : true}
              galat={galat.berlakuSampai}
              className="font-mono"
            />
          </div>
          <KotakCentang
            checked={isi.tanpaAkhir}
            onChange={(e) => set({ tanpaAkhir: e.target.checked })}
            label="Tanpa batas akhir"
            petunjuk="Perjalanan terus dibuat otomatis sampai jadwal ini dinonaktifkan"
          />
        </Bagian>

        <Bagian judul="Bus" keterangan="Bila lebih dari satu, bus bergantian tiap hari menurut urutan ini, dihitung dari tanggal mulai berlaku.">
          <ol className="flex flex-col gap-3">
            {isi.bus.map((b, i) => (
              <li key={i} className="flex items-end gap-2">
                <Pilihan
                  label={isi.bus.length > 1 ? `Bus hari ke-${i + 1}` : "Bus"}
                  value={b}
                  onChange={(e) => ubahBus(i, e.target.value)}
                  required={i === 0 ? true : undefined}
                  kelasBungkus="min-w-0 flex-1 sm:max-w-sm"
                  className="font-mono"
                  aria-invalid={galat.busIds ? true : undefined}
                >
                  <option value="">Pilih bus</option>
                  {bus
                    .filter((x) => x.aktif || String(x.id) === b)
                    .map((x) => (
                      <option key={x.id} value={x.id} disabled={busDipilih.has(String(x.id)) && String(x.id) !== b}>
                        {x.nomorPolisi} · {x.namaKelas}
                        {x.aktif ? "" : " (nonaktif)"}
                      </option>
                    ))}
                </Pilihan>
                {isi.bus.length > 1 && (
                  <Tombol varian="bahaya-halus" ukuran="baris" onClick={() => set({ bus: isi.bus.filter((_, j) => j !== i) })} aria-label={`Hapus bus hari ke-${i + 1}`}>
                    <X size={16} strokeWidth={1.5} aria-hidden />
                  </Tombol>
                )}
              </li>
            ))}
          </ol>
          {galat.busIds && (
            <Catatan jenis="bahaya" peran="alert">
              {galat.busIds.join(" ")}
            </Catatan>
          )}
          <div>
            <Tombol
              varian="kedua"
              ukuran="kecil"
              disabled={isi.bus.length >= MAKS_BUS}
              ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />}
              onClick={() => set({ bus: [...isi.bus, ""] })}
            >
              Tambah bus bergilir
            </Tombol>
          </div>
        </Bagian>

      </div>

      <Pratinjau data={siap ? pratinjau : null} memuat={memuat && siap} siap={siap} ubah={Boolean(awal)} />

      <div className="flex flex-col-reverse gap-2 sm:flex-row lg:col-start-1 lg:row-start-2">
        <Tombol type="submit" tunda={tunda}>
          {awal ? "Simpan perubahan" : "Simpan jadwal"}
        </Tombol>
        <TautanTombol href="/admin/jadwal" varian="halus">
          Batal
        </TautanTombol>
      </div>
    </form>
  );
}

/**
 * Next.js menyimpan halaman yang ditinggalkan beserta state-nya. Seluruh form dipasang ulang
 * saat halaman disembunyikan, supaya isian, pesan galat, dan pratinjau lama tidak muncul lagi.
 */
export function FormJadwal(props: ComponentProps<typeof IsiFormJadwal>) {
  return (
    <SegarSaatKembali>
      <IsiFormJadwal {...props} />
    </SegarSaatKembali>
  );
}
