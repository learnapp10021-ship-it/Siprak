// Menu "Di warehouse" Admin Dept: barang yang sudah tiba per pemohon, sudah diambil, badge, dan pemberitahuan.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { produce } from 'immer'
import { AppProvider } from '../store'
import { Shell } from '../App'
import { buildSeed } from '../data/seed'
import { makeSel } from '../lib/selectors'
import { badgeCounts, incomingNotes } from '../lib/notes'
import { actions } from '../lib/actions'
import { siapDiambil, sudahDiambil } from '../views/DiGudangView'

const db = buildSeed(), sel = makeSel(db), yani = db.U.find(u => u.id == 'yani.admin')

describe('Barang di warehouse', () => {
  it('jumlahnya sama persis dengan yang dilihat Admin Warehouse di Serah terima, hanya untuk departemennya', () => {
    const g = siapDiambil(db, sel, yani.dept), its = g.flatMap(x => x.items)
    const acuan = db.I.filter(i => i.status == 'Sudah di ERO' && sel.siap(i) > 0 && sel.deptOf(i) == yani.dept)
    expect(its.map(i => i.id).sort()).toEqual(acuan.map(i => i.id).sort())
    expect(its.length).toBeGreaterThan(0)
    its.forEach(i => expect(i.siap).toBe(sel.siap(acuan.find(x => x.id == i.id))))
    expect(badgeCounts(db, sel, yani).gdg).toBe(its.length)
  })
  it('setelah diserahkan pindah ke Sudah diambil beserta nama penerimanya', () => {
    const i = siapDiambil(db, sel, yani.dept)[0].items[0]
    const next = produce(db, d => { actions.serah(makeSel(d), d, i.id, i.siap) }), s = makeSel(next)
    expect(siapDiambil(next, s, yani.dept).flatMap(x => x.items).map(x => x.id)).not.toContain(i.id)
    const r = sudahDiambil(next, s, yani.dept)[0]
    expect(r).toMatchObject({ kode: i.kode, qty: i.siap })
    expect(r.ke).toBeTruthy()
  })
  it('Admin Dept diberi tahu saat barang departemennya tiba, lengkap dengan nama pemohon', () => {
    const k = db.K.find(k => k.tahap == 'Sudah di ERO' && k.dept == yani.dept && sel.sisa(k) > 0)
    const next = produce(db, d => { actions.datang(makeSel(d), d, { id: k.id, q: sel.sisa(k), l: 0 }) })
    expect(incomingNotes(db, next, yani.id).join('\n')).toMatch(/telah tiba .*siap diambil \S+/)
  })
  describe('di layar', () => {
    beforeEach(() => { localStorage.clear(); window.scrollTo = () => {}; window.matchMedia = q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }) })
    afterEach(cleanup)
    it('dibuka dari menu, bisa dicari, dan hanya untuk mengecek (tanpa tombol WA atau aksi lain)', async () => {
      const c = render(<AppProvider><Shell /></AppProvider>).container
      const s = await waitFor(() => { const e = c.querySelector('.login select'); expect(e).toBeTruthy(); return e })
      fireEvent.change(s, { target: { value: 'yani.admin' } }); fireEvent.click(c.querySelector('.login button[type=submit]'))
      const b = await waitFor(() => { const x = [...c.querySelectorAll('nav button')].find(y => /Di warehouse/.test(y.textContent)); expect(x).toBeTruthy(); return x })
      fireEvent.click(b)
      await screen.findByRole('heading', { name: 'Di warehouse' })
      const g = siapDiambil(db, sel, yani.dept)[0]
      const li = await waitFor(() => { const e = [...c.querySelectorAll('main li')].find(x => x.textContent.includes(g.items[0].n) && x.textContent.includes(g.nama)); expect(e).toBeTruthy(); return e })
      expect(li.textContent).toMatch(/Siap diambil|Datang sebagian/)
      expect(c.querySelector('main a')).toBeNull()
      expect(c.querySelectorAll('main li button').length).toBe(0)
      fireEvent.change(screen.getByLabelText('Cari pemohon, barang, atau SRL'), { target: { value: 'tidakadabarangini' } })
      await screen.findByText('Tidak ada yang cocok.')
    })
  })
})
