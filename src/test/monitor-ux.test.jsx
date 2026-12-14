// Monitoring untuk data ribuan: persiapan/saring/urut/CSV (murni), kecepatan, tabel desktop berhalaman, dan kartu HP.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent, within } from '@testing-library/react'
import { TABS } from '../store'
import { buildSeed } from '../data/seed'

vi.mock('../data/seed', async orig => (await import('./seedSrl')).srlSeed([...Array.from({ length: 400 }, (_, i) => String(1000 + i))])(orig))
const fake = vi.hoisted(() => ({ db: [] }))
vi.mock('../lib/api', async orig => {
  const m = await orig()
  return { ...m, monitor: { list: async () => fake.db.map(r => ({ ...r })), import: async () => ({ ok: true, tersimpan: 0, dihapus: 0 }) } }
})
const { AppProvider } = await import('../store')
const { Shell } = await import('../App')
const { kelompok, siapkan, saring, katakunci, pengurut, keCsv } = await import('../lib/monitor')

const PROG = ['Approval User', 'Proses Pooling', 'Proses Pricing', 'Proses Buyer', 'Parsial Proses Item', 'Proses Selesai']
const baris = (i, o = {}) => ({
  id: `P${i}|K${i}|B${i}`, pra: String(1000 + i), src: i % 2 ? 'EAM' : 'QAD', dept: i % 3 ? 'LGL' : 'WHLA', prog: PROG[i % 6], butuh: i % 5 ? `2099-0${1 + (i % 9)}-1${i % 9}` : '2020-01-01',
  nama: i % 7 ? `BARANG ${i}` : `CAT NIPPE HITAM ${i}`, kode: String(80000 + i), qty: '2', um: 'Pcs', urgent: i % 4 ? 'Non Urgent' : 'Urgent', pemohon: 'Orang ' + (i % 10), req: '', ket: '', ap: '', ...o,
})
const T = { today: '2026-12-09', plus7: '2026-12-16', plus30: '2027-01-08' }

