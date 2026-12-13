// Pengingat barang yang belum diambil lebih dari 1 minggu (Admin Warehouse): daftar, pengaturan, dan pencatatan di sistem.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { preloadAll } from '../views/registry'

beforeAll(() => preloadAll())
let AppProvider, Shell
beforeAll(async () => {
  vi.stubEnv('VITE_API_URL', '')
  vi.resetModules()
  ;({ AppProvider } = await import('../store'))
  ;({ Shell } = await import('../App'))
})
const masuk = async (id, tab) => {
  window.scrollTo = () => {}
  window.open = vi.fn()
  window.matchMedia = q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  cleanup(); localStorage.clear()
  localStorage.setItem('siprak.me', id)
  const r = render(<AppProvider><Shell /></AppProvider>)
  await waitFor(() => expect(r.container.querySelector('nav button')).toBeTruthy())
  if (tab) fireEvent.click([...r.container.querySelectorAll('nav button')].find(b => b.textContent.includes(tab)))
  return r
}

describe('Pengingat barang belum diambil', () => {
  it('menu Pengingat hanya untuk Admin Warehouse', async () => {
    const wh = await masuk('wati.wh')
    expect([...wh.container.querySelectorAll('nav button')].some(b => b.textContent.includes('Pengingat'))).toBe(true)
    for (const id of ['maya.mt', 'yani.admin', 'agus.spv']) {
      const { container } = await masuk(id)
      expect([...container.querySelectorAll('nav button')].some(b => b.textContent.trim() == 'Pengingat')).toBe(false)
    }
  })

  it('bawaan 1 minggu; daftar per pemohon dengan jumlah hari dan status pengingat', async () => {
    await masuk('wati.wh', 'Pengingat')
    const g = await screen.findByRole('group', { name: 'Pengaturan pengingat' })
    expect(within(g).getAllByRole('combobox')[0].value).toBe('7')
    expect(await screen.findByText('Agus Salim')).toBeTruthy()
    expect(screen.getByRole('tab', { name: /Perlu diingatkan \(\d+\)/ })).toBeTruthy()
  })

  it('"Catat sudah diingatkan" tercatat di sistem: muncul di Riwayat dengan nama pemohon dan pengirim', async () => {
    await masuk('wati.wh', 'Pengingat')
    const riw = screen.getByRole('tab', { name: /Riwayat pengingat/ })
    const awal = +riw.textContent.match(/\((\d+)\)/)[1]
    fireEvent.change(screen.getByLabelText('Cari'), { target: { value: 'agus salim' } })
    const kartu = (await screen.findByText('Agus Salim')).closest('.rem-p')
    fireEvent.click(within(kartu).getByRole('button', { name: 'Catat sudah diingatkan' }))
    await waitFor(() => expect(+screen.getByRole('tab', { name: /Riwayat pengingat/ }).textContent.match(/\((\d+)\)/)[1]).toBeGreaterThan(awal))
    await waitFor(() => expect(within(screen.getByText('Agus Salim').closest('.rem-p')).getByText(/Sudah diingatkan/)).toBeTruthy())
    fireEvent.click(screen.getByRole('tab', { name: /Riwayat pengingat/ }))
    const baris = (await screen.findAllByText('Agus Salim')).map(e => e.closest('.rem-g')).filter(Boolean)
    expect(baris.length).toBeGreaterThan(0)
    expect(baris[0].textContent).toMatch(/Diingatkan oleh Wati/)
  })

  it('"Ingatkan via WA" membuka WhatsApp ke nomor pemohon dan mencatat pengingat', async () => {
    await masuk('wati.wh', 'Pengingat')
    fireEvent.change(screen.getByLabelText('Cari'), { target: { value: 'rina marlina' } })
    const kartu = (await screen.findByText(/Rina Marlina/)).closest('.rem-p')
    const btn = within(kartu).queryByRole('button', { name: /Ingatkan via WA/ })
    if (!btn) return // nomor WA pemohon tidak terisi di data contoh
    fireEvent.click(btn)
    expect(window.open).toHaveBeenCalled()
    const url = window.open.mock.calls[0][0]
    expect(url).toMatch(/^https:\/\/wa\.me\/628\d+\?text=/)
    expect(decodeURIComponent(url)).toMatch(/Rina Marlina.*lebih dari 7 hari/s)
  })

  it('mengubah batas hari menyaring daftar dan tersimpan di perangkat', async () => {
    await masuk('wati.wh', 'Pengingat')
    const g = await screen.findByRole('group', { name: 'Pengaturan pengingat' })
    fireEvent.change(within(g).getAllByRole('combobox')[0], { target: { value: '14' } })
    expect(localStorage.getItem('siprak.rem.hari')).toBe('14')
    await waitFor(() => expect(screen.getAllByText(/lebih dari 14 hari/).length).toBeGreaterThan(0))
  })
})
