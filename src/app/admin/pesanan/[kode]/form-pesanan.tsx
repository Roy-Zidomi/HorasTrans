"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/komponen/ui/dialog";
import { Isian } from "@/komponen/ui/isian";
import { GalatForm, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Tombol } from "@/komponen/ui/tombol";
import { formatRupiah } from "@/lib/uang";
import { aksiBatalkanPesanan, aksiUbahKontak, aksiUbahNama } from "../aksi";

const PETUNJUK_ALASAN = "Tercatat di riwayat pesanan dan log audit.";

/** Pesanan › Ubah: kontak pemesan. Tautan tiket lama mati dan e-tiket dikirim ke kontak baru. */
export function FormKontak({ kode, awal, wajibEmail, terbit }: { kode: string; awal: { nama: string; email: string; telepon: string }; wajibEmail: boolean; terbit: boolean }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [alasan, setAlasan] = useState("");
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiUbahKontak, {
    onBerhasil: (d) => {
      setAlasan("");
      tampil(d.pesan);
      router.refresh();
    },
  });

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        kirim({ kode, namaPemesan: data.get("namaPemesan"), email: data.get("email"), telepon: data.get("telepon"), alasan });
      }}
    >
      <GalatForm pesan={pesan} />
      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
        <Isian label="Nama pemesan" name="namaPemesan" required maxLength={80} defaultValue={awal.nama} galat={galat.namaPemesan} autoComplete="off" kelasBungkus="sm:col-span-2" />
        <Isian
          label="Email"
          name="email"
          type="email"
          inputMode="email"
          required={wajibEmail}
          maxLength={254}
          defaultValue={awal.email}
          galat={galat.email}
          autoComplete="off"
          petunjuk={wajibEmail ? undefined : "Boleh kosong untuk pembeli loket."}
        />
        <Isian label="Nomor telepon" name="telepon" type="tel" inputMode="tel" required maxLength={20} defaultValue={awal.telepon} galat={galat.telepon} autoComplete="off" petunjuk="Nomor WhatsApp, misalnya 0812 3456 7890." />
        <Isian label="Alasan ubah kontak" name="alasan" required maxLength={200} value={alasan} onChange={(e) => setAlasan(e.target.value)} galat={galat.alasan} petunjuk={PETUNJUK_ALASAN} placeholder="Nomor salah ketik saat memesan" kelasBungkus="sm:col-span-2" />
      </div>
      {terbit && <p className="text-sm text-tinta-kedua">Tautan tiket yang sudah dikirim ke kontak lama tidak berlaku lagi, dan e-tiket dikirim ke kontak yang baru.</p>}
      <div>
        <Tombol type="submit" varian="kedua" tunda={tunda}>
          Simpan kontak
        </Tombol>
      </div>
    </form>
  );
}

/** Pesanan › Ubah: nama penumpang pada tiket yang masih berlaku. QR tidak berubah. */
export function FormNama({ kode, tiket }: { kode: string; tiket: { id: string; kursi: string; nama: string }[] }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [alasan, setAlasan] = useState("");
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiUbahNama, {
    onBerhasil: (d) => {
      setAlasan("");
      tampil(d.pesan);
      router.refresh();
    },
  });

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        kirim({ kode, penumpang: tiket.map((t) => ({ tiketId: t.id, nama: data.get(`nama-${t.id}`) })), alasan });
      }}
    >
      <GalatForm pesan={pesan} />
      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
        {tiket.map((t, i) => (
          <Isian key={t.id} label={`Penumpang kursi ${t.kursi}`} name={`nama-${t.id}`} required maxLength={80} defaultValue={t.nama} galat={galat[`penumpang.${i}.nama`]} autoComplete="off" />
        ))}
        <Isian label="Alasan ubah nama" name="alasan" required maxLength={200} value={alasan} onChange={(e) => setAlasan(e.target.value)} galat={galat.alasan} petunjuk={PETUNJUK_ALASAN} placeholder="Salah ketik nama" kelasBungkus="sm:col-span-2" />
      </div>
      <div>
        <Tombol type="submit" varian="kedua" tunda={tunda}>
          Simpan nama
        </Tombol>
      </div>
    </form>
  );
}

/** Pesanan › Hapus: tidak ada. Pesanan dibatalkan dengan alasan, dengan aturan refund yang sama dengan penumpang. */
export function FormBatalStaf({ kode, sudahDibayar, nilai, persen, dasar, keterangan, kursi }: { kode: string; sudahDibayar: boolean; nilai: number; persen: number; dasar: number; keterangan: string; kursi: string }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [alasan, setAlasan] = useState("");
  const [tanya, setTanya] = useState(false);
  const { kirim, tunda, galat, pesan, refForm, bersihkan } = useKirim(aksiBatalkanPesanan, {
    onBerhasil: (d) => {
      setTanya(false);
      tampil(d.pesan);
      router.refresh();
    },
    onGagal: () => {
      setTanya(false);
      // Nilai refund bisa berubah selagi halaman terbuka (melewati batas 48 atau 24 jam).
      router.refresh();
    },
  });

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        bersihkan();
        setTanya(true);
      }}
    >
      <GalatForm pesan={pesan} />
      <p className="text-sm text-tinta-kedua">
        {sudahDibayar ? (
          <>
            Refund sekarang <span data-uji="nilai-refund" className="font-mono font-medium text-tinta">{formatRupiah(nilai)}</span>: {persen}% dari <span className="font-mono">{formatRupiah(dasar)}</span> · {keterangan}
          </>
        ) : (
          "Pesanan ini belum dibayar. Kursinya dilepas dan tidak ada dana yang dikembalikan."
        )}
      </p>
      <Isian label="Alasan pembatalan" name="alasan" required maxLength={200} value={alasan} onChange={(e) => setAlasan(e.target.value)} galat={galat.alasan} petunjuk={PETUNJUK_ALASAN} placeholder="Pemesan minta dibatalkan lewat telepon" kelasBungkus="max-w-xl" />
      <div>
        <Tombol type="submit" varian="bahaya">
          Batalkan pesanan
        </Tombol>
      </div>

      <Dialog
        terbuka={tanya}
        onTutup={() => setTanya(false)}
        judul={`Batalkan pesanan ${kode}?`}
        keterangan="Pesanan yang sudah dibatalkan tidak bisa dihidupkan lagi."
        kaki={
          <>
            <Tombol varian="kedua" onClick={() => setTanya(false)}>
              Jangan batalkan
            </Tombol>
            <Tombol varian="bahaya" tunda={tunda} onClick={() => kirim({ kode, nilaiDisetujui: nilai, alasan })}>
              Batalkan pesanan
            </Tombol>
          </>
        }
      >
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-tinta-kedua">
          <li>
            Kursi <span className="font-mono text-tinta">{kursi}</span> dilepas dan bisa dijual lagi. Kode QR tiketnya tidak berlaku.
          </li>
          {sudahDibayar && (
            <li>
              {nilai > 0 ? (
                <>
                  Refund <span className="font-mono text-tinta">{formatRupiah(nilai)}</span> masuk ke daftar bagian keuangan untuk dikirim.
                </>
              ) : (
                "Tidak ada dana yang dikembalikan menurut aturan refund."
              )}
            </li>
          )}
        </ul>
      </Dialog>
    </form>
  );
}
