// Buat ERO (Admin Dept): pilih request dengan checkbox, simpan SRL hanya untuk yang dipilih, lalu muncul konfirmasi.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react'
import { preloadAll } from '../views/registry'

// layar dimuat malas di aplikasi; di tes dimuat dulu agar dirender sinkron
beforeAll(() => preloadAll())

let AppProvider, Shell
beforeAll(async () => {
  vi.stubEnv('VITE_API_URL', '') // mode demo
  vi.resetModules()
  ;({ AppProvider } = await import('../store'))
  ;({ Shell } = await import('../App'))
})
const media = wide => q => ({ matches: wide && q.includes('min-width:1024px'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
beforeEach(() => {
  window.matchMedia = media(true)
  cleanup()
  localStorage.clear()
  localStorage.setItem('siprak.me', 'dewi.admin')
})

describe('Buat ERO Admin Dept', () => {
  it('request yang tidak dicentang tidak ikut SRL; setelah simpan muncul konfirmasi', async () => {
    render(<AppProvider><Shell /></AppProvider>)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Buat ERO' })).toBeTruthy())
    // Jumlah request di pool mengikuti data seed, jadi tidak memakai angka atau nama tetap.
    const boxes = screen.getAllByRole('checkbox', { name: /Ikut SRL:/ })
    const dipilih = boxes.filter(b => b.checked)
    expect(dipilih.length).toBeGreaterThan(0)
    dipilih.forEach(b => fireEvent.click(b))
    expect(screen.getByText(/^0 dipilih dari \d+ request/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Simpan SRL/ }).disabled).toBe(true)
    fireEvent.click(dipilih[0]) // hanya satu request yang ikut SRL
    expect(screen.getByText(/^1 dipilih dari \d+ request/)).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('SRL-2611-003'), { target: { value: 'SRL-TES-001' } })
    fireEvent.click(screen.getByRole('button', { name: /Simpan SRL/ }))
    await waitFor(() => expect(screen.getByText(/SRL-TES-001 tersimpan/)).toBeTruthy())
    expect(screen.getByRole('button', { name: 'Lihat di SRL' })).toBeTruthy()
  })

  it('HP: satu daftar centang; tahan lewat dialog dengan alasan; tombol bawah menyimpan SRL', async () => {
    const lama = window.matchMedia
    window.matchMedia = q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })
    try {
      const { container } = render(<AppProvider><Shell /></AppProvider>)
      await waitFor(() => expect(container.querySelector('.po-i')).toBeTruthy())
      const n = container.querySelectorAll('.po-i').length
      expect(container.querySelectorAll('.po-i input[type=text], .po-i input:not([type])')).toHaveLength(0) // tidak ada kotak alasan di daftar
      fireEvent.click(screen.getAllByRole('button', { name: /^Tahan / })[0])
      const dlg = screen.getByRole('dialog', { name: 'Tahan barang' })
      expect(within(dlg).getByRole('button', { name: 'Tahan' }).disabled).toBe(true)
      fireEvent.change(within(dlg).getByLabelText('Alasan'), { target: { value: 'uji tahan' } })
      fireEvent.click(within(dlg).getByRole('button', { name: 'Tahan' }))
      await waitFor(() => expect(container.querySelectorAll('.po-i')).toHaveLength(n - 1))
      expect(screen.queryByRole('dialog')).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: /^Isi nomor SRL/ }))
      expect(document.activeElement.id).toBe('po-srl')
      fireEvent.change(document.activeElement, { target: { value: 'SRL-HP-001' } })
      fireEvent.click(screen.getByRole('button', { name: `Simpan SRL (${n - 1} request)` }))
      await waitFor(() => expect(screen.getByText(/SRL-HP-001 tersimpan/)).toBeTruthy())
    } finally { window.matchMedia = lama }
  })
})
