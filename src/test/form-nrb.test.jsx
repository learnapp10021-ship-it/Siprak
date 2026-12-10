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

describe('Form Buat request: cari barang', () => {
  it('awalnya satu kartu terbuka berisi tombol cari barang (bukan dropdown), jumlah, tanggal, dan detail tambahan tertutup', async () => {
    const { container } = await open()
    expect(container.querySelector('select')).toBeNull()
    expect(container.querySelectorAll('.nf-open').length).toBe(1)
    expect(container.querySelector('#nr-0-kode').textContent).toMatch(/Cari barang/)
    expect(container.querySelector('#nr-0-qty')).toBeTruthy()
    expect(container.querySelector('.nf-mb').hidden).toBe(true)
    expect(screen.getByRole('button', { name: 'Simpan draft' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ajukan ke atasan' })).toBeTruthy()
  })

  it('mengetik kode lalu mengetuk hasil memilih barang, mengisi tanggal paling cepat, dan memindahkan fokus ke jumlah', async () => {
    const { container } = await open()
    await cariPilih(buf, container)
    expect(container.querySelector('#nr-0-kode').textContent).toContain(buf.n)
    expect(container.querySelector('#nr-0-datang').value).toBe(addDays(TODAY, +buf.lead))
    await waitFor(() => expect(document.activeElement).toBe(container.querySelector('#nr-0-qty')))
  })

  it('pencarian multi-kata dan hasil kosong menawarkan item baru', async () => {
    const { container } = await open()
    fireEvent.click(container.querySelector('#nr-0-kode'))
    const box = await screen.findByRole('searchbox', { name: 'Cari barang' })
    fireEvent.change(box, { target: { value: 'zzzz-tidak-ada' } })
    await waitFor(() => expect(screen.getByText(/Tidak ada barang yang cocok/)).toBeTruthy())
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Input sebagai item baru/ }))
    await waitFor(() => expect(container.querySelector('#nr-0-nama')).toBeTruthy())
    expect(container.querySelector('#nr-0-um')).toBeTruthy()
    expect(container.querySelector('#nr-0-kode')).toBeNull()
  })
})

describe('Form Buat request: jumlah dan tanggal cepat', () => {
  it('tombol + dan - mengubah jumlah; kurang dari 1 mengosongkan', async () => {
    const { container } = await open()
    const qty = container.querySelector('#nr-0-qty')
    fireEvent.click(screen.getByRole('button', { name: 'Tambah jumlah' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tambah jumlah' }))
    expect(qty.value).toBe('2')
    fireEvent.click(screen.getByRole('button', { name: 'Kurangi jumlah' }))
    expect(qty.value).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: 'Kurangi jumlah' }))
    expect(qty.value).toBe('')
    expect(screen.getByRole('button', { name: 'Kurangi jumlah' }).disabled).toBe(true)
  })

  it('pilihan cepat tanggal butuh mengisi tanggal; paling cepat mengikuti lead time barang', async () => {
    const { container } = await open()
    await cariPilih(buf, container)
    const chips = within(container.querySelector('[aria-label="Pilihan cepat tanggal butuh"]')).getAllByRole('button')
    expect(chips[0].textContent).toMatch(/Paling cepat/)
    const lain = chips[chips.length - 1]
    fireEvent.click(lain)
    expect(lain.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('#nr-0-datang').value).not.toBe('')
    expect(container.querySelector('#nr-0-datang').min).toBe(addDays(TODAY, +buf.lead))
  })

  it('barang non buffer menampilkan tanggal pakai wajib di depan, dengan tombol samakan', async () => {
    const { container } = await open()
    await cariPilih(nonBuf, container)
    expect(container.querySelector('.nf-req').textContent).toMatch(/wajib/)
    fireEvent.click(screen.getByRole('button', { name: 'Samakan dengan tanggal butuh' }))
    expect(container.querySelector('#nr-0-pakai').value).toBe(container.querySelector('#nr-0-datang').value)
  })
})

describe('Form Buat request: detail tambahan, banyak barang, ringkasan', () => {
  it('detail tambahan terbuka saat diketuk dan merangkum isiannya', async () => {
    const { container } = await open()
    const tombol = screen.getByRole('button', { name: /Detail tambahan/ })
    expect(tombol.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(tombol)
    expect(tombol.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(within(container.querySelector('[aria-label="Prioritas"]')).getByRole('button', { name: 'Urgent' }))
    fireEvent.change(container.querySelector('#nr-0-mesin'), { target: { value: 'PM 1000' } })
    expect(tombol.textContent).toMatch(/Urgent · PM 1000/)
  })

  it('Tambah barang membuka pencarian untuk barang baru dan meringkas barang sebelumnya; hapus butuh dua ketukan', async () => {
    const { container } = await open()
    fireEvent.click(screen.getByRole('button', { name: 'Tambah barang' }))
    await screen.findByRole('searchbox', { name: 'Cari barang' })
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(container.querySelectorAll('.nf-it').length).toBe(2)
    expect(container.querySelectorAll('.nf-mini').length).toBe(1)
    expect(container.querySelectorAll('.nf-open').length).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: 'Hapus barang ini' }))
    expect(container.querySelectorAll('.nf-it').length).toBe(2) // menunggu konfirmasi
    fireEvent.click(screen.getByRole('button', { name: /Yakin/ }))
    expect(container.querySelectorAll('.nf-it').length).toBe(1)
  })

  it('Ajukan dengan isian kosong menandai kolom dan tidak membuka ringkasan', async () => {
    const { container } = await open()
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    await waitFor(() => expect(container.querySelector('#nr-0-kode').getAttribute('aria-invalid')).toBe('true'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Ajukan dengan isian lengkap menampilkan ringkasan barang dulu; Kirim ke atasan menyimpan dan pindah ke Request saya', async () => {
    const { container } = await open()
    await cariPilih(buf, container)
    fireEvent.change(container.querySelector('#nr-0-qty'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    const dlg = await screen.findByRole('dialog', { name: 'Ringkasan request' })
    expect(dlg.textContent).toContain(buf.n)
    expect(dlg.textContent).toMatch(new RegExp('3 ' + buf.sat))
    expect(dlg.textContent).toMatch(/1 barang/)
    fireEvent.click(within(dlg).getByRole('button', { name: 'Kirim ke atasan' }))
    await waitFor(() => expect(container.querySelector('main.v-req')).toBeTruthy(), { timeout: 4000 })
  })

  it('Kembali dari ringkasan menutup dialog tanpa menyimpan; Ubah membuka barangnya', async () => {
    const { container } = await open()
    await cariPilih(buf, container)
    fireEvent.change(container.querySelector('#nr-0-qty'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    const dlg = await screen.findByRole('dialog', { name: 'Ringkasan request' })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Ubah' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(container.querySelector('main.v-new')).toBeTruthy()
    expect(container.querySelector('.nf-open')).toBeTruthy()
  })

  it('Simpan draft menyimpan tanpa ringkasan', async () => {
    const { container } = await open()
    await cariPilih(buf, container)
    fireEvent.change(container.querySelector('#nr-0-qty'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan draft' }))
    await waitFor(() => expect(container.querySelector('main.v-req')).toBeTruthy(), { timeout: 4000 })
  })
})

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
