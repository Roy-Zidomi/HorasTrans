import type { ComponentProps } from "react";
import { gabung } from "@/lib/kelas";

/**
 * Tabel data. Di ponsel, kolom pelengkap disembunyikan (`hidden md:table-cell`)
 * dan isinya diringkas di sel pertama, supaya tidak perlu menggeser ke samping.
 */
export function Tabel({ keterangan, className, children, ...lain }: ComponentProps<"table"> & { keterangan: string }) {
  return (
    <div className="overflow-x-auto rounded-kartu border border-garis bg-permukaan">
      <table className={gabung("w-full border-collapse text-left text-sm", className)} {...lain}>
        <caption className="sr-only">{keterangan}</caption>
        {children}
      </table>
    </div>
  );
}

export function Th({ className, children, ...lain }: ComponentProps<"th">) {
  return (
    <th
      scope="col"
      className={gabung("h-10 border-b border-garis bg-timbul/60 px-4 text-xs font-medium whitespace-nowrap text-tinta-kedua", className)}
      {...lain}
    >
      {children}
    </th>
  );
}

export function Tr({ className, children, ...lain }: ComponentProps<"tr">) {
  return (
    <tr className={gabung("border-b border-garis transition-colors duration-150 ease-keluar last:border-b-0 hover:bg-timbul/50", className)} {...lain}>
      {children}
    </tr>
  );
}

export function Td({ className, children, ...lain }: ComponentProps<"td">) {
  return (
    <td className={gabung("px-4 py-3 align-middle text-tinta", className)} {...lain}>
      {children}
    </td>
  );
}

/** Sel aksi di ujung kanan baris. */
export function TdAksi({ className, children, ...lain }: ComponentProps<"td">) {
  return (
    <td className={gabung("px-2 py-2 text-right align-middle whitespace-nowrap", className)} {...lain}>
      <div className="flex items-center justify-end gap-1">{children}</div>
    </td>
  );
}
