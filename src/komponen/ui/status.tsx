import { Ban, CircleCheck, CircleSlash, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { gabung } from "@/lib/kelas";

export type JenisStatus = "aktif" | "nonaktif" | "batal" | "waspada" | "info";

const TAMPILAN: Record<JenisStatus, { ikon: LucideIcon; warnaIkon: string; warnaTeks: string }> = {
  aktif: { ikon: CircleCheck, warnaIkon: "text-aksen", warnaTeks: "text-tinta" },
  nonaktif: { ikon: CircleSlash, warnaIkon: "text-tinta-redup", warnaTeks: "text-tinta-kedua" },
  batal: { ikon: Ban, warnaIkon: "text-bahaya", warnaTeks: "text-bahaya" },
  waspada: { ikon: TriangleAlert, warnaIkon: "text-waspada", warnaTeks: "text-waspada" },
  info: { ikon: Info, warnaIkon: "text-tinta-redup", warnaTeks: "text-tinta-kedua" },
};

/** Status selalu berupa ikon dan teks, tidak pernah warna saja. */
export function Status({
  jenis,
  children,
  className,
  lipat = false,
}: {
  jenis: JenisStatus;
  children: ReactNode;
  className?: string;
  /** Izinkan teks panjang turun ke baris berikutnya. */
  lipat?: boolean;
}) {
  const { ikon: Ikon, warnaIkon, warnaTeks } = TAMPILAN[jenis];
  return (
    <span className={gabung("inline-flex gap-1.5 align-middle text-sm", lipat ? "items-start" : "items-center whitespace-nowrap", warnaTeks, className)}>
      <Ikon size={16} strokeWidth={1.75} className={gabung("shrink-0", lipat && "mt-0.5", warnaIkon)} aria-hidden />
      {children}
    </span>
  );
}

export function StatusAktif({ aktif }: { aktif: boolean }) {
  return <Status jenis={aktif ? "aktif" : "nonaktif"}>{aktif ? "Aktif" : "Nonaktif"}</Status>;
}

const WARNA_CATATAN: Record<"info" | "waspada" | "bahaya" | "baik", { kotak: string; ikon: LucideIcon; warnaIkon: string }> = {
  info: { kotak: "border-garis bg-timbul text-tinta-kedua", ikon: Info, warnaIkon: "text-tinta-redup" },
  waspada: { kotak: "border-waspada/25 bg-waspada-lembut text-waspada", ikon: TriangleAlert, warnaIkon: "text-waspada" },
  bahaya: { kotak: "border-bahaya/25 bg-bahaya-lembut text-bahaya", ikon: TriangleAlert, warnaIkon: "text-bahaya" },
  baik: { kotak: "border-aksen/25 bg-aksen-lembut text-aksen-tua", ikon: CircleCheck, warnaIkon: "text-aksen" },
};

/** Kotak catatan di dalam halaman: penjelasan, peringatan, atau galat. */
export function Catatan({
  jenis = "info",
  judul,
  children,
  className,
  peran,
}: {
  jenis?: keyof typeof WARNA_CATATAN;
  judul?: string;
  children?: ReactNode;
  className?: string;
  peran?: "alert" | "status";
}) {
  const { kotak, ikon: Ikon, warnaIkon } = WARNA_CATATAN[jenis];
  return (
    <div role={peran} className={gabung("flex gap-3 rounded-kontrol border px-4 py-3 text-sm", kotak, className)}>
      <Ikon size={18} strokeWidth={1.75} className={gabung("mt-0.5 shrink-0", warnaIkon)} aria-hidden />
      <div className="flex min-w-0 flex-col gap-1">
        {judul && <p className="font-medium">{judul}</p>}
        {children && <div className="[&_a]:underline [&_a]:underline-offset-2">{children}</div>}
      </div>
    </div>
  );
}
