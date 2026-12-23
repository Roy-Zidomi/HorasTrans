import type { ReactNode } from "react";
import { PasanganKota } from "@/komponen/merek/garis-rute";
import { gabung } from "@/lib/kelas";
import { formatDurasi, formatJam, formatTanggalPanjang, tanggalWib } from "@/lib/waktu";

export type DataRuas = {
  kotaNaik: string;
  kotaTurun: string;
  /** Jam berangkat di kota naik dan jam tiba di kota turun. */
  berangkatPada: Date;
  tibaPada: Date;
  lewatHari: number;
  menitTempuh: number;
  kelas: string;
};

/**
 * Ringkasan satu ruas: kota naik dan turun, tanggal, jam, dan kelas. Dipakai di setiap langkah
 * pemesanan supaya penumpang selalu melihat perjalanan mana yang sedang dipesannya.
 */
export function RingkasRuas({ ruas, judul = false, tambahan, className }: { ruas: DataRuas; judul?: boolean; tambahan?: ReactNode; className?: string }) {
  const Kepala = judul ? "h1" : "p";
  return (
    <div className={gabung("flex flex-col gap-1", className)}>
      <Kepala className={judul ? "text-judul font-medium text-tinta" : "text-base font-medium text-tinta"}>
        <PasanganKota asal={ruas.kotaNaik} tujuan={ruas.kotaTurun} />
      </Kepala>
      <p className="text-tinta-kedua">{formatTanggalPanjang(tanggalWib(ruas.berangkatPada))}</p>
      <p className="text-tinta-kedua">
        <span className="font-mono text-tinta">
          {formatJam(ruas.berangkatPada)}–{formatJam(ruas.tibaPada)}
        </span>{" "}
        WIB{ruas.lewatHari > 0 ? `, tiba +${ruas.lewatHari} hari` : ""} · {formatDurasi(ruas.menitTempuh)} · {ruas.kelas}
      </p>
      {tambahan}
    </div>
  );
}
