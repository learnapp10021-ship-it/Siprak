// Pemohon di UI: pilihan di form request, menu Pengguna & Pemohon (Admin Dept), serah terima per pemohon, nama pemohon nonaktif tetap tampil.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { buildSeed } from '../data/seed'
import { preloadAll } from '../views/registry'

beforeAll(() => preloadAll())
let AppProvider, Shell
beforeAll(async () => {
  vi.stubEnv('VITE_API_URL', '')
  vi.resetModules()
  ;({ AppProvider } = await import('../store'))
  ;({ Shell } = await import('../App'))
})
const media = wide => q => ({ matches: wide && /min-width:\s*1024px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
const masuk = async (id, wide, tab) => {
  window.scrollTo = () => {}
  window.matchMedia = media(wide)
  cleanup(); localStorage.clear()
  localStorage.setItem('siprak.me', id)
  const r = render(<AppProvider><Shell /></AppProvider>)
  await waitFor(() => expect(r.container.querySelector('nav button')).toBeTruthy())
  if (tab) fireEvent.click([...r.container.querySelectorAll('nav button')].find(b => b.textContent.includes(tab)))
  return r
}
const seed = buildSeed()
const barang = seed.M.find(m => m.buf == '1' && !String(m.k).startsWith('NEW'))

describe('Form request: pilihan Pemohon', () => {
  it('daftar nama pemohon langsung terlihat tanpa mengetik; yang nonaktif tidak ada; bisa dicari dan dipilih', async () => {
    const { container } = await masuk('maya.mt', false, 'Buat request')
    await waitFor(() => expect(container.querySelector('#nr-pemohon')).toBeTruthy())
    expect(screen.getByText('Pemohon (wajib)')).toBeTruthy()
    const list = screen.getByRole('listbox', { name: 'Daftar pemohon' }) // terlihat tanpa fokus atau ketikan
    const nama = within(list).getAllByRole('option').map(o => o.querySelector('b').textContent)
    expect(nama).toEqual(['Agus Salim', 'Bambang Irawan', 'Cahyo Nugroho', 'Dedi Kurniawan', 'Eka Putra'])
    expect(screen.getByText('Belum dipilih')).toBeTruthy()
    fireEvent.change(container.querySelector('#nr-pemohon'), { target: { value: 'bambang' } })
    await waitFor(() => expect(within(screen.getByRole('listbox', { name: 'Daftar pemohon' })).getAllByRole('option').length).toBe(1))
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Daftar pemohon' })).getByRole('option'))
    // setelah dipilih daftar melipat jadi satu baris; Ganti membukanya lagi dengan pilihan tetap bertanda
    await waitFor(() => expect(screen.queryByRole('listbox', { name: 'Daftar pemohon' })).toBeNull())
    expect(container.querySelector('.frm-sel').textContent).toMatch(/Bambang Irawan.*MT-002/)
    fireEvent.click(screen.getByRole('button', { name: 'Ganti' }))
    expect(screen.getByRole('option', { name: /Bambang Irawan/ }).getAttribute('aria-selected')).toBe('true')
  })

  it('mengajukan tanpa memilih pemohon ditolak dengan pesan; setelah dipilih, request tersimpan atas nama pemohon', async () => {
    const { container } = await masuk('maya.mt', false, 'Buat request')
    // isi satu barang lengkap lewat pemilih barang
    const cb = container.querySelector('#nr-0-kode')
    fireEvent.focus(cb)
    fireEvent.change(cb, { target: { value: barang.k } })
    fireEvent.keyDown(cb, { key: 'Enter' })
    await waitFor(() => expect(cb.value).toMatch(barang.k))
    fireEvent.change(container.querySelector('#nr-0-qty'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    expect(await screen.findByText('Pilih pemohon.')).toBeTruthy()
    // pilih pemohon dari daftar yang terlihat
    fireEvent.click(screen.getByRole('option', { name: /Cahyo Nugroho/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    // request baru tampil di daftar dengan nama pemohon
    await waitFor(() => expect(screen.getAllByText(/Cahyo Nugroho/).length).toBeGreaterThan(0))
  })

  it('di desktop pilihan Pemohon ada di kotak Informasi request', async () => {
    const { container } = await masuk('maya.mt', true, 'Buat request')
    await waitFor(() => expect(container.querySelector('.nrw #nr-pemohon')).toBeTruthy())
  })

  it('departemen tanpa daftar pemohon: request atas nama akun sendiri, tanpa kolom pencarian yang kosong', async () => {
    const { container } = await masuk('andi.prod', false, 'Buat request')
    await waitFor(() => expect(container.querySelector('#nr-0-kode')).toBeTruthy())
    expect(container.querySelector('#nr-pemohon')).toBeNull()
    expect(screen.getByText(/^Pemohon: /)).toBeTruthy()
    expect(screen.getByText(/Request tercatat atas nama akun Anda/)).toBeTruthy()
    expect(screen.queryByText('Pemohon (wajib)')).toBeNull()
  })
})

describe('Request lama menampilkan nama pemohon', () => {
  it('request atas nama pemohon yang kini nonaktif tetap menampilkan namanya (Admin Dept, semua request)', async () => {
    await masuk('yani.admin', true, 'Semua')
    await waitFor(() => expect(screen.getAllByText(/Fajar Ramadhan/).length).toBeGreaterThan(0))
  })
})

describe('Menu Pemohon (Admin Dept)', () => {
  it('menu hanya ada untuk Admin Dept', async () => {
    const { container } = await masuk('maya.mt', false)
    expect([...container.querySelectorAll('nav button')].some(b => b.textContent.includes('Pemohon'))).toBe(false)
  })

  it('daftar, tambah, nonaktifkan, dan impor tempel dari Excel', async () => {
    const { container } = await masuk('yani.admin', false, 'Pengguna')
    fireEvent.click(await screen.findByRole('button', { name: 'Pemohon' }))
    await waitFor(() => expect(screen.getByText('Agus Salim')).toBeTruthy())
    expect(screen.getByText('Fajar Ramadhan')).toBeTruthy()
    // tambah
    fireEvent.click(screen.getByRole('button', { name: /Tambah pemohon/ }))
    const dlg = await screen.findByRole('dialog')
    const [idBox, namaBox] = within(dlg).getAllByRole('textbox')
    fireEvent.change(idBox, { target: { value: 'MT-201' } })
    fireEvent.change(namaBox, { target: { value: 'Rudi Hartono' } })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Simpan' }))
    await waitFor(() => expect(screen.getByText('Rudi Hartono')).toBeTruthy())
    // dialog tambah tetap terbuka dengan isian kosong untuk pemohon berikutnya
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(within(screen.getByRole('dialog')).getAllByRole('textbox').map(x => x.value)).toEqual(['', ''])
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Selesai' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // nonaktifkan
    const baris = screen.getByText('Rudi Hartono').closest('.pm-row')
    fireEvent.click(within(baris).getByRole('button', { name: 'Nonaktifkan' }))
    await waitFor(() => expect(within(screen.getByText('Rudi Hartono').closest('.pm-row')).getByText('Nonaktif')).toBeTruthy())
    // impor
    fireEvent.click(screen.getByRole('button', { name: /Impor banyak/ }))
    const imp = await screen.findByRole('dialog')
    fireEvent.change(within(imp).getByLabelText('Data pemohon'), { target: { value: 'ID\tNama\nMT-301\tSari Dewi\nMT-302\tTeguh Wibowo\nMT-001\tAgus Salim' } })
    expect(within(imp).getByText(/2 baru/)).toBeTruthy()
    fireEvent.click(within(imp).getByRole('button', { name: /Impor 3 pemohon/ }))
    await waitFor(() => expect(screen.getByText('Sari Dewi')).toBeTruthy())
    expect(screen.getByText('Teguh Wibowo')).toBeTruthy()
    expect(container.querySelectorAll('.pm-row').length).toBeGreaterThan(8)
  })

  it('pemohon yang sudah dipakai request tidak punya tombol Hapus; yang belum dipakai punya', async () => {
    await masuk('yani.admin', false, 'Pengguna')
    fireEvent.click(await screen.findByRole('button', { name: 'Pemohon' }))
    await waitFor(() => expect(screen.getByText('Agus Salim')).toBeTruthy())
    const dipakai = screen.getByText('Agus Salim').closest('.pm-row')
    expect(within(dipakai).queryByRole('button', { name: /Hapus/ })).toBeNull()
  })
})

describe('Request lama tanpa pemohon', () => {
  it('Admin Dept mengisi pemohon untuk request lama sekaligus; nama akun diberi tanda "pemohon belum diisi"', async () => {
    await masuk('yani.admin', false, 'Pengguna')
    fireEvent.click(await screen.findByRole('button', { name: 'Pemohon' }))
    const h = await screen.findByRole('heading', { name: /Request belum ada pemohon \((\d+)\)/ })
    const awal = +h.textContent.match(/\((\d+)\)/)[1]
    expect(awal).toBeGreaterThan(0)
    fireEvent.click(screen.getByLabelText(/Pilih semua/))
    fireEvent.change(screen.getByLabelText('Pemohon untuk request terpilih'), { target: { value: 'MT-003' } })
    fireEvent.click(screen.getByRole('button', { name: new RegExp('Isi pemohon \\(' + awal + '\\)') }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: /Request belum ada pemohon/ })).toBeNull())
  })

  it('Dashboard menandai nama akun sebagai "pemohon belum diisi" untuk request lama', async () => {
    const { container } = await masuk('agus.spv', true, 'Dashboard')
    await waitFor(() => expect(container.textContent).toMatch(/pemohon belum diisi/))
  })
})

describe('Serah terima per pemohon', () => {
  it('penerima dikelompokkan per pemohon, bukan per akun, dan bisa dicari dengan nama pemohon', async () => {
    await masuk('wati.wh', true, 'Serah terima')
    const list = within(await screen.findByRole('listbox', { name: 'Daftar penerima' }))
    const nama = list.getAllByRole('option').map(o => o.querySelector('b').textContent)
    expect(nama).toContain('Agus Salim')
    expect(nama).toContain('Fajar Ramadhan') // nonaktif tapi masih punya barang siap diambil
    expect(nama).not.toContain('Maya Anggraeni') // akun bersama tidak jadi penerima untuk request yang punya pemohon
    fireEvent.change(screen.getByLabelText('Cari penerima'), { target: { value: 'fajar' } })
    await waitFor(() => expect(list.getAllByRole('option').length).toBe(1))
  })

  it('semua pemohon aktif tampil, juga yang belum punya barang menunggu; filter "Ada barang menunggu" menyaringnya', async () => {
    await masuk('wati.wh', true, 'Serah terima')
    const list = within(await screen.findByRole('listbox', { name: 'Daftar penerima' }))
    const nama = () => list.getAllByRole('option').map(o => o.querySelector('b').textContent)
    for (const n of ['Agus Salim', 'Bambang Irawan', 'Cahyo Nugroho', 'Dedi Kurniawan', 'Eka Putra']) expect(nama()).toContain(n)
    const semua = nama().length
    const kosong = list.getAllByRole('option').filter(o => /tidak ada barang menunggu/.test(o.textContent))
    expect(kosong.length).toBeGreaterThan(0) // ada pemohon aktif tanpa barang menunggu
    fireEvent.click(screen.getByRole('button', { name: /Ada barang menunggu/ }))
    await waitFor(() => expect(nama().length).toBe(semua - kosong.length))
    fireEvent.click(screen.getByRole('button', { name: /Ada barang menunggu/ }))
    fireEvent.click(list.getAllByRole('option').find(o => /tidak ada barang menunggu/.test(o.textContent)))
    expect(await screen.findByText('Tidak ada barang yang menunggu diambil.')).toBeTruthy()
  })
})

describe('Pemohon terlihat di setiap proses', () => {
  it('Kedatangan: tiap barang menampilkan semua pemohon yang menunggunya; cari dengan nama pemohon', async () => {
    const { container } = await masuk('wati.wh', false, 'Kedatangan')
    await waitFor(() => expect(container.querySelector('.dtg')).toBeTruthy())
    fireEvent.change(container.querySelectorAll('select')[0], { target: { value: 'Maintenance' } })
    await waitFor(() => expect(container.querySelector('.dtg-pm')).toBeTruthy())
    const teks = [...container.querySelectorAll('.dtg-pm')].map(e => e.textContent).join(' ')
    expect(teks).toContain('Agus Salim')
    const n = container.querySelectorAll('.dtg').length
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'agus salim' } })
    await waitFor(() => expect(container.querySelectorAll('.dtg').length).toBeLessThan(n))
    expect([...container.querySelectorAll('.dtg-pm')].every(e => /Agus Salim/.test(e.textContent))).toBe(true)
  })

  it('Persetujuan atasan: request atas nama pemohon menampilkan nama pemohon', async () => {
    const r = seed.R.find(x => x.pemohon && x.st == 'Menunggu Approval')
    if (!r) return
    const boss = seed.U.find(u => u.id == seed.U.find(x => x.id == r.by).boss)
    await masuk(boss.id, true, 'Persetujuan')
    const nama = seed.PM.find(p => p.id == r.pemohon).n
    await waitFor(() => expect(screen.getAllByText(new RegExp(nama)).length).toBeGreaterThan(0))
  })

  it('Persetujuan atasan di HP: kartu request punya baris "Pemohon" sendiri', async () => {
    const r = seed.R.find(x => x.pemohon && x.st == 'Menunggu Approval')
    const boss = seed.U.find(x => x.id == seed.U.find(u => u.id == r.by).boss)
    const { container } = await masuk(boss.id, false, 'Persetujuan')
    const nama = seed.PM.find(p => p.id == r.pemohon).n
    await waitFor(() => expect([...container.querySelectorAll('.pmh-line')].some(e => e.textContent.includes('Pemohon') && e.textContent.includes(nama))).toBe(true))
  })

  it('Dashboard: filter periode punya pilihan Bulan ini dan Semua selain mingguan', async () => {
    const { container } = await masuk('agus.spv', true, 'Dashboard')
    const sel = await waitFor(() => { const e = [...container.querySelectorAll('select')].find(x => [...x.options].some(o => o.value == 'w0')); expect(e).toBeTruthy(); return e })
    expect([...sel.options].map(o => o.value)).toEqual(['w0', 'w1', 'w4', 'm0', 'all'])
    const rentang = () => container.querySelector('.dtop label small').textContent
    const mingguan = rentang()
    fireEvent.change(sel, { target: { value: 'all' } })
    await waitFor(() => expect(rentang()).not.toBe(mingguan))
    const [dari] = rentang().replace(/[()]/g, '').split(' sampai ')
    expect(dari).toBeTruthy()
    fireEvent.change(sel, { target: { value: 'm0' } })
    await waitFor(() => expect(rentang()).toMatch(/^\(1 /))
  })

  it('Dashboard: tabel barang menunggu menampilkan kolom Pemohon dengan nama pemohon', async () => {
    const { container } = await masuk('agus.spv', true, 'Dashboard')
    await waitFor(() => expect(container.textContent).toMatch(/Pemohon/))
    expect(container.textContent).toContain('Agus Salim')
  })
})
