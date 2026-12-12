// Desktop (>=1024px): form Buat request berupa grid baris barang yang bisa diisi langsung.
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
beforeEach(() => { window.scrollTo = () => {}; cleanup(); localStorage.clear() })

const open = async wide => {
  window.matchMedia = media(wide)
  localStorage.setItem('siprak.me', buildSeed().U.find(u => u.role === 'User' && !u.off).id)
  const r = render(<AppProvider><Shell /></AppProvider>)
  await waitFor(() => expect(r.container.querySelector('nav button')).toBeTruthy())
  fireEvent.click([...r.container.querySelectorAll('nav button')].find(b => b.textContent.includes('Buat request')))
  await waitFor(() => expect(r.container.querySelector('main.v-new .hd')).toBeTruthy())
  return r
}

describe('Buat request di desktop', () => {
  it('menampilkan kartu per barang berlabel jelas dan panel informasi pemohon di kanan', async () => {
    const { container } = await open(true)
    expect(container.querySelector('table')).toBeNull()
    expect(container.querySelectorAll('.nrc').length).toBe(1)
    const card = container.querySelector('.nrc')
    for (const t of ['Barang', 'Jumlah', 'Satuan (UM)', 'Tanggal butuh', 'Type', 'Prioritas', 'Pengguna / Mesin', 'Spek/Type', 'Keterangan detail']) expect(card.textContent, t).toContain(t)
    expect(container.querySelector('.nrw-info').textContent).toMatch(/Pemohon.*Departemen.*Atasan.*Tanggal/)
    expect(screen.getByRole('button', { name: 'Ajukan ke atasan' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Simpan draft' })).toBeTruthy()
  })
  it('tambah barang, salin, dan hapus (dua ketukan); item baru mengganti pencarian barang jadi isian nama', async () => {
    const { container } = await open(true)
    const cards = () => container.querySelectorAll('.nrc')
    expect(cards().length).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: /\+ Tambah barang/ }))
    expect(cards().length).toBe(2)
    fireEvent.click(within(cards()[0]).getByRole('button', { name: 'Salin' }))
    expect(cards().length).toBe(3)
    fireEvent.click(within(cards()[2]).getByRole('button', { name: 'Hapus' }))
    expect(cards().length).toBe(3) // belum terhapus, menunggu konfirmasi
    fireEvent.click(within(cards()[2]).getByRole('button', { name: /Yakin/ }))
    expect(cards().length).toBe(2)
    fireEvent.click(within(cards()[0]).getByLabelText(/Item baru/))
    expect(within(cards()[0]).getByLabelText('Nama barang')).toBeTruthy()
    expect(within(cards()[0]).queryByLabelText('Barang, baris 1')).toBeNull()
  })
  it('pemilih barang: ketik untuk mencari, pilih dengan klik atau Enter', async () => {
    const { container } = await open(true)
    const M = buildSeed().M
    const target = M[0]
    const box = within(container.querySelector('.nrc')).getByRole('combobox')
    fireEvent.focus(box)
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.change(box, { target: { value: target.k } })
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0))
    fireEvent.click(screen.getAllByRole('option')[0])
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    expect(box.value).toContain(target.k)
    expect(container.querySelector('.nrc-t b').textContent).toBe(target.n)
    // pilihan lewat papan ketik
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: M[1].k } })
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0))
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(container.querySelector('.nrc-t b').textContent).toBe(M[1].n))
    // hapus pilihan
    fireEvent.blur(box)
    fireEvent.click(screen.getByRole('button', { name: 'Hapus pilihan barang' }))
    await waitFor(() => expect(container.querySelector('.nrc-t b').textContent).toBe('Barang belum dipilih'))
  })
  it('Ajukan dengan isian kosong menampilkan ringkasan galat per baris dan menandai kartu', async () => {
    const { container } = await open(true)
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    await waitFor(() => expect(container.querySelector('.nrw-err')).toBeTruthy())
    expect(container.querySelector('.nrw-err').textContent).toMatch(/Baris 1: Pilih barang/)
    expect(container.querySelector('.nrc.bad')).toBeTruthy()
    expect(container.querySelector('[aria-invalid="true"]')).toBeTruthy()
  })
  it('di HP memakai form kartu dengan pencarian barang (tanpa form desktop, tanpa daftar pilihan ribuan opsi)', async () => {
    const { container } = await open(false)
    expect(container.querySelector('.nrw')).toBeNull()
    expect(container.querySelector('.nm')).toBeTruthy()
    expect([...container.querySelectorAll('button')].some(b => b.textContent == 'Cari barang')).toBe(true)
    expect([...container.querySelectorAll('select')].every(s => s.options.length < 20)).toBe(true)
  })

  it('setelah memilih barang kursor pindah ke Jumlah; Tambah barang memindahkan kursor ke barang baru', async () => {
    const { container } = await open(true)
    const cb = container.querySelector('#nr-0-kode')
    fireEvent.focus(cb)
    fireEvent.change(cb, { target: { value: 'bor' } })
    fireEvent.keyDown(cb, { key: 'Enter' })
    await waitFor(() => expect(document.activeElement).toBe(container.querySelector('#nr-0-qty')))
    fireEvent.click([...container.querySelectorAll('button')].find(b => /Tambah barang/.test(b.textContent)))
    await waitFor(() => expect(document.activeElement).toBe(container.querySelector('#nr-1-kode')))
  })

  it('Tempel daftar dari Excel menambah barang beserta jumlah dan tanggal butuh; baris kosong terisi dulu', async () => {
    const { container } = await open(true)
    fireEvent.click([...container.querySelectorAll('button')].find(b => /Tempel daftar/.test(b.textContent)))
    const dlg = await screen.findByRole('dialog', { name: 'Tempel daftar barang' })
    fireEvent.change(within(dlg).getByLabelText('Daftar kode dan jumlah'), { target: { value: 'BOR-201\t6\nBOR-202 2\nZZZ-9 1' } })
    expect(within(dlg).getByText(/baris tidak bisa dibaca/)).toBeTruthy()
    fireEvent.click(within(dlg).getByRole('button', { name: 'Tambahkan 2 barang' }))
    await waitFor(() => expect(container.querySelectorAll('.nrc').length).toBe(2)) // baris kosong awal dipakai
    expect(container.querySelector('#nr-0-qty').value).toBe('6')
    expect(container.querySelector('#nr-1-qty').value).toBe('2')
    expect(container.querySelector('#nr-0-datang').value).not.toBe('')
  })
})
