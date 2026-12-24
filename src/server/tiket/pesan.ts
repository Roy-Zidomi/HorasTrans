/**
 * Isi pesan e-tiket untuk email, WhatsApp, dan SMS (P-07). Fungsi murni: menerima rincian
 * pesanan dan tautan tiket, mengembalikan teks.
 */
import { formatRupiah } from "@/lib/uang";
import { formatJam, formatTanggalPanjang, tanggalWib } from "@/lib/waktu";
import type { RincianPesanan } from "../layanan/rincian";

function amanHtml(teks: string): string {
  return teks.replace(/[&<>"']/g, (h) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[h] ?? h);
}

function barisPenumpang(r: RincianPesanan): string[] {
  return r.tiket.filter((t) => t.status === "terjual").map((t) => `Kursi ${t.nomorKursi}: ${t.namaPenumpang}`);
}

function berangkat(r: RincianPesanan): string {
  return `${formatTanggalPanjang(tanggalWib(r.berangkatPada))}, ${formatJam(r.berangkatPada)} WIB`;
}

export function emailTiket(r: RincianPesanan, tautan: string): { subjek: string; teks: string; html: string } {
  const penumpang = barisPenumpang(r);
  const teks = [
    `E-tiket Horas Trans ${r.kotaNaik.nama} – ${r.kotaTurun.nama}`,
    "",
    `Kode booking: ${r.kode}`,
    `Berangkat: ${berangkat(r)}`,
    `Titik naik: ${r.titikNaik.nama}, ${r.titikNaik.alamat}`,
    `Titik turun: ${r.titikTurun.nama}, ${r.titikTurun.alamat}`,
    ...penumpang,
    `Total dibayar: ${formatRupiah(r.total)}`,
    "",
    `Buka tiket dan QR: ${tautan}`,
    "E-tiket juga terlampir sebagai PDF. Tunjukkan QR tiap penumpang kepada kru saat naik bus.",
  ].join("\n");

  const baris = (label: string, nilai: string) =>
    `<tr><td style="padding:6px 16px 6px 0;color:#6b6963;vertical-align:top;white-space:nowrap">${label}</td><td style="padding:6px 0;color:#1c1b19">${nilai}</td></tr>`;
  const html = `<!doctype html>
<html lang="id"><body style="margin:0;padding:24px;background:#f6f5f2;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1c1b19">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #dedcd6;border-radius:12px;padding:24px">
<p style="margin:0 0 4px;font-size:13px;color:#6b6963">Horas Trans · E-tiket</p>
<h1 style="margin:0 0 16px;font-size:20px;font-weight:600">${amanHtml(r.kotaNaik.nama)} – ${amanHtml(r.kotaTurun.nama)}</h1>
<p style="margin:0;font-size:13px;color:#6b6963">Kode booking</p>
<p style="margin:0 0 16px;font-family:'Courier New',monospace;font-size:26px;font-weight:700;letter-spacing:2px">${r.kode}</p>
<table role="presentation" style="border-collapse:collapse;width:100%;font-size:14px">
${baris("Berangkat", amanHtml(berangkat(r)))}
${baris("Titik naik", `${amanHtml(r.titikNaik.nama)}<br><span style="color:#6b6963">${amanHtml(r.titikNaik.alamat)}</span>`)}
${baris("Titik turun", `${amanHtml(r.titikTurun.nama)}<br><span style="color:#6b6963">${amanHtml(r.titikTurun.alamat)}</span>`)}
${baris("Penumpang", penumpang.map(amanHtml).join("<br>"))}
${baris("Total dibayar", formatRupiah(r.total))}
</table>
<p style="margin:20px 0 0"><a href="${amanHtml(tautan)}" style="display:inline-block;background:#1c1b19;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px">Buka tiket dan QR</a></p>
<p style="margin:16px 0 0;font-size:13px;color:#6b6963">E-tiket juga terlampir sebagai PDF. Tunjukkan QR tiap penumpang kepada kru saat naik bus.</p>
</div>
</body></html>`;

  return { subjek: `E-tiket Horas Trans ${r.kode}: ${r.kotaNaik.nama} – ${r.kotaTurun.nama}, ${formatJam(r.berangkatPada)} WIB`, teks, html };
}

export function whatsappTiket(r: RincianPesanan, tautan: string): string {
  return [
    `*E-tiket Horas Trans*`,
    `${r.kotaNaik.nama} – ${r.kotaTurun.nama}`,
    "",
    `Kode booking: *${r.kode}*`,
    `Berangkat: ${berangkat(r)}`,
    `Titik naik: ${r.titikNaik.nama}`,
    ...barisPenumpang(r),
    "",
    `Tiket dan QR: ${tautan}`,
  ].join("\n");
}

/** Cadangan saat WhatsApp gagal: singkat, berisi tautan tiket (Aturan 8). */
export function smsTiket(r: RincianPesanan, tautan: string): string {
  return `Horas Trans ${r.kode}: ${r.kotaNaik.nama}-${r.kotaTurun.nama} ${formatJam(r.berangkatPada)} WIB. Tiket: ${tautan}`;
}

// ---------------------------------------------------------------------------
// Pemberitahuan perubahan ke penumpang (O-05, O-07)
// ---------------------------------------------------------------------------

export const JENIS_KABAR = [
  "bus_diganti",
  "kursi_diganti",
  "perjalanan_batal",
  "refund_po",
  "refund_selesai",
  "pengingat_24",
  "pengingat_3",
  // PRD "Panel admin": perubahan oleh admin yang sampai ke penumpang.
  "jadwal_dipindah",
  "jam_diubah",
  "titik_pindah",
] as const;
export type JenisKabar = (typeof JENIS_KABAR)[number];
/** Bahan isi pemberitahuan. Hanya nomor polisi, nomor kursi, alasan, dan nilai uang; tanpa data pribadi. */
export type DataKabar = Record<string, string | number | null>;

const LABEL_SALURAN: Record<string, string> = { transfer_bank: "transfer bank", tunai: "uang tunai", gateway: "metode pembayaran semula" };

const teksDari = (data: DataKabar, kunci: string): string => {
  const nilai = data[kunci];
  return nilai == null ? "" : String(nilai);
};
const uangDari = (data: DataKabar, kunci: string): string => {
  const nilai = data[kunci];
  return typeof nilai === "number" && Number.isInteger(nilai) ? formatRupiah(nilai) : "";
};

/** Judul dan kalimat pemberitahuan, dipakai ketiga kanal. Kalimat pertama berdiri sendiri (SMS hanya memuat itu). */
export function isiKabar(jenis: JenisKabar, r: RincianPesanan, data: DataKabar): { judul: string; kalimat: string[] } {
  const ruas = `${r.kotaNaik.nama} – ${r.kotaTurun.nama}, ${berangkat(r)}`;
  if (jenis === "pengingat_24" || jenis === "pengingat_3") {
    // P-10. Jam ditulis lengkap, bukan "besok" atau "3 jam lagi", supaya tetap benar bila pesannya terlambat sampai.
    const kursi = r.tiket.filter((t) => t.status === "terjual").map((t) => t.nomorKursi);
    return {
      judul: "Pengingat keberangkatan",
      kalimat: [
        `Pengingat: bus ${r.kotaNaik.nama} – ${r.kotaTurun.nama} Anda berangkat ${berangkat(r)}.`,
        `Titik naik: ${r.titikNaik.nama}, ${r.titikNaik.alamat}.`,
        ...(kursi.length > 0 ? [`Kursi: ${kursi.join(", ")}.`] : []),
        "Datanglah sebelum jam berangkat dan tunjukkan QR e-tiket tiap penumpang kepada kru saat naik.",
      ],
    };
  }
  if (jenis === "bus_diganti") {
    const tanpaKursi = teksDari(data, "tanpaKursi");
    return {
      judul: "Bus perjalanan Anda diganti",
      kalimat: [
        `Bus untuk perjalanan ${ruas} diganti dari ${teksDari(data, "busLama")} menjadi ${teksDari(data, "busBaru")}.`,
        ...(teksDari(data, "alasan") ? [`Alasan: ${teksDari(data, "alasan")}.`] : []),
        !tanpaKursi
          ? "Nomor kursi, jam berangkat, dan titik naik Anda tidak berubah."
          : data.belumBayar
            ? `Kursi ${tanpaKursi} tidak ada di bus pengganti. Pesanan ini belum dibayar, jadi kami batalkan dan tidak ada dana yang ditagih. Silakan pesan lagi dengan kursi lain.`
            : `Kursi ${tanpaKursi} tidak ada di bus pengganti. Kami akan menetapkan kursi pengganti atau mengembalikan dana tiket itu 100%, lalu mengabari Anda.`,
      ],
    };
  }
  if (jenis === "kursi_diganti") {
    return {
      judul: "Kursi pengganti sudah ditetapkan",
      kalimat: [
        `Kursi ${teksDari(data, "dari")} pada perjalanan ${ruas} diganti menjadi kursi ${teksDari(data, "ke")}.`,
        "E-tiket dan QR Anda tetap berlaku. Buka tautan tiket untuk melihat nomor kursi terbaru.",
      ],
    };
  }
  if (jenis === "perjalanan_batal") {
    const nilai = uangDari(data, "nilai");
    return {
      judul: "Perjalanan dibatalkan Horas Trans",
      kalimat: [
        `Perjalanan ${ruas} dibatalkan Horas Trans.`,
        ...(teksDari(data, "alasan") ? [`Alasan: ${teksDari(data, "alasan")}.`] : []),
        nilai ? `Dana ${nilai} dikembalikan penuh, termasuk biaya layanan. Tim kami akan menghubungi Anda untuk pengirimannya.` : "Pesanan ini belum dibayar, jadi tidak ada dana yang perlu dikembalikan.",
        "Mohon maaf atas perubahan ini.",
      ],
    };
  }
  if (jenis === "jadwal_dipindah") {
    const kursi = r.tiket.filter((t) => t.status === "terjual").map((t) => t.nomorKursi);
    return {
      judul: "Pesanan dipindahkan ke jadwal lain",
      kalimat: [
        `Pesanan Anda dipindahkan ke keberangkatan ${ruas}. Sebelumnya: ${teksDari(data, "dari")}.`,
        ...(kursi.length > 0 ? [`Kursi sekarang: ${kursi.join(", ")}.`] : []),
        ...(teksDari(data, "alasan") ? [`Alasan: ${teksDari(data, "alasan")}.`] : []),
        "E-tiket dan QR Anda tetap berlaku. Buka tautan tiket untuk melihat jam dan kursi terbaru.",
      ],
    };
  }
  if (jenis === "jam_diubah") {
    return {
      judul: "Jam berangkat berubah",
      kalimat: [
        `Jam berangkat perjalanan ${r.kotaNaik.nama} – ${r.kotaTurun.nama} Anda berubah dari ${teksDari(data, "jamLama")} menjadi ${berangkat(r)}.`,
        ...(teksDari(data, "alasan") ? [`Alasan: ${teksDari(data, "alasan")}.`] : []),
        "E-tiket dan QR Anda tetap berlaku. Bila jam baru tidak cocok, Anda boleh membatalkan pesanan ini dengan refund penuh sebelum bus berangkat, lewat halaman pesanan.",
        "Mohon maaf atas perubahan ini.",
      ],
    };
  }
  if (jenis === "titik_pindah") {
    const turun = teksDari(data, "peran") === "turun";
    const titik = turun ? r.titikTurun : r.titikNaik;
    return {
      judul: turun ? "Titik turun pindah" : "Titik naik pindah",
      kalimat: [
        `Titik ${turun ? "turun" : "naik"} ${titik.nama} untuk perjalanan ${ruas} pindah ke ${titik.alamat}.`,
        ...(teksDari(data, "alamatLama") ? [`Alamat sebelumnya: ${teksDari(data, "alamatLama")}.`] : []),
        "Jam berangkat dan nomor kursi Anda tidak berubah.",
      ],
    };
  }
  if (jenis === "refund_po") {
    return {
      judul: "Dana tiket dikembalikan",
      kalimat: [
        `Kursi ${teksDari(data, "kursi")} pada perjalanan ${ruas} tidak tersedia di bus pengganti, jadi dana tiket itu sebesar ${uangDari(data, "nilai")} dikembalikan penuh.`,
        typeof data.sisa === "number" && data.sisa > 0
          ? "Tim kami akan menghubungi Anda untuk pengirimannya. Tiket lain pada pesanan ini tetap berlaku."
          : "Tim kami akan menghubungi Anda untuk pengirimannya.",
      ],
    };
  }
  const saluran = LABEL_SALURAN[teksDari(data, "saluran")] ?? "transfer";
  return {
    judul: "Refund sudah dikirim",
    kalimat: [
      `Refund ${uangDari(data, "nilai")} untuk pesanan ${r.kode} sudah dikirim lewat ${saluran}.`,
      ...(teksDari(data, "referensi") ? [`Nomor bukti: ${teksDari(data, "referensi")}.`] : []),
    ],
  };
}

export function emailKabar(jenis: JenisKabar, r: RincianPesanan, data: DataKabar, tautan: string): { subjek: string; teks: string; html: string } {
  const { judul, kalimat } = isiKabar(jenis, r, data);
  const teks = [judul, "", `Kode booking: ${r.kode}`, ...kalimat, "", `Rincian pesanan: ${tautan}`].join("\n");
  const html = `<!doctype html>
<html lang="id"><body style="margin:0;padding:24px;background:#f6f5f2;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1c1b19">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #dedcd6;border-radius:12px;padding:24px">
<p style="margin:0 0 4px;font-size:13px;color:#6b6963">Horas Trans · ${jenis === "pengingat_24" || jenis === "pengingat_3" ? "Pengingat" : "Pemberitahuan"}</p>
<h1 style="margin:0 0 16px;font-size:20px;font-weight:600">${amanHtml(judul)}</h1>
<p style="margin:0;font-size:13px;color:#6b6963">Kode booking</p>
<p style="margin:0 0 16px;font-family:'Courier New',monospace;font-size:22px;font-weight:700;letter-spacing:2px">${r.kode}</p>
${kalimat.map((k) => `<p style="margin:0 0 12px">${amanHtml(k)}</p>`).join("\n")}
<p style="margin:20px 0 0"><a href="${amanHtml(tautan)}" style="display:inline-block;background:#1c1b19;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px">Buka rincian pesanan</a></p>
</div>
</body></html>`;
  return { subjek: `Horas Trans ${r.kode}: ${judul}`, teks, html };
}

export function whatsappKabar(jenis: JenisKabar, r: RincianPesanan, data: DataKabar, tautan: string): string {
  const { judul, kalimat } = isiKabar(jenis, r, data);
  return [`*${judul}*`, `Kode booking: *${r.kode}*`, "", ...kalimat, "", `Rincian pesanan: ${tautan}`].join("\n");
}

/** Cadangan saat WhatsApp gagal: kalimat pokoknya saja, dengan tautan. */
export function smsKabar(jenis: JenisKabar, r: RincianPesanan, data: DataKabar, tautan: string): string {
  return `Horas Trans ${r.kode}: ${isiKabar(jenis, r, data).kalimat[0]} Rincian: ${tautan}`;
}
