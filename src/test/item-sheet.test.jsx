// Pemilih barang di HP: lembar layar penuh dengan pencarian article atau nama (pengganti <select> berisi ribuan opsi).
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
const media = wide => q => ({ matches: wide && /min-width:\s*1024px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() {}, onchange: null })
beforeEach(() => { window.scrollTo = () => {}; cleanup(); localStorage.clear() })

const db0 = buildSeed()
const open = async (wide = false) => {
  window.matchMedia = media(wide)
  localStorage.setItem('siprak.me', db0.U.find(u => u.role === 'User' && !u.off).id)
  const r = render(<AppProvider><Shell /></AppProvider>)
  await waitFor(() => expect(r.container.querySelector('nav button')).toBeTruthy())
  fireEvent.click([...r.container.querySelectorAll('nav button')].find(b => b.textContent.includes('Buat request')))
  await waitFor(() => expect(r.container.querySelector('main.v-new .hd')).toBeTruthy())
  return r
}
const tombol = () => screen.getByRole('button', { name: /^Barang, baris 1/ })
const bukaSheet = async () => { fireEvent.click(tombol()); return screen.findByRole('dialog', { name: /Barang, baris 1/ }) }

describe('pemilih barang di HP', () => {
  it('memakai tombol "Pilih barang", bukan <select> berisi seluruh master', async () => {
    const { container } = await open()
    expect(tombol().textContent).toMatch(/Pilih barang/)
    expect(container.querySelector('select#' + CSS.escape(tombol().id))).toBeNull()
    expect(db0.M.length).toBeGreaterThan(100)
  })

  it('terbuka sebagai lembar dengan kolom cari aktif, dan menawarkan barang yang sering diminta', async () => {
    await open()
    const dlg = await bukaSheet()
    const cari = within(dlg).getByRole('searchbox', { name: /Cari barang menurut article atau nama/ })
    expect(document.activeElement).toBe(cari)
    expect(within(dlg).getByText(/Sering Anda minta/)).toBeTruthy()
    expect(within(dlg).getAllByRole('button').filter(b => b.className.includes('ipk-so')).length).toBeGreaterThan(0)
  })

  it('mencari lewat article tanpa tanda hubung, memilih, lalu form terisi', async () => {
    await open()
    const dlg = await bukaSheet()
    const m = db0.M.find(x => /-/.test(x.k) && !x.k.startsWith('NEW'))
    const cari = within(dlg).getByRole('searchbox')
    fireEvent.change(cari, { target: { value: m.k.replace(/[^A-Za-z0-9]/g, '').toLowerCase() } })
    const hasil = await within(dlg).findByRole('button', { name: new RegExp(m.k.replace('-', '\\-')) })
    expect(within(dlg).getByText(/hasil/)).toBeTruthy()
    fireEvent.click(hasil)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(tombol().textContent).toContain(m.n)
    expect(tombol().textContent).toContain(m.k)
    expect(document.activeElement).toBe(tombol()) // fokus kembali ke tombol yang membuka
    expect(await screen.findByText(/Paling cepat datang \d+ hari/)).toBeTruthy()
  })

  it('mencari dengan beberapa kata nama; hasil kosong memberi petunjuk', async () => {
    await open()
    const dlg = await bukaSheet()
    const m = db0.M.find(x => x.n.split(' ').length >= 3)
    const [a, b] = m.n.split(' ')
    fireEvent.change(within(dlg).getByRole('searchbox'), { target: { value: `${b} ${a}` } }) // urutan kata dibalik
    expect(await within(dlg).findByRole('button', { name: new RegExp(m.k.replace('-', '\\-')) })).toBeTruthy()
    fireEvent.change(within(dlg).getByRole('searchbox'), { target: { value: 'zzzxxqq' } })
    expect(await within(dlg).findByText(/Tidak ada barang yang cocok/)).toBeTruthy()
    expect(within(dlg).getByText(/Item baru/)).toBeTruthy()
  })

  it('Escape dan Batal menutup tanpa mengubah pilihan', async () => {
    await open()
    let dlg = await bukaSheet()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(tombol().textContent).toMatch(/Pilih barang/)
    dlg = await bukaSheet()
    fireEvent.click(within(dlg).getByRole('button', { name: 'Batal' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('pilihan yang sedang dipakai ditandai, dan bisa dihapus dari lembar', async () => {
    await open()
    let dlg = await bukaSheet()
    fireEvent.click(within(dlg).getAllByRole('button').find(b => b.className.includes('ipk-so')))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(tombol().textContent).not.toMatch(/Pilih barang/)
    dlg = await bukaSheet()
    expect(within(dlg).getAllByRole('button').some(b => b.getAttribute('aria-current') == 'true')).toBe(true)
    fireEvent.click(within(dlg).getByRole('button', { name: 'Hapus pilihan barang' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(tombol().textContent).toMatch(/Pilih barang/)
  })

  it('layar belakang tidak ikut tergulir saat lembar terbuka dan pulih saat ditutup', async () => {
    await open()
    await bukaSheet()
    expect(document.body.style.overflow).toBe('hidden')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(document.body.style.overflow).not.toBe('hidden'))
  })
})

describe('pemilih barang di desktop (dropdown)', () => {
  it('tetap dropdown, menampilkan barang yang sering diminta, dan mencari lewat article', async () => {
    const { container } = await open(true)
    const input = container.querySelector('input[role="combobox"]')
    expect(input).toBeTruthy()
    fireEvent.focus(input)
    const lb = await screen.findByRole('listbox', { name: /Hasil pencarian barang/ })
    expect(within(lb).getByText(/Sering Anda minta/)).toBeTruthy()
    const m = db0.M.find(x => /-/.test(x.k) && !x.k.startsWith('NEW'))
    fireEvent.change(input, { target: { value: m.k.replace('-', '').toLowerCase() } })
    expect(await within(await screen.findByRole('listbox')).findByRole('option', { name: new RegExp(m.k.replace('-', '\\-')) })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
