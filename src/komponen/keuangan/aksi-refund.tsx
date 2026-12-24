"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { aksiGagalkanRefund, aksiSelesaikanRefund } from "@/app/keuangan/aksi";
import { Dialog } from "@/komponen/ui/dialog";
import { AreaTeks, Isian, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Tombol } from "@/komponen/ui/tombol";
import { formatRupiah } from "@/lib/uang";

type Saluran = "transfer_bank" | "tunai" | "gateway";

/**
 * O-07: mencatat hasil pengiriman dana refund. Dananya dikirim di luar aplikasi (transfer,
 * tunai, atau dasbor gateway); di sini hanya dicatat salurannya dan nomor buktinya.
 */
export function AksiRefund({ id, kode, nilai, nama, kanal }: { id: string; kode: string; nilai: number; nama: string; kanal: "web" | "loket" }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [buka, setBuka] = useState<"selesai" | "gagal" | null>(null);
  const [saluran, setSaluran] = useState<Saluran>(kanal === "loket" ? "tunai" : "transfer_bank");
  const [bukti, setBukti] = useState("");
  const [catatan, setCatatan] = useState("");
  const tutup = () => {
    setBuka(null);
    setBukti("");
    setCatatan("");
  };
  const berhasil = (d: { pesan: string }) => {
    tutup();
    tampil(d.pesan);
    router.refresh();
  };
  // Hasil useKirim diurai per bagian: objeknya memuat ref form, dan ref tidak boleh dibaca saat render.
  const { kirim: kirimSelesai, tunda: tundaSelesai, galat: galatSelesai, pesan: pesanSelesai, refForm: formSelesai } = useKirim(aksiSelesaikanRefund, { onBerhasil: berhasil });
  const { kirim: kirimGagal, tunda: tundaGagal, galat: galatGagal, pesan: pesanGagal, refForm: formGagal } = useKirim(aksiGagalkanRefund, { onBerhasil: berhasil });

  return (
    <>
      <Tombol varian="kedua" ukuran="kecil" onClick={() => setBuka("selesai")}>
        Catat terkirim<span className="sr-only">: refund {kode}</span>
      </Tombol>
      <Tombol varian="halus" ukuran="kecil" onClick={() => setBuka("gagal")}>
        Gagal<span className="sr-only">: refund {kode}</span>
      </Tombol>

      <Dialog
        terbuka={buka === "selesai"}
        onTutup={tutup}
        judul={`Dana ${formatRupiah(nilai)} sudah dikirim?`}
        keterangan={`Refund pesanan ${kode} atas nama ${nama}. Setelah dicatat terkirim, refund ini tidak bisa diubah lagi dan penumpang diberi tahu.`}
      >
        <form
          method="post"
          ref={formSelesai}
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            kirimSelesai({ id, saluran, referensiBukti: bukti || null, catatan: catatan || null });
          }}
        >
          <GalatForm pesan={pesanSelesai} />
          <Pilihan label="Dana dikembalikan lewat" name="saluran" required value={saluran} onChange={(e) => setSaluran(e.target.value as Saluran)} galat={galatSelesai.saluran}>
            <option value="transfer_bank">Transfer bank</option>
            <option value="tunai">Uang tunai</option>
            <option value="gateway">Gateway pembayaran</option>
          </Pilihan>
          <Isian
            label={saluran === "gateway" ? "Id refund di gateway" : "Nomor bukti transfer"}
            name="referensiBukti"
            required={saluran !== "tunai"}
            maxLength={80}
            autoComplete="off"
            className="font-mono"
            value={bukti}
            onChange={(e) => setBukti(e.target.value)}
            galat={galatSelesai.referensiBukti}
            petunjuk={saluran === "tunai" ? "Boleh diisi nomor kuitansi." : undefined}
          />
          <Isian label="Catatan" name="catatan" required={false} maxLength={200} value={catatan} onChange={(e) => setCatatan(e.target.value)} galat={galatSelesai.catatan} />
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Tombol varian="kedua" onClick={tutup}>
              Batal
            </Tombol>
            <Tombol type="submit" tunda={tundaSelesai}>
              Catat terkirim
            </Tombol>
          </div>
        </form>
      </Dialog>

      <Dialog terbuka={buka === "gagal"} onTutup={tutup} judul="Pengiriman dana gagal?" keterangan={`Refund ${formatRupiah(nilai)} pesanan ${kode} tetap ada di daftar belum dikirim dan bisa dicoba lagi.`}>
        <form
          method="post"
          ref={formGagal}
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            kirimGagal({ id, catatan });
          }}
        >
          <GalatForm pesan={pesanGagal} />
          <AreaTeks label="Apa yang membuatnya gagal" name="catatan" required maxLength={200} value={catatan} onChange={(e) => setCatatan(e.target.value)} galat={galatGagal.catatan} placeholder="Rekening ditolak bank, menunggu nomor rekening baru" />
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Tombol varian="kedua" onClick={tutup}>
              Batal
            </Tombol>
            <Tombol type="submit" tunda={tundaGagal}>
              Tandai gagal
            </Tombol>
          </div>
        </form>
      </Dialog>
    </>
  );
}
