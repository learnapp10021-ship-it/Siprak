// Form Buat request yang dirombak: cari barang lewat sheet, jumlah +/-, tanggal cepat, detail tambahan, ringkasan sebelum ajukan.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { buildSeed } from '../data/seed'
import { preloadAll } from '../views/registry'
import { TODAY, addDays } from '../lib/utils'

beforeAll(() => preloadAll())
let AppProvider, Shell
beforeAll(async () => {
  vi.stubEnv('VITE_API_URL', '')
  vi.resetModules()
  ;({ AppProvider } = await import('../store'))
  ;({ Shell } = await import('../App'))
})
const media = wide => q => ({ matches: wide && /min-width:\s*1024px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
beforeEach(() => { window.scrollTo = () => {}; window.matchMedia = media(false); cleanup(); localStorage.clear() })

const seed = buildSeed()
const user = seed.U.find(u => u.role === 'User' && !u.off)
const buf = seed.M.find(m => m.buf == '1' && !String(m.k).startsWith('NEW'))
const nonBuf = seed.M.find(m => m.buf == '0' && !String(m.k).startsWith('NEW'))

const open = async () => {
  localStorage.setItem('siprak.me', user.id)
  const r = render(<AppProvider><Shell /></AppProvider>)
  await waitFor(() => expect(r.container.querySelector('nav button')).toBeTruthy())
  fireEvent.click([...r.container.querySelectorAll('nav button')].find(b => b.textContent.includes('Buat request')))
  await waitFor(() => expect(r.container.querySelector('main.v-new .nf')).toBeTruthy())
  return r
}
// Buka sheet pencarian pada barang pertama, cari, dan ketuk hasil pertama yang cocok dengan kode
const cariPilih = async (m, c) => {
  fireEvent.click(c.querySelector('#nr-0-kode'))
  const box = await screen.findByRole('searchbox', { name: 'Cari barang' })
  fireEvent.change(box, { target: { value: m.k } })
  const hasil = await screen.findByRole('button', { name: new RegExp(m.n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
  fireEvent.click(hasil)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}

// Form HP (satu layar) diuji di ux-fixes.test.jsx dan pemohon-ui.test.jsx; bagian di bawah ini khusus desktop.

describe('Form Buat request di desktop: daftar kiri + panel isian', () => {
  const bukaD = async () => {
    window.matchMedia = media(true)
    localStorage.setItem('siprak.me', user.id)
    const r = render(<AppProvider><Shell /></AppProvider>)
    await waitFor(() => expect(r.container.querySelector('nav button')).toBeTruthy())
    fireEvent.click([...r.container.querySelectorAll('nav button')].find(b => b.textContent.includes('Buat request')))
    await waitFor(() => expect(r.container.querySelector('main.v-new .nd')).toBeTruthy())
    return r.container
  }
  const pilihD = async (m, c) => {
    const box = c.querySelector('#nr-0-kode')
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: m.k } })
    fireEvent.click(await screen.findByRole('option', { name: new RegExp(m.n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }))
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
  }

  it('Tempel daftar dari Excel mengisi banyak barang sekaligus beserta jumlah; baris kosong terpakai dulu', async () => {
    const c = await bukaD()
    fireEvent.click([...c.querySelectorAll('button')].find(b => /Tempel daftar/.test(b.textContent)))
    const dlg = await screen.findByRole('dialog', { name: 'Tempel daftar barang' })
    fireEvent.change(within(dlg).getByLabelText('Daftar kode dan jumlah'), { target: { value: `${buf.k}\t6\n${nonBuf.k} 2\nZZZ-9 1` } })
    expect(within(dlg).getByText(/baris tidak bisa dibaca/)).toBeTruthy()
    fireEvent.click(within(dlg).getByRole('button', { name: 'Tambahkan 2 barang' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Tempel daftar barang' })).toBeNull())
    await waitFor(() => expect(c.querySelectorAll('.nd-li').length).toBe(2))
    expect(c.querySelector('#nr-0-qty').value).toBe('6')
  })

  it('tata letak berbeda dari HP: daftar barang, panel isian lengkap, informasi pemohon, dan tombol aksi tetap', async () => {
    const c = await bukaD()
    expect(c.querySelector('.nf')).toBeNull()
    expect(c.querySelectorAll('.nd-li').length).toBe(1)
    for (const t of ['Barang', 'Jumlah dan tanggal', 'Detail tambahan', 'Type', 'Prioritas', 'Pengguna / Mesin', 'Spek / Type', 'Keterangan', 'Tanggal butuh', 'Tanggal pakai']) expect(c.querySelector('.nd-edit').textContent, t).toContain(t)
    expect(c.querySelector('.nd-info').textContent).toMatch(/Pemohon.*Departemen.*Atasan.*Tanggal/)
    expect(screen.getByRole('button', { name: 'Ajukan ke atasan' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Simpan draft' })).toBeTruthy()
    expect(c.querySelector('select')).toBeNull()
  })

  it('cari barang langsung di kolomnya, daftar kiri ikut terisi, jumlah dan tanggal cepat bekerja', async () => {
    const c = await bukaD()
    await pilihD(buf, c)
    expect(c.querySelector('.nd-li b').textContent).toBe(buf.n)
    expect(c.querySelector('#nr-0-datang').value).toBe(addDays(TODAY, +buf.lead))
    await waitFor(() => expect(document.activeElement).toBe(c.querySelector('#nr-0-qty')))
    fireEvent.click(screen.getByRole('button', { name: 'Tambah jumlah' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tambah jumlah' }))
    expect(c.querySelector('#nr-0-qty').value).toBe('2')
    expect(c.querySelector('.nd-li small').textContent).toMatch(new RegExp('2 ' + buf.sat))
    const quick = within(c.querySelector('[aria-label="Pilihan cepat tanggal butuh"]')).getAllByRole('button')
    fireEvent.click(quick[quick.length - 1])
    expect(quick[quick.length - 1].getAttribute('aria-pressed')).toBe('true')
  })

  it('Tambah barang menambah baris di daftar dan membuka panelnya; pilih baris lain pindah panel; hapus butuh dua ketukan', async () => {
    const c = await bukaD()
    fireEvent.click(screen.getByRole('button', { name: 'Tambah barang' }))
    expect(c.querySelectorAll('.nd-li').length).toBe(2)
    expect(c.querySelector('.nd-eh h2').textContent).toBe('Barang 2')
    fireEvent.click(c.querySelectorAll('.nd-li')[0])
    expect(c.querySelector('.nd-eh h2').textContent).toBe('Barang 1')
    fireEvent.click(screen.getByRole('button', { name: 'Hapus barang ini' }))
    expect(c.querySelectorAll('.nd-li').length).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: /Yakin/ }))
    expect(c.querySelectorAll('.nd-li').length).toBe(1)
  })

  it('Ajukan kosong menandai kolom di panel; lengkap membuka ringkasan lalu Kirim ke atasan menyimpan', async () => {
    const c = await bukaD()
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    await waitFor(() => expect(c.querySelector('#nr-0-kode').getAttribute('aria-invalid')).toBe('true'))
    expect(screen.queryByRole('dialog')).toBeNull()
    await pilihD(buf, c)
    fireEvent.change(c.querySelector('#nr-0-qty'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    const dlg = await screen.findByRole('dialog', { name: 'Ringkasan request' })
    expect(dlg.textContent).toContain(buf.n)
    fireEvent.click(within(dlg).getByRole('button', { name: 'Kirim ke atasan' }))
    await waitFor(() => expect(c.querySelector('main.v-req')).toBeTruthy(), { timeout: 4000 })
  })
})
