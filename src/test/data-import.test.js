// Impor master item: nilai ambigu harus ditolak, bukan diam-diam dianggap 0 (penting untuk data sungguhan).
import { describe, it, expect } from 'vitest'
import { produce } from 'immer'
import { parseMaster, cleanMaster } from '../lib/utils'
import { buildSeed } from '../data/seed'
import { makeSel } from '../lib/selectors'
import { actions } from '../lib/actions'

describe('parseMaster: Buffer/Konsinyasi', () => {
  it('menerima 1/0, Ya/Tidak, kosong', () => {
    const r = parseMaster('A-1\tBaut\tPcs\t1\t0\t3\nA-2\tOli\tLtr\tYa\tTidak\t5\nA-3\tKabel\tM\t\t\t2')
    expect(r.map(x => x.err)).toEqual(['', '', ''])
    expect(r.map(x => [x.buf, x.kons])).toEqual([['1', '0'], ['1', '0'], ['0', '0']])
  })
  it('menolak nilai tak dikenal (2, x, salah ketik) dengan pesan yang menyebut nilainya', () => {
    const r = parseMaster('B-1\tX\tPcs\t2\t0\t3\nB-2\tY\tPcs\t1\tx\t3\nB-3\tZ\tPcs\tYaa\t0\t3')
    expect(r[0].err).toMatch(/Buffer harus.*"2"/)
    expect(r[1].err).toMatch(/Konsinyasi harus.*"x"/)
    expect(r[2].err).toMatch(/Buffer harus.*"Yaa"/)
  })
  it('aturan lama tetap: kode/nama/satuan wajib, lead time angka', () => {
    expect(cleanMaster({ k: '', n: 'a', sat: 'b' }).err).toMatch(/Kode/)
    expect(cleanMaster({ k: 'a', n: '', sat: 'b' }).err).toMatch(/Nama/)
    expect(cleanMaster({ k: 'a', n: 'b', sat: '' }).err).toMatch(/Satuan/)
    expect(cleanMaster({ k: 'a', n: 'b', sat: 'c', lead: 'tiga' }).err).toMatch(/Lead/)
    expect(cleanMaster({ k: 'a b', n: 'b', sat: 'c' }).k).toBe('A-B')
  })
})

describe('importMaster di server: baris bermasalah tidak pernah tersimpan', () => {
  const run = rows => {
    const db = buildSeed()
    const n0 = db.M.length
    let res
    const next = produce(db, d => { res = actions.importMaster(makeSel(d), d, rows) })
    return { res, added: next.M.length - n0, next }
  }
  it('baris ber-err dari klien dibuang walau kolomnya tampak valid', () => {
    const rows = parseMaster('Z-1\tA\tPcs\t1\t0\t3\nZ-2\tB\tPcs\t2\t0\t3') // baris 2: Buffer "2" tidak valid
    const { res, added, next } = run(rows)
    expect(added).toBe(1)
    expect(next.M.find(m => m.k == 'Z-2')).toBeUndefined()
    expect(res.ok).toMatch(/1 baris tidak valid dilewati/)
  })
  it('klien nakal yang mengirim nilai mentah tak dikenal tetap ditolak server', () => {
    const { added } = run([{ k: 'Z-3', n: 'C', sat: 'Pcs', buf: 'x', kons: '0', lead: '3' }])
    expect(added).toBe(0)
  })
  it('semua baris tidak valid: ditolak dengan pesan', () => {
    expect(run(parseMaster('Z-4\t\tPcs')).res.err).toMatch(/Tidak ada baris yang valid/)
  })
})

