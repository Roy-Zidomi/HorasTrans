import type { Metadata } from "next";
import { KerangkaStaf } from "@/komponen/staf/kerangka";

export const metadata: Metadata = { title: { default: "Kru", template: "%s · Kru" }, robots: { index: false, follow: false } };

export default function TataLetakKru({ children }: { children: React.ReactNode }) {
  return (
    <KerangkaStaf area="kru" beranda="/kru">
      {children}
    </KerangkaStaf>
  );
}
