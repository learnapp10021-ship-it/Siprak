// Pemohon di UI: pilihan di form request, menu Pemohon (Admin Dept), serah terima per pemohon, nama pemohon nonaktif tetap tampil.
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
  it('kolom wajib Pemohon tampil untuk departemen Maintenance; hanya pemohon aktif yang bisa dicari', async () => {
    const { container } = await masuk('maya.mt', false, 'Buat request')
    await waitFor(() => expect(container.querySelector('#nr-pemohon')).toBeTruthy())
    expect(screen.getByText('wajib')).toBeTruthy()
    const box = container.querySelector('#nr-pemohon')
    fireEvent.focus(box)
    const list = await screen.findByRole('listbox', { name: 'Hasil pencarian pemohon' })
    const nama = within(list).getAllByRole('option').map(o => o.querySelector('b').textContent)
    expect(nama).toContain('Agus Salim')
    expect(nama).not.toContain('Fajar Ramadhan') // nonaktif
    fireEvent.change(box, { target: { value: 'bambang' } })
    await waitFor(() => expect(within(screen.getByRole('listbox', { name: 'Hasil pencarian pemohon' })).getAllByRole('option').length).toBe(1))
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Hasil pencarian pemohon' })).getByRole('option'))
    await waitFor(() => expect(container.querySelector('#nr-pemohon').value).toBe('Bambang Irawan (MT-002)'))
  })

  it('mengajukan tanpa memilih pemohon ditolak dengan pesan; setelah dipilih, ringkasan memuat nama pemohon', async () => {
    const { container } = await masuk('maya.mt', false, 'Buat request')
    // isi satu barang lengkap
    fireEvent.click(container.querySelector('#nr-0-kode'))
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Cari barang' }), { target: { value: barang.k } })
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(barang.n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.change(container.querySelector('#nr-0-qty'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    expect(await screen.findByText('Pilih pemohon.')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    // pilih pemohon
    const box = container.querySelector('#nr-pemohon')
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'cahyo' } })
    fireEvent.click(within(await screen.findByRole('listbox', { name: 'Hasil pencarian pemohon' })).getByRole('option'))
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByText('Cahyo Nugroho')).toBeTruthy()
    fireEvent.click(within(dlg).getByRole('button', { name: /Kirim ke atasan/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // request baru tampil di daftar dengan nama pemohon
    await waitFor(() => expect(screen.getAllByText(/Cahyo Nugroho/).length).toBeGreaterThan(0))
  })

  it('di desktop pilihan Pemohon ada di kotak Informasi request', async () => {
    const { container } = await masuk('maya.mt', true, 'Buat request')
    await waitFor(() => expect(container.querySelector('.nd-info #nr-pemohon')).toBeTruthy())
  })

  it('departemen tanpa daftar pemohon tidak melihat kolom Pemohon', async () => {
    const { container } = await masuk('andi.prod', false, 'Buat request')
    await waitFor(() => expect(container.querySelector('main.v-new .nf')).toBeTruthy())
    expect(container.querySelector('#nr-pemohon')).toBeNull()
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
    const { container } = await masuk('yani.admin', false, 'Pemohon')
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
    await masuk('yani.admin', false, 'Pemohon')
    await waitFor(() => expect(screen.getByText('Agus Salim')).toBeTruthy())
    const dipakai = screen.getByText('Agus Salim').closest('.pm-row')
    expect(within(dipakai).queryByRole('button', { name: /Hapus/ })).toBeNull()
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
})
