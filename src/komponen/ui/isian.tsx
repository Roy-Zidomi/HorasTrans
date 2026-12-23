"use client";

import { ChevronDown, CircleAlert } from "lucide-react";
import { useId, type ComponentProps, type ReactNode } from "react";
import { gabung } from "@/lib/kelas";

const KOTAK =
  "block w-full rounded-kontrol border border-garis-isian bg-permukaan px-3 text-base text-tinta md:text-sm " +
  "placeholder:text-tinta-redup transition-colors duration-150 ease-keluar hover:border-tinta-kedua " +
  "disabled:bg-timbul disabled:text-tinta-redup aria-invalid:border-bahaya";

type Bingkai = {
  label: string;
  /** Kalimat bantuan di bawah label. */
  petunjuk?: ReactNode;
  /** Pesan galat dari server untuk isian ini. */
  galat?: string[];
  /** Menyembunyikan label secara visual (tetap terbaca pembaca layar). */
  labelTersembunyi?: boolean;
  kelasBungkus?: string;
};

function Pembungkus({
  id,
  label,
  petunjuk,
  galat,
  labelTersembunyi,
  wajib,
  kelasBungkus,
  children,
}: Bingkai & { id: string; wajib?: boolean; children: ReactNode }) {
  return (
    <div className={gabung("flex flex-col gap-1.5", kelasBungkus)}>
      <label htmlFor={id} className={gabung("text-sm font-medium text-tinta", labelTersembunyi && "sr-only")}>
        {label}
        {wajib === false && <span className="font-normal text-tinta-redup"> (opsional)</span>}
      </label>
      {children}
      {petunjuk && !galat?.length && (
        <p id={`${id}-petunjuk`} className="text-sm text-tinta-kedua">
          {petunjuk}
        </p>
      )}
      {galat?.length ? (
        <p id={`${id}-galat`} className="flex items-start gap-1.5 text-sm text-bahaya">
          <CircleAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />
          <span>{galat.join(" ")}</span>
        </p>
      ) : null}
    </div>
  );
}

function atributBantu(id: string, petunjuk: ReactNode, galat?: string[]) {
  const salah = Boolean(galat?.length);
  return {
    "aria-invalid": salah || undefined,
    "aria-describedby": salah ? `${id}-galat` : petunjuk ? `${id}-petunjuk` : undefined,
  };
}

type PropsIsian = Omit<ComponentProps<"input">, "id"> & Bingkai & { awalan?: ReactNode; akhiran?: ReactNode };

/** Isian teks berlabel. Pesan galat tersambung lewat aria-describedby. */
export function Isian({ label, petunjuk, galat, labelTersembunyi, kelasBungkus, className, awalan, akhiran, required, ...lain }: PropsIsian) {
  const id = useId();
  const isian = (
    <input
      id={id}
      required={required}
      className={gabung(KOTAK, "h-11 md:h-10", awalan ? "pl-10" : "", akhiran ? "pr-12" : "", className)}
      {...atributBantu(id, petunjuk, galat)}
      {...lain}
    />
  );
  return (
    <Pembungkus id={id} label={label} petunjuk={petunjuk} galat={galat} labelTersembunyi={labelTersembunyi} wajib={required} kelasBungkus={kelasBungkus}>
      {awalan || akhiran ? (
        <div className="relative">
          {awalan && (
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-tinta-redup">{awalan}</span>
          )}
          {isian}
          {akhiran && (
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-tinta-redup">{akhiran}</span>
          )}
        </div>
      ) : (
        isian
      )}
    </Pembungkus>
  );
}

type PropsArea = Omit<ComponentProps<"textarea">, "id"> & Bingkai;

export function AreaTeks({ label, petunjuk, galat, labelTersembunyi, kelasBungkus, className, required, rows = 3, ...lain }: PropsArea) {
  const id = useId();
  return (
    <Pembungkus id={id} label={label} petunjuk={petunjuk} galat={galat} labelTersembunyi={labelTersembunyi} wajib={required} kelasBungkus={kelasBungkus}>
      <textarea id={id} rows={rows} required={required} className={gabung(KOTAK, "py-2.5", className)} {...atributBantu(id, petunjuk, galat)} {...lain} />
    </Pembungkus>
  );
}

type PropsPilihan = Omit<ComponentProps<"select">, "id"> & Bingkai;

/** Pilihan bawaan peramban: paling mudah dipakai di ponsel dan pembaca layar. */
export function Pilihan({ label, petunjuk, galat, labelTersembunyi, kelasBungkus, className, required, children, ...lain }: PropsPilihan) {
  const id = useId();
  return (
    <Pembungkus id={id} label={label} petunjuk={petunjuk} galat={galat} labelTersembunyi={labelTersembunyi} wajib={required} kelasBungkus={kelasBungkus}>
      <div className="relative">
        <select
          id={id}
          required={required}
          className={gabung(KOTAK, "h-11 appearance-none pr-9 md:h-10", className)}
          {...atributBantu(id, petunjuk, galat)}
          {...lain}
        >
          {children}
        </select>
        <ChevronDown size={16} strokeWidth={1.75} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-tinta-redup" aria-hidden />
      </div>
    </Pembungkus>
  );
}

type PropsCentang = Omit<ComponentProps<"input">, "type" | "id"> & { label: ReactNode; petunjuk?: ReactNode };

export function KotakCentang({ label, petunjuk, className, ...lain }: PropsCentang) {
  const id = useId();
  return (
    <div className={gabung("flex items-start gap-3", className)}>
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 cursor-pointer rounded border border-garis-isian accent-tinta"
        aria-describedby={petunjuk ? `${id}-petunjuk` : undefined}
        {...lain}
      />
      <div className="flex flex-col gap-0.5">
        <label htmlFor={id} className="cursor-pointer text-badan text-tinta">
          {label}
        </label>
        {petunjuk && (
          <p id={`${id}-petunjuk`} className="text-sm text-tinta-kedua">
            {petunjuk}
          </p>
        )}
      </div>
    </div>
  );
}
