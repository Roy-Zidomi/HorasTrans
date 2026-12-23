"use client";

import { Mail, MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { aksiKirimUlang } from "@/app/(penumpang)/aksi";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Tombol } from "@/komponen/ui/tombol";

type Kanal = "email" | "whatsapp";

/** P-08: kirim ulang e-tiket ke kontak yang tercatat di pesanan. Hasilnya diumumkan, lalu daftar pengiriman dimuat ulang. */
export function KirimUlang({ kode }: { kode: string }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [sedang, setSedang] = useState<Kanal | null>(null);
  const [tunda, mulai] = useTransition();

  function kirim(kanal: Kanal) {
    setSedang(kanal);
    mulai(async () => {
      const hasil = await aksiKirimUlang(kode, { kanal }).catch(() => null);
      if (!hasil) tampil("Tidak tersambung ke server. Periksa koneksi lalu coba lagi.", "gagal");
      else if (!hasil.ok) tampil(hasil.pesan, "gagal");
      else if (hasil.data.lewatSms) tampil(`WhatsApp tidak terkirim. Tautan tiket dikirim lewat SMS ke ${hasil.data.tujuan}`);
      else if (hasil.data.terkirim) tampil(`E-tiket dikirim ke ${hasil.data.tujuan}`);
      else tampil(`Belum berhasil dikirim ke ${hasil.data.tujuan}. Tiket di halaman ini tetap berlaku.`, "gagal");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Tombol varian="kedua" ukuran="kecil" tunda={tunda && sedang === "email"} disabled={tunda} onClick={() => kirim("email")} ikon={<Mail size={16} strokeWidth={1.75} aria-hidden />}>
        Kirim ulang ke email
      </Tombol>
      <Tombol varian="kedua" ukuran="kecil" tunda={tunda && sedang === "whatsapp"} disabled={tunda} onClick={() => kirim("whatsapp")} ikon={<MessageCircle size={16} strokeWidth={1.75} aria-hidden />}>
        Kirim ulang ke WhatsApp
      </Tombol>
    </div>
  );
}
