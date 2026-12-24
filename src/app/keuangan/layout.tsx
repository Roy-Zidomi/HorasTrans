import type { Metadata } from "next";
import { KerangkaStaf } from "@/komponen/staf/kerangka";

export const metadata: Metadata = { title: { default: "Keuangan", template: "%s · Keuangan" }, robots: { index: false, follow: false } };

export default function TataLetakKeuangan({ children }: { children: React.ReactNode }) {
  return (
    <KerangkaStaf area="keuangan" beranda="/keuangan">
      {children}
    </KerangkaStaf>
  );
}
