// Form Buat request di HP: urutan isian, tombol jumlah, tanggal cepat, item baru dari pencarian, dan stok dari tabel terpisah.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

vi.mock('../data/seed', async orig => {
  const m = await orig()
  return { ...m, buildSeed: (...a) => { const d = m.buildSeed(...a); d.ST = [{ k: 'LAS-021', stok: '37', smin: '1', smax: '9', at: '2026-12-10 11:13' }]; return d } }
})
import App from '../App'
import { TODAY, addDays } from '../lib/utils'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('siprak.me', 'andi.prod')
  window.scrollTo = () => {}
  window.matchMedia = q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })
})
afterEach(cleanup)

const buka = async () => {
  const r = render(<App />)
  await waitFor(() => expect(r.container.querySelector('nav button')).toBeTruthy())
  fireEvent.click(screen.getByRole('button', { name: 'Buat request' }))
  await waitFor(() => expect(r.container.querySelector('#nr-0-kode')).toBeTruthy())
  return r.container
}

describe('Form request HP', () => {
  it('barang diisi sebelum prioritas; stok dari tabel stok tampil; jumlah dan tanggal bisa diisi hanya dengan ketukan', async () => {
    const c = await buka()
    const cb = c.querySelector('#nr-0-kode')
    expect(cb.compareDocumentPosition(screen.getByRole('checkbox', { name: 'Urgent' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Selama belum lengkap, hanya ada satu tombol utama
    ;['+ Tambah barang lain', 'Tambah barang', 'Salin barang ini', 'Selesai'].forEach(n => expect(screen.queryByRole('button', { name: n })).toBeNull())
    fireEvent.focus(cb)
    fireEvent.change(cb, { target: { value: 'LAS-021' } })
    fireEvent.keyDown(cb, { key: 'Enter' })
    await waitFor(() => expect(c.querySelector('.ln-body .chips').textContent).toMatch(/37/))
    fireEvent.click(screen.getByRole('button', { name: 'Tambah 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tambah 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Kurangi 1' }))
    expect(c.querySelector('#nr-0-qty').value).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: '+2 minggu' }))
    expect(c.querySelector('#nr-0-datang').value).toBe(addDays(TODAY, 14))
    fireEvent.click(screen.getByRole('button', { name: 'Sama dengan tanggal butuh' }))
    expect(c.querySelector('#nr-0-pakai').value).toBe(addDays(TODAY, 14))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Urgent' }))
    // Lengkap: tombol tambah muncul; barang pertama terlipat dengan statusnya
    fireEvent.click(screen.getByRole('button', { name: '+ Tambah barang lain' }))
    expect(c.querySelector('.ln-st').textContent).toBe('Lengkap')
    expect(c.querySelector('.ln-s').textContent).toMatch(/Urgent/)
    expect(c.querySelectorAll('.ln-body:not([hidden])')).toHaveLength(1)
  })

  it('barang tidak ditemukan: bisa langsung diajukan sebagai item baru dengan nama yang diketik', async () => {
    const c = await buka()
    const cb = c.querySelector('#nr-0-kode')
    fireEvent.focus(cb)
    fireEvent.change(cb, { target: { value: 'ZZQ POMPA AJAIB' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Ajukan sebagai item baru' }))
    await waitFor(() => expect(c.querySelector('#nr-0-nama').value).toBe('ZZQ POMPA AJAIB'))
  })
})
