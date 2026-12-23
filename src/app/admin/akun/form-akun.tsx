"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Isian, KotakCentang, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, SegarSaatKembali, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Bagian, Kartu } from "@/komponen/ui/tata";
import { TautanTombol, Tombol } from "@/komponen/ui/tombol";
import type { GalatKolom } from "@/lib/galat";
import { aksiBuatAkun, aksiUbahAkun } from "./aksi";
import { PanelSandiSementara, type SandiSementara } from "./sandi-sementara";

export type PeranPilihan = { nilai: string; label: string };
export type KotaPilihan = { id: number; nama: string };

/** Hak akses tiap peran, diringkas dari tabel "Pengguna dan peran" di PRD. */
const HAK_PERAN: Record<string, string> = {
  admin: "Mengelola kota, rute, jadwal, tarif, bus, pesanan, dan akun, serta melihat manifes dan log audit",
  loket: "Membuat pesanan di loket dan melihat penjualannya sendiri",
  kru: "Melihat manifes dan memindai tiket pada perjalanan yang ditugaskan",
  keuangan: "Melihat transaksi, refund, dan laporan",
};

/** Kota tugas hanya berlaku untuk petugas loket atau agen; peran lain dikirim tanpa kota. */
function kotaUntukDikirim(peran: string, kotaTugas: string): number | null {
  return peran === "loket" && kotaTugas ? Number(kotaTugas) : null;
}

function IsianPeran({
  pilihan,
  kota,
  peran,
  kotaTugas,
  onPeran,
  onKotaTugas,
  galat,
  wajibDipilih = false,
  ringkas = false,
}: {
  pilihan: PeranPilihan[];
  kota: KotaPilihan[];
  peran: string;
  kotaTugas: string;
  onPeran: (nilai: string) => void;
  onKotaTugas: (nilai: string) => void;
  galat: GalatKolom;
  /** Akun baru belum punya peran: admin harus memilihnya sendiri, tidak ada bawaan. */
  wajibDipilih?: boolean;
  /** Di halaman ubah, kotak pilihan tidak perlu selebar kartu; petunjuk dan galatnya tetap selebar kartu. */
  ringkas?: boolean;
}) {
  const kelasBungkus = ringkas ? "sm:[&>div]:max-w-sm" : undefined;
  return (
    <>
      <Pilihan
        label="Peran"
        value={peran}
        onChange={(e) => onPeran(e.target.value)}
        required
        petunjuk={HAK_PERAN[peran]}
        galat={galat.peran}
        kelasBungkus={kelasBungkus}
      >
        {wajibDipilih && <option value="">Pilih peran</option>}
        {pilihan.map((p) => (
          <option key={p.nilai} value={p.nilai}>
            {p.label}
          </option>
        ))}
      </Pilihan>
      {peran === "loket" && (
        <Pilihan
          label="Kota tugas"
          value={kotaTugas}
          onChange={(e) => onKotaTugas(e.target.value)}
          required
          petunjuk={kota.length === 0 ? "Belum ada kota aktif, tambahkan dulu di menu Kota dan titik naik" : "Kota tempat petugas ini menjual tiket"}
          galat={galat.kotaTugasId}
          kelasBungkus={kelasBungkus}
        >
          <option value="">Pilih kota</option>
          {kota.map((k) => (
            <option key={k.id} value={k.id}>
              {k.nama}
            </option>
          ))}
        </Pilihan>
      )}
    </>
  );
}