describe('impor master dari file Excel', () => {
  const XLSXp = import('xlsx')
  const bikin = async (sheets, bookType = 'xlsx') => {
    const XLSX = await XLSXp
    const wb = XLSX.utils.book_new()
    sheets.forEach(([nama, aoa]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), nama))
    const buf = XLSX.write(wb, { type: 'array', bookType })
    return { name: 'master.' + bookType, arrayBuffer: async () => buf }
  }
  it('membaca format Stock_Sparepart dengan sel angka dan baris judul laporan di atasnya', async () => {
    const { readMasterFile } = await import('../lib/masterFile')
    const f = await bikin([['Data', [
      ['Laporan Stock Sparepart'], [],
      ['Part No', 'Description', 'UOM', 'Class', 'Lead Days'],
      [83010010006, 'AMPLAS NO 0', 'LB', 'BUFFER STOCK', 35],
      [83010010009, 'AMPLAS 1000', 'LB', 'KONSINYASI', 35],
      [82070030030, 'SRL PERSONAL', 'PC', 'NO-BUFFER STOCK', 75],
    ]]])
    const r = await readMasterFile(f)
    expect(r.err).toBeUndefined()
    expect(r.rows.map(x => x.err)).toEqual(['', '', ''])
    expect(r.rows.map(x => x.k)).toEqual(['83010010006', '83010010009', '82070030030'])
    expect(r.rows.map(x => [x.buf, x.kons])).toEqual([['1', '0'], ['1', '1'], ['0', '0']])
    expect(r.rows[0].lead).toBe('35')
  })
  it('memilih sheet yang berisi data master dan juga bisa .xls', async () => {
    const { readMasterFile } = await import('../lib/masterFile')
    const f = await bikin([['Catatan', [['abaikan']]], ['Master', [['Kode', 'Nama', 'Satuan'], ['A-1', 'Baut', 'Pcs']]]], 'xls')
    const r = await readMasterFile(f)
    expect(r.sheet).toBe('Master')
    expect(r.rows.map(x => x.k)).toEqual(['A-1'])
  })
  it('file kosong atau rusak memberi pesan, bukan error', async () => {
    const { readMasterFile } = await import('../lib/masterFile')
    expect((await readMasterFile(await bikin([['Data', [[]]]]))).err).toMatch(/Tidak ada data/)
    expect((await readMasterFile({ arrayBuffer: async () => { throw new Error('x') } })).err).toMatch(/tidak bisa dibaca/)
  })
})

describe('stok dari impor master', () => {
  const run = (db, rows) => { let res; const next = produce(db, d => { res = actions.importMaster(makeSel(d), d, rows) }); return { res, next } }
  it('kolom Stock/Qty dibaca, angka Excel dirapikan, nilai bukan angka ditolak', () => {
    const r = parseMaster('Part No\tDescription\tUOM\tStock\nA-1\tBaut\tPcs\t125\nA-2\tOli\tLtr\t12,5\nA-3\tKabel\tM\t0.30000000000000004\nA-4\tX\tPcs\tbanyak\nA-5\tY\tPcs\t')
    expect(r.map(x => x.stok)).toEqual(['125', '12.5', '0.3', undefined, undefined])
    expect(r[3].err).toMatch(/Stok harus angka/)
    expect('stok' in r[4]).toBe(false) // stok kosong = tidak mengubah stok lama
  })
  it('impor mengisi stok + stok_at (satu waktu untuk semua), baris tanpa stok tidak menyentuh stok lama', () => {
    const db = buildSeed()
    const a = run(db, parseMaster('Z-1\tA\tPcs\t1\t0\t3\t\t10')).next
    const z1 = a.M.find(m => m.k == 'Z-1')
    expect(z1.stok).toBe('10')
    expect(z1.stok_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)
    const b = run(a, parseMaster('Z-1\tA2\tPcs\t1\t0\t3')).next // tanpa kolom stok
    expect(b.M.find(m => m.k == 'Z-1')).toMatchObject({ n: 'A2', stok: '10', stok_at: z1.stok_at })
    const c = run(b, parseMaster('Z-1\tA2\tPcs\t1\t0\t3\t\t4')).next
    expect(c.M.find(m => m.k == 'Z-1').stok).toBe('4')
  })
  it('helper tampilan', async () => {
    const u = await import('../lib/utils')
    expect(u.stokTerbaru([{ stok_at: '2026-01-01T10:00' }, { stok_at: '2026-01-02T09:00' }, {}])).toBe('2026-01-02T09:00')
    expect(u.stokTerbaru([])).toBe('')
    expect(u.fmtWaktu('2026-12-09T12:40')).toBe('9 Des 2026, 12:40')
    expect(u.adaStok({ stok: '0' })).toBe(true)
    expect(u.adaStok({ stok: '' })).toBe(false)
    expect(u.agoLabel(u.nowStr())).toBe('baru saja')
  })
})

describe('templat Excel master', () => {
  it('templat yang diunduh terbaca parser tanpa error, termasuk kolom Stock', async () => {
    const { TEMPLAT_MASTER } = await import('../lib/masterFile')
    const { parseMasterRows } = await import('../lib/utils')
    const r = parseMasterRows(TEMPLAT_MASTER)
    expect(r.map(x => x.err)).toEqual(['', ''])
    expect(r.map(x => x.stok)).toEqual(['120', '0'])
  })
})
