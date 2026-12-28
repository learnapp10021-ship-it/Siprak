import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { TABS, useApp } from '../store'
import { Dialog } from './Dialog'
import { Pill } from './ui'
import { indexFor, searchItems } from '../lib/itemSearch'
import { gabungStok, isBaru } from '../lib/utils'
import { adaStok, stokTeks } from './StokInfo'

// Request yang boleh ditemukan mengikuti yang memang terlihat di menu tiap peran
const terlihat = (me, sel) => r => {
  if (me.role == 'User') return r.by == me.id
  if (r.st == 'Draft') return false
  if (me.role == 'Atasan') return sel.user(r.by)?.boss == me.id
  if (me.role == 'Admin Dept') return sel.user(r.by)?.dept == me.dept
  return true
}

// Pencarian satu pintu (Ctrl+K atau tombol di bilah atas): menu, barang yang direquest (nomor request, SRL, pemohon), dan katalog.
export function CariGlobal() {
  const { db, sel, me, setUi } = useApp()
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const listRef = useRef(null)
  const kata = useDeferredValue(q).trim().toLowerCase()
  const M = useMemo(() => gabungStok(db.M, db.ST), [db.M, db.ST])
  const req = useMemo(() => {
    const ok = terlihat(me, sel)
    const R = new Map(db.R.filter(ok).map(r => [r.id, r]))
    return db.I.filter(i => R.has(i.req)).map(i => {
      const r = R.get(i.req), m = sel.mi(i.kode), srl = sel.KN(i.kon)?.srl || '', p = sel.pemohonName(r)
      return { i, r, m, srl, p, hay: [r.id, i.kode, m?.n, srl, p].join(' ').toLowerCase() }
    }).sort((a, b) => (b.r.tgl < a.r.tgl ? -1 : 1))
  }, [db.R, db.I, sel, me])

  const hasil = useMemo(() => {
    const w = kata.split(/\s+/).filter(Boolean)
    const cocok = s => w.every(x => s.includes(x))
    const out = TABS[me.role].filter(t => !w.length || cocok(t[1].toLowerCase())).map(t => ({ g: 'Menu', k: 'm' + t[0], n: t[1], go: { tab: t[0] } }))
    if (!w.length) return out
    req.filter(x => cocok(x.hay)).slice(0, 8).forEach(x => {
      const [, tone, lbl] = sel.st(x.i)
      out.push({ g: 'Barang yang direquest', k: x.i.id, n: x.m?.n || x.i.kode, s: [x.r.id, x.srl, x.p, x.i.qty + ' ' + (x.m?.sat || '')].filter(Boolean).join(' · '), tone, lbl, go: { di: x.i.id } })
    })
    searchItems(indexFor(M), kata, { limit: 6, filter: m => !isBaru(m.k) }).out
      .forEach(m => out.push({ g: 'Katalog', k: 'k' + m.k, n: m.n, s: m.k + ' · ' + (adaStok(m) ? stokTeks(m) : 'stok belum diisi'), go: { tab: 'stk', kq: m.k } }))
    return out
  }, [kata, req, M, me.role, sel])

  const tutup = () => setUi({ cari: false })
  const buka = x => { if (!x) return; setUi({ cari: false, menu: false }); setUi(x.go) }
  useEffect(() => { listRef.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' }) }, [hi])
  const onKey = e => {
    if (e.key == 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(h + 1, hasil.length - 1)) }
    else if (e.key == 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)) }
    else if (e.key == 'Enter') { e.preventDefault(); buka(hasil[hi]) }
  }
  return (
    <>
      <div className="scrim" onClick={tutup} />
      <Dialog label="Pencarian" className="sheet cari">
        <div className="cari-in">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input autoFocus type="text" value={q} role="combobox" aria-expanded="true" aria-controls="cari-l" aria-activedescendant={hasil[hi] ? 'cari-' + hi : undefined}
            onChange={e => { setQ(e.target.value); setHi(0) }} onKeyDown={onKey} placeholder="Cari barang, nomor request, SRL, atau nama" aria-label="Cari di seluruh aplikasi" autoComplete="off" />
          <button type="button" className="eb sm" onClick={tutup}>Tutup</button>
        </div>
        <div className="cari-l" id="cari-l" role="listbox" aria-label="Hasil pencarian" ref={listRef}>
          {hasil.map((x, n) => [
            !n || hasil[n - 1].g != x.g ? <div className="cari-g" key={'g' + x.g} role="presentation">{x.g}</div> : null,
            <div key={x.k} id={'cari-' + n} role="option" aria-selected={n == hi} className="cari-o" onMouseMove={() => n != hi && setHi(n)} onClick={() => buka(x)}>
              <span><b>{x.n}</b>{x.s ? <small>{x.s}</small> : null}</span>
              {x.lbl ? <Pill t={x.tone}>{x.lbl}</Pill> : null}
            </div>,
          ])}
          {!hasil.length ? <p className="cari-0">Tidak ada yang cocok dengan "{q}". Coba kata yang lebih pendek.</p> : null}
        </div>
      </Dialog>
    </>
  )
}
