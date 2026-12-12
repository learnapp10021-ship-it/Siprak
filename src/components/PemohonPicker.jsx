import { useDeferredValue, useEffect, useId, useMemo, useState } from 'react'

const MAX = 40

// Pemilih pemohon dengan pencarian (nama atau ID). Memakai gaya yang sama dengan ItemPicker.
// `items`: pemohon aktif. `value`: id terpilih. `cur`: pemohon terpilih (boleh nonaktif) supaya namanya tetap tampil.
export function PemohonPicker({ id, items, value, cur: curProp, onChange, invalid, describedBy, label = 'Pemohon' }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const lid = useId()
  const cur = value ? (items.find(p => p.id == value) || curProp || null) : null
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
  useEffect(() => {
    if (open) document.getElementById(`${lid}-${hi}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [hi, open, lid])

  const close = () => { setOpen(false); setQ('') }
  const pick = p => { onChange(p.id); close() }
  const onKey = e => {
    if (e.key == 'ArrowDown') { e.preventDefault(); setOpen(true); setHi(h => Math.min(h + 1, out.length - 1)) }
    else if (e.key == 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)) }
    else if (e.key == 'Enter') { if (open && out[hi]) { e.preventDefault(); pick(out[hi]) } }
    else if (e.key == 'Escape') { if (open) { e.preventDefault(); close() } }
    else if (e.key == 'Tab') close()
  }
  const lbl = cur ? `${cur.n} (${cur.id})` : ''
  return (
    <div className="ipk">
      <input
        id={id} type="text" role="combobox" autoComplete="off" aria-label={label} aria-autocomplete="list"
        aria-expanded={open} aria-controls={`${lid}-l`} aria-activedescendant={open && out[hi] ? `${lid}-${hi}` : undefined}
        aria-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy}
        value={open ? q : lbl} placeholder={open && cur ? lbl : 'Ketik nama atau ID pemohon'}
        onFocus={e => { setOpen(true); setQ(''); setHi(0); e.target.select?.() }}
        onChange={e => { setQ(e.target.value); setOpen(true); setHi(0) }}
        onBlur={close} onKeyDown={onKey}
      />
      {cur && !open ? <button type="button" className="ipk-x" tabIndex={-1} aria-label="Hapus pilihan pemohon" onClick={() => onChange('')}>×</button> : null}
      {open ? (
        <div className="ipk-l" id={`${lid}-l`} role="listbox" aria-label="Hasil pencarian pemohon" onMouseDown={e => e.preventDefault()}>
          {out.length ? out.map((p, n) => (
            <div key={p.id} id={`${lid}-${n}`} role="option" aria-selected={n == hi} className={'ipk-o' + (n == hi ? ' on' : '')} onMouseEnter={() => setHi(n)} onClick={() => pick(p)}>
              <b>{p.n}</b>
              <small className="mut">{p.id}</small>
            </div>
          )) : <div className="ipk-e">{items.length ? 'Tidak ada pemohon yang cocok.' : 'Belum ada pemohon aktif. Minta Admin Dept menambahkan di menu Pemohon.'}</div>}
          {total > out.length ? <div className="ipk-m">{total - out.length} hasil lain tidak ditampilkan. Ketik lebih spesifik.</div> : null}
        </div>
      ) : null}
    </div>
  )
}
