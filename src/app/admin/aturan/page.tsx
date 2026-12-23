import type { Metadata } from "next";
import { Suspense } from "react";
import { Catatan } from "@/komponen/ui/status";
import { KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { formatTanggalJam } from "@/lib/waktu";
import { ambilAturan } from "@/server/layanan/aturan";
import { pilihanKota } from "@/server/layanan/kota";
import { wajibHalaman } from "@/server/sesi";
import { FormAturan } from "./form-aturan";

export const metadata: Metadata = { title: "Aturan layanan" };

async function Isi() {
  const aktor = await wajibHalaman("master:lihat", "/admin/aturan");
  // Kota nonaktif ikut dimuat: pengecualian lama yang memakainya harus tetap terlihat di form.
  const [{ aturan, masaJualKhusus }, kota] = await Promise.all([ambilAturan(aktor), pilihanKota(aktor, { termasukNonaktif: true })]);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Catatan jenis="info" judul="Aturan baru berlaku untuk pesanan baru">
        Terakhir diubah <span className="font-mono whitespace-nowrap">{formatTanggalJam(aturan.diubahPada)}</span>
      </Catatan>
      <FormAturan
        awal={{
          menitKunciKursi: aturan.menitKunciKursi,
          maksPesananBelumBayar: aturan.maksPesananBelumBayar,
          hariMasaJual: aturan.hariMasaJual,
          menitTutupPenjualanWeb: aturan.menitTutupPenjualanWeb,
          jamRefundAtas: aturan.jamRefundAtas,
          jamRefundBawah: aturan.jamRefundBawah,
          persenRefundAtas: aturan.persenRefundAtas,
          persenRefundTengah: aturan.persenRefundTengah,
          persenRefundBawah: aturan.persenRefundBawah,
          persenRefundDibatalkanPo: aturan.persenRefundDibatalkanPo,
        }}
        khusus={masaJualKhusus.map((m) => ({ kotaAsalId: m.kotaAsalId, kotaTujuanId: m.kotaTujuanId, hari: m.hari }))}
        kota={kota}
      />
    </div>
  );
}

export default function HalamanAturan() {
  return (
    <>
      <KepalaHalaman
        judul="Aturan layanan"
        keterangan="Angka yang mengatur kunci kursi, masa jual, batas penjualan web, dan refund. Aturannya tetap; hanya nilainya yang bisa diubah."
      />
      <Suspense fallback={<KerangkaForm isian={5} />}>
        <Isi />
      </Suspense>
    </>
  );
}
