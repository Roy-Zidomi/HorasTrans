"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/komponen/ui/dialog";
import { Isian, KotakCentang, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Catatan } from "@/komponen/ui/status";
import { Tombol } from "@/komponen/ui/tombol";
import { formatRupiah } from "@/lib/uang";
import { aksiAturKru, aksiBatalkanPerjalanan, aksiGantiBus, aksiPindahKursi, aksiRefundTiketPo, aksiUbahJam } from "../aksi";

type BusPilihan = { id: number; nomorPolisi: string; jumlahKursi: number; bentrok: string | null };

/** O-05: ganti bus. Akibatnya dijelaskan sebelum disetujui; tidak ada tiket yang dihapus. */
export function FormGantiBus({ perjalananId, busKini, pilihan, terjual }: { perjalananId: number; busKini: { nomorPolisi: string; jumlahKursi: number }; pilihan: BusPilihan[]; terjual: number }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [busId, setBusId] = useState("");
  const [alasan, setAlasan] = useState("");
  const [tanya, setTanya] = useState(false);
  const { kirim, tunda, galat, pesan, refForm, bersihkan } = useKirim(aksiGantiBus, {
    onBerhasil: (d) => {
      setTanya(false);
      setBusId("");
      setAlasan("");
      tampil(d.pesan);
      router.refresh();
    },
    onGagal: () => setTanya(false),
  });
  const baru = pilihan.find((b) => String(b.id) === busId);
  const lebihKecil = baru !== undefined && baru.jumlahKursi < busKini.jumlahKursi;

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        bersihkan();
        setTanya(true);
      }}
    >
      <GalatForm pesan={pesan} />
      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
        <Pilihan label="Bus pengganti" name="busId" required value={busId} onChange={(e) => setBusId(e.target.value)} galat={galat.busId} petunjuk="Bus aktif sekelas, supaya harga yang sudah dibayar tetap sesuai.">
          <option value="">Pilih bus</option>
          {pilihan.map((b) => (
            <option key={b.id} value={b.id} disabled={b.bentrok !== null}>
              {b.nomorPolisi} · {b.jumlahKursi} kursi{b.bentrok ? " · sedang dipakai" : ""}
            </option>
          ))}
        </Pilihan>
        <Isian label="Alasan" name="alasan" required maxLength={200} value={alasan} onChange={(e) => setAlasan(e.target.value)} galat={galat.alasan} petunjuk="Ikut dikirim ke penumpang." placeholder="Bus semula masuk bengkel" />
      </div>
      {pilihan.some((b) => b.bentrok) && (
        <ul className="flex flex-col gap-1 text-sm text-tinta-kedua">
          {pilihan
            .filter((b) => b.bentrok)
            .map((b) => (
              <li key={b.id}>
                <span className="font-mono text-tinta">{b.nomorPolisi}</span> tidak bisa dipilih. {b.bentrok}
              </li>
            ))}
        </ul>
      )}
      {lebihKecil && (
        <Catatan jenis="waspada" judul={`Bus pengganti punya ${baru.jumlahKursi} kursi, bus sekarang ${busKini.jumlahKursi}`}>
          Penumpang yang nomor kursinya tidak ada di bus pengganti tetap memegang tiketnya. Mereka tampil di halaman ini untuk diberi kursi pengganti atau refund.
        </Catatan>
      )}
      <div>
        <Tombol type="submit" varian="kedua" disabled={busId === ""}>
          Ganti bus
        </Tombol>
      </div>

      <Dialog
        terbuka={tanya}
        onTutup={() => setTanya(false)}
        judul={`Ganti bus ${busKini.nomorPolisi} dengan ${baru?.nomorPolisi ?? ""}?`}
        kaki={
          <>
            <Tombol varian="kedua" onClick={() => setTanya(false)}>
              Batal
            </Tombol>
            <Tombol tunda={tunda} onClick={() => kirim({ perjalananId, busId: busId ? Number(busId) : null, alasan })}>
              Ganti bus
            </Tombol>
          </>
        }
      >
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-tinta-kedua">
          <li>
            Pemegang <span className="font-mono text-tinta">{terjual}</span> tiket diberi tahu lewat email dan WhatsApp. Nomor kursi dan kode QR mereka tetap.
          </li>
          <li>Tiket yang nomor kursinya tidak ada di bus pengganti tidak dihapus dan tidak dibatalkan.</li>
          <li>Pesanan yang belum dibayar pada kursi yang tidak ada di bus pengganti dibatalkan.</li>
        </ul>
      </Dialog>
    </form>
  );
}

