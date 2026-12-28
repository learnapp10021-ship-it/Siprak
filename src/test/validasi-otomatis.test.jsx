// Validasi SRL otomatis: hanya barang yang SAMA PERSIS dengan laporan Monitoring yang lolos; sisanya diperiksa manusia.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { produce } from 'immer'

const fake = vi.hoisted(() => ({ rows: [] }))
vi.mock('../lib/api', async orig => ({ ...(await orig()), monitor: { list: async () => fake.rows.map(r => ({ ...r })), dokList: async () => [], alasanList: async () => [] } }))
const { buildSeed } = await import('../data/seed')
const { makeSel } = await import('../lib/selectors')
const { indeksMonitor, pilahValidasi } = await import('../lib/cocok')
const { actions } = await import('../lib/actions')
const { AppProvider } = await import('../store')
const { Shell } = await import('../App')
const { muatMonitor } = await import('../components/CekSrl')

const db0 = () => buildSeed()
const tunggu = db => db.K.filter(k => k.tahap == 'Validasi Warehouse')
const lapor = (db, k, o = {}) => ({ id: k.id, pra: k.srl, src: 'EAM', kode: k.kode, nama: 'x', qty: String(makeSel(db).total(k)), um: makeSel(db).mi(k.kode).sat, prog: 'Proses Pricing', ap: '', ro: '', po: '', ...o })
const pilah = (db, rows) => pilahValidasi(db, makeSel(db), indeksMonitor(rows))
const run = (db, name, ...a) => { let r; const next = produce(db, d => { r = actions[name](makeSel(d), d, ...a) }); return { r, next } }

describe('pilahValidasi', () => {
  it('sama persis lolos; kode, jumlah, atau satuan berbeda diperiksa dengan alasannya', () => {
    const db = db0(), l = tunggu(db)
    expect(l.length).toBeGreaterThanOrEqual(4)
    const [a, b, c, d] = l
    const h = pilah(db, [lapor(db, a), lapor(db, b, { qty: '999' }), lapor(db, c, { um: 'DRUM' }), lapor(db, d, { kode: 'LAIN-1' }), ...l.slice(4).map(k => lapor(db, k, { qty: '' }))])
    expect(h.lolos).toEqual([{ id: a.id, total: makeSel(db).total(a) }])
    expect(h.periksa.get(b.id)).toMatch(/Jumlah beda: .* laporan 999/)
    expect(h.periksa.get(c.id)).toMatch(/Satuan beda/)
    expect(h.periksa.get(d.id)).toMatch(/Kode tidak ada/)
    for (const k of l.slice(4)) expect(h.periksa.get(k.id)).toBe('Jumlah di laporan kosong')
  })
  it('satuan kosong di laporan tidak lolos; PC dan Pcs dianggap sama', () => {
    const db = db0(), k = tunggu(db)[0]
    expect(pilah(db, [lapor(db, k, { um: '' })]).lolos).toEqual([])
    const pcs = produce(db, d => { d.M.find(m => m.k == k.kode).sat = 'Pcs' })
    expect(pilah(pcs, [lapor(pcs, k, { um: 'PC' })]).lolos.length).toBe(1)
  })
  it('SRL yang belum ada di laporan, atau laporan belum termuat, tidak meloloskan apa pun', () => {
    const db = db0()
    expect(pilah(db, []).lolos).toEqual([])
    expect(pilahValidasi(db, makeSel(db), null).lolos).toEqual([])
  })
  it('baris kembar di laporan dijumlah dulu sebelum dibandingkan', () => {
    const db = db0(), k = tunggu(db).find(x => makeSel(db).total(x) >= 2), t = makeSel(db).total(k)
    expect(pilah(db, [lapor(db, k, { qty: '1' }), lapor(db, k, { id: 'z', qty: String(t - 1) })]).lolos.length).toBe(1)
    expect(pilah(db, [lapor(db, k), lapor(db, k, { id: 'z', qty: '1' })]).lolos).toEqual([])
  })
})

describe('aksi validasiOtomatis', () => {
  it('hanya barang yang disebut yang maju; jumlah yang berubah sejak dicocokkan dilewati; aman diulang', () => {
    const db = db0(), [a, b] = tunggu(db), s = makeSel(db)
    const { r, next } = run(db, 'validasiOtomatis', [{ id: a.id, total: s.total(a) }, { id: b.id, total: s.total(b) + 1 }])
    expect(r.ok).toMatch(/^1 barang di /)
    expect(next.K.find(k => k.id == a.id).tahap).toBe('Sudah di ERO')
    expect(next.I.filter(i => i.kon == a.id).every(i => i.status == 'Sudah di ERO')).toBe(true)
    expect(next.K.find(k => k.id == b.id).tahap).toBe('Validasi Warehouse')
    const lagi = run(next, 'validasiOtomatis', [{ id: a.id, total: s.total(a) }])
    expect(lagi.r).toEqual({ ok: '' })
    expect(lagi.next).toBe(next)
  })
})

describe('di aplikasi', () => {
  beforeEach(() => { localStorage.clear(); window.scrollTo = () => {}; window.matchMedia = q => ({ matches: /1024/.test(q), media: q, addEventListener() {}, removeEventListener() {} }) })
  afterEach(cleanup)
  const buka = async id => {
    const c = render(<AppProvider><Shell /></AppProvider>).container
    const s = await waitFor(() => { const e = c.querySelector('.login select'); expect(e).toBeTruthy(); return e })
    fireEvent.change(s, { target: { value: id } }); fireEvent.click(c.querySelector('.login button[type=submit]'))
    await waitFor(() => expect(c.querySelector('nav button')).toBeTruthy())
    return c
  }
  it('Admin Warehouse: yang cocok hilang dari daftar sendiri, yang berbeda tetap ada beserta alasannya', async () => {
    const db = db0(), l = tunggu(db), beda = l[0]
    fake.rows = l.map(k => lapor(db, k, k == beda ? { qty: '999' } : {}))
    muatMonitor(true)
    const c = await buka('joko.wh')
    await waitFor(() => expect(c.querySelector('#toast')?.textContent).toMatch(new RegExp(`${l.length - 1} barang .*divalidasi otomatis`)), { timeout: 4000 })
    await waitFor(() => expect(c.querySelectorAll('main .row .vl').length).toBe(db.I.filter(i => i.kon == beda.id && i.status == 'Validasi Warehouse').length))
    expect(c.querySelector('main').textContent).toMatch(/Jumlah beda: SRL \d+, laporan 999/)
  })
  it('Katalog Admin Warehouse memuat kelola barang; menu Master item sudah tidak ada', async () => {
    fake.rows = []
    const c = await buka('joko.wh')
    expect([...c.querySelectorAll('nav button')].some(b => /Master item/.test(b.textContent))).toBe(false)
    fireEvent.click([...c.querySelectorAll('nav button')].find(b => /Katalog/.test(b.textContent)))
    const ubah = await waitFor(() => { const b = [...c.querySelectorAll('main button')].find(x => x.textContent == 'Ubah'); expect(b).toBeTruthy(); return b })
    fireEvent.click(ubah)
    const nama = await screen.findByLabelText('Nama item')
    fireEvent.change(nama, { target: { value: 'Nama Baru Uji' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    await waitFor(() => expect(c.querySelector('main').textContent).toContain('Nama Baru Uji'))
    expect(screen.getByRole('button', { name: '+ Tambah item' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Impor dari Excel' })).toBeTruthy()
  })
})
