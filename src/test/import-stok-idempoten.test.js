// Impor stock: item yang sudah ada diperbarui (tidak dobel), termasuk impor ulang, baris kembar dalam satu file, dan kode lama berformat beda.
import { describe, it, expect } from 'vitest'
import { produce } from 'immer'
import { buildSeed } from '../data/seed'
import { makeSel } from '../lib/selectors'
import { actions } from '../lib/actions'
import { parseMaster } from '../lib/utils'

const H = 'Kode\tNama\tSatuan\tBuffer\tKonsinyasi\tLead\tStok\n'
const imp = (db, t) => { let r; const n = produce(db, d => { r = actions.importMaster(makeSel(d), d, parseMaster(t)) }); return [n, r] }
const jml = (db, k) => db.M.filter(m => m.k.toUpperCase().replace(/\s+/g, '-') == k).length

describe('importMaster: update, bukan dobel', () => {
  it('impor ulang file yang sama tidak menambah item; stok yang berubah diperbarui', () => {
    const db = buildSeed()
    const n0 = db.M.length
    const [a, r1] = imp(db, H + 'Z-1\tA\tPcs\t1\t0\t3\t5\nZ-2\tB\tPcs\t1\t0\t3\t6')
    expect(r1.ok).toContain('2 item baru')
    const [b, r2] = imp(a, H + 'Z-1\tA\tPcs\t1\t0\t3\t9\nZ-2\tB\tPcs\t1\t0\t3\t6')
    expect(r2.ok).toContain('0 item baru, 1 item diperbarui')
    expect(b.M.length).toBe(n0 + 2)
    expect(b.M.find(m => m.k == 'Z-1').stok).toBe('9')
  })
  it('kode sama dengan huruf/spasi berbeda dikenali sebagai item yang sama; baris kembar dalam file memakai baris terakhir', () => {
    const [a] = imp(buildSeed(), H + 'Z-1\tA\tPcs\t1\t0\t3\t5\nZ-2\tB\tPcs\t1\t0\t3\t6')
    const [b] = imp(a, H + 'z-1\tA\tPcs\t1\t0\t3\t9\n Z 2 \tB\tPcs\t1\t0\t3\t7\nZ-1\tA\tPcs\t1\t0\t3\t11')
    expect(jml(b, 'Z-1')).toBe(1)
    expect(jml(b, 'Z-2')).toBe(1)
    expect(b.M.find(m => m.k == 'Z-1').stok).toBe('11')
    expect(b.M.find(m => m.k == 'Z-2').stok).toBe('7')
  })
  it('item lama yang tersimpan dengan format kode berbeda diperbarui di tempat (kode lama tetap), tidak dibuatkan duplikat', () => {
    const lama = produce(buildSeed(), d => { d.M.push({ k: 'abc 7', n: 'L', sat: 'Pcs', buf: '1', kons: '0', lead: '3', cls: '' }) })
    const [b, r] = imp(lama, H + 'ABC 7\tL\tPcs\t1\t0\t3\t4')
    expect(r.ok).toContain('0 item baru, 1 item diperbarui')
    expect(jml(b, 'ABC-7')).toBe(1)
    expect(b.M.find(m => m.k == 'abc 7').stok).toBe('4')
  })
  it('impor tanpa kolom stok tidak menghapus stok lama', () => {
    const [a] = imp(buildSeed(), H + 'Z-1\tA\tPcs\t1\t0\t3\t5')
    const [b] = imp(a, 'Kode\tNama\tSatuan\nZ-1\tA\tPcs')
    expect(b.M.find(m => m.k == 'Z-1').stok).toBe('5')
  })
})