/** PRD "Panel admin", baris Jadwal: jam berangkat perjalanan bertiket diubah; penumpang diberi tahu dan boleh refund penuh. */
export function FormUbahJam({ perjalananId, jamKini, tiket, pesanan }: { perjalananId: number; jamKini: string; tiket: number; pesanan: number }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [jam, setJam] = useState(jamKini);
  const [alasan, setAlasan] = useState("");
  const [tanya, setTanya] = useState(false);
  const { kirim, tunda, galat, pesan, refForm, bersihkan } = useKirim(aksiUbahJam, {
    onBerhasil: (d) => {
      setTanya(false);
      setAlasan("");
      tampil(d.pesan);
      router.refresh();
    },
    onGagal: () => setTanya(false),
  });

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        bersihkan();
        setTanya(true);
      }}
    >
      <GalatForm pesan={pesan} />
      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-[11rem_minmax(0,1fr)]">
        <Isian label="Jam berangkat baru" name="jam" type="time" required value={jam} onChange={(e) => setJam(e.target.value)} galat={galat.jam} petunjuk="Dari kota pertama, WIB." className="font-mono" />
        <Isian label="Alasan ubah jam" name="alasan" required maxLength={200} value={alasan} onChange={(e) => setAlasan(e.target.value)} galat={galat.alasan} petunjuk="Ikut dikirim ke penumpang." placeholder="Perbaikan jalan di Sibolangit" />
      </div>
      <div>
        <Tombol type="submit" varian="kedua" disabled={jam === jamKini || jam === ""}>
          Ubah jam berangkat
        </Tombol>
      </div>

      <Dialog
        terbuka={tanya}
        onTutup={() => setTanya(false)}
        judul={`Ubah jam berangkat dari ${jamKini.replace(":", ".")} menjadi ${jam.replace(":", ".")}?`}
        kaki={
          <>
            <Tombol varian="kedua" onClick={() => setTanya(false)}>
              Batal
            </Tombol>
            <Tombol tunda={tunda} onClick={() => kirim({ perjalananId, jam, alasan })}>
              Ubah jam
            </Tombol>
          </>
        }
      >
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-tinta-kedua">
          <li>
            <span data-uji="tiket-terkena" className="font-mono text-tinta">{tiket}</span> tiket pada <span className="font-mono text-tinta">{pesanan}</span> pesanan terkena. Pemesannya diberi tahu lewat email dan WhatsApp.
          </li>
          <li>Mereka boleh membatalkan dengan refund penuh sebelum bus berangkat. Tidak ada tiket yang dibatalkan otomatis.</li>
          <li>Jam di semua kota bergeser sama banyak. Lama tempuh dan singgah tidak berubah.</li>
        </ul>
      </Dialog>
    </form>
  );
}

/** O-05: membatalkan perjalanan. Refund 100% untuk semua pesanan yang sudah dibayar. */
export function FormBatalPerjalanan({ perjalananId, nama, pesananTerbit, pesananMenunggu, dibayar }: { perjalananId: number; nama: string; pesananTerbit: number; pesananMenunggu: number; dibayar: number }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [alasan, setAlasan] = useState("");
  const [tanya, setTanya] = useState(false);
  const { kirim, tunda, galat, pesan, refForm, bersihkan } = useKirim(aksiBatalkanPerjalanan, {
    onBerhasil: (d) => {
      setTanya(false);
      tampil(d.pesan);
      router.refresh();
    },
    onGagal: () => setTanya(false),
  });

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        bersihkan();
        setTanya(true);
      }}
    >
      <GalatForm pesan={pesan} />
      <Isian
        label="Alasan pembatalan"
        name="alasan"
        required
        maxLength={200}
        value={alasan}
        onChange={(e) => setAlasan(e.target.value)}
        galat={galat.alasan}
        petunjuk="Ikut dikirim ke penumpang."
        placeholder="Jalan tertutup longsor"
        kelasBungkus="max-w-xl"
      />
      <div>
        <Tombol type="submit" varian="bahaya">
          Batalkan perjalanan
        </Tombol>
      </div>

      <Dialog
        terbuka={tanya}
        onTutup={() => setTanya(false)}
        judul={`Batalkan ${nama}?`}
        keterangan="Perjalanan yang sudah dibatalkan tidak bisa dijalankan lagi."
        kaki={
          <>
            <Tombol varian="kedua" onClick={() => setTanya(false)}>
              Jangan batalkan
            </Tombol>
            <Tombol varian="bahaya" tunda={tunda} onClick={() => kirim({ perjalananId, alasan })}>
              Batalkan perjalanan
            </Tombol>
          </>
        }
      >
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-tinta-kedua">
          <li>
            <span className="font-mono text-tinta">{pesananTerbit}</span> pesanan yang sudah dibayar ditandai refund 100% termasuk biaya layanan, senilai sampai <span className="font-mono text-tinta">{formatRupiah(dibayar)}</span>.
          </li>
          <li>
            <span className="font-mono text-tinta">{pesananMenunggu}</span> pesanan yang belum dibayar dibatalkan.
          </li>
          <li>Semua penumpang diberi tahu, dan busnya bebas dipakai perjalanan lain.</li>
        </ul>
      </Dialog>
    </form>
  );
}

