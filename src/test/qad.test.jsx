import { describe, it, expect, vi, afterEach } from 'vitest'
import * as XLSX from 'xlsx'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { parseKedatangan, parseSerah, cellDate, cellNum, cellStr, readQadFile, MAX_ROWS } from '../lib/qad'
import { QadUpload } from '../components/QadUpload'

afterEach(cleanup)

const HK = ['ShipperID', 'Supplier', 'Site', 'Sort Name', 'Purchase Order', 'Line', 'Receiver', 'Currency', 'Item Number', 'Item Description', 'Base Currency', 'Exch Rate 2', 'Receipt Quantity', 'Receipt Date', 'No SJ', 'Requested By', 'PO COst Transaction', 'Unit of Measure']
const rowK = o => HK.map(h => ({ 'Purchase Order': 'P100', Line: 2, Receiver: 'R9', 'Sort Name': 'PT Maju', Site: 'S1', 'Item Number': '1234567890123', 'Item Description': 'Baut', 'Receipt Quantity': 5, 'Receipt Date': '2026-03-04', 'No SJ': 'SJ-1', 'Unit of Measure': 'PCS', 'PO COst Transaction': 999, 'Exch Rate 2': 1, ...o }[h] ?? ''))

describe('parseKedatangan', () => {
  it('memetakan kolom, item selalu string, tanpa harga/kurs', () => {
    const r = parseKedatangan([HK, rowK({ 'Item Number': 1234567890123 })])
    expect(r.err).toBe('')
    expect(r.rows[0]).toEqual({ ref: 'R9|P100|2', item: '1234567890123', qty: 5, tgl: '2026-03-04', po: 'P100', line: '2', receiver: 'R9', sj: 'SJ-1', supplier: 'PT Maju', uom: 'PCS', site: 'S1', desc: 'Baut' })
    expect(JSON.stringify(r.rows[0])).not.toMatch(/999|Exch/)
    expect(typeof r.rows[0].item).toBe('string')
  })
  it('item bukan angka ilmiah dan nol di depan dipertahankan (teks)', () => {
    const r = parseKedatangan([HK, rowK({ 'Item Number': '00123' }), rowK({ 'Item Number': 4.5e14 })])
    expect(r.rows.map(x => x.item)).toEqual(['00123', '450000000000000'])
  })
  it('melewati baris tanpa Item Number dan baris kosong', () => {
    const r = parseKedatangan([['Laporan'], HK, rowK({}), rowK({ 'Item Number': '' }), HK.map(() => ''), rowK({ 'Item Number': 'X1' })])
    expect(r.rows.map(x => x.item)).toEqual(['1234567890123', 'X1'])
    expect(r.dilewati).toBe(1)
  })
  it('judul kolom hilang -> galat yang menyebut kolomnya', () => {
    const r = parseKedatangan([['Foo', 'Bar'], [1, 2]])
    expect(r.err).toMatch(/item number.*receipt quantity/i)
    expect(r.rows).toEqual([])
  })
})

describe('parseSerah', () => {
  const H = ['No Equip', 'Location', 'SRL', 'Tgl', 'Kode', 'Nama', 'Qty', 'UOM', 'Harga', 'Jumlah', 'Maint', 'Dept', 'Crew']
  const R = (srl, tgl, kode, nama, qty) => ['E1', 'L1', srl, tgl, kode, nama, qty, 'PCS', 1000, 5000, '', 'PROD', 'C']
  it('melewati judul grup, SUB TOTAL, GRAND TOTAL; srl dan kode string', () => {
    const rows = [
      ['LAPORAN PENGELUARAN'], H,
      ['GRUP: GUDANG A'],
      R(77001, 46085, 123456789012, 'Oli', 2),
      ['', '', '', '', '', 'SUB TOTAL', 2],
      R('SRL-9', '05/03/2026', 'AB-1', 'Filter', '1,5'),
      R('', '2026-03-05', 'ZZ', 'tanpa srl', 1),
      R('SRL-9', '2026-03-05', '', 'tanpa kode', 1),
      ['GRAND TOTAL', '', '', '', '', '', 3.5],
    ]
    const r = parseSerah(rows)
    expect(r.err).toBe('')
    expect(r.rows).toEqual([
      { srl: '77001', kode: '123456789012', tgl: '2026-03-04', qty: 2, desc: 'Oli' },
      { srl: 'SRL-9', kode: 'AB-1', tgl: '2026-03-05', qty: 1.5, desc: 'Filter' },
    ])
    expect(r.rows.every(x => typeof x.srl === 'string' && typeof x.kode === 'string')).toBe(true)
  })
})

