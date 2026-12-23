"use client";

import { useRouter } from "next/navigation";
import { Isian, Pilihan } from "@/komponen/ui/isian";
import { GalatForm, SegarSaatKembali, useKirim } from "@/komponen/ui/kirim";
import { usePemberitahuan } from "@/komponen/ui/pemberitahuan";
import { Bagian } from "@/komponen/ui/tata";
import { TautanTombol, Tombol } from "@/komponen/ui/tombol";
import { aksiSimpanBus } from "./aksi";

type KelasPilihan = { id: number; nama: string; aktif: boolean };
type DenahPilihan = { id: number; nama: string; aktif: boolean; jumlahKursi: number };
/** `terkunci`: bus masih punya tiket aktif, jadi kelas dan denahnya tidak boleh diganti. */
type BusAwal = { id: number; nomorPolisi: string; kelasId: number; denahId: number; terkunci: boolean };

type Props = { kelas: KelasPilihan[]; denah: DenahPilihan[]; awal?: BusAwal };

const KEMBALI = "/admin/bus";

/** Id dari sebuah pilihan; null bila belum dipilih, supaya server menjawab di kolomnya. */
function idPilihan(data: FormData, nama: string): number | null {
  const nilai = data.get(nama);
  return typeof nilai === "string" && /^\d{1,9}$/.test(nilai) ? Number(nilai) : null;
}

/** Form bus: nomor polisi, kelas, dan denah kursi (PRD "Panel admin"). Dipakai untuk tambah dan ubah. */
export function FormBus(props: Props) {
  // Isi form dan pesan galatnya mulai bersih setiap kali halaman dibuka lagi.
  return (
    <SegarSaatKembali>
      <IsiFormBus {...props} />
    </SegarSaatKembali>
  );
}

function IsiFormBus({ kelas, denah, awal }: Props) {
  const router = useRouter();
  const { tampil } = usePemberitahuan();
  const { kirim, tunda, galat, pesan, refForm } = useKirim(aksiSimpanBus, {
    onBerhasil: (d) => {
      tampil(d.pesan);
      router.push(KEMBALI);
    },
  });
  const terkunci = awal?.terkunci ?? false;

  return (
    <form
      method="post"
      ref={refForm}
      noValidate
      className="flex max-w-2xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        kirim({
          id: awal?.id,
          nomorPolisi: data.get("nomorPolisi"),
          // Pilihan yang terkunci tidak ikut dikirim peramban, jadi nilai bus saat ini yang dipakai.
          kelasId: idPilihan(data, "kelasId") ?? (terkunci ? awal?.kelasId : null),
          denahId: idPilihan(data, "denahId") ?? (terkunci ? awal?.denahId : null),
        });
      }}
    >
      <GalatForm pesan={pesan} />
      <Bagian judul="Data bus">
        <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
          <Isian
            label="Nomor polisi"
            name="nomorPolisi"
            required
            maxLength={16}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="BK 7001 HT"
            className="font-mono uppercase"
            defaultValue={awal?.nomorPolisi}
            petunjuk="Huruf wilayah, angka, lalu huruf seri. Spasi dan huruf kecil dirapikan saat disimpan."
            galat={galat.nomorPolisi}
          />
          <Pilihan
            label="Kelas"
            name="kelasId"
            required
            disabled={terkunci}
            kelasBungkus="sm:col-start-1"
            defaultValue={awal?.kelasId ?? (kelas.length === 1 ? kelas[0]?.id : "")}
            petunjuk="Menentukan tarif yang dipakai bus ini."
            galat={galat.kelasId}
          >
            <option value="">Pilih kelas</option>
            {kelas.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nama}
                {k.aktif ? "" : " (nonaktif)"}
              </option>
            ))}
          </Pilihan>
          <Pilihan
            label="Denah kursi"
            name="denahId"
            required
            disabled={terkunci}
            defaultValue={awal?.denahId ?? (denah.length === 1 ? denah[0]?.id : "")}
            petunjuk="Satu denah bisa dipakai beberapa bus bertipe sama."
            galat={galat.denahId}
          >
            <option value="">Pilih denah</option>
            {denah.map((d) => (
              <option key={d.id} value={d.id}>
                {d.nama} ({d.jumlahKursi} kursi{d.aktif ? "" : ", nonaktif"})
              </option>
            ))}
          </Pilihan>
        </div>
      </Bagian>
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Tombol type="submit" tunda={tunda}>
          {awal ? "Simpan perubahan" : "Simpan bus"}
        </Tombol>
        <TautanTombol href={KEMBALI} varian="halus">
          Batal
        </TautanTombol>
      </div>
    </form>
  );
}
