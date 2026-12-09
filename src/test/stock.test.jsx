// Menu Stock: tampil untuk peran non-warehouse, hanya lihat, memuat waktu stock diperbarui yang dicatat saat impor master.
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react'
import { produce } from 'immer'
import { AppProvider, TABS } from '../store'
import { Shell } from '../App'
import { buildSeed } from '../data/seed'
import { makeSel } from '../lib/selectors'
import { actions } from '../lib/actions'
import { PERM } from '../lib/perm'
import { parseMaster, tglJam, lalu, stokTerakhir, nowStr } from '../lib/utils'

beforeEach(() => {
  window.scrollTo = () => {}
  cleanup()
  localStorage.clear()
})

describe('helper waktu stock', () => {
  it('tglJam memformat stempel dengan T maupun spasi; kosong bila tidak valid', () => {
    expect(tglJam('2026-12-09T14:32')).toBe('9 Des 2026, 14.32')
    expect(tglJam('2026-12-09 07:05')).toBe('9 Des 2026, 07.05')
    expect(tglJam('')).toBe('')
    expect(tglJam('kemarin')).toBe('')
  })
  it('lalu memberi teks relatif', () => {
    expect(lalu(0.2)).toBe('baru saja')
    expect(lalu(12)).toBe('12 menit lalu')
    expect(lalu(180)).toBe('3 jam lalu')
    expect(lalu(2 * 1440 + 5)).toBe('2 hari lalu')
    expect(lalu(Infinity)).toBe('')
  })
  it('stokTerakhir mengambil stempel terbaru, kosong bila belum ada', () => {
    expect(stokTerakhir([{ k: 'A' }, { k: 'B', at: '2026-12-01T08:00' }, { k: 'C', at: '2026-12-09 14:32' }])).toBe('2026-12-09T14:32')
    expect(stokTerakhir(buildSeed().M)).toBe('')
  })
})

