import type { Metadata } from "next";
import { Suspense } from "react";
import { HalamanAkun } from "@/komponen/penumpang/halaman-akun";
import { KerangkaForm } from "@/komponen/ui/tata";

export const metadata: Metadata = { title: "Masuk" };

export default function HalamanMasuk({ searchParams }: PageProps<"/masuk">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-sm">
          <KerangkaForm isian={2} />
        </div>
      }
    >
      <HalamanAkun mode="masuk" searchParams={searchParams} />
    </Suspense>
  );
}
