import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDialogFocus } from '../lib/useDialogFocus'
import { buildIndex, marks, search } from '../lib/itemSearch'
import './itempicker.css'

const MAX = 40 // jumlah hasil yang ditampilkan; master bisa ribuan item

const Hl = ({ text, q }) => marks(text, q).map((s, n) => (s.hit ? <mark key={n}>{s.t}</mark> : s.t))
const tags = m => `${m.sat}${m.buf == '1' ? ', Buffer' : ''}${m.kons == '1' ? ', Konsinyasi' : ''}${m.cls ? ', ' + m.cls : ''}`

// Hasil pencarian. Kolom kosong menampilkan barang yang sering diminta pengguna (suggest), atau daftar awal.
function useHasil(items, q, suggest) {
  const index = useMemo(() => buildIndex(items), [items])
  const dq = useDeferredValue(q)
  return useMemo(() => {
    if (dq.trim()) return { ...search(index, dq, MAX), mode: 'cari' }
    if (suggest && suggest.length) return { out: suggest, total: suggest.length, mode: 'sering' }
    return { out: items.slice(0, MAX), total: items.length, mode: 'awal' }
  }, [index, dq, suggest, items])
}

// HP: lembar layar penuh. Kolom cari langsung aktif, hasil mudah diketuk, tidak tertutup keyboard.
function Sheet({ items, suggest, value, onPick, onClose, label }) {
  const ref = useRef(null)
  const inp = useRef(null)
  const [q, setQ] = useState('')
  const r = useHasil(items, q, suggest)
  useDialogFocus(ref)
  useEffect(() => { inp.current?.focus() }, []) // pengguna baru mengetuk "Pilih barang": langsung siap mengetik
  useEffect(() => {
    const o = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = o }
  }, [])
  useEffect(() => {
    const h = e => { if (e.key == 'Escape') { e.stopPropagation(); onClose() } }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [onClose])

  const info = r.mode == 'cari'
    ? `${r.total} hasil${r.total > r.out.length ? ', menampilkan ' + r.out.length + '. Ketik lebih spesifik.' : ''}`
    : r.mode == 'sering' ? `Sering Anda minta. Ketik untuk mencari di ${items.length} barang.` : `Ketik article atau nama dari ${items.length} barang.`
  return createPortal(
    <div className="ipk-sheet" ref={ref} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
      <div className="ipk-sh">
        <input
          ref={inp} type="search" inputMode="search" enterKeyHint="search" autoComplete="off" autoCapitalize="none" spellCheck={false}
          aria-label="Cari barang menurut article atau nama" placeholder="Ketik article atau nama barang"
          value={q} onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key == 'Enter' && r.out[0]) { e.preventDefault(); onPick(r.out[0].k) } }}
        />
        <button type="button" className="lnk" onClick={onClose}>Batal</button>
      </div>
      <p className="ipk-meta" aria-live="polite">{info}</p>
      <ul className="ipk-sl">
        {r.out.map(m => (
          <li key={m.k}>
            <button type="button" className={'ipk-so' + (m.k == value ? ' on' : '')} aria-current={m.k == value ? 'true' : undefined} onClick={() => onPick(m.k)}>
              <b><Hl text={m.n} q={q} /></b>
              <small className="mut"><Hl text={m.k} q={q} />, {tags(m)}</small>
            </button>
          </li>
        ))}
        {!r.out.length ? <li className="ipk-e">Tidak ada barang yang cocok. Coba sebagian article atau satu kata nama saja. Centang "Item baru" bila barangnya belum terdaftar.</li> : null}
      </ul>
      {value ? <div className="ipk-sf"><button type="button" className="btn alt" onClick={() => onPick('')}>Hapus pilihan barang</button></div> : null}
    </div>,
    document.body
  )
}