describe('saring, urut, dan CSV (murni)', () => {
  const data = () => siapkan(kelompok([
    baris(1, { nama: 'CAT NIPPE 480 HITAM', butuh: '2026-12-12', prog: 'Proses Buyer' }),
    baris(2, { nama: 'KUAS CAT', butuh: '2026-11-01', prog: 'Proses Pricing', urgent: 'Urgent' }),
    baris(3, { nama: 'PIPA', butuh: '', prog: 'Proses Selesai' }),
    baris(4, { nama: 'BAN', butuh: '2026-12-30', prog: 'Approval User', pemohon: 'Rizky Fadli', urgent: 'Non Urgent' }),
  ]))
  const f = (o = {}) => ({ q: [], pf: '', df: '', sf: '', uf: '', wf: '', mine: false, me: '', ...o })

  it('pencarian multi-kata: semua kata harus ada, urutan bebas, huruf besar/kecil tidak berpengaruh', () => {
    expect(katakunci('  Cat   HITAM ')).toEqual(['cat', 'hitam'])
    expect(saring(data(), f({ q: katakunci('hitam cat') }), T).map(g => g.pra)).toEqual(['1001'])
    expect(saring(data(), f({ q: katakunci('cat') }), T)).toHaveLength(2)
    expect(saring(data(), f({ q: katakunci('80003') }), T)).toHaveLength(1) // kode barang
    expect(saring(data(), f({ q: katakunci('rizky') }), T)).toHaveLength(1) // pemohon
  })
  it('filter tanggal butuh, prioritas, progress, dan Milik saya', () => {
    expect(saring(data(), f({ wf: 'lewat' }), T).map(g => g.pra)).toEqual(['1002'])
    expect(saring(data(), f({ wf: '7' }), T).map(g => g.pra)).toEqual(['1001'])
    expect(saring(data(), f({ wf: '30' }), T).map(g => g.pra).sort()).toEqual(['1001', '1004'])
    expect(saring(data(), f({ wf: 'kosong' }), T).map(g => g.pra)).toEqual(['1003'])
    expect(saring(data(), f({ uf: 'urgent' }), T).map(g => g.pra)).toEqual(['1002'])
    expect(saring(data(), f({ uf: 'non' }), T)).toHaveLength(3)
    expect(saring(data(), f({ pf: 'late' }), T).map(g => g.pra)).toEqual(['1002']) // yang selesai tidak dihitung terlambat
    expect(saring(data(), f({ mine: true, me: 'rizky fadli' }), T).map(g => g.pra)).toEqual(['1004'])
    expect(saring(data(), f({ mine: true, me: '' }), T)).toHaveLength(0)
  })
  it('urutan: tanggal butuh terdekat, No. Pra RO terbaru, barang terbanyak', () => {
    expect(data().sort(pengurut('butuh')).map(g => g.pra)).toEqual(['1002', '1001', '1004', '1003'])
    expect(data().sort(pengurut('baru')).map(g => g.pra)).toEqual(['1004', '1003', '1002', '1001'])
    const g = siapkan(kelompok([baris(1), baris(2, { pra: '1001', id: 'x', nama: 'LAIN' }), baris(5)]))
    expect(g.sort(pengurut('barang'))[0].items).toHaveLength(2)
  })
  it('persetujuan terakhir dipilih dari tanggal terbaru', () => {
    const ap = a => JSON.stringify(a)
    const g = siapkan(kelompok([baris(1, { ap: ap([['SH', 'A', '2026-11-01']]) }), baris(2, { pra: '1001', id: 'y', ap: ap([['SH', 'A', '2026-11-01'], ['DH', 'B', '2026-11-05']]) })]))
    expect(g[0].last).toEqual(['DH', 'B', '2026-11-05'])
  })
  it('CSV: BOM, satu baris per barang, tanda kutip dan koma di-escape', () => {
    const csv = keCsv(data().slice(0, 2).map(g => ({ ...g, items: g.items.map(x => ({ ...x, ket: 'a, "b"' })) })))
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    const lines = csv.slice(1).split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toMatch(/^No\. Pra RO,Source,/)
    expect(lines[1]).toContain('"a, ""b"""')
  })
  it('cepat untuk 9000 baris barang: persiapan dan saring masih ringan', () => {
    const rows = Array.from({ length: 9000 }, (_, i) => baris(i, { pra: String(1000 + (i % 3000)), id: 'r' + i }))
    const t0 = performance.now()
    const g = siapkan(kelompok(rows))
    const t1 = performance.now()
    const r = saring(g, f({ q: katakunci('cat hitam'), df: 'LGL' }), T).sort(pengurut('mendesak'))
    const t2 = performance.now()
    expect(g).toHaveLength(3000)
    expect(r.length).toBeGreaterThan(0)
    expect(t1 - t0).toBeLessThan(3000)
    expect(t2 - t1).toBeLessThan(1000)
  })
})

