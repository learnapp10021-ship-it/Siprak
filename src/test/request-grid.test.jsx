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
  it('menampilkan grid dengan kolom ala ERP dan info pemohon', async () => {
    const { container } = await open(true)
    expect(container.querySelector('table.rg')).toBeTruthy()
    const heads = [...container.querySelectorAll('.rg th')].map(h => h.textContent)
    expect(heads).toEqual(expect.arrayContaining(['Type', 'Prioritas', 'Barang', 'Spek/Type', 'UM', 'Qty', 'Tgl butuh', 'Tgl pakai', 'Jenis', 'Pengguna / Mesin', 'Ket. detail']))
    expect(container.querySelector('.rg-info').textContent).toMatch(/Pemohon.*Departemen.*Atasan.*Tanggal/)
  })
  it('tambah baris, salin, dan hapus (dua ketukan); item baru mengganti pilihan barang jadi isian nama', async () => {
    const { container } = await open(true)
    const rows = () => container.querySelectorAll('.rg tbody tr')
    expect(rows().length).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: '+ Tambah baris' }))
    expect(rows().length).toBe(2)
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Salin' }))
    expect(rows().length).toBe(3)
    fireEvent.click(within(rows()[2]).getByRole('button', { name: 'Hapus' }))
    expect(rows().length).toBe(3) // belum terhapus, menunggu konfirmasi
    fireEvent.click(within(rows()[2]).getByRole('button', { name: /Yakin/ }))
    expect(rows().length).toBe(2)
    fireEvent.click(within(rows()[0]).getByLabelText(/Item baru, baris 1/))
    expect(within(rows()[0]).getByLabelText(/Nama barang baru, baris 1/)).toBeTruthy()
    expect(within(rows()[0]).queryByLabelText(/^Barang, baris 1/)).toBeNull()
  })
  it('Ajukan dengan isian kosong menampilkan ringkasan galat per baris', async () => {
    const { container } = await open(true)
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    await waitFor(() => expect(container.querySelector('.rg-err')).toBeTruthy())
    expect(container.querySelector('.rg-err').textContent).toMatch(/Baris 1: Pilih barang/)
    expect(container.querySelector('.rg td.bad')).toBeTruthy()
  })
  it('di HP tetap kartu yang bisa dilipat (tanpa grid)', async () => {
    const { container } = await open(false)
    expect(container.querySelector('table.rg')).toBeNull()
    expect(container.querySelector('.ln-top')).toBeTruthy()
  })
})
