import { NAMA_PO } from "@/lib/merek";
import { gabung } from "@/lib/kelas";

/** Tanda merek: tiga perhentian pada satu garis, perhentian terakhir terisi. Satu warna, tanpa efek. */
export function TandaMerek({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 12" width="28" height="12" fill="none" aria-hidden className={className}>
      <path d="M4 6h20" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="4" cy="6" r="2.75" fill="var(--color-permukaan)" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="14" cy="6" r="2.75" fill="var(--color-permukaan)" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="24" cy="6" r="3.5" fill="currentColor" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={gabung("inline-flex items-center gap-2.5 text-tinta", className)}>
      <TandaMerek className="text-aksen" />
      <span className="text-base leading-none font-semibold">{NAMA_PO}</span>
    </span>
  );
}