function IsiAkunBaru({ peran: pilihanPeran, kota }: { peran: PeranPilihan[]; kota: KotaPilihan[] }) {
  const { tampil } = usePemberitahuan();
  const [peran, setPeran] = useState("");
  const [kotaTugas, setKotaTugas] = useState("");
  // Kata sandi sementara hanya disimpan di sini, sampai halaman ini ditinggalkan.
  const [hasil, setHasil] = useState<SandiSementara | null>(null);
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiBuatAkun, {
    onBerhasil: (d) => {
      tampil(`Akun ${d.nama} ditambahkan`);
      setHasil({ nama: d.nama, email: d.email, sandiSementara: d.sandiSementara });
    },
  });

  if (hasil) {
    return (
      <div className="flex max-w-2xl flex-col gap-6">
        <Kartu aria-label="Kata sandi sementara" className="p-5 md:p-6">
          <PanelSandiSementara data={hasil} lanjutan="Staf wajib menggantinya dan menyiapkan verifikasi dua langkah saat masuk pertama." />
        </Kartu>
        <div className="flex flex-col gap-2 sm:flex-row">
          <TautanTombol href="/admin/akun">Selesai</TautanTombol>
        </div>
      </div>
    );
  }

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex max-w-2xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        kirim({ nama: data.get("nama"), email: data.get("email"), peran, kotaTugasId: kotaUntukDikirim(peran, kotaTugas) });
      }}
    >
      <GalatForm pesan={pesan} />
      <Bagian judul="Identitas">
        <Isian label="Nama" name="nama" required maxLength={80} autoComplete="off" galat={galat.nama} />
        <Isian
          label="Email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          maxLength={254}
          petunjuk="Dipakai staf untuk masuk"
          galat={galat.email}
        />
      </Bagian>
      <Bagian judul="Hak akses">
        <IsianPeran pilihan={pilihanPeran} kota={kota} peran={peran} kotaTugas={kotaTugas} onPeran={setPeran} onKotaTugas={setKotaTugas} galat={galat} wajibDipilih />
      </Bagian>
      <p className="text-sm text-tinta-kedua">Setelah disimpan, kata sandi sementara ditampilkan sekali untuk Anda berikan ke staf.</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Tombol type="submit" tunda={tunda}>
          Simpan akun
        </Tombol>
        <TautanTombol href="/admin/akun" varian="halus">
          Batal
        </TautanTombol>
      </div>
    </form>
  );
}

/** Tambah akun staf: nama, email, peran, kota tugas (PRD "Panel admin"). */
export function FormAkunBaru(props: { peran: PeranPilihan[]; kota: KotaPilihan[] }) {
  return (
    <SegarSaatKembali>
      <IsiAkunBaru {...props} />
    </SegarSaatKembali>
  );
}

export type AkunUntukForm = { id: string; peran: string; kotaTugasId: number | null; aktif: boolean };

function IsiUbahAkun({ akun, peran: pilihanPeran, kota }: { akun: AkunUntukForm; peran: PeranPilihan[]; kota: KotaPilihan[] }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [peran, setPeran] = useState(akun.peran);
  const [kotaTugas, setKotaTugas] = useState(akun.kotaTugasId === null ? "" : String(akun.kotaTugasId));
  const [aktif, setAktif] = useState(akun.aktif);
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiUbahAkun, {
    onBerhasil: (d) => {
      tampil(d.pesan);
      router.refresh();
    },
  });
  // Galat pada id atau status tidak punya isian untuk ditandai, jadi ditulis sebagai pesan umum.
  const pesanUmum = galat.id?.join(" ") ?? galat.aktif?.join(" ") ?? pesan;

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        kirim({ id: akun.id, peran, kotaTugasId: kotaUntukDikirim(peran, kotaTugas), aktif });
      }}
    >
      <GalatForm pesan={pesanUmum} />
      <IsianPeran pilihan={pilihanPeran} kota={kota} peran={peran} kotaTugas={kotaTugas} onPeran={setPeran} onKotaTugas={setKotaTugas} galat={galat} ringkas />
      <KotakCentang
        checked={aktif}
        onChange={(e) => setAktif(e.target.checked)}
        label="Akun aktif"
        petunjuk="Akun nonaktif tidak bisa masuk, dan sesi yang sedang berjalan langsung berakhir"
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Tombol type="submit" tunda={tunda}>
          Simpan perubahan
        </Tombol>
      </div>
    </form>
  );
}

/** Ubah akun staf: hanya peran, kota tugas, dan status aktif (PRD "Panel admin"). */
export function FormUbahAkun(props: { akun: AkunUntukForm; peran: PeranPilihan[]; kota: KotaPilihan[] }) {
  return (
    <SegarSaatKembali>
      <IsiUbahAkun {...props} />
    </SegarSaatKembali>
  );
}