describe('importMaster mencatat waktu', () => {
  it('semua baris yang diimpor (baru dan diperbarui) mendapat at = sekarang; baris lain tidak berubah', () => {
    const db = buildSeed()
    const lama = db.M[0].k
    const lain = db.M[1].k
    const rows = parseMaster(`${lama}\tNama Baru\tPcs\t1\t0\t5\nZ-900\tBarang Z\tPcs\t0\t0\t3`)
    const next = produce(db, d => { actions.importMaster(makeSel(d), d, rows) })
    const t = nowStr()
    expect(next.M.find(m => m.k == lama).at.slice(0, 10)).toBe(t.slice(0, 10))
    expect(next.M.find(m => m.k == 'Z-900').at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    expect(next.M.find(m => m.k == lain).at).toBeUndefined()
    expect(stokTerakhir(next.M)).toMatch(/^\d{4}-/)
  })
  it('simpan satu item lewat form tidak mengubah waktu stock', () => {
    const db = buildSeed()
    const k = db.M[0].k
    const next = produce(db, d => { actions.saveMaster(makeSel(d), d, { mode: 'edit', f: { ...d.M[0], n: 'Diubah' } }) })
    expect(stokTerakhir(next.M)).toBe('')
    expect(next.M.find(m => m.k == k).n).toBe('Diubah')
  })
})

describe('menu Stock di aplikasi', () => {
  it('tersedia untuk User, Atasan, Admin Dept, Spv Warehouse; Admin Warehouse memakai Master item', () => {
    for (const r of ['User', 'Atasan', 'Admin Dept', 'Spv Warehouse']) expect(TABS[r].some(t => t[0] == 'stk'), r).toBe(true)
    expect(TABS['Admin Warehouse'].some(t => t[0] == 'stk')).toBe(false)
  })

  it('user membuka menu Stock: daftar item, banner belum tercatat, bisa dicari', async () => {
    localStorage.setItem('siprak.me', 'andi.prod')
    const { container } = render(<AppProvider><Shell /></AppProvider>)
    await waitFor(() => expect(container.querySelector('main.v-req')).toBeTruthy())
    fireEvent.click([...container.querySelectorAll('nav button')].find(b => /Stock/.test(b.textContent)))
    await waitFor(() => expect(container.querySelector('main.v-stk')).toBeTruthy())
    const seed = buildSeed()
    expect(screen.getByText(/belum tercatat/i)).toBeTruthy()
    expect(container.querySelectorAll('.v-stk .urow').length).toBe(seed.M.length)
    // hanya lihat: tidak ada tombol tambah/impor
    expect(screen.queryByText(/Impor dari Excel/)).toBeNull()
    fireEvent.change(container.querySelector('.v-stk input[type="search"]'), { target: { value: 'bearing' } })
    await waitFor(() => expect(container.querySelectorAll('.v-stk .urow').length).toBeLessThan(seed.M.length))
    expect(container.querySelectorAll('.v-stk .urow').length).toBeGreaterThan(0)
  })

  it('Admin Dept melihat tombol Impor di menu Stock dan dialog impor terbuka; user biasa tidak', async () => {
    localStorage.setItem('siprak.me', 'dewi.admin')
    const { container } = render(<AppProvider><Shell /></AppProvider>)
    await waitFor(() => expect(container.querySelector('main')).toBeTruthy())
    fireEvent.click([...container.querySelectorAll('nav button')].find(b => /Stock/.test(b.textContent)))
    await waitFor(() => expect(container.querySelector('main.v-stk')).toBeTruthy())
    fireEvent.click(screen.getByText('Impor dari Excel'))
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
  })
})

describe('izin impor master', () => {
  it('Admin Dept dan Admin Warehouse boleh; User, Atasan, Spv ditolak', () => {
    expect(PERM.importMaster({ role: 'Admin Dept' })).toBe('')
    expect(PERM.importMaster({ role: 'Admin Warehouse' })).toBe('')
    for (const r of ['User', 'Atasan', 'Spv Warehouse']) expect(PERM.importMaster({ role: r })).not.toBe('')
    expect(PERM.saveMaster({ role: 'Admin Dept' })).not.toBe('') // ubah/tambah per item tetap khusus Admin Warehouse
  })
})

describe('impor master dari file Excel', () => {
  it('parseMasterRows membaca baris dari sel Excel (judul Stock_Sparepart) sama dengan tempel teks', async () => {
    const { parseMasterRows } = await import('../lib/utils')
    const aoa = [['Part No', 'Description', 'UOM', 'Class', 'Lead Days'], ['BOR-102', 'Mata Bor tipe B 10', 'Pcs', 'BUFFER STOCK', '6'], ['', '', '', '', ''], ['BRG-1', 'Bearing', 'Pcs', 'KONSINYASI', '']]
    const r = parseMasterRows(aoa)
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ k: 'BOR-102', sat: 'Pcs', buf: '1', kons: '0', lead: '6', cls: 'BUFFER STOCK', err: '' })
    expect(r[1]).toMatchObject({ k: 'BRG-1', buf: '1', kons: '1', lead: '3', err: '' })
    expect(parseMaster('Part No\tDescription\tUOM\tClass\tLead Days\nBOR-102\tMata Bor tipe B 10\tPcs\tBUFFER STOCK\t6')[0]).toEqual(r[0])
  })

  it('Admin Dept memilih file .xlsx di dialog impor: pratinjau baris dan tombol Impor aktif', async () => {
    const XLSX = await import('xlsx')
    const ws = XLSX.utils.aoa_to_sheet([['Part No', 'Description', 'UOM', 'Class', 'Lead Days'], ['ZZ-1', 'Barang Uji Satu', 'Pcs', 'BUFFER STOCK', 5], ['ZZ-2', 'Barang Uji Dua', 'Box', 'NO-BUFFER STOCK', 7]])
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Stock')
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const file = new File([bytes], 'stock.xlsx', { type: 'application/octet-stream' })
    file.arrayBuffer = async () => bytes
    localStorage.setItem('siprak.me', 'dewi.admin')
    const { container } = render(<AppProvider><Shell /></AppProvider>)
    await waitFor(() => expect(container.querySelector('main')).toBeTruthy())
    fireEvent.click([...container.querySelectorAll('nav button')].find(b => /Stock/.test(b.textContent)))
    await waitFor(() => expect(container.querySelector('main.v-stk')).toBeTruthy())
    fireEvent.click(screen.getByText('Impor dari Excel'))
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [file] } })
    await waitFor(() => expect(screen.getByText(/2 baris terbaca/)).toBeTruthy())
    expect(screen.getByRole('button', { name: 'Impor 2 item' }).disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Impor 2 item' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.change(container.querySelector('.v-stk input[type="search"]'), { target: { value: 'barang uji' } })
    await waitFor(() => expect(container.querySelectorAll('.v-stk .urow').length).toBe(2))
    expect(screen.getByText(/Stock diperbarui:/)).toBeTruthy()
  })
})

