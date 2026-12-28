// Pencarian global: hanya menampilkan data yang boleh dilihat peran, membuka detail dan katalog; tab status SRL menyaring dengan jumlah benar.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import App from '../App'

beforeEach(() => {
  localStorage.clear()
  window.scrollTo = () => {}
  window.matchMedia = q => ({ matches: /min-width:\s*(700|1024)px/.test(q), media: q, addEventListener() {}, removeEventListener() {} })
})
afterEach(cleanup)
const masuk = async id => {
  localStorage.setItem('siprak.me', id)
  const r = render(<App />)
  await waitFor(() => expect(r.container.querySelector('nav button')).toBeTruthy())
  return r.container
}
const cari = async q => {
  fireEvent.keyDown(document, { key: 'k', ctrlKey: true })
  const box = await screen.findByRole('combobox', { name: 'Cari di seluruh aplikasi' })
  fireEvent.change(box, { target: { value: q } })
  return box
}

describe('Pencarian global', () => {
  it('User hanya menemukan request miliknya sendiri', async () => {
    await masuk('andi.prod')
    await cari('RQ-0')
    const l = screen.getByRole('listbox', { name: 'Hasil pencarian' })
    await waitFor(() => expect(within(l).getAllByRole('option').length).toBeGreaterThan(0))
    within(l).getAllByRole('option').forEach(o => expect(o.textContent).toMatch(/Andi Saputra/))
  })

  it('Admin Dept tidak menemukan request departemen lain', async () => {
    await masuk('yani.admin') // Maintenance
    await cari('andi saputra')
    await waitFor(() => expect(screen.getByText(/Tidak ada yang cocok/)).toBeTruthy())
  })

  it('Enter membuka detail; hasil katalog membuka Katalog yang sudah tersaring; Esc menutup', async () => {
    const c = await masuk('andi.prod')
    let box = await cari('sarung')
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0))
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(await screen.findByRole('dialog', { name: /Detail Sarung/ })).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    await cari('SRG-002')
    fireEvent.click(await waitFor(() => screen.getAllByRole('option').find(o => /stok/.test(o.textContent))))
    await waitFor(() => expect(c.querySelector('main.v-stk input[type=search]').value).toBe('SRG-002'))
    await cari('x')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('Tab status SRL', () => {
  it('jumlah di tab sama dengan jumlah baris setelah disaring', async () => {
    const c = await masuk('dewi.admin')
    fireEvent.click([...c.querySelectorAll('nav button')].find(b => b.textContent == 'SRL'))
    const tab = await screen.findByRole('button', { name: /Menunggu validasi/ })
    const n = +tab.querySelector('span').textContent
    fireEvent.click(tab)
    await waitFor(() => expect(c.querySelectorAll('.erp-grid tbody tr').length).toBe(n))
  })
})