const media = wide => q => ({ matches: wide && /min-width:\s*1024px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
async function buka(wide, id = 'dewi.admin') {
  window.matchMedia = media(wide)
  localStorage.setItem('siprak.me', id)
  const { container } = render(<AppProvider><Shell /></AppProvider>)
  await waitFor(() => expect(container.querySelector('main')).toBeTruthy())
  fireEvent.click([...container.querySelectorAll('nav button')].find(b => /Monitoring/.test(b.textContent)))
  await waitFor(() => expect(container.querySelector('main.v-mon')).toBeTruthy())
  return container
}
beforeEach(() => { window.scrollTo = () => {}; cleanup(); localStorage.clear(); fake.db = [] })

describe('Monitoring desktop: tabel berhalaman', () => {
  it('130 Pra RO: 25 per halaman, ganti halaman dan ukuran halaman, buka detail', async () => {
    fake.db = Array.from({ length: 130 }, (_, i) => baris(i, { id: 'r' + i }))
    const c = await buka(true)
    await waitFor(() => expect(c.querySelectorAll('.dtbl tbody tr').length).toBe(25))
    expect(c.querySelector('.mon-pg').textContent).toMatch(/1–25 dari 130/)
    expect(c.querySelector('.mon-bar')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }))
    await waitFor(() => expect(c.querySelector('.mon-pg').textContent).toMatch(/26–50 dari 130/))
    expect(screen.getByRole('button', { name: 'Sebelumnya' }).disabled).toBe(false)
    fireEvent.change(within(c.querySelector('.mon-pg')).getByRole('combobox'), { target: { value: '100' } })
    await waitFor(() => expect(c.querySelectorAll('.dtbl tbody tr').length).toBe(100))
    expect(c.querySelector('.mon-pg').textContent).toMatch(/1–100 dari 130/) // kembali ke halaman 1
    fireEvent.click(c.querySelector('.dtbl .mon-t'))
    expect(c.querySelectorAll('.dtbl tr.sub').length).toBe(1)
    expect(c.querySelector('.dtbl tr.sub').textContent).toMatch(/Belum ada persetujuan|Terakhir:/)
  })

  it('pencarian multi-kata dan Reset filter mengembalikan semua', async () => {
    fake.db = Array.from({ length: 60 }, (_, i) => baris(i, { id: 'r' + i }))
    const c = await buka(true)
    await waitFor(() => expect(c.querySelector('.mon-pg')).toBeTruthy())
    const cari = c.querySelector('.mon-bar input[type="search"]')
    fireEvent.change(cari, { target: { value: 'hitam cat' } })
    await waitFor(() => expect(c.querySelector('.mon-res').textContent).toMatch(/Menampilkan 9 dari 60/))
    fireEvent.click(within(c.querySelector('.mon-res')).getByRole('button', { name: 'Reset filter' }))
    await waitFor(() => expect(c.querySelector('.mon-pg').textContent).toMatch(/dari 60/))
    expect(cari.value).toBe('')
  })

  it('filter prioritas dan urutan bekerja; hasil kosong menawarkan reset', async () => {
    fake.db = Array.from({ length: 40 }, (_, i) => baris(i, { id: 'r' + i }))
    const c = await buka(true)
    await waitFor(() => expect(c.querySelector('.mon-bar')).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Prioritas'), { target: { value: 'urgent' } })
    await waitFor(() => expect(c.querySelector('.mon-res').textContent).toMatch(/Menampilkan 10 dari 40/))
    fireEvent.change(c.querySelector('.mon-bar input[type="search"]'), { target: { value: 'tidak-ada-barang-ini' } })
    await waitFor(() => expect(screen.getByText(/Tidak ada Pra RO yang cocok/)).toBeTruthy())
    expect(within(c.querySelector('.empty')).getByRole('button', { name: 'Reset filter' })).toBeTruthy()
  })
})

describe('Monitoring HP: kartu, Milik saya, unduh', () => {
  it('Milik saya hanya muncul bila ada Pra RO atas nama pengguna; memfilter daftar', async () => {
    const dewi = buildSeed().U.find(u => u.id == 'dewi.admin')
    fake.db = [baris(1, { pemohon: dewi.n, id: 'a' }), baris(2, { id: 'b' }), baris(3, { id: 'c' })]
    const c = await buka(false)
    await waitFor(() => expect(c.querySelectorAll('.mon-card').length).toBe(3))
    fireEvent.click(screen.getByRole('button', { name: /^Milik saya \(1\)/ }))
    expect(c.querySelectorAll('.mon-card').length).toBe(1)
  })
  it('tanpa data atas nama pengguna, chip Milik saya tidak tampil; tombol Unduh ada saat ada hasil', async () => {
    fake.db = [baris(1, { id: 'a' })]
    const c = await buka(false)
    await waitFor(() => expect(c.querySelectorAll('.mon-card').length).toBe(1))
    expect(screen.queryByRole('button', { name: /^Milik saya/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Unduh hasil (CSV)' })).toBeTruthy()
    expect(c.querySelector('table')).toBeNull() // HP tetap kartu
  })
  it('mobile: 100 Pra RO tampil 15 dulu dengan tombol Tampilkan lagi', async () => {
    fake.db = Array.from({ length: 100 }, (_, i) => baris(i, { id: 'r' + i }))
    const c = await buka(false)
    await waitFor(() => expect(c.querySelectorAll('.mon-card').length).toBe(15))
    expect(screen.getByRole('button', { name: /Tampilkan 15 lagi \(85 tersisa\)/ })).toBeTruthy()
  })
})

describe('akses', () => {
  it('semua peran tetap melihat menu Monitoring', () => {
    for (const r of ['User', 'Atasan', 'Admin Dept', 'Admin Warehouse', 'Spv Warehouse']) expect(TABS[r].some(t => t[0] == 'mon')).toBe(true)
  })
})
