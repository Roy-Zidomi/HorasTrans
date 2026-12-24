"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { aksiBukaHari, aksiCatatSetoran, aksiHapusSetoran, aksiTutupHari } from "@/app/keuangan/aksi";
import { Dialog } from "@/komponen/ui/dialog";
import { AreaTeks, Isian, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Catatan } from "@/komponen/ui/status";
import { LabelRingkas, Tombol } from "@/komponen/ui/tombol";
import { formatRupiah, uraiRupiah } from "@/lib/uang";

/** O-07: mencatat uang tunai yang diterima dari petugas loket untuk penjualan satu tanggal. */
export function FormSetoran({ tanggal, petugas }: { tanggal: string; petugas: { id: string; nama: string; kurang: number }[] }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [petugasId, setPetugasId] = useState("");
  const [nilai, setNilai] = useState("");
  const [catatan, setCatatan] = useState("");
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiCatatSetoran, {
    onBerhasil: (d) => {
      setPetugasId("");
      setNilai("");
      setCatatan("");
      tampil(d.pesan);
      router.refresh();
    },
  });
  const kurang = petugas.find((p) => p.id === petugasId)?.kurang ?? 0;

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        kirim({ petugasId, tanggal, nilai: uraiRupiah(nilai) ?? 0, catatan: catatan || null });
      }}
    >
      <GalatForm pesan={pesan ?? galat.tanggal?.join(" ") ?? null} />
      <div className="grid gap-x-4 gap-y-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
        <Pilihan label="Petugas yang menyetor" name="petugasId" required value={petugasId} onChange={(e) => setPetugasId(e.target.value)} galat={galat.petugasId}>
          <option value="">Pilih petugas</option>
          {petugas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nama}
            </option>
          ))}
        </Pilihan>
        <Isian label="Jumlah setoran" name="nilai" required inputMode="numeric" autoComplete="off" awalan="Rp" className="font-mono" value={nilai} onChange={(e) => setNilai(e.target.value)} galat={galat.nilai} />
        <Isian label="Catatan" name="catatan" required={false} maxLength={200} value={catatan} onChange={(e) => setCatatan(e.target.value)} galat={galat.catatan} kelasBungkus="sm:col-span-2" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Tombol type="submit" varian="kedua" tunda={tunda}>
          Catat setoran
        </Tombol>
        {kurang > 0 && (
          <Tombol varian="halus" onClick={() => setNilai(String(kurang))}>
            Isi kekurangan <span className="font-mono">{formatRupiah(kurang)}</span>
          </Tombol>
        )}
      </div>
    </form>
  );
}

/** Menghapus setoran yang salah catat, setelah ditanya dulu. */
export function HapusSetoran({ id, nilai, petugas }: { id: number; nilai: number; petugas: string }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [tanya, setTanya] = useState(false);
  const [tunda, mulai] = useTransition();
  return (
    <>
      <Tombol varian="bahaya-halus" ukuran="baris" ikon={<Trash2 size={16} strokeWidth={1.5} aria-hidden />} onClick={() => setTanya(true)}>
        <LabelRingkas>Hapus</LabelRingkas>
        <span className="sr-only">
          {" "}
          setoran {formatRupiah(nilai)} dari {petugas}
        </span>
      </Tombol>
      <Dialog
        terbuka={tanya}
        onTutup={() => setTanya(false)}
        judul={`Hapus setoran ${formatRupiah(nilai)}?`}
        keterangan={`Setoran dari ${petugas} ini dihapus dari hitungan kas. Penghapusannya tercatat di log audit.`}
        kaki={
          <>
            <Tombol varian="kedua" onClick={() => setTanya(false)}>
              Batal
            </Tombol>
            <Tombol
              varian="bahaya"
              tunda={tunda}
              onClick={() =>
                mulai(async () => {
                  const hasil = await aksiHapusSetoran(id).catch(() => null);
                  setTanya(false);
                  if (!hasil) return tampil("Tidak tersambung ke server. Coba lagi.", "gagal");
                  if (!hasil.ok) return tampil(hasil.pesan, "gagal");
                  tampil(hasil.data.pesan);
                  router.refresh();
                })
              }
            >
              Hapus setoran
            </Tombol>
          </>
        }
      />
    </>
  );
}

/** O-07: menutup hari. Selisih yang tersisa wajib dijelaskan. */
export function FormTutupHari({ tanggal, selisih, label }: { tanggal: string; selisih: number; label: string }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [penjelasan, setPenjelasan] = useState("");
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiTutupHari, {
    onBerhasil: (d) => {
      tampil(d.pesan);
      router.refresh();
    },
    // Angkanya bisa berubah sejak halaman dibuka (misalnya notifikasi gateway baru masuk).
    onGagal: () => router.refresh(),
  });

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        kirim({ tanggal, penjelasan: penjelasan || null });
      }}
    >
      <GalatForm pesan={pesan} />
      {selisih !== 0 ? (
        <AreaTeks
          label="Penjelasan selisih"
          name="penjelasan"
          required
          maxLength={500}
          value={penjelasan}
          onChange={(e) => setPenjelasan(e.target.value)}
          galat={galat.penjelasan}
          petunjuk={`Masih ada selisih ${formatRupiah(selisih)}. Tulis sebabnya dan tindak lanjutnya, minimal 10 karakter.`}
          kelasBungkus="max-w-2xl"
        />
      ) : (
        <Catatan jenis="baik">Uang di gateway, kas loket, dan sistem cocok. Hari ini bisa ditutup tanpa penjelasan.</Catatan>
      )}
      <div>
        <Tombol type="submit" tunda={tunda}>
          Tutup {label}
        </Tombol>
      </div>
    </form>
  );
}

export function TombolBukaHari({ tanggal, label }: { tanggal: string; label: string }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [tanya, setTanya] = useState(false);
  const [tunda, mulai] = useTransition();
  return (
    <>
      <Tombol varian="kedua" onClick={() => setTanya(true)}>
        Buka lagi
      </Tombol>
      <Dialog
        terbuka={tanya}
        onTutup={() => setTanya(false)}
        judul={`Buka lagi rekonsiliasi ${label}?`}
        keterangan="Setoran hari itu bisa diubah lagi, dan harinya perlu ditutup ulang. Pembukaan ini tercatat di log audit."
        kaki={
          <>
            <Tombol varian="kedua" onClick={() => setTanya(false)}>
              Batal
            </Tombol>
            <Tombol
              tunda={tunda}
              onClick={() =>
                mulai(async () => {
                  const hasil = await aksiBukaHari({ tanggal }).catch(() => null);
                  setTanya(false);
                  if (!hasil) return tampil("Tidak tersambung ke server. Coba lagi.", "gagal");
                  if (!hasil.ok) return tampil(hasil.pesan, "gagal");
                  tampil(hasil.data.pesan);
                  router.refresh();
                })
              }
            >
              Buka lagi
            </Tombol>
          </>
        }
      />
    </>
  );
}
