"use client";

import { CircleAlert, CircleCheck, X } from "lucide-react";
import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from "react";

type Jenis = "berhasil" | "gagal";
type Butir = { id: number; jenis: Jenis; pesan: string };

const Konteks = createContext<{ tampil: (pesan: string, jenis?: Jenis) => void } | null>(null);

const LAMA_TAMPIL_MS = 6000;

/** Pemberitahuan singkat setelah aksi. Diumumkan ke pembaca layar lewat aria-live. */
export function PenyediaPemberitahuan({ children }: { children: ReactNode }) {
  const [butir, setButir] = useState<Butir[]>([]);
  const urut = useRef(0);

  const tutup = useCallback((id: number) => setButir((b) => b.filter((x) => x.id !== id)), []);
  const tampil = useCallback(
    (pesan: string, jenis: Jenis = "berhasil") => {
      const id = ++urut.current;
      setButir((b) => [...b.slice(-2), { id, jenis, pesan }]);
      // Galat tetap tampil sampai ditutup; kabar berhasil hilang sendiri.
      if (jenis === "berhasil") window.setTimeout(() => tutup(id), LAMA_TAMPIL_MS);
    },
    [tutup],
  );
  const nilai = useMemo(() => ({ tampil }), [tampil]);

  return (
    <Konteks value={nilai}>
      {children}
      <div aria-live="polite" aria-atomic="false" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:items-end">
        {butir.map((b) => (
          <div
            key={b.id}
            role={b.jenis === "gagal" ? "alert" : "status"}
            className="pointer-events-auto flex w-full max-w-sm animate-masuk items-start gap-3 rounded-kartu border border-garis bg-permukaan px-4 py-3 text-sm shadow-apung"
          >
            {b.jenis === "berhasil" ? (
              <CircleCheck size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-aksen" aria-hidden />
            ) : (
              <CircleAlert size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-bahaya" aria-hidden />
            )}
            <p className="min-w-0 flex-1 text-tinta">{b.pesan}</p>
            <button
              type="button"
              onClick={() => tutup(b.id)}
              aria-label="Tutup pemberitahuan"
              className="-mr-1.5 -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-kontrol text-tinta-redup transition-colors duration-150 ease-keluar hover:bg-timbul hover:text-tinta"
            >
              <X size={16} strokeWidth={1.75} aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </Konteks>
  );
}

export function usePemberitahuan() {
  const k = use(Konteks);
  if (!k) throw new Error("usePemberitahuan dipakai di luar PenyediaPemberitahuan.");
  return k;
}
