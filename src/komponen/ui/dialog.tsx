"use client";

import { X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { gabung } from "@/lib/kelas";

/**
 * Dialog modal memakai elemen <dialog> bawaan: fokus terkurung di dalamnya,
 * Escape menutup, dan pembaca layar mengenalinya tanpa pustaka tambahan.
 */
export function Dialog({
  terbuka,
  onTutup,
  judul,
  keterangan,
  children,
  kaki,
  lebar = "sedang",
}: {
  terbuka: boolean;
  onTutup: () => void;
  judul: string;
  keterangan?: ReactNode;
  children?: ReactNode;
  kaki?: ReactNode;
  lebar?: "sedang" | "lebar";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const idJudul = useId();
  const idKet = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (terbuka && !el.open) el.showModal();
    if (!terbuka && el.open) el.close();
  }, [terbuka]);

  // Next.js menyimpan halaman yang ditinggalkan dalam keadaan tersembunyi;
  // dialog yang masih terbuka harus ditutup supaya tidak muncul lagi saat kembali.
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      if (el?.open) el.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={idJudul}
      aria-describedby={keterangan ? idKet : undefined}
      onClose={onTutup}
      onClick={(e) => {
        // Klik di latar (di luar kotak) menutup dialog.
        if (e.target === ref.current) onTutup();
      }}
      className={gabung(
        "m-auto max-h-[calc(100dvh-4rem)] w-[calc(100vw-2rem)] overflow-y-auto rounded-panel border border-garis bg-permukaan p-0 shadow-apung",
        lebar === "lebar" ? "max-w-2xl" : "max-w-md",
      )}
    >
      {terbuka && (
        <div className="flex flex-col">
          <div className="flex items-start justify-between gap-4 px-5 pt-5 md:px-6">
            <div className="flex flex-col gap-1">
              <h2 id={idJudul} className="text-base font-medium text-tinta">
                {judul}
              </h2>
              {keterangan && (
                <div id={idKet} className="text-sm text-tinta-kedua">
                  {keterangan}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onTutup}
              aria-label="Tutup"
              className="-mr-2 -mt-1 inline-flex size-9 shrink-0 items-center justify-center rounded-kontrol text-tinta-redup transition-colors duration-150 ease-keluar hover:bg-timbul hover:text-tinta"
            >
              <X size={18} strokeWidth={1.75} aria-hidden />
            </button>
          </div>
          {children && <div className="px-5 pt-4 md:px-6">{children}</div>}
          {kaki && <div className="flex flex-col-reverse gap-2 px-5 pt-5 pb-5 sm:flex-row sm:justify-end md:px-6">{kaki}</div>}
          {!kaki && <div className="h-5" />}
        </div>
      )}
    </dialog>
  );
}
