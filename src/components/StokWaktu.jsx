import { minsAgo, stokTerakhir, tglJam, lalu } from '../lib/utils'

// Dianggap "baru diperbarui" bila impor terakhir belum lewat batas ini (menit). Ubah angka ini untuk menyesuaikan.
export const STOK_BARU_MENIT = 6 * 60

// Banner waktu stock terakhir diperbarui. mode 'lihat' = menu Stock (semua peran), 'impor' = di dalam dialog Impor master item.
export function StokWaktu({ M, mode = 'lihat' }) {
  const at = stokTerakhir(M)
  if (!at) {
    return <div className="qad-banner stok-n" role="status">Waktu stock diperbarui belum tercatat. Akan tercatat otomatis setelah impor stock berikutnya.</div>
  }
  const m = minsAgo(at)
  const baru = m <= STOK_BARU_MENIT
  const cls = 'qad-banner' + (baru ? (mode === 'impor' ? ' t-warn' : ' t-ok') : ' stok-n')
  const pesan = mode === 'impor'
    ? (baru ? 'Stock baru saja diperbarui. Impor ulang hanya bila memang ada perubahan.' : 'Cek waktu ini sebelum impor supaya tidak impor ulang.')
    : (baru ? 'Data baru diperbarui, tidak perlu impor ulang.' : 'Impor stock dilakukan oleh admin.')
  return (
    <div className={cls} role="status">
      <b>Stock diperbarui: {tglJam(at)}</b> ({lalu(m)})<br />{pesan}
    </div>
  )
}
