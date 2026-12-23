"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ComponentProps } from "react";
import { GarisRute, type Perhentian } from "@/komponen/merek/garis-rute";
import { Isian, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, SegarSaatKembali, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Catatan } from "@/komponen/ui/status";
import { Bagian } from "@/komponen/ui/tata";
import { TautanTombol, Tombol } from "@/komponen/ui/tombol";
import { formatDurasi } from "@/lib/waktu";
import { aksiSimpanRute } from "./aksi";

export type KotaPilihan = { id: number; nama: string; aktif: boolean };
type Baris = { kunci: number; kotaId: string; jam: string; menit: string; singgah: string };
export type RuteAwal = { id: number; nama: string; kota: { kotaId: number; menitTempuh: number; menitSinggah: number }[] };

const MAKS_KOTA = 20;

function angka(teks: string): number | null {
  if (teks.trim() === "") return 0;
  return /^\d{1,4}$/.test(teks.trim()) ? Number(teks.trim()) : null;
}

/** Menit tempuh dari isian jam dan menit; null bila bukan angka. */
function menitTempuh(b: Baris): number | null {
  const jam = angka(b.jam);
  const menit = angka(b.menit);
  return jam === null || menit === null ? null : jam * 60 + menit;
}

function tulisJam(menitDariTengahMalam: number): string {
  const m = ((menitDariTengahMalam % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}.${String(m % 60).padStart(2, "0")}`;
}

/** Pratinjau: contoh jam di tiap kota bila bus berangkat 07.00 dari kota pertama. */
function hitungPratinjau(baris: Baris[], namaKota: (id: string) => string): { perhentian: Perhentian[]; total: number; lengkap: boolean } {
  const perhentian: Perhentian[] = [];
  let menitKe = 7 * 60;
  let total = 0;
  let lengkap = baris.every((b) => b.kotaId);
  baris.forEach((b, i) => {
    const terakhir = i === baris.length - 1;
    if (i === 0) {
      perhentian.push({ nama: namaKota(b.kotaId) || "Kota pertama", berangkat: tulisJam(menitKe) });
      return;
    }
    const tempuh = menitTempuh(b);
    const singgah = terakhir ? 0 : (angka(b.singgah) ?? 0);
    if (!tempuh) lengkap = false;
    const tiba = menitKe + (tempuh ?? 0);
    menitKe = tiba + singgah;
    total += (tempuh ?? 0) + singgah;
    perhentian.push({
      nama: namaKota(b.kotaId) || `Kota ke-${i + 1}`,
      tiba: tulisJam(tiba),
      berangkat: terakhir ? null : tulisJam(menitKe),
      lewatHari: Math.floor((terakhir ? tiba : menitKe) / 1440),
      catatan: !terakhir && singgah > 0 ? `singgah ${formatDurasi(singgah)}` : undefined,
    });
  });
  return { perhentian, total, lengkap };
}

/**
 * Form rute: urutan kota, waktu tempuh, dan lama singgah (PRD "Panel admin").
 * Garis rute di samping ikut berubah saat diisi, dengan contoh jam untuk keberangkatan 07.00.
 */
function IsiFormRute({ kota, awal, dampak }: { kota: KotaPilihan[]; awal?: RuteAwal; dampak?: { perjalananMendatang: number; perjalananBertiket: number; tiketAktif: number } }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const urut = useRef(awal?.kota.length ?? 2);
  const [baris, setBaris] = useState<Baris[]>(() =>
    awal
      ? awal.kota.map((k, i) => ({
          kunci: i,
          kotaId: String(k.kotaId),
          jam: i === 0 ? "" : String(Math.floor(k.menitTempuh / 60)),
          menit: i === 0 ? "" : String(k.menitTempuh % 60),
          singgah: String(k.menitSinggah),
        }))
      : [
          { kunci: 0, kotaId: "", jam: "", menit: "", singgah: "0" },
          { kunci: 1, kotaId: "", jam: "", menit: "", singgah: "0" },
        ],
  );
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiSimpanRute, {
    onBerhasil: (d) => {
      tampil(d.pesan);
      router.push("/admin/rute");
    },
  });

  const namaKota = (id: string) => kota.find((k) => String(k.id) === id)?.nama ?? "";
  const dipilih = new Set(baris.map((b) => b.kotaId).filter(Boolean));
  const usulNama = baris[0]?.kotaId && baris.at(-1)?.kotaId ? `${namaKota(baris[0].kotaId)} – ${namaKota(baris.at(-1)!.kotaId)}` : "";

  const ubah = (kunci: number, isi: Partial<Baris>) => setBaris((semua) => semua.map((b) => (b.kunci === kunci ? { ...b, ...isi } : b)));
  const pindah = (i: number, arah: -1 | 1) =>
    setBaris((semua) => {
      const j = i + arah;
      if (j < 0 || j >= semua.length) return semua;
      const salin = [...semua];
      [salin[i], salin[j]] = [salin[j]!, salin[i]!];
      return salin;
    });

  const { perhentian, total, lengkap } = hitungPratinjau(baris, namaKota);

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"
      onSubmit={(e) => {
        e.preventDefault();
        const nama = String(new FormData(e.currentTarget).get("nama") ?? "").trim() || usulNama;
        kirim({
          id: awal?.id,
          nama,
          kota: baris.map((b, i) => ({
            kotaId: b.kotaId ? Number(b.kotaId) : null,
            menitTempuh: i === 0 ? 0 : menitTempuh(b),
            menitSinggah: i === 0 || i === baris.length - 1 ? 0 : angka(b.singgah),
          })),
        });
      }}
    >
      <div className="flex min-w-0 flex-col gap-6 lg:col-start-1 lg:row-start-1">
        <GalatForm pesan={pesan} />
        {awal && dampak && dampak.perjalananMendatang > 0 && (
          <Catatan jenis={dampak.perjalananBertiket > 0 ? "waspada" : "info"} judul="Akibat mengubah urutan kota atau waktu tempuh">
            Perubahan berlaku untuk <span className="font-mono">{dampak.perjalananMendatang - dampak.perjalananBertiket}</span> perjalanan mendatang yang belum punya tiket.
            {dampak.perjalananBertiket > 0 && (
              <>
                {" "}
                <span className="font-mono">{dampak.perjalananBertiket}</span> perjalanan dengan <span className="font-mono">{dampak.tiketAktif}</span> tiket aktif tidak berubah.
              </>
            )}
          </Catatan>
        )}

        <Bagian judul="Nama rute">
          <Isian
            label="Nama rute"
            name="nama"
            maxLength={80}
            defaultValue={awal?.nama}
            placeholder={usulNama || "Kota awal – kota akhir"}
            petunjuk={awal ? undefined : "Boleh dikosongkan: nama diisi dari kota awal dan kota akhir."}
            galat={galat.nama}
          />
        </Bagian>

        <Bagian judul="Urutan kota" keterangan="Susun dari kota berangkat sampai kota tujuan. Untuk arah sebaliknya, buat rute tersendiri.">
          {galat.kota && (
            <Catatan jenis="bahaya" peran="alert">
              {galat.kota.join(" ")}
            </Catatan>
          )}
          <ol className="flex flex-col gap-3">
            {baris.map((b, i) => {
              const terakhir = i === baris.length - 1;
              return (
                <li key={b.kunci} className="flex flex-col gap-3 rounded-kontrol border border-garis bg-latar p-3 md:p-4">
                  <div className="flex items-end gap-2">
                    <Pilihan
                      label={i === 0 ? "Kota berangkat" : terakhir ? `Kota ke-${i + 1} (tujuan akhir)` : `Kota ke-${i + 1}`}
                      value={b.kotaId}
                      onChange={(e) => ubah(b.kunci, { kotaId: e.target.value })}
                      galat={galat[`kota.${i}.kotaId`]}
                      kelasBungkus="min-w-0 flex-1"
                    >
                      <option value="">Pilih kota</option>
                      {kota
                        .filter((k) => k.aktif || String(k.id) === b.kotaId)
                        .map((k) => (
                          <option key={k.id} value={k.id} disabled={dipilih.has(String(k.id)) && String(k.id) !== b.kotaId}>
                            {k.nama}
                            {k.aktif ? "" : " (nonaktif)"}
                          </option>
                        ))}
                    </Pilihan>
                    <div className="flex shrink-0 items-center">
                      <Tombol varian="halus" ukuran="baris" disabled={i === 0} onClick={() => pindah(i, -1)} aria-label={`Naikkan kota ke-${i + 1}`}>
                        <ArrowUp size={16} strokeWidth={1.5} aria-hidden />
                      </Tombol>
                      <Tombol varian="halus" ukuran="baris" disabled={terakhir} onClick={() => pindah(i, 1)} aria-label={`Turunkan kota ke-${i + 1}`}>
                        <ArrowDown size={16} strokeWidth={1.5} aria-hidden />
                      </Tombol>
                      <Tombol
                        varian="bahaya-halus"
                        ukuran="baris"
                        disabled={baris.length <= 2}
                        onClick={() => setBaris((semua) => semua.filter((x) => x.kunci !== b.kunci))}
                        aria-label={`Hapus kota ke-${i + 1} dari rute`}
                      >
                        <Trash2 size={16} strokeWidth={1.5} aria-hidden />
                      </Tombol>
                    </div>
                  </div>
                  {i > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                        <fieldset>
                          <legend className="mb-1.5 text-sm font-medium text-tinta">Waktu tempuh dari kota sebelumnya</legend>
                          <div className="flex gap-2">
                            <Isian
                              label="Jam"
                              labelTersembunyi
                              inputMode="numeric"
                              value={b.jam}
                              onChange={(e) => ubah(b.kunci, { jam: e.target.value })}
                              akhiran="jam"
                              kelasBungkus="w-28"
                              className="font-mono"
                              aria-invalid={galat[`kota.${i}.menitTempuh`] ? true : undefined}
                            />
                            <Isian
                              label="Menit"
                              labelTersembunyi
                              inputMode="numeric"
                              value={b.menit}
                              onChange={(e) => ubah(b.kunci, { menit: e.target.value })}
                              akhiran="mnt"
                              kelasBungkus="w-28"
                              className="font-mono"
                            />
                          </div>
                        </fieldset>
                        {!terakhir && (
                          <Isian
                            label="Lama singgah"
                            inputMode="numeric"
                            value={b.singgah}
                            onChange={(e) => ubah(b.kunci, { singgah: e.target.value })}
                            akhiran="mnt"
                            kelasBungkus="w-28"
                            className="font-mono"
                            galat={galat[`kota.${i}.menitSinggah`]}
                          />
                        )}
                      </div>
                      {galat[`kota.${i}.menitTempuh`] && <p className="text-sm text-bahaya">{galat[`kota.${i}.menitTempuh`]!.join(" ")}</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          <div>
            <Tombol
              varian="kedua"
              ukuran="kecil"
              disabled={baris.length >= MAKS_KOTA}
              ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />}
              onClick={() => setBaris((semua) => [...semua, { kunci: ++urut.current, kotaId: "", jam: "", menit: "", singgah: "0" }])}
            >
              Tambah kota
            </Tombol>
          </div>
        </Bagian>

      </div>

      <aside aria-label="Pratinjau rute" className="flex flex-col gap-4 rounded-kartu border border-garis bg-permukaan p-5 lg:sticky lg:top-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-medium">Pratinjau</h2>
          <p className="text-sm text-tinta-kedua">Contoh jam bila bus berangkat pukul 07.00</p>
        </div>
        <GarisRute perhentian={perhentian} />
        <p className="border-t border-garis pt-4 text-sm text-tinta-kedua">
          Lama perjalanan{" "}
          <span className="font-mono text-tinta">{lengkap && total > 0 ? formatDurasi(total) : "belum lengkap"}</span>
        </p>
      </aside>

      <div className="flex flex-col-reverse gap-2 sm:flex-row lg:col-start-1 lg:row-start-2">
        <Tombol type="submit" tunda={tunda}>
          {awal ? "Simpan perubahan" : "Simpan rute"}
        </Tombol>
        <TautanTombol href="/admin/rute" varian="halus">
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
export function FormRute(props: ComponentProps<typeof IsiFormRute>) {
  return (
    <SegarSaatKembali>
      <IsiFormRute {...props} />
    </SegarSaatKembali>
  );
}
