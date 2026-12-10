// Uji acak: operasi nyata aplikasi dijalankan berurutan secara acak, dan relasi rantai SRL harus tetap utuh setelah SETIAP langkah.
import { describe, it, expect } from 'vitest'
import { produce } from 'immer'
import { buildSeed } from '../data/seed'
import { makeSel } from '../lib/selectors'
import { actions } from '../lib/actions'
import { auditSrl } from '../lib/trace'

const rng = seed => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }

function jalankan(seed, langkah) {
  const r = rng(seed)
  const pick = a => a[Math.floor(r() * a.length)]
  let db = buildSeed()
  const log = []
  let sukses = 0, srlN = 0
  const adminDept = d => db.U.filter(u => u.role == 'Admin Dept' && u.dept == d)[0]
  for (let n = 0; n < langkah; n++) {
    const sel = makeSel(db)
    const ero = db.I.filter(i => i.status == 'Sudah di ERO')
    const val = db.I.filter(i => i.status == 'Validasi Warehouse')
    const kons = db.K.filter(k => k.tahap == 'Sudah di ERO')
    const op = pick(['srl', 'srl', 'keluarkan', 'validasi', 'validasi', 'datang', 'datangAll', 'serah', 'serahAll', 'tutup', 'tahan', 'lepas'])
    let nama, args
    if (op == 'srl') {
      const dept = pick(['Produksi', 'Maintenance'])
      const pool = sel.poolOf(dept)
      if (!pool.length) continue
      nama = 'simpanSrl'; args = [{ no: 'SRL-F' + seed + '-' + ++srlN, est: '2026-12-20', me: adminDept(dept), ids: pool.filter(() => r() < 0.7).map(i => i.id) }]
    } else if (op == 'keluarkan' && val.length) { nama = 'keluarkan'; args = [{ ids: val.filter(() => r() < 0.4).map(i => i.id), alasan: 'uji acak', by: 'Uji' }] }
    else if (op == 'validasi' && db.K.some(k => k.tahap == 'Validasi Warehouse')) { nama = 'validasiSrl'; args = [pick(db.K.filter(k => k.tahap == 'Validasi Warehouse')).srl] }
    else if (op == 'datang' && kons.length) { const k = pick(kons); const s = sel.sisa(k); nama = 'datang'; args = [{ id: k.id, q: Math.max(1, Math.floor(r() * (s + 1))), l: r() < 0.2 ? 1 : 0, cat: 'acak', by: 'wati.wh' }] }
    else if (op == 'datangAll' && kons.length) { nama = 'datangAll'; args = [pick(kons).srl, 'wati.wh'] }
    else if (op == 'serah' && ero.length) { const i = pick(ero); nama = 'serah'; args = [i.id, Math.max(1, Math.floor(r() * (sel.siap(i) + 1)))] }
    else if (op == 'serahAll' && ero.length) { nama = 'serahAll'; args = [ero.filter(() => r() < 0.3).map(i => i.id)] }
    else if (op == 'tutup' && kons.length) { nama = 'tutup'; args = [pick(kons).id, 'acak'] }
    else if (op == 'tahan') { const a = db.I.filter(i => i.status == 'Approved'); if (!a.length) continue; nama = 'tahan'; args = [pick(a).id, 'acak'] }
    else if (op == 'lepas') { const a = db.I.filter(i => i.tahan); if (!a.length) continue; nama = 'lepas'; args = [pick(a).id] }
    else continue
    let res
    let next
    try { next = produce(db, d => { res = actions[nama](makeSel(d), d, ...args) }) } catch (e) { throw new Error('aksi ' + nama + ' melempar galat: ' + e.message + '\n' + JSON.stringify(log.slice(-4))) }
    if (res?.err) continue
    db = next; sukses++
    log.push(nama + ' ' + JSON.stringify(args).slice(0, 100))
    const hasil = auditSrl(db, makeSel(db)).filter(x => x.sev == 'error')
    if (hasil.length) return { gagal: true, seed, langkah: n, hasil: hasil.slice(0, 3), log: log.slice(-5) }
  }
  return { gagal: false, sukses }
}

describe('relasi SRL tetap utuh setelah operasi acak', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it('seed ' + seed + ': 300 langkah', () => {
      const h = jalankan(seed, 300)
      expect(h.gagal, JSON.stringify(h, null, 1)).toBe(false)
      expect(h.sukses).toBeGreaterThan(40) // pastikan uji benar-benar menjalankan banyak operasi nyata
    }, 60000)
  }
})
