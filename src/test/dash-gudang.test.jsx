// Dashboard Warehouse: filter Urgent / Import pada daftar "Sudah sampai, belum diambil" + lencana di baris barang.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { preloadAll } from '../views/registry'

beforeAll(() => preloadAll())
let AppProvider, Shell, dipakai
beforeAll(async () => {
  vi.stubEnv('VITE_API_URL', '')
  vi.resetModules()
  // seed bawaan tidak punya barang Urgent/Import: tandai beberapa baris item request agar filternya bisa diuji
  vi.doMock('../data/seed', async orig => {
    const m = await orig()
    return {
      ...m,
      buildSeed: (...a) => {
        const s = m.buildSeed(...a)
        dipakai = { urgent: 0, imp: 0 }
        s.I.slice(0, 40).forEach((x, i) => {
          if (i % 7 == 0) { x.urgent = 'Urgent'; dipakai.urgent++ }
          if (i % 5 == 0) { x.tipe = 'Import'; dipakai.imp++ }
        })
        return s
      },
    }
  })
  ;({ AppProvider } = await import('../store'))
  ;({ Shell } = await import('../App'))
})
const media = q => ({ matches: /min-width:\s*1024px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
const buka = async () => {
  window.scrollTo = () => {}
  window.matchMedia = media
  cleanup(); localStorage.clear()
  localStorage.setItem('siprak.me', 'agus.spv')
  const r = render(<AppProvider><Shell /></AppProvider>)
  await waitFor(() => expect(r.container.querySelector('nav button')).toBeTruthy())
  fireEvent.click([...r.container.querySelectorAll('nav button')].find(b => b.textContent.includes('Dashboard')))
  const sel = await waitFor(() => { const e = [...r.container.querySelectorAll('select')].find(x => [...x.options].some(o => o.value == 'urgent')); expect(e).toBeTruthy(); return e })
  return { ...r, sel }
}
// tabel pertama = daftar barang "Sudah sampai, belum diambil" (tabel pemohon dan SRL memakai kelas yang sama)
const baris = c => [...(c.querySelector('.tbl.cards')?.querySelectorAll('tbody tr') || [])].filter(tr => tr.querySelector('td.ttl.h'))

describe('Dashboard Warehouse: Urgent dan Import', () => {
  it('filter "Tampilkan" punya pilihan Urgent dan Import dengan jumlahnya', async () => {
    const { sel } = await buka()
    const o = [...sel.options].map(x => x.value)
    expect(o).toContain('urgent'); expect(o).toContain('import')
    expect(sel.querySelector('option[value=urgent]').textContent).toMatch(/^Urgent \(\d+\)$/)
    expect(sel.querySelector('option[value=import]').textContent).toMatch(/^Import \(\d+\)$/)
  })

  it('memilih Urgent hanya menyisakan barang Urgent, dan barisnya diberi lencana', async () => {
    const { container, sel } = await buka()
    const semua = baris(container).length
    const n = +sel.querySelector('option[value=urgent]').textContent.match(/\((\d+)\)/)[1]
    expect(n).toBeGreaterThan(0)
    fireEvent.change(sel, { target: { value: 'urgent' } })
    await waitFor(() => expect(baris(container).length).toBe(n))
    expect(n).toBeLessThan(semua)
    expect(baris(container).every(tr => tr.querySelector('td.ttl.h .t-bad')?.textContent == 'Urgent')).toBe(true)
  })

  it('memilih Import hanya menyisakan barang Import', async () => {
    const { container, sel } = await buka()
    const n = +sel.querySelector('option[value=import]').textContent.match(/\((\d+)\)/)[1]
    expect(n).toBeGreaterThan(0)
    fireEvent.change(sel, { target: { value: 'import' } })
    await waitFor(() => expect(baris(container).length).toBe(n))
    expect(baris(container).every(tr => /Import/.test(tr.querySelector('td.ttl.h').textContent))).toBe(true)
  })

  it('periode tanpa aktivitas: grafik harian diganti satu baris keterangan; periode berisi tetap menampilkan grafik', async () => {
    const { container } = await buka()
    const per = [...container.querySelectorAll('select')].find(x => [...x.options].some(o => o.value == 'w0'))
    fireEvent.change(per, { target: { value: 'w0' } })
    await waitFor(() => expect(container.querySelector('.trend')).toBeTruthy())
    const t = container.querySelector('.trend')
    if (t.classList.contains('trend-kosong')) {
      expect(t.querySelector('svg')).toBeNull()
      expect(t.textContent).toMatch(/Belum ada barang tiba atau diserahkan/)
      fireEvent.change(per, { target: { value: 'all' } })
      await waitFor(() => expect(container.querySelector('.trend svg')).toBeTruthy())
      expect(container.querySelector('.trend').classList.contains('trend-kosong')).toBe(false)
    } else expect(t.querySelector('svg')).toBeTruthy()
  })

  it('kartu ringkas memakai istilah Pemohon, bukan PIC/peminta', async () => {
    const { container } = await buka()
    const teks = container.textContent
    expect(teks).toContain('Pemohon belum mengambil')
    expect(teks).not.toMatch(/PIC belum mengambil|orang peminta/)
  })
})
