// Relasi rantai SRL dan penelusuran. Pemeriksa di aplikasi dan kueri SQL untuk database live diuji silang di Postgres sungguhan (PGlite).
import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { buildSeed } from '../data/seed'
import { makeSel } from '../lib/selectors'
import { auditSrl, hitung, traceSrl, traceRequest, CEK } from '../lib/trace'

const clone = o => JSON.parse(JSON.stringify(o))
const js = db => hitung(auditSrl(db, makeSel(db)))

// ---- skema uji: semua kolom teks, nama tabel dan kolom sama dengan database live
const TABEL = {
  users: ['id', 'n', 'dept', 'role', 'boss', 'hp', 'off'],
  request: ['id', 'by', 'tgl', 'st', 'cat'],
  item: ['id', 'req', 'kode', 'qty', 'datang', 'pakai', 'status', 'appr', 'kon', 'tahan', 'alasan'],
  konsolidasi: ['id', 'dept', 'by', 'kode', 'tahap', 'srl', 'ero', 'tutup', 'alasan'],
  srl: ['no', 'dept', 'est'],
  kedatangan: ['id', 'kon', 'qty', 'lebih', 'by', 'cat', 'tgl', 'at'],
  serahterima: ['id', 'item', 'qty', 'to', 'tgl', 'at'],
  pengingat: ['id', 'item', 'by', 'at'],
}
const DARI = { users: 'U', request: 'R', item: 'I', konsolidasi: 'K', srl: 'L', kedatangan: 'KD', serahterima: 'SR', pengingat: 'RM' }

let pg
const muat = async db => {
  for (const [t, cols] of Object.entries(TABEL)) {
    await pg.exec(`truncate public.${t}`)
    for (const r of db[DARI[t]]) {
      const v = cols.map(c => (c == 'hp' ? db.HP?.[r.id] || '' : c == 'off' ? (r.off ? 'Y' : '') : r[c] == null ? '' : String(r[c])))
      await pg.query(`insert into public.${t} (${cols.map(c => '"' + c + '"').join(',')}) values (${cols.map((_, i) => '$' + (i + 1)).join(',')})`, v)
    }
  }
}
const sql = async () => {
  const res = await pg.exec(fs.readFileSync('supabase/audit-relasi-srl.sql', 'utf8'))
  const rows = res[res.length - 1].rows
  return Object.fromEntries(rows.filter(r => r.cek != 'SEMUA_LOLOS').map(r => [r.cek, Number(r.jumlah)]))
}

beforeAll(async () => {
  pg = new PGlite()
  for (const [t, cols] of Object.entries(TABEL)) await pg.exec(`create table public.${t} (${cols.map(c => '"' + c + '" text').join(', ')})`)
}, 60000)

describe('data contoh sendiri', () => {
  it('tidak punya relasi yang putus (pemeriksa aplikasi)', () => {
    const db = buildSeed()
    const hasil = auditSrl(db, makeSel(db))
    expect(hasil.filter(x => x.sev == 'error'), JSON.stringify(hasil.filter(x => x.sev == 'error').slice(0, 5))).toEqual([])
  })
  it('SQL audit juga bersih pada data yang sama', async () => {
    const db = buildSeed()
    await muat(db)
    const s = await sql()
    expect(Object.keys(s).filter(k => CEK[k][0] == 'error'), JSON.stringify(s)).toEqual([])
  })
})

