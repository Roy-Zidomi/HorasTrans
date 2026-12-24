import type { Metadata } from "next";
import { KerangkaStaf } from "@/komponen/staf/kerangka";

export const metadata: Metadata = { title: { default: "Loket", template: "%s · Loket" }, robots: { index: false, follow: false } };

export default function TataLetakLoket({ children }: { children: React.ReactNode }) {
  return (
    <KerangkaStaf area="loket" beranda="/loket">
      {children}
    </KerangkaStaf>
  );
}