describe('tanggal dan angka', () => {
  it('nomor seri Excel, ISO, dd/mm/yyyy, nama bulan; tidak bergeser zona waktu', () => {
    expect(cellDate(46085)).toBe('2026-03-04')
    expect(cellDate('2026-3-4')).toBe('2026-03-04')
    expect(cellDate('31/12/2026')).toBe('2026-12-31')
    expect(cellDate('04-Mar-26')).toBe('2026-03-04')
    expect(cellDate('5 Agu 2026')).toBe('2026-08-05')
    expect(cellDate('31/02/2026')).toBe('')
    expect(cellDate('')).toBe('')
  })
  it('angka dan teks', () => {
    expect(cellNum('1,000.50')).toBe(1000.5)
    expect(cellNum('1.000,50')).toBe(1000.5)
    expect(cellNum('2,5')).toBe(2.5)
    expect(cellNum('abc')).toBe(null)
    expect(cellStr(7)).toBe('7')
    expect(cellStr('  a   b ')).toBe('a b')
  })
})

describe('readQadFile (xlsx sungguhan)', () => {
  const file = (aoa, sheet, ext = 'xlsx') => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['abaikan']]), 'Lain')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sheet)
    const buf = XLSX.write(wb, { type: 'array', bookType: ext })
    return { name: 'x.' + ext, arrayBuffer: async () => buf }
  }
  it('memakai sheet "Data" dan membaca sel angka sebagai string item', async () => {
    const r = await readQadFile(file([HK, rowK({ 'Item Number': 987654321098 })], 'Data'), 'kedatangan')
    expect(r.err).toBe('')
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0].item).toBe('987654321098')
  })
  it('format .xls lama terbaca', async () => {
    const r = await readQadFile(file([['No Equip', 'Location', 'SRL', 'Tgl', 'Kode', 'Nama', 'Qty'], ['', '', 'S1', '2026-03-04', 'K1', 'Oli', 3]], 'Sheet1', 'biff8'), 'serah')
    expect(r.rows).toEqual([{ srl: 'S1', kode: 'K1', tgl: '2026-03-04', qty: 3, desc: 'Oli' }])
  })
  it('file rusak dan lebih dari batas baris', async () => {
    expect((await readQadFile({ arrayBuffer: async () => { throw new Error('x') } }, 'serah')).err).toMatch(/tidak bisa dibaca/)
    const big = [HK, ...Array.from({ length: MAX_ROWS + 1 }, (_, i) => rowK({ 'Item Number': 'I' + i }))]
    expect((await readQadFile(file(big, 'Data'), 'kedatangan')).err).toMatch(/Maksimal 3000/)
  })
})

describe('QadUpload: pratinjau -> simpan', () => {
  const mk = () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([HK, rowK({}), rowK({ 'Item Number': 'B2' })]), 'Data')
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    return { name: 'qad.xlsx', arrayBuffer: async () => buf }
  }
  it('dry-run dulu, tombol Simpan memanggil p_dry=false, lalu memuat ulang', async () => {
    const upload = vi.fn(async (rows, dry) => ({
      ringkas: { dicatat: 1, bukan_nrb: 1 },
      baris: [{ status: 'dicatat', alasan: '', qty_dicatat: 5, sisa: 0 }, { status: 'bukan_nrb', alasan: 'item bukan NRB' }],
      disimpan: !dry,
    }))
    const onSaved = vi.fn()
    const { container } = render(<QadUpload kind="kedatangan" upload={upload} onSaved={onSaved} />)
    fireEvent.change(container.querySelector('input[type=file]'), { target: { files: [mk()] } })
    await screen.findByText(/Pratinjau, belum tersimpan/)
    expect(upload).toHaveBeenCalledTimes(1)
    expect(upload.mock.calls[0][1]).toBe(true)
    expect(upload.mock.calls[0][0]).toHaveLength(2)
    expect(screen.getByText('Dicatat 1')).toBeTruthy()
    expect(screen.getByText('item bukan NRB')).toBeTruthy()
    expect(onSaved).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Simpan hasil ini' }))
    await screen.findByText(/Tersimpan/)
    expect(upload.mock.calls[1][1]).toBe(false)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })
  it('galat server saat pratinjau ditampilkan; tidak ada Simpan', async () => {
    const upload = vi.fn(async () => { throw new Error('Hanya Admin Warehouse') })
    const { container } = render(<QadUpload kind="kedatangan" upload={upload} />)
    fireEvent.change(container.querySelector('input[type=file]'), { target: { files: [mk()] } })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Hanya Admin Warehouse/))
    expect(screen.queryByRole('button', { name: 'Simpan hasil ini' })).toBeNull()
  })
})
