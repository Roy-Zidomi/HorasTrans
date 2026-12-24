import type { Metadata } from "next";
import { PindaiLuring } from "@/komponen/luring/pindai-luring";

/**
 * O-06: pindai tanpa sinyal. Halaman ini statis dan sengaja di luar area /kru: ia harus bisa
 * dibuka dari simpanan ponsel tanpa server, jadi tidak boleh bergantung pada sesi saat dimuat.
 * Halamannya sendiri tidak memuat data apa pun; manifes hanya diberikan server kepada kru yang
 * ditugaskan (GET /kru/perjalanan/[id]/luring) dan sesudah itu tersimpan di ponsel.
 */
export const metadata: Metadata = { title: "Pindai tanpa sinyal", robots: { index: false, follow: false } };

export default function HalamanLuring() {
  return <PindaiLuring />;
}