describe('QA: impor tidak menulis baris yang tidak berubah', () => {
  it('importMaster: baris sama tidak diberi stempel kecuali satu baris penanda; baru/berubah diberi stempel', () => {
    const db = buildSeed()
    const sama = db.M.slice(0, 4).map(m => ({ ...m }))
    const rows = [...sama, { k: 'Q-1', n: 'Baru', sat: 'Pcs', buf: '0', kons: '0', lead: '3', cls: '' }, { ...db.M[5], n: 'Nama Berubah' }]
    let res
    const next = produce(db, d => { res = actions.importMaster(makeSel(d), d, rows) })
    const stamped = next.M.filter(m => m.at).map(m => m.k).sort()
    expect(stamped).toEqual([db.M[0].k, 'Q-1', db.M[5].k].sort()) // penanda (baris pertama) + baru + berubah
    expect(res.ok).toMatch(/1 item baru, 1 item diperbarui\. 4 item tidak berubah\./)
    expect(stokTerakhir(next.M)).not.toBe('')
  })

  it('ke Supabase: impor ulang 400 baris identik hanya menulis 1 baris master (bukan 400)', async () => {
    const { createSupaApi } = await import('../lib/supa')
    const { fakeClient } = await import('./fakeSupabase')
    const seed = buildSeed()
    const big = Array.from({ length: 400 }, (_, i) => ({ k: 'BULK-' + i, n: 'Item ' + i, sat: 'Pcs', buf: '0', kons: '0', lead: '3', cls: '' }))
    seed.M.push(...big.map(b => ({ ...b })))
    const f = fakeClient(seed, { user: 'dewi.admin' }) // Admin Dept
    const api = createSupaApi(f.client, { masterCache: null })
    let n = 0
    f.hooks.beforeWrite = (t, op) => { if (t === 'master' && op === 'update') n++ }
    const r = await api.write({ tx: api.newTx(), name: 'importMaster', args: [big] })
    expect(r.ok, r.err).toBe(true)
    expect(n).toBe(1)
    expect(f.tables.master.filter(m => m.at).length).toBe(1)
  })
})

describe('header desktop: Profil dan Keluar', () => {
  it('tombol Keluar dan Profil ada di header dan berfungsi', async () => {
    localStorage.setItem('siprak.me', 'andi.prod')
    const { container } = render(<AppProvider><Shell /></AppProvider>)
    await waitFor(() => expect(container.querySelector('header .hd-dsk')).toBeTruthy())
    const out = container.querySelector('header .hd-out')
    expect(out.textContent).toMatch(/Keluar/)
    fireEvent.click([...container.querySelectorAll('header .hd-btn')].find(b => /Profil/.test(b.textContent)))
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
    cleanup()
    const r2 = render(<AppProvider><Shell /></AppProvider>)
    await waitFor(() => expect(r2.container.querySelector('header .hd-out')).toBeTruthy())
    fireEvent.click(r2.container.querySelector('header .hd-out'))
    await waitFor(() => expect(localStorage.getItem('siprak.me')).toBeNull())
  })
})
