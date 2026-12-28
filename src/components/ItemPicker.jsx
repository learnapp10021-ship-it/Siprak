import { useDeferredValue, useEffect, useId, useMemo, useState } from 'react'
import { indexFor, searchItems, segments } from '../lib/itemSearch'
import { adaStok, stokTeks } from './StokInfo'

const MAX = 40 // jumlah hasil yang ditampilkan; master bisa ribuan item
const Hl = ({ text, q }) => segments(text, q).map((s, i) => (s.hit ? <mark key={i}>{s.t}</mark> : s.t))

// Pemilih barang dengan pencarian (kode atau nama). Pengganti <select> berisi ribuan opsi.
// sering = kode yang paling sering dipesan pengguna (tampil di atas saat kotak masih kosong); onPicked dipanggil setelah barang dipilih.
export function ItemPicker({ id, items, value, onChange, invalid, describedBy, label, sering = [], onPicked, onBaru }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const lid = useId()
  const cur = value ? items.find(m => m.k == value) : null
  const dq = useDeferredValue(q)
  const index = useMemo(() => indexFor(items), [items])
  const boost = useMemo(() => new Map(sering.map((k, i) => [k, (5 * (sering.length - i)) / sering.length])), [sering])
  const kosong = !dq.trim()
  const { out, total } = useMemo(
    () => searchItems(index, dq, { limit: MAX, boost, filter: kosong && boost.size ? m => boost.has(m.k) : undefined }),
    [index, dq, boost, kosong]
  )
  useEffect(() => {
    if (open) document.getElementById(`${lid}-${hi}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [hi, open, lid])

  const close = () => { setOpen(false); setQ('') }
  const pick = m => { onChange(m.k); close(); onPicked?.(m) }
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
        onFocus={e => {
          setOpen(true); setQ(''); setHi(0); e.target.select?.()
          // HP: naikkan kolom ke atas layar supaya hasil pencarian tidak tertutup keyboard
          const el = e.target
          if (window.matchMedia?.('(pointer: coarse)').matches) setTimeout(() => el.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 250)
        }}
        onChange={e => { setQ(e.target.value); setOpen(true); setHi(0) }}
        onBlur={close} onKeyDown={onKey}
      />
      {cur && !open ? <button type="button" className="ipk-x" tabIndex={-1} aria-label="Hapus pilihan barang" onClick={() => onChange('')}>×</button> : null}
      {open ? (
        <div className="ipk-l" id={`${lid}-l`} role="listbox" aria-label="Hasil pencarian barang" onMouseDown={e => e.preventDefault()}>
          {kosong && boost.size && out.length ? <div className="ipk-h">Sering Anda pesan. Ketik untuk mencari di seluruh master.</div> : null}
          {out.length ? out.map((m, n) => (
            <div key={m.k} id={`${lid}-${n}`} role="option" aria-selected={n == hi} className={'ipk-o' + (n == hi ? ' on' : '')} onMouseEnter={() => setHi(n)} onClick={() => pick(m)}>
              <b><Hl text={m.n} q={dq} /></b>
              <small className="mut"><Hl text={m.k} q={dq} />, {m.sat}{m.buf == '1' ? ', Buffer' : ''}{m.kons == '1' ? ', Konsinyasi' : ''}{adaStok(m) ? <>, <span className={'ipk-s ' + (+m.stok > 0 ? 'ok' : 'bad')}>{stokTeks(m)}</span></> : null}</small>
            </div>
          )) : (
            <div className="ipk-e">
              Tidak ada barang yang cocok.{' '}
              {onBaru ? <button type="button" className="lnk" onClick={() => { close(); onBaru(q) }}>Ajukan sebagai item baru</button> : 'Centang "Item baru" bila barangnya belum terdaftar.'}
            </div>
          )}
          {total > out.length ? <div className="ipk-m">{total - out.length} hasil lain tidak ditampilkan. Ketik lebih spesifik.</div> : null}
        </div>
      ) : null}
    </div>
  )
}
