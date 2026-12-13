import { describe, it, expect } from 'vitest'
import { buildIndex, searchItems, segments, seringDipesan, mesinSering, norm } from '../lib/itemSearch'

const M = [
  { k: '83010010006', n: 'AMPLAS NO 0', sat: 'LB', spek: '', cls: 'BUFFER STOCK' },
  { k: 'BRG-6204', n: 'BEARING 6204 2RS', sat: 'PC', spek: 'SKF', cls: '' },
  { k: 'BRG-6205', n: 'BEARING 6205 ZZ', sat: 'PC', spek: '', cls: '' },
  { k: 'OLI-01', n: 'OLI HIDROLIK ISO 68', sat: 'LTR', spek: '', cls: 'KONSINYASI' },
  { k: 'BRG-62', n: 'KUNCI BEARING', sat: 'PC', spek: '', cls: '' },
]
const idx = buildIndex(M)
const kodes = r => r.out.map(m => m.k)

describe('pencarian master item', () => {
  it('norm: huruf besar, tanda baca, dan aksen tidak berpengaruh', () => {
    expect(norm('  6204-2RS / Éé ')).toBe('6204 2rs ee')
  })
  it('semua kata harus cocok (kode, nama, spek, atau class)', () => {
    expect(kodes(searchItems(idx, 'bearing 6204'))).toEqual(['BRG-6204'])
    expect(kodes(searchItems(idx, 'skf'))).toEqual(['BRG-6204']) // spek
    expect(kodes(searchItems(idx, 'konsinyasi'))).toEqual(['OLI-01']) // class
    expect(kodes(searchItems(idx, 'bearing ngawur'))).toEqual([])
  })
  it('tanda baca dan spasi tidak menghalangi: 62042rs, 6204-2rs, "6204 2 rs"', () => {
    for (const q of ['62042rs', '6204-2RS', '6204 2 rs']) expect(kodes(searchItems(idx, q)), q).toEqual(['BRG-6204'])
  })
  it('urutan: kode persis > awalan kode > awal kata nama > sisanya', () => {
    expect(kodes(searchItems(idx, 'brg-62'))[0]).toBe('BRG-62') // persis
    expect(kodes(searchItems(idx, 'brg62'))).toEqual(['BRG-62', 'BRG-6204', 'BRG-6205']) // awalan, urutan master untuk seri
    expect(kodes(searchItems(idx, 'bearing'))).toEqual(['BRG-6204', 'BRG-6205', 'BRG-62']) // awal kata dulu, "KUNCI BEARING" juga awal kata
  })
  it('filter dan batas hasil; total menghitung semua yang cocok', () => {
    const r = searchItems(idx, 'bearing', { limit: 1, filter: m => m.sat == 'PC' })
    expect(r.out).toHaveLength(1)
    expect(r.total).toBe(3)
  })
  it('tanpa kata kunci: semua item mengikuti urutan master; boost menaikkan barang favorit', () => {
    expect(kodes(searchItems(idx, ''))).toEqual(M.map(m => m.k))
    const boost = new Map([['OLI-01', 5]])
    expect(kodes(searchItems(idx, '', { boost }))[0]).toBe('OLI-01')
  })
  it('segments menyorot kata yang cocok tanpa HTML', () => {
    expect(segments('BEARING 6204 2RS', 'bearing 2rs')).toEqual([{ t: 'BEARING', hit: true }, { t: ' 6204 ', hit: false }, { t: '2RS', hit: true }])
    expect(segments('<b>x</b>', '')).toEqual([{ t: '<b>x</b>', hit: false }])
  })
  it('tetap cepat untuk 8000 item (pencarian beruntun)', () => {
    const big = Array.from({ length: 8000 }, (_, i) => ({ k: 'ITM-' + String(i).padStart(5, '0'), n: (i % 7 ? 'BAUT ' : 'BEARING ') + (1000 + i) + ' STEEL', sat: 'PC', spek: '', cls: '' }))
    const t0 = performance.now()
    const bi = buildIndex(big)
    const build = performance.now() - t0
    const t1 = performance.now()
    for (const q of ['b', 'be', 'bea', 'bearing', 'bearing 10', 'bearing 1007', '1007', 'itm-0070']) searchItems(bi, q)
    const per = (performance.now() - t1) / 8
    expect(build).toBeLessThan(500)
    expect(per).toBeLessThan(40)
    expect(searchItems(bi, 'itm-00070').out[0].k).toBe('ITM-00070')
  })
})

describe('barang dan mesin yang sering dipakai', () => {
  const db = {
    M,
    R: [{ id: 'R1', by: 'u1', tgl: '2026-01-01' }, { id: 'R2', by: 'u1', tgl: '2026-02-01' }, { id: 'R3', by: 'u2', tgl: '2026-03-01' }],
    I: [
      { req: 'R1', kode: 'BRG-6204', mesin: 'PM 1' }, { req: 'R2', kode: 'BRG-6204', mesin: 'PM 1' },
      { req: 'R2', kode: 'OLI-01', mesin: 'PM 2' }, { req: 'R1', kode: 'NEW-0001', mesin: '' },
      { req: 'R3', kode: 'BRG-6205', mesin: 'PM 9' },
    ],
  }
  it('hanya milik pengguna itu, terbanyak dulu, kode yang sudah tidak ada di master diabaikan', () => {
    expect(seringDipesan(db, 'u1')).toEqual(['BRG-6204', 'OLI-01'])
    expect(seringDipesan(db, 'u2')).toEqual(['BRG-6205'])
    expect(seringDipesan(db, 'tidak-ada')).toEqual([])
  })
  it('mesin terbanyak dulu, kosong dilewati', () => {
    expect(mesinSering(db, 'u1')).toEqual(['PM 1', 'PM 2'])
  })
})
