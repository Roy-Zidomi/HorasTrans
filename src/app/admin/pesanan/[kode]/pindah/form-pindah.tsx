"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/komponen/ui/dialog";
import { Isian, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Tombol } from "@/komponen/ui/tombol";
import { aksiPindahkan } from "../../aksi";

type Penumpang = { tiketId: string; nama: string; kursiLama: string };

/** Pesanan › Ubah jadwal: satu kursi kosong di keberangkatan tujuan untuk tiap penumpang, lalu alasan. */
export function FormPindah({ kode, perjalananId, tujuan, penumpang, kosong }: { kode: string; perjalananId: number; tujuan: string; penumpang: Penumpang[]; kosong: string[] }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  // Nomor kursi yang sama dipilihkan lebih dulu bila masih kosong di keberangkatan tujuan.
  const [kursi, setKursi] = useState<Record<string, string>>(() => {
    const awal: Record<string, string> = {};
    for (const p of penumpang) if (kosong.includes(p.kursiLama)) awal[p.tiketId] = p.kursiLama;
    return awal;
  });
  const [alasan, setAlasan] = useState("");
  const [tanya, setTanya] = useState(false);
  const { kirim, tunda, galat, pesan, refForm, bersihkan } = useKirim(aksiPindahkan, {
    onBerhasil: (d) => {
      setTanya(false);
      tampil(d.pesan);
      router.push(`/admin/pesanan/${kode}`);
      router.refresh();
    },
    onGagal: () => {
      setTanya(false);
      // Kursi bisa terjual selagi halaman terbuka: muat ulang daftar kursi kosong.
      router.refresh();
    },
  });
  const dipakai = Object.values(kursi);
  const lengkap = penumpang.every((p) => kursi[p.tiketId]);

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
      <GalatForm pesan={pesan ?? galat.kursi?.[0] ?? galat.perjalananId?.[0] ?? null} />
      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
        {penumpang.map((p) => (
          <Pilihan
            key={p.tiketId}
            label={`Kursi baru untuk ${p.nama}`}
            name={`kursi-${p.tiketId}`}
            required
            value={kursi[p.tiketId] ?? ""}
            onChange={(e) => setKursi((k) => ({ ...k, [p.tiketId]: e.target.value }))}
            petunjuk={`Kursi sekarang ${p.kursiLama}.`}
          >
            <option value="">Pilih kursi</option>
            {kosong.map((n) => (
              <option key={n} value={n} disabled={dipakai.includes(n) && kursi[p.tiketId] !== n}>
                {n}
              </option>
            ))}
          </Pilihan>
        ))}
        <Isian label="Alasan" name="alasan" required maxLength={200} value={alasan} onChange={(e) => setAlasan(e.target.value)} galat={galat.alasan} petunjuk="Ikut dikirim ke penumpang dan tercatat di log audit." placeholder="Penumpang minta berangkat siang" kelasBungkus="sm:col-span-2" />
      </div>
      <div>
        <Tombol type="submit" disabled={!lengkap}>
          Pindahkan pesanan
        </Tombol>
      </div>

      <Dialog
        terbuka={tanya}
        onTutup={() => setTanya(false)}
        judul={`Pindahkan pesanan ${kode}?`}
        kaki={
          <>
            <Tombol varian="kedua" onClick={() => setTanya(false)}>
              Batal
            </Tombol>
            <Tombol tunda={tunda} onClick={() => kirim({ kode, perjalananId, kursi: penumpang.map((p) => ({ tiketId: p.tiketId, nomor: kursi[p.tiketId] ?? "" })), alasan })}>
              Pindahkan
            </Tombol>
          </>
        }
      >
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-tinta-kedua">
          <li>
            <span className="font-mono text-tinta">{penumpang.length}</span> tiket pindah ke {tujuan}, kursi <span className="font-mono text-tinta">{penumpang.map((p) => kursi[p.tiketId]).join(", ")}</span>.
          </li>
          <li>Pemesan diberi tahu lewat email dan WhatsApp. Kode QR tetap sama.</li>
          <li>Kursi lama dilepas dan bisa dijual lagi. Harga yang sudah dibayar tidak berubah.</li>
        </ul>
      </Dialog>
    </form>
  );
}
