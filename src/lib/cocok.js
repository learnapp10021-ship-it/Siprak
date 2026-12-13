// Pencocokan SRL dengan hasil impor Monitoring. Dua kunci harus sama persis: No. SRL = No. Pra RO DAN kode barang = Kode Item.
import { adaSrl, rankProgress, terakhir } from './monitor'
import { isBaru } from './utils'

// Hanya perapian yang tidak bisa mengubah arti: spasi, huruf besar, dan awalan "SRL"
export const kunciSrl = v => String(v ?? '').trim().toUpperCase().replace(/\s+/g, '').replace(/^SRL[-.:]?(?=\d+$)/, '')
export const kunciKode = v => String(v ?? '').trim().toUpperCase()

export function indeksMonitor(rows) {
  const m = new Map() // No. SRL -> kode -> baris laporan
  for (const r of rows || []) {
    if (!adaSrl(r.pra, r.src)) continue
    const s = kunciSrl(r.pra)
    let per = m.get(s)
    if (!per) m.set(s, (per = new Map()))
    const k = kunciKode(r.kode)
    if (!per.has(k)) per.set(k, [])
    per.get(k).push(r)
  }
  return m
}

// status: 'cocok' | 'qty' (cocok, qty beda) | 'kode' (SRL ada, kode tidak ada) | 'belum' (SRL belum ada di impor) | 'baru' (belum punya article)
export function cocokkan(idx, srl, kode, qty) {
  if (isBaru(kode)) return { status: 'baru' }
  const per = idx.get(kunciSrl(srl))
  if (!per) return { status: 'belum' }
  const rows = per.get(kunciKode(kode))
  if (!rows) return { status: 'kode', kodeLaporan: [...per.keys()].filter(Boolean) }
  // Beberapa baris kembar: qty dijumlah, progres diambil yang paling tertinggal
  const x = rows.reduce((a, r) => (rankProgress(r.prog) < rankProgress(a.prog) ? r : a))
  const angka = rows.map(r => (String(r.qty ?? '').trim() === '' ? NaN : +r.qty))
  const qtyLap = angka.some(isNaN) ? null : angka.reduce((a, b) => a + b, 0)
  const beda = qty != null && qtyLap != null && +qty !== qtyLap
  const unik = f => [...new Set(rows.map(r => r[f]).filter(Boolean))].join(', ')
  return { status: beda ? 'qty' : 'cocok', prog: x.prog, qtyLap, um: x.um, ro: unik('ro'), po: unik('po'), ap: terakhir(x.ap) }
}
