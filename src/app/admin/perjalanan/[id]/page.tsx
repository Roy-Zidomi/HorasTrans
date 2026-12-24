import { ClipboardList } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { GarisRute } from "@/komponen/merek/garis-rute";
import { Catatan, Status } from "@/komponen/ui/status";
import { Bagian, KepalaHalaman, KerangkaForm } from "@/komponen/ui/tata";
import { TautanTombol } from "@/komponen/ui/tombol";
import { idDari } from "@/lib/daftar";
import { GalatTidakDitemukan } from "@/lib/galat";
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggalJam, formatTanggalPanjang, lewatHari } from "@/lib/waktu";
import { ambilOperasi, type RincianOperasi } from "@/server/layanan/operasi";
import { wajibHalaman } from "@/server/sesi";
import { AturTanpaKursi, FormBatalPerjalanan, FormGantiBus, FormKru, FormUbahJam } from "./operasi";

export const metadata: Metadata = { title: "Perjalanan" };

function Angka({ label, nilai, uji }: { label: string; nilai: string | number; uji?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-tinta-kedua">{label}</dt>
      <dd data-uji={uji} className="font-mono text-xl font-medium text-tinta sm:text-angka">
        {nilai}
      </dd>
    </div>
  );
}

async function Isi({ params }: PageProps<"/admin/perjalanan/[id]">) {
  const id = idDari((await params).id);
  const aktor = await wajibHalaman("perjalanan:kelola", id ? `/admin/perjalanan/${id}` : "/admin/perjalanan");
  if (!id) notFound();
  let o: RincianOperasi;
  try {
    o = await ambilOperasi(aktor, id);
  } catch (e) {
    if (e instanceof GalatTidakDitemukan) notFound();
    throw e;
  }
  const p = o.perjalanan;
  const nama = `${p.namaJadwal} ${formatTanggalPanjang(p.tanggal)}`;

  return (
    <>
      <KepalaHalaman
        judul={p.namaJadwal}
        kembali={{ href: "/admin/perjalanan", label: "Perjalanan" }}
        keterangan={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {formatTanggalPanjang(p.tanggal)} · {p.namaRute}
            </span>
            {p.status === "terjadwal" ? <Status jenis="aktif">Terjadwal</Status> : <Status jenis="batal">Dibatalkan</Status>}
          </span>
        }
        aksi={
          <TautanTombol href={`/kru/perjalanan/${p.id}`} varian="kedua" ikon={<ClipboardList size={16} strokeWidth={1.75} aria-hidden />}>
            Lihat manifes
          </TautanTombol>
        }
      />

      {p.status === "dibatalkan" && (
        <Catatan jenis="bahaya" judul={`Dibatalkan${p.dibatalkanPada ? ` pada ${formatTanggalJam(p.dibatalkanPada)}` : ""}`}>
          {p.alasanBatal ? `Alasan: ${p.alasanBatal}. ` : ""}Pesanan yang sudah dibayar ditandai refund 100% dan menunggu dikirim oleh bagian keuangan.
        </Catatan>
      )}
      {p.status === "terjadwal" && !o.bisaDiubah && <Catatan jenis="info">Perjalanan ini sudah selesai, jadi bus, kursi, dan statusnya tidak bisa diubah lagi.</Catatan>}

      <section aria-label="Ringkasan" className="flex flex-col gap-5 rounded-kartu border border-garis bg-permukaan p-5 md:p-6">
        <GarisRute
          datar
          perhentian={o.kota.map((k) => ({
            nama: k.nama,
            tiba: k.tibaPada ? formatJam(k.tibaPada) : null,
            berangkat: k.berangkatPada ? formatJam(k.berangkatPada) : null,
            lewatHari: lewatHari(p.berangkatPada, (k.berangkatPada ?? k.tibaPada)!),
          }))}
        />
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-t border-garis pt-5 sm:grid-cols-4 sm:gap-x-8">
          <Angka label="Tiket terjual" nilai={`${o.hitung.terjual}/${p.jumlahKursi}`} uji="hitung-terjual" />
          <Angka label="Sudah naik" nilai={o.hitung.sudahNaik} />
          <Angka label="Menunggu bayar" nilai={o.hitung.terkunci} />
          <Angka label="Dibayar" nilai={formatRupiah(o.hitung.dibayar)} />
        </dl>
        <p className="text-sm text-tinta-kedua">
          Bus <span data-uji="bus-kini" className="font-mono text-tinta">{p.nomorPolisi}</span> · {p.kelas} · <span className="font-mono">{p.jumlahKursi}</span> kursi
          {p.busManual ? " · bus diganti admin, tidak mengikuti jadwal" : ""}
        </p>
      </section>

      {o.tanpaKursi.length > 0 && (
        <section aria-labelledby="judul-tanpa-kursi" className="flex flex-col gap-4 rounded-kartu border border-waspada/30 bg-permukaan p-5 md:p-6">
          <div className="flex flex-col gap-1">
            <h2 id="judul-tanpa-kursi" className="text-base font-medium text-tinta">
              <span data-uji="jumlah-tanpa-kursi" className="font-mono">{o.tanpaKursi.length}</span> penumpang belum mendapat kursi
            </h2>
            <p className="text-sm text-tinta-kedua">Nomor kursi mereka tidak ada di bus pengganti. Tiketnya tetap berlaku sampai diberi kursi pengganti atau direfund.</p>
          </div>
          <ul className="flex flex-col divide-y divide-garis">
            {o.tanpaKursi.map((t) => (
              <li key={t.tiketId} data-uji="tanpa-kursi" className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                <div className="flex items-start gap-3">
                  <span className="w-10 shrink-0 font-mono text-base font-medium text-tinta line-through decoration-tinta-redup">{t.nomorKursi}</span>
                  <div className="flex min-w-0 flex-col">
                    <span className="font-medium text-tinta wrap-break-word">{t.nama}</span>
                    <span className="text-sm text-tinta-kedua">
                      {t.kotaNaik} ke {t.kotaTurun} · <span className="font-mono">{t.kodeBooking}</span> · <span className="font-mono">{formatRupiah(t.harga)}</span>
                      {t.statusNaik === "naik" ? " · sudah naik" : ""}
                    </span>
                  </div>
                </div>
                {o.bisaDiubah && <AturTanpaKursi tiketId={t.tiketId} nama={t.nama} kursiLama={t.nomorKursi} kursiKosong={t.kursiKosong} nilaiRefund={t.nilaiRefund} sudahNaik={t.statusNaik === "naik"} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Bagian judul="Kru" keterangan="Kru hanya bisa membuka manifes dan memindai tiket pada perjalanan yang ditugaskan kepadanya.">
        {o.pilihanKru.length === 0 ? (
          <p className="text-sm text-tinta-kedua">Belum ada akun kru yang aktif. Tambahkan di Akun staf.</p>
        ) : (
          <FormKru key={o.kru.map((k) => k.id).join(",")} perjalananId={p.id} pilihan={o.pilihanKru} terpilih={o.kru.map((k) => k.id)} />
        )}
      </Bagian>

      {o.bisaDiubah && (
        <>
          <Bagian judul="Ganti bus" keterangan="Semua penumpang diberi tahu. Tidak ada tiket yang dihapus.">
            {o.pilihanBus.length === 0 ? (
              <p className="text-sm text-tinta-kedua">Tidak ada bus aktif lain di kelas {p.kelas}.</p>
            ) : (
              <FormGantiBus perjalananId={p.id} busKini={{ nomorPolisi: p.nomorPolisi, jumlahKursi: p.jumlahKursi }} pilihan={o.pilihanBus} terjual={o.hitung.terjual} />
            )}
          </Bagian>
          <Bagian judul="Ubah jam berangkat" keterangan="Untuk perjalanan yang sudah punya tiket. Penumpang diberi tahu dan boleh refund penuh.">
            {o.hitung.pesananTerbit + o.hitung.pesananMenunggu === 0 ? (
              <p className="text-sm text-tinta-kedua">Perjalanan ini belum punya tiket, jadi jamnya mengikuti jadwal. Ubah jam berangkat di halaman jadwalnya.</p>
            ) : o.hitung.sudahNaik > 0 || p.berangkatPada <= new Date() ? (
              <p className="text-sm text-tinta-kedua">Bus sudah berangkat atau sudah ada penumpang yang naik, jadi jamnya tidak bisa diubah lagi.</p>
            ) : (
              <FormUbahJam key={p.berangkatPada.toISOString()} perjalananId={p.id} jamKini={formatJam(p.berangkatPada).replace(".", ":")} tiket={o.hitung.terjual + o.hitung.terkunci} pesanan={o.hitung.pesananTerbit + o.hitung.pesananMenunggu} />
            )}
          </Bagian>
          <Bagian judul="Batalkan perjalanan" keterangan="Pesanan yang sudah dibayar direfund 100% termasuk biaya layanan, dan penumpang diberi tahu.">
            <FormBatalPerjalanan perjalananId={p.id} nama={nama} pesananTerbit={o.hitung.pesananTerbit} pesananMenunggu={o.hitung.pesananMenunggu} dibayar={o.hitung.dibayar} />
          </Bagian>
        </>
      )}
    </>
  );
}

export default function HalamanOperasi(props: PageProps<"/admin/perjalanan/[id]">) {
  return (
    <Suspense fallback={<KerangkaForm isian={5} />}>
      <Isi {...props} />
    </Suspense>
  );
}
