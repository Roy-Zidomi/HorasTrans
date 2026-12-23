"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { Isian, KotakCentang, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, SegarSaatKembali, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Catatan } from "@/komponen/ui/status";
import { Bagian } from "@/komponen/ui/tata";
import { TautanTombol, Tombol } from "@/komponen/ui/tombol";
import { gabung } from "@/lib/kelas";
import { formatRupiah, uraiRupiah } from "@/lib/uang";
import { aksiBuatTarif, aksiUbahTarif } from "./aksi";

type Pilih = { id: number; nama: string };
/** Batas tarif dari layanan, dioper halaman supaya petunjuk dan aturan server tidak berbeda. */
type Batas = { min: number; maks: number };
type MasaAwal = { harga?: number; berlakuDari: string; berlakuSampai?: string | null };

const KEMBALI = "/admin/tarif";

/** 150000 menjadi "150.000": isi kolom tarif, tanpa awalan Rp. */
function tulisAngka(rupiah: number): string {
  return formatRupiah(rupiah).slice("Rp".length);
}

function teks(data: FormData, nama: string): string {
  const nilai = data.get(nama);
  return typeof nilai === "string" ? nilai.trim() : "";
}

/** Id dari sebuah pilihan; null bila belum dipilih, supaya server menjawab di kolomnya. */
function idPilihan(data: FormData, nama: string): number | null {
  const nilai = teks(data, nama);
  return /^\d{1,9}$/.test(nilai) ? Number(nilai) : null;
}

function bacaMasa(data: FormData) {
  return {
    // Yang bukan angka bulat menjadi null, lalu server menjawab "harus berupa angka".
    harga: uraiRupiah(teks(data, "harga")),
    berlakuDari: teks(data, "berlakuDari") || null,
    berlakuSampai: teks(data, "berlakuSampai") || null,
  };
}

/** Tarif, mulai berlaku, dan berlaku sampai: tiga isian yang sama di form tambah dan ubah. */
function IsianMasa({ galat, batas, awal }: { galat: Record<string, string[]>; batas: Batas; awal: MasaAwal }) {
  const [dari, setDari] = useState(awal.berlakuDari);
  return (
    <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
      <Isian
        label="Tarif"
        name="harga"
        required
        inputMode="numeric"
        autoComplete="off"
        maxLength={14}
        awalan="Rp"
        className="font-mono"
        defaultValue={awal.harga === undefined ? undefined : tulisAngka(awal.harga)}
        petunjuk={`Per kursi, ${formatRupiah(batas.min)} sampai ${formatRupiah(batas.maks)}.`}
        galat={galat.harga}
        // Titik ribuan dipasang setelah selesai mengetik, supaya 150000 dan 1500000 mudah dibedakan.
        onBlur={(e) => {
          const rupiah = uraiRupiah(e.currentTarget.value);
          if (rupiah !== null) e.currentTarget.value = tulisAngka(rupiah);
        }}
      />
      <Isian
        label="Mulai berlaku"
        name="berlakuDari"
        type="date"
        required
        className="font-mono"
        kelasBungkus="sm:col-start-1"
        defaultValue={awal.berlakuDari}
        galat={galat.berlakuDari}
        onChange={(e) => setDari(e.target.value)}
      />
      <Isian
        label="Berlaku sampai"
        name="berlakuSampai"
        type="date"
        required={false}
        className="font-mono"
        min={dari || undefined}
        defaultValue={awal.berlakuSampai ?? undefined}
        petunjuk="Kosongkan bila tidak ada batas akhir."
        galat={galat.berlakuSampai}
      />
    </div>
  );
}

type PropsBaru = { kota: Pilih[]; kelas: Pilih[]; hariIni: string; batas: Batas };

/** Tambah tarif: per pasangan kota, kelas, dan tanggal (PRD "Panel admin"). */
export function FormTarifBaru(props: PropsBaru) {
  // Isi form, termasuk pilihan kota dan pesan galat, mulai bersih setiap kali halaman dibuka lagi.
  return (
    <SegarSaatKembali>
      <IsiTarifBaru {...props} />
    </SegarSaatKembali>
  );
}