// tiap kerusakan disuntikkan satu per satu; pemeriksa aplikasi dan SQL harus menemukan jenis yang sama
const ero = db => db.I.find(i => i.status == 'Sudah di ERO' && db.K.filter(k => k.id == i.kon).length)
const KASUS = {
  K_SRL_YATIM: db => { db.K.find(k => k.tahap == 'Sudah di ERO').srl = 'SRL-TIDAK-ADA' },
  ITEM_K_YATIM: db => { ero(db).kon = 'KON-TIDAK-ADA' },
  ITEM_STATUS_KON: db => { ero(db).kon = '' },
  ITEM_KODE_BEDA: db => { const i = ero(db); i.kode = db.M.find(m => m.k != i.kode).k },
  K_DEPT_BEDA: db => { db.L.find(l => db.K.some(k => k.srl == l.no && k.tahap == 'Sudah di ERO')).dept = 'Gudang Lain' },
  K_KOSONG: db => { db.K.push({ id: 'KON-9001', dept: db.L[0].dept, by: db.U[0].id, kode: db.M[0].k, tahap: 'Validasi Warehouse', srl: db.L[0].no, ero: '5', tutup: '0', alasan: '' }) },
  K_DIKELUARKAN_ISI: db => { db.K.find(k => k.tahap == 'Sudah di ERO').tahap = 'Dikeluarkan' },
  K_ERO_BEDA: db => { db.K.find(k => k.tahap == 'Sudah di ERO').ero = '99999' },
  SRL_KOSONG: db => { db.L.push({ no: 'SRL-KOSONG-1', dept: 'Produksi', est: '' }) },
  SRL_GANDA: db => { const l = db.L.find(x => db.K.some(k => k.srl == x.no)); db.L.push({ no: l.no.toLowerCase() + ' ', dept: l.dept, est: '' }) },
  KD_YATIM: db => { db.KD.push({ id: 'KD-9001', kon: 'KON-TIDAK-ADA', qty: '1', lebih: '0', by: db.U[0].id, cat: '', tgl: '2026-11-20', at: '' }) },
  KD_LEBIH_TOTAL: db => { db.KD.push({ id: 'KD-9002', kon: db.K.find(k => k.tahap == 'Sudah di ERO').id, qty: '99999', lebih: '0', by: db.U[0].id, cat: '', tgl: '2026-11-20', at: '' }) },
  SR_YATIM: db => { db.SR.push({ id: 'SR-9001', item: 'ITM-TIDAK-ADA', qty: '1', to: db.U[0].id, tgl: '2026-11-20', at: '' }) },
  SR_LEBIH_JATAH: db => { db.SR.push({ id: 'SR-9002', item: ero(db).id, qty: '99999', to: db.U[0].id, tgl: '2026-11-20', at: '' }) },
  PELAKU_BUKAN_ID: db => { db.KD[0].by = 'Nama Orang Bukan ID' },
}

describe('kerusakan relasi terdeteksi, dan SQL sepakat dengan aplikasi', () => {
  Object.entries(KASUS).forEach(([kode, rusak]) => {
    it(kode, async () => {
      const db = clone(buildSeed())
      rusak(db)
      const a = js(db)
      expect(a[kode], 'aplikasi harus mendeteksi ' + kode + ' ' + JSON.stringify(a)).toBeGreaterThan(0)
      await muat(db)
      const s = await sql()
      expect(s[kode], 'SQL harus mendeteksi ' + kode + ' ' + JSON.stringify(s)).toBeGreaterThan(0)
      // jenis dan jumlah temuan harus sama persis di kedua pemeriksa
      expect(s).toEqual(a)
    }, 30000)
  })
})

describe('penelusuran', () => {
  const db = buildSeed()
  const sel = makeSel(db)
  it('SRL -> konsolidasi -> peminta -> serah terima konsisten dengan selector', () => {
    const no = db.L.find(l => db.K.some(k => k.srl == l.no && k.tahap == 'Sudah di ERO' && db.KD.some(d => d.kon == k.id))).no
    const t = traceSrl(db, sel, no)
    expect(t.no).toBe(no)
    expect(t.lines.length).toBeGreaterThan(0)
    t.lines.forEach(ln => {
      expect(ln.total).toBe(ln.items.reduce((a, x) => a + x.qty, 0))
      ln.items.forEach(x => {
        expect(x.peminta).toBeTruthy()
        expect(x.serah.reduce((a, s) => a + s.qty, 0)).toBe(sel.diambil(db.I.find(i => i.id == x.id)))
      })
    })
  })
  it('request -> barang -> SRL -> kedatangan -> serah terima', () => {
    const r = db.R.find(x => db.I.some(i => i.req == x.id && i.status == 'Sudah di ERO' && sel.diambil(i) > 0))
    const t = traceRequest(db, sel, r.id)
    const it = t.items.find(x => x.status == 'Sudah di ERO' && x.serah.length)
    expect(it.srl).toMatch(/^SRL-/)
    expect(it.kedatangan.length).toBeGreaterThan(0)
    expect(db.K.find(k => k.id == it.kon).srl).toBe(it.srl)
  })
  it('nomor yang tidak ada mengembalikan null', () => {
    expect(traceSrl(db, sel, 'SRL-NGAWUR')).toBeNull()
    expect(traceRequest(db, sel, 'RQ-NGAWUR')).toBeNull()
  })
})