/** O-04: kru yang boleh membuka manifes dan memindai tiket perjalanan ini. */
export function FormKru({ perjalananId, pilihan, terpilih }: { perjalananId: number; pilihan: { id: string; nama: string; email: string }[]; terpilih: string[] }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [dipilih, setDipilih] = useState<string[]>(terpilih);
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiAturKru, {
    onBerhasil: (d) => {
      tampil(d.pesan);
      router.refresh();
    },
  });
  const berubah = dipilih.length !== terpilih.length || dipilih.some((id) => !terpilih.includes(id));

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        kirim({ perjalananId, kruIds: dipilih });
      }}
    >
      <GalatForm pesan={pesan ?? galat.kruIds?.join(" ") ?? null} />
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Kru yang ditugaskan</legend>
        {pilihan.map((k) => (
          <KotakCentang
            key={k.id}
            label={k.nama}
            petunjuk={k.email}
            checked={dipilih.includes(k.id)}
            onChange={(e) => setDipilih(e.target.checked ? [...dipilih, k.id] : dipilih.filter((id) => id !== k.id))}
          />
        ))}
      </fieldset>
      <div>
        <Tombol type="submit" varian="kedua" tunda={tunda} disabled={!berubah}>
          Simpan kru
        </Tombol>
      </div>
    </form>
  );
}

/** O-05: satu penumpang yang kursinya tidak ada di bus pengganti: beri kursi lain, atau refund tiketnya. */
export function AturTanpaKursi({ tiketId, nama, kursiLama, kursiKosong, nilaiRefund, sudahNaik }: { tiketId: string; nama: string; kursiLama: string; kursiKosong: string[]; nilaiRefund: number; sudahNaik: boolean }) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const [kursi, setKursi] = useState("");
  const [tanya, setTanya] = useState(false);
  const selesai = (d: { pesan: string }) => {
    setTanya(false);
    tampil(d.pesan);
    router.refresh();
  };
  // Hasil useKirim diurai per bagian: objeknya memuat ref form, dan ref tidak boleh dibaca saat render.
  const { kirim: kirimPindah, tunda: tundaPindah, galat: galatPindah, pesan: pesanPindah, refForm: formPindah } = useKirim(aksiPindahKursi, { onBerhasil: selesai, onGagal: () => router.refresh() });
  const { kirim: kirimRefund, tunda: tundaRefund, pesan: pesanRefund } = useKirim(aksiRefundTiketPo, { onBerhasil: selesai, onGagal: () => setTanya(false) });

  return (
    <div className="flex flex-col gap-3">
      <GalatForm pesan={pesanPindah ?? pesanRefund} />
      <form
        method="post"
        ref={formPindah}
        noValidate
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          kirimPindah({ tiketId, kursi });
        }}
      >
        <Pilihan label={`Kursi pengganti untuk ${nama}`} name="kursi" value={kursi} onChange={(e) => setKursi(e.target.value)} galat={galatPindah.kursi} kelasBungkus="w-full sm:w-56" className="font-mono">
          <option value="">{kursiKosong.length > 0 ? "Pilih kursi kosong" : "Tidak ada kursi kosong"}</option>
          {kursiKosong.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </Pilihan>
        <Tombol type="submit" tunda={tundaPindah} disabled={kursi === ""}>
          Tetapkan kursi
        </Tombol>
        <Tombol varian="halus" disabled={sudahNaik} title={sudahNaik ? "Penumpang sudah naik, jadi tiketnya tidak bisa direfund" : undefined} onClick={() => setTanya(true)}>
          Refund {formatRupiah(nilaiRefund)}
        </Tombol>
      </form>

      <Dialog
        terbuka={tanya}
        onTutup={() => setTanya(false)}
        judul={`Refund tiket ${nama}?`}
        keterangan={`Kursi ${kursiLama} tidak ada di bus pengganti.`}
        kaki={
          <>
            <Tombol varian="kedua" onClick={() => setTanya(false)}>
              Batal
            </Tombol>
            <Tombol varian="bahaya" tunda={tundaRefund} onClick={() => kirimRefund({ tiketId })}>
              Refund tiket
            </Tombol>
          </>
        }
      >
        <p className="text-sm text-tinta-kedua">
          Tiket ini dibatalkan dan <span className="font-mono text-tinta">{formatRupiah(nilaiRefund)}</span> ditandai untuk dikembalikan oleh bagian keuangan. Penumpang diberi tahu. Tiket lain pada pesanan yang sama tetap berlaku.
        </p>
      </Dialog>
    </div>
  );
}
