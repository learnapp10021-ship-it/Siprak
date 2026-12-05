// Form request mengikuti sheet ORDER + item baru tanpa article number (kode sementara NEW-xxxx).
import { describe, it, expect } from 'vitest'
import { produce } from 'immer'
import { buildSeed } from '../data/seed'
import { makeSel } from '../lib/selectors'
import { actions, lineErrors } from '../lib/actions'
import { parseMaster, addDays, TODAY, isBaru } from '../lib/utils'

const db0 = () => buildSeed()
const run = (db, name, ...a) => { let r; const next = produce(db, d => { r = actions[name](makeSel(d), d, ...a) }); return { r, next } }
const me = db => db.U.find(u => u.role == 'User' && u.boss)
const base = { qty: '2', datang: addDays(TODAY, 10), pakai: addDays(TODAY, 12) }
const baru = o => ({ ...base, baru: true, nama: 'Bearing 6204 2RS', um: 'PC', ...o })

describe('request dengan field sheet ORDER', () => {
  it('Type, Prioritas, Spek, Mesin, Keterangan tersimpan di item; tanpa Type dianggap Local / Non Urgent', () => {
    const db = db0()
    const m = db.M.find(x => x.buf == '1')
    const lines = [
      { ...base, kode: m.k, tipe: 'Import', urgent: 'Urgent', spek: ' 6204  2RS ', mesin: 'PM 1000', ket: 'ganti rutin' },
      { ...base, kode: m.k, qty: '3' },
    ]
    const { r, next } = run(db, 'saveRequest', { status: 'Draft', lines, me: me(db) })
    expect(r.err).toBeUndefined()
    const its = next.I.filter(i => i.req == next.R.at(-1).id)
    expect(its[0]).toMatchObject({ tipe: 'Import', urgent: 'Urgent', spek: '6204 2RS', mesin: 'PM 1000', ket: 'ganti rutin' })
    expect(its[1]).toMatchObject({ tipe: 'Local', urgent: 'Non Urgent', spek: '' })
  })
  it('Type/Prioritas di luar pilihan ditolak', () => {
    const db = db0()
    const m = db.M[0]
    expect(lineErrors(makeSel(db), { ...base, kode: m.k, tipe: 'Lainnya' }).tipe).toBeTruthy()
    expect(lineErrors(makeSel(db), { ...base, kode: m.k, urgent: 'Segera' }).urgent).toBeTruthy()
  })
})

describe('item baru (belum ada article number)', () => {
  it('dibuatkan kode sementara NEW-0001 di master, non buffer, tgl pakai wajib', () => {
    const db = db0()
    expect(lineErrors(makeSel(db), baru({ pakai: '' })).pakai).toMatch(/wajib/)
    expect(lineErrors(makeSel(db), baru({ nama: 'ab' })).nama).toBeTruthy()
    expect(lineErrors(makeSel(db), baru({ um: '' })).um).toBeTruthy()
    const { r, next } = run(db, 'saveRequest', { status: 'Menunggu Approval', lines: [baru({ spek: '6204 2RS' })], me: me(db) })
    expect(r.err).toBeUndefined()
    const m = next.M.find(x => isBaru(x.k))
    expect(m).toMatchObject({ k: 'NEW-0001', n: 'Bearing 6204 2RS', sat: 'PC', buf: '0', kons: '0', lead: '0', spek: '6204 2RS' })
    expect(next.I.at(-1).kode).toBe('NEW-0001')
  })
  it('nama + spek yang sama memakai kode sementara yang sama; berbeda dapat nomor berikutnya', () => {
    let db = db0()
    const u = me(db)
    db = run(db, 'saveRequest', { status: 'Draft', lines: [baru()], me: u }).next
    const r2 = run(db, 'saveRequest', { status: 'Draft', lines: [baru({ nama: '  BEARING 6204   2rs ', qty: '5' })], me: u })
    expect(r2.next.M.filter(x => isBaru(x.k)).length).toBe(1)
    expect(r2.next.I.at(-1).kode).toBe('NEW-0001')
    const r3 = run(r2.next, 'saveRequest', { status: 'Draft', lines: [baru({ nama: 'Seal oli', qty: '1' })], me: u })
    expect(r3.next.I.at(-1).kode).toBe('NEW-0002')
  })
  it('Isi article: kode sementara diganti di master, item request, dan konsolidasi', () => {
    let db = db0()
    db = run(db, 'saveRequest', { status: 'Draft', lines: [baru()], me: me(db) }).next
    db = produce(db, d => { d.K.push({ id: 'KON-X', dept: 'Produksi', by: 'x', kode: 'NEW-0001', tahap: 'Pool', srl: '', ero: '', tutup: '', alasan: '' }) })
    const { r, next } = run(db, 'isiArticle', { from: 'NEW-0001', to: ' 83020030380 ', sat: 'PC', buf: '0', lead: '14', cls: 'NO-BUFFER STOCK' })
    expect(r.err).toBeUndefined()
    expect(next.M.find(x => x.k == 'NEW-0001')).toBeUndefined()
    expect(next.M.find(x => x.k == '83020030380')).toMatchObject({ n: 'Bearing 6204 2RS', lead: '14', cls: 'NO-BUFFER STOCK' })
    expect(next.I.filter(i => i.kode == 'NEW-0001').length).toBe(0)
    expect(next.I.at(-1).kode).toBe('83020030380')
    expect(next.K.find(k => k.id == 'KON-X').kode).toBe('83020030380')
  })
  it('Isi article: article yang sudah ada di master -> digabung; kode NEW-xxxx dan item biasa ditolak', () => {
    let db = db0()
    db = run(db, 'saveRequest', { status: 'Draft', lines: [baru()], me: me(db) }).next
    const ada = db.M[0]
    const g = run(db, 'isiArticle', { from: 'NEW-0001', to: ada.k })
    expect(g.r.ok).toMatch(/Digabung/)
    expect(g.next.M.find(x => x.k == 'NEW-0001')).toBeUndefined()
    expect(g.next.I.at(-1).kode).toBe(ada.k)
    expect(run(db, 'isiArticle', { from: 'NEW-0001', to: 'NEW-0009' }).r.err).toMatch(/sementara/)
    expect(run(db, 'isiArticle', { from: ada.k, to: 'XYZ' }).r.err).toMatch(/tidak ditemukan|sudah punya/)
  })
})

describe('master dari laporan Stock_Sparepart', () => {
  it('judul Part No/Description/UOM/Class/Lead Days dikenali; Class menurunkan buffer dan konsinyasi', () => {
    const rows = parseMaster('Part No\tDescription\tUOM\tClass\tLead Days\n83010010006\tAMPLAS NO 0\tLB\tBUFFER STOCK\t35\n83010010009\tAMPLAS 1000\tLB\tKONSINYASI\t35\n82070030030\tSRL PERSONAL\tPC\tNO-BUFFER STOCK\t75')
    expect(rows.map(r => [r.k, r.buf, r.kons, r.cls, r.lead, r.err])).toEqual([
      ['83010010006', '1', '0', 'BUFFER STOCK', '35', ''],
      ['83010010009', '1', '1', 'KONSINYASI', '35', ''],
      ['82070030030', '0', '0', 'NO-BUFFER STOCK', '75', ''],
    ])
  })
})
