import { describe, it, expect } from 'vitest'
import { buildIndex, search, marks, seringDiminta, tokens } from '../lib/itemSearch'

const M = [
  { k: 'GRD-102', n: 'Mata Gerinda Poles 4 inci', sat: 'Pcs', buf: '0', kons: '0', cls: 'NO-BUFFER STOCK' },
  { k: 'GRD-101', n: 'Mata Gerinda Potong 4 inci', sat: 'Pcs', buf: '1', kons: '0', cls: 'BUFFER STOCK' },
  { k: 'BOR-201', n: 'Mata Bor HSS 8mm', sat: 'Pcs', buf: '1', kons: '0' },
  { k: 'BOR-202', n: 'Mata Bor HSS 10mm', sat: 'Pcs', buf: '0', kons: '0' },
  { k: 'KBL-005', n: 'Kabel Tie 30cm', sat: 'Pack', buf: '0', kons: '1' },
  { k: 'NEW-0001', n: 'Selang Spiral Baru', sat: 'Meter', buf: '0', kons: '0', spek: 'diameter 12mm' },
]
const idx = buildIndex(M)
const kode = q => search(idx, q).out.map(m => m.k)

describe('pencarian barang', () => {
  it('article tanpa tanda hubung atau dengan spasi menemukan barang yang sama', () => {
    expect(kode('GRD-102')[0]).toBe('GRD-102')
    expect(kode('grd102')[0]).toBe('GRD-102')
    expect(kode('grd 102')[0]).toBe('GRD-102')
    expect(kode('GRD 102')).toContain('GRD-102')
  })
  it('article persis di atas, lalu awalan article, lalu nama', () => {
    expect(kode('bor-201')[0]).toBe('BOR-201')
    expect(kode('bor')).toEqual(['BOR-201', 'BOR-202']) // awalan article dan awal nama sama kuatnya: urut nama
    const r = kode('gerinda')
    expect(r.slice().sort()).toEqual(['GRD-101', 'GRD-102'])
  })
  it('beberapa kata harus cocok semuanya, tanpa peduli urutan atau huruf besar', () => {
    expect(kode('mata bor 10')).toEqual(['BOR-202'])
    expect(kode('10mm BOR')).toEqual(['BOR-202'])
    expect(kode('poles 4 INCI')).toEqual(['GRD-102'])
    expect(kode('bor gerinda')).toEqual([])
  })
  it('mencari juga lewat spek dan class', () => {
    expect(kode('diameter 12')).toEqual(['NEW-0001'])
    expect(kode('buffer stock')).toContain('GRD-101')
  })
  it('kolom kosong atau spasi saja tidak menghasilkan apa pun', () => {
    expect(search(idx, '').out).toEqual([])
    expect(search(idx, '   ').total).toBe(0)
  })
  it('membatasi jumlah hasil tetapi tetap melaporkan total', () => {
    const banyak = Array.from({ length: 3000 }, (_, n) => ({ k: 'ART-' + String(n).padStart(4, '0'), n: 'Baut Standar ' + n, sat: 'Pcs', buf: '0', kons: '0' }))
    const r = search(buildIndex(banyak), 'baut', 40)
    expect(r.out.length).toBe(40)
    expect(r.total).toBe(3000)
  })
  it('tetap cepat untuk 5.000 barang', () => {
    const banyak = Array.from({ length: 5000 }, (_, n) => ({ k: 'ART-' + String(n).padStart(4, '0'), n: 'Baut Standar Nomor ' + n, sat: 'Pcs', buf: '0', kons: '0' }))
    const t0 = performance.now()
    const ix = buildIndex(banyak)
    const t1 = performance.now()
    for (let n = 0; n < 20; n++) search(ix, n % 2 ? 'baut 49' : 'art4999')
    const t2 = performance.now()
    expect(t1 - t0).toBeLessThan(500) // indeks dibuat sekali
    expect((t2 - t1) / 20).toBeLessThan(40) // per ketikan
  })
})

describe('sorotan kata', () => {
  it('menandai bagian yang cocok tanpa mengubah teks', () => {
    const s = marks('Mata Bor HSS 10mm', 'bor 10')
    expect(s.map(x => x.t).join('')).toBe('Mata Bor HSS 10mm')
    expect(s.filter(x => x.hit).map(x => x.t)).toEqual(['Bor', '10'])
  })
  it('tanpa kata cari atau teks kosong', () => {
    expect(marks('Mata Bor', '')).toEqual([{ t: 'Mata Bor', hit: false }])
    expect(marks('', 'bor')).toEqual([{ t: '', hit: false }])
    expect(tokens('  a  b ')).toEqual(['a', 'b'])
  })
})

describe('barang yang sering diminta', () => {
  const db = {
    M,
    R: [{ id: 'R1', by: 'u1', tgl: '2026-11-01' }, { id: 'R2', by: 'u1', tgl: '2026-11-10' }, { id: 'R3', by: 'u1', tgl: '2026-11-20' }, { id: 'R9', by: 'u2', tgl: '2026-11-25' }],
    I: [
      { req: 'R1', kode: 'BOR-201' }, { req: 'R2', kode: 'BOR-201' }, { req: 'R3', kode: 'KBL-005' }, { req: 'R2', kode: 'GRD-101' },
      { req: 'R9', kode: 'GRD-102' }, { req: 'R3', kode: 'TIDAK-ADA-DI-MASTER' },
    ],
  }
  it('urut dari yang paling sering, lalu terbaru; hanya milik pengguna dan yang masih di master', () => {
    expect(seringDiminta(db, 'u1').map(m => m.k)).toEqual(['BOR-201', 'KBL-005', 'GRD-101'])
    expect(seringDiminta(db, 'u2').map(m => m.k)).toEqual(['GRD-102'])
    expect(seringDiminta(db, 'orang-baru')).toEqual([])
    expect(seringDiminta(db, 'u1', 2).length).toBe(2)
  })
})
