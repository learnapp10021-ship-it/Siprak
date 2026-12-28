// Pencocokan SRL dengan hasil impor Monitoring. Dua kunci harus sama persis: No. SRL = No. Pra RO DAN kode barang = Kode Item.
import { adaSrl, rankProgress, terakhir } from './monitor'
import { isBaru, kunciSrl, kunciKode } from './utils'
export { kunciSrl, kunciKode }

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

// "Pcs", "PCS", "PC" dianggap sama; selain itu harus persis
const satuan = v => { const s = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return s.length > 2 && s.endsWith('S') ? s.slice(0, -1) : s }

// Validasi otomatis: barang SRL yang menunggu validasi dan SEMUANYA sama dengan laporan Pra RO (No. SRL, kode, jumlah, satuan).
// Jumlah atau satuan yang kosong di laporan dianggap TIDAK cocok: yang tidak pasti selalu diperiksa manusia.
// Mengembalikan { lolos: [{ id, total }], periksa: Map(id konsolidasi -> alasan) }. total dikirim ke aksi supaya data yang berubah di tengah jalan tidak lolos.
export function pilahValidasi(db, sel, idx) {
  const lolos = [], periksa = new Map()
  const tunggu = (db.K || []).filter(k => k.tahap == 'Validasi Warehouse')
  if (!idx || !tunggu.length) return { lolos, periksa }
  const kunci = k => kunciSrl(k.srl) + '|' + kunciKode(k.kode)
  const perlu = new Set(tunggu.map(kunci))
  // Barang yang sama bisa punya lebih dari satu baris di SRL yang sama (mis. susulan): jumlahnya dibandingkan sebagai satu kesatuan
  const jumlah = new Map()
  for (const k of db.K) if (k.tahap != 'Dikeluarkan' && perlu.has(kunci(k))) jumlah.set(kunci(k), (jumlah.get(kunci(k)) || 0) + sel.total(k))
  for (const k of tunggu) {
    const tot = jumlah.get(kunci(k)), c = cocokkan(idx, k.srl, k.kode, tot), sat = sel.mi(k.kode)?.sat
    const alasan = c.status == 'belum' ? 'Belum ada di impor Monitoring'
      : c.status == 'baru' ? 'Article number belum diisi'
      : c.status == 'kode' ? 'Kode tidak ada di laporan SRL ini'
      : c.status == 'qty' ? `Jumlah beda: SRL ${tot}, laporan ${c.qtyLap}`
      : c.qtyLap == null || !(tot > 0) ? 'Jumlah di laporan kosong'
      : !satuan(c.um) || !satuan(sat) || satuan(c.um) != satuan(sat) ? `Satuan beda: ${sat || '-'}, laporan ${c.um || '-'}`
      : ''
    if (alasan) periksa.set(k.id, alasan)
    else lolos.push({ id: k.id, total: sel.total(k) })
  }
  return { lolos, periksa }
}
