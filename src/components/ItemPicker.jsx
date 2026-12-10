import { useDeferredValue, useEffect, useId, useMemo, useState } from 'react'

const MAX = 40 // jumlah hasil yang ditampilkan; master bisa ribuan item

// Pemilih barang dengan pencarian (kode atau nama). Pengganti <select> berisi ribuan opsi.
export function ItemPicker({ id, items, value, onChange, invalid, describedBy, label }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const lid = useId()
  const cur = value ? items.find(m => m.k == value) : null
  const dq = useDeferredValue(q)
  const { out, total } = useMemo(() => {
    const t = dq.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const o = []
    let n = 0
    for (const m of items) {
      const hay = (m.k + ' ' + m.n).toLowerCase()
      if (t.every(w => hay.includes(w))) { n++; if (o.length < MAX) o.push(m) }
    }
    return { out: o, total: n }
  }, [items, dq])
  useEffect(() => {
    if (open) document.getElementById(`${lid}-${hi}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [hi, open, lid])

  const close = () => { setOpen(false); setQ('') }
  const pick = m => { onChange(m.k); close() }
  const onKey = e => {
    if (e.key == 'ArrowDown') { e.preventDefault(); setOpen(true); setHi(h => Math.min(h + 1, out.length - 1)) }
    else if (e.key == 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)) }
    else if (e.key == 'Enter') { if (open && out[hi]) { e.preventDefault(); pick(out[hi]) } }
    else if (e.key == 'Escape') { if (open) { e.preventDefault(); close() } }
    else if (e.key == 'Tab') close()
  }
  const lbl = cur ? `${cur.n} (${cur.k})` : ''
  return (
    <div className="ipk">
      <input
        id={id} type="text" role="combobox" autoComplete="off" aria-label={label} aria-autocomplete="list"
        aria-expanded={open} aria-controls={`${lid}-l`} aria-activedescendant={open && out[hi] ? `${lid}-${hi}` : undefined}
        aria-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy}
        value={open ? q : lbl} placeholder={open && cur ? lbl : 'Ketik kode atau nama barang'}
        onFocus={e => { setOpen(true); setQ(''); setHi(0); e.target.select?.() }}
        onChange={e => { setQ(e.target.value); setOpen(true); setHi(0) }}
        onBlur={close} onKeyDown={onKey}
      />
      {cur && !open ? <button type="button" className="ipk-x" tabIndex={-1} aria-label="Hapus pilihan barang" onClick={() => onChange('')}>×</button> : null}
      {open ? (
        <div className="ipk-l" id={`${lid}-l`} role="listbox" aria-label="Hasil pencarian barang" onMouseDown={e => e.preventDefault()}>
          {out.length ? out.map((m, n) => (
            <div key={m.k} id={`${lid}-${n}`} role="option" aria-selected={n == hi} className={'ipk-o' + (n == hi ? ' on' : '')} onMouseEnter={() => setHi(n)} onClick={() => pick(m)}>
              <b>{m.n}</b>
              <small className="mut">{m.k}, {m.sat}{m.buf == '1' ? ', Buffer' : ''}{m.kons == '1' ? ', Konsinyasi' : ''}</small>
            </div>
          )) : <div className="ipk-e">Tidak ada barang yang cocok. Centang "Item baru" bila barangnya belum terdaftar.</div>}
          {total > out.length ? <div className="ipk-m">{total - out.length} hasil lain tidak ditampilkan. Ketik lebih spesifik.</div> : null}
        </div>
      ) : null}
    </div>
  )
}