function IsiTarifBaru({ kota, kelas, hariIni, batas }: PropsBaru) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [asal, setAsal] = useState("");
  const [tujuan, setTujuan] = useState("");
  const [duaArah, setDuaArah] = useState(true);
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiBuatTarif, {
    onBerhasil: (d) => {
      tampil(d.jumlah > 1 ? "Tarif ditambahkan untuk dua arah" : "Tarif ditambahkan");
      router.push(KEMBALI);
    },
  });

  const namaKota = (id: string) => kota.find((k) => String(k.id) === id)?.nama;
  const namaAsal = namaKota(asal) ?? "Kota asal";
  const namaTujuan = namaKota(tujuan) ?? "Kota tujuan";

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex max-w-2xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        kirim({
          kotaAsalId: idPilihan(data, "kotaAsalId"),
          kotaTujuanId: idPilihan(data, "kotaTujuanId"),
          kelasId: idPilihan(data, "kelasId"),
          ...bacaMasa(data),
          duaArah,
        });
      }}
    >
      <GalatForm pesan={pesan} />
      <Bagian judul="Pasangan kota dan kelas" keterangan="Tarif berlaku searah, dari kota asal ke kota tujuan.">
        <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
          <Pilihan
            label="Kota asal"
            name="kotaAsalId"
            required
            value={asal}
            galat={galat.kotaAsalId}
            onChange={(e) => {
              // Kota yang sama di kedua sisi tidak pernah sah: tukar tempat saja.
              if (e.target.value && e.target.value === tujuan) setTujuan(asal);
              setAsal(e.target.value);
            }}
          >
            <option value="">Pilih kota</option>
            {kota.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nama}
              </option>
            ))}
          </Pilihan>
          <Pilihan
            label="Kota tujuan"
            name="kotaTujuanId"
            required
            value={tujuan}
            galat={galat.kotaTujuanId}
            onChange={(e) => {
              if (e.target.value && e.target.value === asal) setAsal(tujuan);
              setTujuan(e.target.value);
            }}
          >
            <option value="">Pilih kota</option>
            {kota.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nama}
              </option>
            ))}
          </Pilihan>
          <Pilihan label="Kelas" name="kelasId" required defaultValue={kelas.length === 1 ? kelas[0]?.id : ""} galat={galat.kelasId}>
            <option value="">Pilih kelas</option>
            {kelas.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nama}
              </option>
            ))}
          </Pilihan>
        </div>
        <KotakCentang
          name="duaArah"
          checked={duaArah}
          onChange={(e) => setDuaArah(e.target.checked)}
          label="Buat juga arah sebaliknya dengan tarif yang sama"
        />
        <div className="flex flex-col gap-2 border-t border-garis pt-4 text-sm">
          <p className="text-tinta-kedua">Tarif dibuat untuk</p>
          <ul className={gabung("flex flex-col gap-1", asal && tujuan ? "text-tinta" : "text-tinta-redup")}>
            <li>
              <PasanganKota asal={namaAsal} tujuan={namaTujuan} />
            </li>
            {duaArah && (
              <li>
                <PasanganKota asal={namaTujuan} tujuan={namaAsal} />
              </li>
            )}
          </ul>
        </div>
      </Bagian>
      <Bagian
        judul="Tarif dan masa berlaku"
        keterangan="Pada tanggal yang sama, tarif dengan tanggal mulai paling baru yang dipakai. Tarif musiman, misalnya masa Lebaran, cukup diberi tanggal mulai dan akhir."
      >
        <IsianMasa galat={galat} batas={batas} awal={{ berlakuDari: hariIni }} />
      </Bagian>
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Tombol type="submit" tunda={tunda}>
          Simpan tarif
        </Tombol>
        <TautanTombol href={KEMBALI} varian="halus">
          Batal
        </TautanTombol>
      </div>
    </form>
  );
}

type PropsUbah = { tarif: { id: number; harga: number; berlakuDari: string; berlakuSampai: string | null }; batas: Batas };

/** Ubah tarif: hanya harga dan masa berlaku. Pasangan kota dan kelas ditampilkan oleh halaman. */
export function FormTarifUbah(props: PropsUbah) {
  return (
    <SegarSaatKembali>
      <IsiTarifUbah {...props} />
    </SegarSaatKembali>
  );
}

function IsiTarifUbah({ tarif, batas }: PropsUbah) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiUbahTarif, {
    onBerhasil: () => {
      tampil("Tarif disimpan");
      router.push(KEMBALI);
    },
  });

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex max-w-2xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        kirim({ id: tarif.id, ...bacaMasa(new FormData(e.currentTarget)) });
      }}
    >
      <GalatForm pesan={pesan} />
      <Bagian judul="Tarif dan masa berlaku">
        <Catatan jenis="info">Perubahan hanya berlaku untuk pesanan baru. Pesanan yang sudah dibuat tetap memakai harga saat dipesan.</Catatan>
        <IsianMasa galat={galat} batas={batas} awal={tarif} />
      </Bagian>
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Tombol type="submit" tunda={tunda}>
          Simpan perubahan
        </Tombol>
        <TautanTombol href={KEMBALI} varian="halus">
          Batal
        </TautanTombol>
      </div>
    </form>
  );
}
