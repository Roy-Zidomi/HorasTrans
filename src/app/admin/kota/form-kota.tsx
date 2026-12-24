"use client";

import { Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/komponen/ui/dialog";
import { AreaTeks, Isian, KotakCentang } from "@/komponen/ui/isian";
import { GalatForm, SegarSaatKembali, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Bagian } from "@/komponen/ui/tata";
import { TautanTombol, Tombol } from "@/komponen/ui/tombol";
import { Catatan } from "@/komponen/ui/status";
import { aksiBuatKota, aksiSimpanTitikNaik, aksiUbahKota } from "./aksi";

const PETUNJUK_PETA = "Opsional. Salin lintang dan bujur dari aplikasi peta, misalnya 3.6422, 98.8853.";

function IsianTitik({ awalan, galat, awal }: { awalan: string; galat: Record<string, string[]>; awal?: { nama: string; alamat: string; titikPeta: string } }) {
  return (
    <>
      <Isian
        label="Nama titik naik"
        name="titikNama"
        required
        maxLength={80}
        defaultValue={awal?.nama}
        petunjuk="Nama yang dikenali penumpang, misalnya Loket Terminal Amplas."
        galat={galat[`${awalan}nama`]}
      />
      <AreaTeks label="Alamat" name="titikAlamat" required maxLength={300} defaultValue={awal?.alamat} galat={galat[`${awalan}alamat`]} />
      <Isian
        label="Titik peta"
        name="titikPeta"
        inputMode="text"
        defaultValue={awal?.titikPeta}
        placeholder="3.6422, 98.8853"
        petunjuk={PETUNJUK_PETA}
        galat={galat[`${awalan}titikPeta`]}
        className="font-mono"
      />
    </>
  );
}

function bacaTitik(data: FormData) {
  return { nama: data.get("titikNama"), alamat: data.get("titikAlamat"), titikPeta: data.get("titikPeta") };
}

/** Tambah kota: nama kota, alamat titik naik, titik peta (PRD "Panel admin"). */
function IsiFormKotaBaru() {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiBuatKota, {
    onBerhasil: (d) => {
      tampil("Kota ditambahkan");
      router.push(`/admin/kota/${d.id}`);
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
        const data = new FormData(e.currentTarget);
        kirim({ nama: data.get("nama"), titik: bacaTitik(data) });
      }}
    >
      <GalatForm pesan={pesan} />
      <Bagian judul="Kota">
        <Isian label="Nama kota" name="nama" required maxLength={60} galat={galat.nama} />
      </Bagian>
      <Bagian judul="Titik naik pertama" keterangan="Tempat penumpang naik dan turun di kota ini. Titik lain bisa ditambahkan setelah kota tersimpan.">
        <IsianTitik awalan="titik." galat={galat} />
      </Bagian>
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Tombol type="submit" tunda={tunda}>
          Simpan kota
        </Tombol>
        <TautanTombol href="/admin/kota" varian="halus">
          Batal
        </TautanTombol>
      </div>
    </form>
  );
}

export function FormNamaKota({ id, nama }: { id: number; nama: string }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiUbahKota, {
    onBerhasil: () => {
      tampil("Nama kota disimpan");
      router.refresh();
    },
  });
  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        kirim({ id, nama: new FormData(e.currentTarget).get("nama") });
      }}
    >
      <GalatForm pesan={galat.nama ? null : pesan} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Isian label="Nama kota" name="nama" required maxLength={60} defaultValue={nama} galat={galat.nama} kelasBungkus="sm:w-80" />
        <Tombol type="submit" varian="kedua" tunda={tunda}>
          Simpan nama
        </Tombol>
      </div>
    </form>
  );
}

/** `pesananMendatang`: pesanan berlaku yang penumpangnya belum naik atau turun di titik ini. */
export type TitikUntukForm = { id: number; nama: string; alamat: string; titikPeta: string; aktif: boolean; pesananMendatang?: number };

/** Tombol yang membuka dialog tambah atau ubah titik naik. */
export function TombolTitikNaik({ kotaId, namaKota, titik }: { kotaId: number; namaKota: string; titik?: TitikUntukForm }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [terbuka, setTerbuka] = useState(false);
  const { kirim, tunda, galat, pesan, refForm, bersihkan } = useKirim(aksiSimpanTitikNaik, {
    onBerhasil: (d) => {
      setTerbuka(false);
      tampil(d.pesan);
      router.refresh();
    },
  });
  const tutup = () => {
    setTerbuka(false);
    bersihkan();
  };

  return (
    <>
      {titik ? (
        <Tombol varian="halus" ukuran="kecil" ikon={<Pencil size={16} strokeWidth={1.5} aria-hidden />} onClick={() => setTerbuka(true)}>
          Ubah<span className="sr-only"> {titik.nama}</span>
        </Tombol>
      ) : (
        <Tombol varian="kedua" ukuran="kecil" ikon={<Plus size={16} strokeWidth={1.75} aria-hidden />} onClick={() => setTerbuka(true)}>
          Tambah titik naik
        </Tombol>
      )}
      <Dialog terbuka={terbuka} onTutup={tutup} judul={titik ? `Ubah ${titik.nama}` : `Titik naik baru di ${namaKota}`}>
        <form
          method="post"
          ref={refForm}
          noValidate
          className="flex flex-col gap-5 pb-5"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            kirim({ id: titik?.id, kotaId, ...bacaTitik(data), aktif: titik ? data.get("aktif") === "on" : true });
          }}
        >
          <GalatForm pesan={pesan} />
          <IsianTitik awalan="" galat={galat} awal={titik} />
          {/* PRD "Panel admin": sebelum menyimpan perubahan yang berdampak ke penumpang, admin melihat jumlah yang terkena. */}
          {titik && (titik.pesananMendatang ?? 0) > 0 && (
            <Catatan jenis="waspada" judul={`${titik.pesananMendatang} pesanan mendatang memakai titik ini`}>
              Bila alamat atau titik petanya diubah, pemesannya diberi tahu alamat baru lewat email dan WhatsApp.
            </Catatan>
          )}
          {titik && (
            <KotakCentang
              name="aktif"
              defaultChecked={titik.aktif}
              label="Titik ini dipakai"
              petunjuk="Titik yang tidak dipakai disembunyikan dari pilihan penumpang."
            />
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Tombol varian="kedua" onClick={tutup}>
              Batal
            </Tombol>
            <Tombol type="submit" tunda={tunda}>
              Simpan
            </Tombol>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/**
 * Next.js menyimpan halaman yang ditinggalkan beserta state-nya. Seluruh form dipasang ulang
 * saat halaman disembunyikan, supaya isian, pesan galat, dan pratinjau lama tidak muncul lagi.
 */
export function FormKotaBaru() {
  return (
    <SegarSaatKembali>
      <IsiFormKotaBaru />
    </SegarSaatKembali>
  );
}
