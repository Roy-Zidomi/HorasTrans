import type { Metadata } from "next";
import { Suspense } from "react";
import { HalamanAkun } from "@/komponen/penumpang/halaman-akun";
import { KerangkaForm } from "@/komponen/ui/tata";

export const metadata: Metadata = { title: "Buat akun" };

export default function HalamanDaftar({ searchParams }: PageProps<"/daftar">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-sm">
          <KerangkaForm isian={4} />
        </div>
      }
    >
      <HalamanAkun mode="daftar" searchParams={searchParams} />
    </Suspense>
  );
}