// Pemilih barang dengan pencarian article atau nama. Pengganti <select> berisi ribuan opsi.
// sheet=true (HP): kolom berupa tombol yang membuka lembar layar penuh. Selain itu: dropdown di bawah kolom (desktop).
export function ItemPicker({ id, items, value, onChange, invalid, describedBy, label, suggest, sheet }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const lid = useId()
  const cur = value ? items.find(m => m.k == value) : null
  const r = useHasil(items, q, suggest)
  const { out, total } = r
  useEffect(() => {
    if (open && !sheet) document.getElementById(`${lid}-${hi}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [hi, open, lid, sheet])
  const closeSheet = useCallback(() => setOpen(false), [])

  const lbl = cur ? `${cur.n} (${cur.k})` : ''
  if (sheet) {
    return (
      <>
        <button
          type="button" id={id} className="ipk-btn" aria-haspopup="dialog" aria-label={`${label}: ${cur ? lbl : 'belum dipilih'}`}
          aria-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy} onClick={() => setOpen(true)}
        >
          {cur ? <span className="ipk-v"><b>{cur.n}</b><small className="mut">{cur.k}, {cur.sat}</small></span> : <span className="ipk-ph">Pilih barang</span>}
          <span aria-hidden="true" className="ipk-chev">⌄</span>
        </button>
        {open ? <Sheet items={items} suggest={suggest} value={value} label={label} onClose={closeSheet} onPick={k => { onChange(k); setOpen(false) }} /> : null}
      </>
    )
  }

  const close = () => { setOpen(false); setQ('') }
  const pick = m => { onChange(m.k); close() }
  const onKey = e => {
    if (e.key == 'ArrowDown') { e.preventDefault(); setOpen(true); setHi(h => Math.min(h + 1, out.length - 1)) }
    else if (e.key == 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)) }
    else if (e.key == 'Enter') { if (open && out[hi]) { e.preventDefault(); pick(out[hi]) } }
    else if (e.key == 'Escape') { if (open) { e.preventDefault(); close() } }
    else if (e.key == 'Tab') close()
  }
  return (
    <div className="ipk">
      <input
        id={id} type="text" role="combobox" autoComplete="off" aria-label={label} aria-autocomplete="list"
        aria-expanded={open} aria-controls={`${lid}-l`} aria-activedescendant={open && out[hi] ? `${lid}-${hi}` : undefined}
        aria-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy}
        value={open ? q : lbl} placeholder={open && cur ? lbl : 'Ketik article atau nama barang'}
        onFocus={e => { setOpen(true); setQ(''); setHi(0); e.target.select?.() }}
        onChange={e => { setQ(e.target.value); setOpen(true); setHi(0) }}
        onBlur={close} onKeyDown={onKey}
      />
      {cur && !open ? <button type="button" className="ipk-x" tabIndex={-1} aria-label="Hapus pilihan barang" onClick={() => onChange('')}>×</button> : null}
      {open ? (
        <div className="ipk-l" id={`${lid}-l`} role="listbox" aria-label="Hasil pencarian barang" onMouseDown={e => e.preventDefault()}>
          {r.mode == 'sering' ? <div className="ipk-g" role="presentation">Sering Anda minta</div> : null}
          {out.length ? out.map((m, n) => (
            <div key={m.k} id={`${lid}-${n}`} role="option" aria-selected={n == hi} className={'ipk-o' + (n == hi ? ' on' : '')} onMouseEnter={() => setHi(n)} onClick={() => pick(m)}>
              <b><Hl text={m.n} q={q} /></b>
              <small className="mut"><Hl text={m.k} q={q} />, {tags(m)}</small>
            </div>
          )) : <div className="ipk-e">Tidak ada barang yang cocok. Coba sebagian article atau satu kata nama saja. Centang "Item baru" bila barangnya belum terdaftar.</div>}
          {total > out.length && r.mode == 'cari' ? <div className="ipk-m">{total - out.length} hasil lain tidak ditampilkan. Ketik lebih spesifik.</div> : null}
        </div>
      ) : null}
    </div>
  )
}
