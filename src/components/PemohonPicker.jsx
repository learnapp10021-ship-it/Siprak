import './pemohon.css'
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'

const MAX = 60

// Pemilih pemohon: daftar nama langsung terlihat (tanpa harus mengetik dulu), dengan kolom cari di atasnya.
// `items`: pemohon aktif. `value`: id terpilih. Yang terpilih ditandai dan tetap terlihat di daftar.
export function PemohonPicker({ id, items, value, onChange, invalid, describedBy, label = 'Pemohon' }) {
  const [q, setQ] = useState('')
  const lid = useId()
  const listRef = useRef(null)
  const dq = useDeferredValue(q)
  const { out, total } = useMemo(() => {
    const t = dq.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const o = []
    let n = 0
    for (const p of items) {
      const hay = (p.n + ' ' + p.id).toLowerCase()
      if (t.every(w => hay.includes(w))) { n++; if (o.length < MAX) o.push(p) }
    }
    return { out: o, total: n }
  }, [items, dq])
  // Yang terpilih selalu terlihat di dalam daftar: gulir daftar saja (bukan halaman) dengan halus, hanya bila di luar area lihat.
  useEffect(() => {
    const l = listRef.current
    const o = l && l.querySelector('[aria-selected="true"]')
    if (!o || typeof l.scrollTo !== 'function') return
    const top = o.offsetTop - l.offsetTop
    if (top < l.scrollTop || top + o.offsetHeight > l.scrollTop + l.clientHeight) {
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      l.scrollTo({ top: Math.max(0, top - (l.clientHeight - o.offsetHeight) / 2), behavior: reduce ? 'auto' : 'smooth' })
    }
  }, [value, out])
  const cur = value ? items.find(p => p.id == value) : null
  const onKey = (e, i) => {
    if (e.key == 'Home' || e.key == 'End') {
      e.preventDefault()
      document.getElementById(`${lid}-${e.key == 'Home' ? 0 : out.length - 1}`)?.focus()
    } else if (e.key == 'ArrowDown' || e.key == 'ArrowUp') {
      e.preventDefault()
      const next = document.getElementById(`${lid}-${i + (e.key == 'ArrowDown' ? 1 : -1)}`)
      if (next) next.focus()
      else if (i == 0 && e.key == 'ArrowUp') document.getElementById(id)?.focus()
    }
  }
  return (
    <div className={'pml' + (invalid ? ' bad' : '')}>
      <div className="pml-box">
      <input
        id={id} type="search" autoComplete="off" aria-label={`Cari ${label.toLowerCase()}`}
        aria-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy}
        value={q} placeholder="Cari nama atau ID pemohon" onChange={e => setQ(e.target.value)}
        onKeyDown={e => { if (e.key == 'Escape' && q) { e.preventDefault(); e.stopPropagation(); setQ('') } else if (e.key == 'ArrowDown') { e.preventDefault(); document.getElementById(`${lid}-0`)?.focus() } else if (e.key == 'Enter' && out.length == 1) { e.preventDefault(); onChange(out[0].id) } }}
      />
      <div className="pml-l" ref={listRef} role="listbox" aria-label="Daftar pemohon">
        {out.length ? out.map((p, n) => (
          <button
            key={p.id} id={`${lid}-${n}`} type="button" role="option" aria-selected={p.id == value}
            className={'pml-o' + (p.id == value ? ' on' : '')} onClick={() => onChange(p.id)} onKeyDown={e => onKey(e, n)}
          >
            <span className="pml-t"><b>{p.n}</b><small>{p.id}</small></span>
            <i className="pml-c" aria-hidden="true" />
          </button>
        )) : <div className="pml-e">{items.length ? 'Tidak ada pemohon yang cocok.' : 'Belum ada pemohon aktif. Minta Admin Dept menambahkan di menu Pengguna & Pemohon.'}</div>}
      </div>
      </div>
      {total > out.length ? <div className="pml-m">{total - out.length} nama lain tidak ditampilkan. Ketik untuk mencari.</div> : null}
      <div className={'pml-s' + (cur ? ' ok' : '')} role="status">{cur ? <>Dipilih: <b>{cur.n}</b> ({cur.id})</> : 'Belum dipilih'}</div>
    </div>
  )
}
