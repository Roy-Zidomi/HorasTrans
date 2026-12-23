"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Dialog } from "@/komponen/ui/dialog";
import { SegarSaatKembali, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Catatan, Status } from "@/komponen/ui/status";
import { Tombol } from "@/komponen/ui/tombol";
import { aksiAturUlangDuaLangkah, aksiAturUlangSandi } from "./aksi";
import { PanelSandiSementara, type SandiSementara } from "./sandi-sementara";

export type AkunUntukKeamanan = { id: string; nama: string; duaLangkah: boolean; wajibGantiSandi: boolean };

function IsiKeamanan({ akun, sendiri }: { akun: AkunUntukKeamanan; sendiri: boolean }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [dialog, setDialog] = useState<"sandi" | "duaLangkah" | null>(null);
  // Kata sandi sementara hanya disimpan di sini, sampai admin menekan Selesai atau meninggalkan halaman.
  const [hasil, setHasil] = useState<SandiSementara | null>(null);
  const refTombolSandi = useRef<HTMLButtonElement>(null);

  // Setelah kata sandi diatur ulang, halaman sengaja tidak dimuat ulang: bila ini akun admin sendiri,
  // sesinya sudah berakhir dan memuat ulang akan membuang kata sandi yang belum sempat dicatat.
  const sandi = useKirim(aksiAturUlangSandi, {
    onBerhasil: (d) => {
      setDialog(null);
      setHasil(d);
    },
  });
  const duaLangkah = useKirim(aksiAturUlangDuaLangkah, {
    onBerhasil: (d) => {
      setDialog(null);
      tampil(d.pesan);
      router.refresh();
    },
  });

  function buka(jenis: "sandi" | "duaLangkah") {
    // Galat dari percobaan sebelumnya tidak ikut tampil di dialog yang baru dibuka.
    sandi.bersihkan();
    duaLangkah.bersihkan();
    setDialog(jenis);
  }

  function tutup() {
    setDialog(null);
  }

  function selesai() {
    refTombolSandi.current?.focus();
    setHasil(null);
    router.refresh();
  }

  return (
    <>
      <ul className="flex flex-col divide-y divide-garis">
        <li className="flex flex-col gap-4 py-5 first:pt-0 last:pb-0">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="font-medium text-tinta">Kata sandi</h3>
              {(akun.wajibGantiSandi || hasil) && <Status jenis="waspada">Sementara, belum diganti</Status>}
              <p className="text-sm text-tinta-kedua">Atur ulang bila staf lupa kata sandinya. Anda mendapat kata sandi sementara untuk diberikan ke staf.</p>
            </div>
            <Tombol ref={refTombolSandi} varian="kedua" ukuran="kecil" className="self-start" onClick={() => buka("sandi")}>
              Atur ulang kata sandi
            </Tombol>
          </div>
          {hasil && (
            <div className="flex flex-col gap-4">
              <PanelSandiSementara
                data={hasil}
                tingkat={4}
                lanjutan={
                  akun.duaLangkah
                    ? "Staf wajib menggantinya saat masuk berikutnya."
                    : "Staf wajib menggantinya dan menyiapkan verifikasi dua langkah saat masuk berikutnya."
                }
              />
              {sendiri && (
                <Catatan jenis="info">Sesi Anda sudah berakhir. Setelah mencatat kata sandi ini, tekan Selesai lalu masuk lagi dengan kata sandi sementara.</Catatan>
              )}
              <div>
                <Tombol varian="kedua" ukuran="kecil" onClick={selesai}>
                  Selesai
                </Tombol>
              </div>
            </div>
          )}
        </li>

        <li className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="font-medium text-tinta">Verifikasi dua langkah</h3>
            {akun.duaLangkah ? <Status jenis="aktif">Aktif</Status> : <Status jenis="waspada">Belum disiapkan</Status>}
            <p className="text-sm text-tinta-kedua">
              {akun.duaLangkah
                ? "Atur ulang bila ponsel staf hilang atau diganti. Akun mendaftar ulang saat masuk berikutnya."
                : "Akun diminta menyiapkannya saat masuk berikutnya, jadi belum ada yang perlu diatur ulang."}
            </p>
          </div>
          <Tombol varian="kedua" ukuran="kecil" className="self-start" disabled={!akun.duaLangkah} onClick={() => buka("duaLangkah")}>
            Atur ulang verifikasi dua langkah
          </Tombol>
        </li>
      </ul>

      <Dialog
        terbuka={dialog === "sandi"}
        onTutup={tutup}
        judul={`Atur ulang kata sandi ${akun.nama}?`}
        kaki={
          <>
            <Tombol varian="kedua" onClick={tutup}>
              Batal
            </Tombol>
            <Tombol tunda={sandi.tunda} onClick={() => sandi.kirim(akun.id)}>
              Atur ulang
            </Tombol>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-tinta-kedua">
            Kata sandi yang sekarang langsung tidak berlaku, dan sesi akun ini berakhir. Anda mendapat kata sandi sementara yang hanya ditampilkan sekali.
          </p>
          {sendiri && <Catatan jenis="waspada">Ini akun Anda sendiri. Sesi Anda ikut berakhir, jadi catat kata sandi sementara sebelum membuka halaman lain.</Catatan>}
          {sandi.pesan && (
            <Catatan jenis="bahaya" peran="alert">
              {sandi.pesan}
            </Catatan>
          )}
        </div>
      </Dialog>

      <Dialog
        terbuka={dialog === "duaLangkah"}
        onTutup={tutup}
        judul={`Atur ulang verifikasi dua langkah ${akun.nama}?`}
        kaki={
          <>
            <Tombol varian="kedua" onClick={tutup}>
              Batal
            </Tombol>
            <Tombol tunda={duaLangkah.tunda} onClick={() => duaLangkah.kirim(akun.id)}>
              Atur ulang
            </Tombol>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-tinta-kedua">
            Pendaftaran aplikasi autentikator dan semua kode pemulihan akun ini dihapus, dan sesinya berakhir. Akun harus mendaftar ulang verifikasi dua langkah saat masuk berikutnya.
          </p>
          {sendiri && <Catatan jenis="waspada">Ini akun Anda sendiri. Anda langsung diminta masuk lagi dan mendaftar ulang.</Catatan>}
          {duaLangkah.pesan && (
            <Catatan jenis="bahaya" peran="alert">
              {duaLangkah.pesan}
            </Catatan>
          )}
        </div>
      </Dialog>
    </>
  );
}

/**
 * Bagian "Keamanan" di halaman ubah akun: atur ulang kata sandi dan verifikasi dua langkah.
 * Dibungkus `SegarSaatKembali` supaya kata sandi sementara tidak tertinggal di halaman yang disembunyikan.
 */
export function KeamananAkun(props: { akun: AkunUntukKeamanan; sendiri: boolean }) {
  return (
    <SegarSaatKembali>
      <IsiKeamanan {...props} />
    </SegarSaatKembali>
  );
}
