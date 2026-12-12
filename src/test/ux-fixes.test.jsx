// QA UI/UX: galat form di kolomnya, nama progressbar, baris cetak periode, dan pagar kontras CSS.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import fs from 'node:fs'
import path from 'node:path'
import { buildSeed } from '../data/seed'
import { makeSel } from '../lib/selectors'
import { lineErrors } from '../lib/actions'
import { SrlHead } from '../components/ui'

let AppProvider, Shell
beforeAll(async () => {
  vi.stubEnv('VITE_API_URL', '')
  vi.resetModules()
  ;({ AppProvider } = await import('../store'))
  ;({ Shell } = await import('../App'))
  await (await import('../views/registry')).preloadAll() // layar dimuat malas di aplikasi; di tes dimuat dulu agar dirender sinkron
})
const media = q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
beforeEach(() => {
  window.matchMedia = media
  window.scrollTo = () => {}
  cleanup()
  localStorage.clear()
})

const seed = buildSeed()
const userOf = role => seed.U.find(u => u.role === role && !u.off)
const openApp = async id => {
  localStorage.setItem('siprak.me', id)
  const r = render(<AppProvider><Shell /></AppProvider>)
  await waitFor(() => expect(r.container.querySelector('nav button')).toBeTruthy())
  return r
}

describe('lineErrors: aturan baris per kolom (sumber tunggal dengan server)', () => {
  const sel = makeSel(seed)
  const nonBuffer = seed.M.find(m => m.buf == '0')
  const buffer = seed.M.find(m => m.buf == '1')

  it('baris kosong: hanya kolom barang yang ditandai', () => {
    expect(Object.keys(lineErrors(sel, { kode: '', qty: '', datang: '', pakai: '' }))).toEqual(['kode'])
  })
  it('jumlah nol/negatif/bukan angka ditandai', () => {
    for (const q of ['', '0', '-1', 'abc']) {
      expect(lineErrors(sel, { kode: buffer.k, qty: q, datang: '2099-01-01', pakai: '' }).qty, `qty=${q}`).toBeTruthy()
    }
  })
  it('tanggal datang kosong atau terlalu cepat ditandai', () => {
    expect(lineErrors(sel, { kode: buffer.k, qty: '1', datang: '', pakai: '' }).datang).toBeTruthy()
    expect(lineErrors(sel, { kode: buffer.k, qty: '1', datang: '2000-01-01', pakai: '' }).datang).toBeTruthy()
  })
  it('tanggal pakai wajib untuk non buffer, dan tidak boleh sebelum tanggal datang', () => {
    expect(lineErrors(sel, { kode: nonBuffer.k, qty: '1', datang: '2099-01-02', pakai: '' }).pakai).toMatch(/wajib/)
    expect(lineErrors(sel, { kode: nonBuffer.k, qty: '1', datang: '2099-01-02', pakai: '2099-01-01' }).pakai).toMatch(/sebelum/)
  })
  it('baris valid tidak punya galat', () => {
    expect(lineErrors(sel, { kode: buffer.k, qty: '2', datang: '2099-01-02', pakai: '' })).toEqual({})
  })
})

