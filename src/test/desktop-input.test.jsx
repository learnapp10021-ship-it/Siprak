import { describe, it, expect } from 'vitest'
import { parsePaste, searchItems, buildIndex } from '../lib/itemSearch'

const M = [
  { k: 'BRG-204', n: 'Bearing 6204', sat: 'Pcs', buf: '1', kons: '0', lead: '5' },
  { k: 'OLI-010', n: 'Oli Hidrolik 20L', sat: 'Jerigen', buf: '0', kons: '1', lead: '7' },
  { k: 'APD-007', n: 'Helm Safety', sat: 'Pcs', buf: '1', kons: '0', lead: '3' },
]

describe('tempel daftar barang', () => {
  it('membaca tab, spasi, titik koma, dan koma; kode tanpa memedulikan huruf besar atau tanda baca', () => {
    const r = parsePaste('BRG-204\t12\noli010  3\napd-007;20\nBRG204,5', M)
    expect(r.salah).toEqual([])
    expect(r.rows.map(x => [x.k, x.qty])).toEqual([['BRG-204', 17], ['OLI-010', 3], ['APD-007', 20]]) // kode ganda digabung
  })
  it('melaporkan kode yang tidak ada dan jumlah yang salah; baris tanpa jumlah tetap dikenali', () => {
    const r = parsePaste('XXX-1 4\nBRG-204 abc\nAPD-007\n\nOLI-010 2,5', M)
    expect(r.salah.map(s => s.no)).toEqual([1, 2])
    expect(r.rows.map(x => [x.k, x.qty])).toEqual([['APD-007', ''], ['OLI-010', 2.5]])
  })
  it('jumlah ribuan Indonesia: "1.200" = 1200', () => {
    expect(parsePaste('BRG-204 1.200', M).rows[0].qty).toBe(1200)
  })
  it('kosong -> tidak ada apa pun', () => {
    expect(parsePaste('  \n', M)).toEqual({ rows: [], salah: [] })
  })
  it('barang yang sering dipesan naik saat kotak pencarian kosong (boost)', () => {
    const boost = new Map([['APD-007', 5]])
    expect(searchItems(buildIndex(M), '', { boost }).out[0].k).toBe('APD-007')
  })
})
