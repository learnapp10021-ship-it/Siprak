// Trace selisih laporan Pra RO dengan request di sistem (untuk Admin Dept).
// Kunci: No. Pra RO = No. SRL, lalu kode barang. Barang tanpa kode di laporan dicocokkan lewat nama item baru (NEW-xxxx).
// Hanya menghitung; tidak mengubah data. Pencatatan barang susulan = aksi `susulan`, alasan = rpc nrb_monitor_alasan.
import { indeksMonitor } from './cocok'
import { adaSrl } from './monitor'
import { isBaru, kunciSrl, kunciKode } from './utils'

const angka = v => {
  const s = String(v ?? '').trim()
  if (s === '') return null
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
const rapih = n => Math.round(n * 1e6) / 1e6

// No. SRL yang ada di sistem (semua departemen). Dipakai daftar Monitoring: hanya Pra RO yang punya request di sistem yang tampil.
export const srlDiSistem = db => new Set((db.L || []).map(l => kunciSrl(l.no)))

// rows = baris laporan (impor + isian manual), db = data sistem, sel = selector (total/sisa), me = Admin Dept yang melihat,
// alasan = daftar alasan tersimpan [{ key, alasan, by_id, at }]
export function selisih({ rows, db, sel, me, alasan = [] }) {
  const out = { tambah: [], tanpaSrl: [], tanpaFile: [], lebih: [], belum: 0 }
  if (!db || !me) return out
  const idx = indeksMonitor(rows || [])
  const am = new Map((alasan || []).map(a => [a.key, a]))
  const ada = srlDiSistem(db)

  // item baru: nama -> kode sementara, supaya barang tanpa kode di laporan tetap bisa dicocokkan
  const baru = new Map()
  for (const m of db.M || []) if (isBaru(m.k) && !baru.has(kunciKode(m.n))) baru.set(kunciKode(m.n), m.k)
  const namaM = new Map()
  const nm = k => {
    if (!namaM.size) for (const m of db.M || []) namaM.set(kunciKode(m.k), m)
    return namaM.get(kunciKode(k))
  }

  const konsBySrl = new Map()
  for (const k of db.K || []) {
    if (k.tahap == 'Dikeluarkan') continue
    const s = kunciSrl(k.srl)
    if (!konsBySrl.has(s)) konsBySrl.set(s, [])
    konsBySrl.get(s).push(k)
  }

  for (const l of (db.L || []).filter(x => x.dept == me.dept)) {
    const sk = kunciSrl(l.no)
    const per = idx.get(sk)
    if (!per) continue // laporan belum memuat SRL ini: tidak ada yang bisa dibandingkan

    // Sistem: jumlah dan sisa per kode
    const sis = new Map()
    for (const k of konsBySrl.get(sk) || []) {
      const c = kunciKode(k.kode)
      const a = sis.get(c) || { kode: k.kode, total: 0, sisa: 0 }
      a.total += sel.total(k)
      a.sisa += sel.sisa(k)
      sis.set(c, a)
    }

    // Laporan: jumlah per kode efektif (tanpa kode -> kode item baru bernama sama, bila ada)
    const lap = new Map()
    for (const [c, rs] of per) {
      for (const r of rs) {
        const ef = c || kunciKode(baru.get(kunciKode(r.nama))) || '~' + kunciKode(r.nama)
        const a = lap.get(ef) || { kode: r.kode || '', nama: r.nama, um: r.um, pemohon: r.pemohon, qty: 0, kosong: false }
        const n = angka(r.qty)
        if (n == null) a.kosong = true
        else a.qty += n
        lap.set(ef, a)
      }
    }

    const tanpaFileSrl = []
    for (const [c, a] of sis) if (!lap.has(c) && a.sisa > 0) tanpaFileSrl.push([c, a])
    for (const [c, a] of tanpaFileSrl) {
      const m = nm(a.kode)
      out.tanpaFile.push({ key: `tanpaFile|${sk}|${c}`, pra: l.no, srl: l.no, kode: a.kode, nama: (m && m.n) || a.kode, um: (m && m.sat) || '', sistem: rapih(a.total) })
    }
    const lain = tanpaFileSrl.map(([, a]) => a.kode)

    for (const [ef, a] of lap) {
      const s = sis.get(ef)
      const sistem = s ? s.total : 0
      const kunci = ef.startsWith('~') ? ef : ef
      if (a.kosong && a.qty === 0) {
        // jumlah tidak terbaca di laporan: hanya bisa dikatakan "belum tercatat" bila sistem juga tidak punya
        if (!sistem) out.tambah.push({ key: `tambah|${sk}|${kunci}`, pra: l.no, srl: l.no, kode: a.kode, nama: a.nama, um: a.um, qty: '', ada: 0, pemohon: a.pemohon, lain })
        continue
      }
      if (a.qty > sistem) {
        out.tambah.push({ key: `tambah|${sk}|${kunci}`, pra: l.no, srl: l.no, kode: a.kode, nama: a.nama, um: a.um, qty: rapih(a.qty - sistem), ada: rapih(sistem), pemohon: a.pemohon, lain: sistem ? [] : lain })
      } else if (sistem > a.qty) {
        out.lebih.push({ key: `lebih|${sk}|${kunci}|${rapih(sistem)}|${rapih(a.qty)}`, pra: l.no, srl: l.no, kode: a.kode, nama: a.nama, um: a.um, sistem: rapih(sistem), laporan: rapih(a.qty) })
      }
    }
  }

  // Pra RO di laporan (diimpor dept ini) yang sama sekali tidak punya SRL di sistem
  const g = new Map()
  for (const r of rows || []) {
    if (!me.dept || r.imp_dept != me.dept || !adaSrl(r.pra, r.src)) continue
    const s = kunciSrl(r.pra)
    if (ada.has(s)) continue
    const x = g.get(s) || { key: `tanpaSrl|${s}`, pra: r.pra, kode: r.kode || '', nama: r.nama, pemohon: r.pemohon, n: 0 }
    x.n++
    g.set(s, x)
  }
  out.tanpaSrl = [...g.values()]

  for (const j of ['tanpaSrl', 'tanpaFile', 'lebih']) for (const x of out[j]) { x.alasan = am.get(x.key) || null; if (!x.alasan) out.belum++ }
  out.belum += out.tambah.length
  for (const j of ['tambah', 'tanpaSrl', 'tanpaFile', 'lebih']) out[j].sort((a, b) => String(a.pra).localeCompare(String(b.pra), undefined, { numeric: true }) || String(a.nama).localeCompare(String(b.nama)))
  return out
}