describe('Buat request (HP): galat tampil di kolomnya', () => {
  const bukaForm = async () => {
    const r = await openApp(userOf('User').id)
    fireEvent.click([...r.container.querySelectorAll('nav button')].find(b => /Buat request/.test(b.textContent)))
    await waitFor(() => expect(r.container.querySelector('.nm')).toBeTruthy())
    return r
  }
  const tambahSatu = async (nama = seed.M.find(m => m.buf == '1').n) => {
    fireEvent.click(screen.getByRole('button', { name: 'Cari barang' }))
    const dlg = await screen.findByRole('dialog', { name: 'Tambah barang' })
    fireEvent.change(within(dlg).getByRole('searchbox', { name: 'Cari barang' }), { target: { value: nama } })
    await waitFor(() => expect(dlg.querySelector('.pk-l .pk-r')).toBeTruthy())
    fireEvent.click(dlg.querySelector('.pk-l .pk-r'))
    fireEvent.click(within(dlg).getByRole('button', { name: /^Tambahkan 1 barang/ }))
    await waitFor(() => expect(document.querySelector('.nm-c')).toBeTruthy())
  }

  it('memilih beberapa barang membuka form popup satu per satu, dengan jumlah di dalamnya', async () => {
    await bukaForm()
    fireEvent.click(screen.getByRole('button', { name: 'Cari barang' }))
    const dlg = await screen.findByRole('dialog', { name: 'Tambah barang' })
    await waitFor(() => expect(dlg.querySelectorAll('.pk-l .pk-r').length).toBeGreaterThan(1))
    const rows = dlg.querySelectorAll('.pk-l .pk-r')
    fireEvent.click(rows[0]); fireEvent.click(rows[1])
    fireEvent.click(within(dlg).getByRole('button', { name: /^Tambahkan 2 barang/ }))
    const pop = await screen.findByRole('dialog', { name: 'Detail barang' })
    fireEvent.change(within(pop).getByLabelText('Jumlah diminta'), { target: { value: '4' } })
    fireEvent.click(within(pop).getByRole('button', { name: 'Simpan, lanjut (1 lagi)' }))
    await waitFor(() => expect(document.querySelector('#nr-1-dqty')).toBeTruthy()) // popup barang kedua
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Detail barang' })).getByRole('button', { name: 'Selesai' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Detail barang' })).toBeNull())
    expect(document.querySelector('#nr-0-qty').value).toBe('4')
  })

  it('sebelum ada barang tidak ada tombol Simpan/Ajukan yang bisa ditekan; hanya ajakan mencari barang', async () => {
    await bukaForm()
    expect(screen.queryByRole('button', { name: 'Ajukan ke atasan' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Simpan draft' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Cari barang' })).toBeTruthy()
  })

  it('kolom jumlah di popup langsung terfokus; kartu yang belum lengkap punya tombol "Lengkapi" menuju popup', async () => {
    await bukaForm()
    await tambahSatu()
    const qty = document.querySelector('#nr-0-dqty')
    await waitFor(() => expect(document.activeElement).toBe(qty))
    fireEvent.click(screen.getByRole('button', { name: 'Selesai' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Detail barang' })).toBeNull())
    fireEvent.click(document.querySelector('.nm-todo'))
    expect(await screen.findByRole('dialog', { name: 'Detail barang' })).toBeTruthy()
  })

  it('galat jumlah muncul di kolom jumlah setelah barang dipilih, fokus pindah ke sana, dan hilang saat diperbaiki', async () => {
    const { container } = await bukaForm()
    await tambahSatu()
    const qty = container.querySelector('#nr-0-qty')
    expect(qty.getAttribute('aria-invalid')).toBeNull() // belum mencoba: tidak menandai
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    await waitFor(() => expect(qty.getAttribute('aria-invalid')).toBe('true'))
    expect(document.activeElement).toBe(qty)
    fireEvent.change(qty, { target: { value: '3' } })
    await waitFor(() => expect(qty.getAttribute('aria-invalid')).toBeNull())
  })

  it('pesan galat ditautkan lewat aria-describedby dan tidak ikut menjadi nama kolom', async () => {
    const { container } = await bukaForm()
    await tambahSatu()
    const qty = container.querySelector('#nr-0-qty')
    const nama = qty.getAttribute('aria-label')
    fireEvent.click(screen.getByRole('button', { name: 'Ajukan ke atasan' }))
    await waitFor(() => expect(qty.getAttribute('aria-invalid')).toBe('true'))
    const desc = document.getElementById(qty.getAttribute('aria-describedby'))
    expect(desc.textContent).toMatch(/Jumlah/i)
    expect(qty.getAttribute('aria-label')).toBe(nama)
    expect(nama).not.toContain(desc.textContent)
  })
})

describe('aksesibilitas dan cetak', () => {
  it('progressbar kepala SRL punya nama', () => {
    const { container } = render(<SrlHead no="SRL-2611-001" s={null} pct={40} />)
    expect(container.querySelector('[role="progressbar"]').getAttribute('aria-label')).toBe('Progres SRL-2611-001')
  })

  it('baris tabel dashboard yang bisa diketuk bernama dari isinya (memuat teks yang terlihat)', async () => {
    const { container } = await openApp(userOf('Spv Warehouse').id)
    const rows = [...container.querySelectorAll('tr[role="button"]')]
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) {
      expect(r.hasAttribute('aria-label'), 'aria-label menimpa teks yang terlihat').toBe(false)
      expect(r.textContent.trim()).not.toBe('')
    }
  })

  it('tabel yang bisa digulir dapat difokus keyboard dan diberi nama', async () => {
    const { container } = await openApp(userOf('Spv Warehouse').id)
    const tws = [...container.querySelectorAll('.tw')]
    expect(tws.length).toBeGreaterThan(0)
    for (const t of tws) {
      expect(t.getAttribute('tabindex')).toBe('0')
      expect(t.getAttribute('aria-label')).toBeTruthy()
    }
  })

  it('dashboard punya baris khusus cetak berisi periode dan tanggal cetak', async () => {
    const { container } = await openApp(userOf('Spv Warehouse').id)
    const p = container.querySelector('.print-only')
    expect(p).toBeTruthy()
    expect(p.textContent).toMatch(/Periode: .+ sampai .+/)
    expect(p.textContent).toMatch(/Dicetak/)
  })
})

describe('pagar CSS: kontras dan teks kecil', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8')
  const rule = sel => {
    // cari aturan yang diawali selektor itu di awal baris (bukan ".qrow .btn{" dan sejenisnya)
    const i = css.search(new RegExp('(^|\\n)' + sel.replace(/\./g, '\\.') + '\\{'))
    expect(i, `aturan ${sel} harus ada`).toBeGreaterThanOrEqual(0)
    return css.slice(i, css.indexOf('}', i))
  }
  it('teks tombol terisi tidak memakai --onb (gelap di mode gelap)', () => {
    expect(rule('.btn')).toMatch(/color:#fff/)
  })
  it('lencana dan tombol konfirmasi memakai --onb di atas --bad (terang: putih, gelap: gelap)', () => {
    expect(rule('.bdg')).toMatch(/color:var\(--onb\)/)
    expect(rule('.btn.bad.cfm')).toMatch(/color:var\(--onb\)/)
  })
  it('latar .t-* tidak bocor ke cincin progres dan label tahap', () => {
    expect(css).toMatch(/\.rg\[class\*="t-"\],\.itm-steps li\[class\*="t-"\]\{background:none\}/)
  })
  it('kotak centang tabel Pool tidak mewarisi min-height/tepi/bayangan input global', () => {
    const m = css.match(/\.egrid input\[type=checkbox\]\{[^}]*\}/)
    expect(m, 'aturan .egrid input[type=checkbox] harus ada').toBeTruthy()
    expect(m[0]).toMatch(/min-height:0/)
    expect(m[0]).toMatch(/box-shadow:none/)
    expect(m[0]).toMatch(/border:0/)
  })
  it('tidak ada font-size di bawah 12px', () => {
    const kecil = [...css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].filter(m => +m[1] < 12).map(m => m[0])
    expect(kecil).toEqual([])
  })
})
