import { Pill } from './ui'
import { lalu, minsAgo, stokTerakhir, tglJam } from '../lib/utils'

// Stok dari master item (kolom Stok hasil impor stock). Dipakai di form Buat request supaya pemohon tahu persediaan sebelum meminta.
export const adaStok = m => !!m && String(m.stok ?? '') !== '' && Number.isFinite(+m.stok)
const fmtN = n => (+n).toLocaleString('id-ID')

// Teks pendek untuk daftar pilihan barang. Kosong bila stok belum diimpor untuk item itu.
export const stokTeks = m => (adaStok(m) ? (+m.stok > 0 ? 'Stok ' + fmtN(m.stok) + ' ' + m.sat : 'Stok habis') : '')

// Pil stok pada barang terpilih: hijau bila ada, merah bila habis, abu-abu bila belum ada datanya.
export const StokPill = ({ m }) => (
  adaStok(m)
    ? <Pill t={+m.stok > 0 ? 't-ok' : 't-bad'}>{+m.stok > 0 ? 'Stok ' + fmtN(m.stok) + ' ' + m.sat : 'Stok habis'}</Pill>
    : <Pill t="t-gray">Stok belum diisi</Pill>
)

// Peringatan lunak (tidak memblokir) bila jumlah yang diminta melebihi stok tersedia.
export function StokCek({ m, qty }) {
  if (!adaStok(m) || !(+qty > 0) || +m.stok <= 0 || +qty <= +m.stok) return null
  return <span className="hint stok-w" role="status">Jumlah melebihi stok tersedia ({fmtN(m.stok)} {m.sat})</span>
}

// Satu baris waktu stock terakhir diperbarui, supaya pemohon tahu seberapa baru angka stoknya.
export function StokMini({ M }) {
  const at = stokTerakhir(M)
  return (
    <p className="stok-mini mut" role="status">
      {at ? <>Stock diperbarui: <b>{tglJam(at)}</b> ({lalu(minsAgo(at))}).</> : 'Waktu stock diperbarui belum tercatat.'} Angka stok tampil di tiap barang.
    </p>
  )
}
