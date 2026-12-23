import type { ReactNode } from "react";
import { gabung } from "@/lib/kelas";

export type Perhentian = {
  nama: string;
  /** Jam tiba dan berangkat yang sudah ditulis, misalnya "08.00". */
  tiba?: string | null;
  berangkat?: string | null;
  /** Selisih hari dari keberangkatan pertama, untuk penanda "+1 hari". */
  lewatHari?: number;
  /** Catatan kecil di bawah nama, misalnya "singgah 30 mnt". */
  catatan?: ReactNode;
};

function Titik({ ujung }: { ujung: boolean }) {
  return (
    <span
      aria-hidden
      className={gabung("relative z-10 block size-3 shrink-0 rounded-full border-2 border-aksen", ujung ? "bg-aksen" : "bg-permukaan")}
    />
  );
}

function Jam({ p }: { p: Perhentian }) {
  if (!p.tiba && !p.berangkat) return null;
  const beda = p.tiba && p.berangkat && p.tiba !== p.berangkat;
  return (
    <span className="font-mono text-sm text-tinta">
      {beda ? (
        <>
          <span className="text-tinta-redup">{p.tiba}</span>
          <span className="text-tinta-redup"> / </span>
          {p.berangkat}
        </>
      ) : (
        (p.berangkat ?? p.tiba)
      )}
      {p.lewatHari ? <span className="ml-1 font-sans text-xs text-waspada">+{p.lewatHari} hari</span> : null}
    </span>
  );
}

/**
 * Garis rute: ciri khas antarmuka Horas Trans. Kota digambar sebagai titik pada satu garis,
 * kota ujung terisi, kota singgah berlubang. Dipakai di mana pun urutan kota ditampilkan.
 * `datar` hanya berlaku mulai layar sedang; di ponsel selalu tegak.
 */
export function GarisRute({ perhentian, datar = false, className }: { perhentian: Perhentian[]; datar?: boolean; className?: string }) {
  const akhir = perhentian.length - 1;
  return (
    <ol
      className={gabung("flex flex-col", datar && "md:grid md:gap-0", className)}
      style={datar ? { gridTemplateColumns: `repeat(${Math.max(akhir, 1)}, minmax(0, 1fr)) auto` } : undefined}
    >
      {perhentian.map((p, i) => (
        <li key={`${p.nama}-${i}`} className={gabung("relative flex gap-3 pb-5 last:pb-0", datar && "md:flex-col md:gap-2 md:pb-0")}>
          {/* Garis penghubung ke kota berikutnya */}
          {i < akhir && (
            <span
              aria-hidden
              className={gabung("absolute top-3 bottom-0 left-1.25 w-0.5 bg-aksen/30", datar && "md:top-1.25 md:right-0 md:bottom-auto md:left-3 md:h-0.5 md:w-auto")}
            />
          )}
          <span className={gabung("mt-1.25 flex", datar && "md:mt-0")}>
            <Titik ujung={i === 0 || i === akhir} />
          </span>
          <span className={gabung("flex min-w-0 flex-col", datar && "md:pr-4")}>
            <span className="text-sm font-medium text-tinta">{p.nama}</span>
            <Jam p={p} />
            {p.catatan && <span className="text-xs text-tinta-redup">{p.catatan}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Pasangan asal dan tujuan dengan penghubung garis rute kecil, pengganti panah. */
export function PasanganKota({ asal, tujuan, className }: { asal: string; tujuan: string; className?: string }) {
  return (
    <span className={gabung("inline-flex flex-wrap items-center gap-x-2", className)}>
      <span>{asal}</span>
      <span aria-hidden className="inline-flex items-center">
        <span className="size-1.5 rounded-full border border-aksen" />
        <span className="h-px w-4 bg-aksen/50" />
        <span className="size-1.5 rounded-full bg-aksen" />
      </span>
      <span className="sr-only">ke</span>
      <span>{tujuan}</span>
    </span>
  );
}

/** Urutan kota dalam satu baris, dengan penghubung garis rute kecil. Untuk daftar dan ringkasan. */
export function UrutanKota({ kota, className }: { kota: string[]; className?: string }) {
  return (
    <span className={gabung("inline-flex flex-wrap items-center gap-x-2 gap-y-1", className)}>
      {kota.map((nama, i) => (
        <span key={`${nama}-${i}`} className="inline-flex items-center gap-2">
          {i > 0 && (
            <span aria-hidden className="inline-flex items-center">
              <span className="h-px w-3 bg-aksen/50" />
              <span className={gabung("size-1.5 rounded-full border border-aksen", i === kota.length - 1 && "bg-aksen")} />
            </span>
          )}
          {i > 0 && <span className="sr-only">lalu</span>}
          <span>{nama}</span>
        </span>
      ))}
    </span>
  );
}
