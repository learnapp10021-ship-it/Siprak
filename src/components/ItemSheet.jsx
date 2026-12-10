import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Dialog } from './Dialog'
import { Pill } from './ui'
import { buildIndex, searchItems, segments } from '../lib/itemSearch'
import './itemsheet.css'

const STEP = 30 // hasil yang digambar per halaman; master bisa ribuan item

const Hl = ({ text, q }) => segments(text, q).map((s, i) => (s.hit ? <mark key={i}>{s.t}</mark> : s.t))

const FILTERS = [
  ['', 'Semua'],
  ['buf', 'Buffer'],
  ['non', 'Non buffer'],
  ['kons', 'Konsinyasi'],
]
const byFilter = {
  buf: m => m.buf == '1',
  non: m => m.buf != '1',
  kons: m => m.kons == '1',
}

// Pemilih barang layar penuh untuk HP: cari dulu, ketuk untuk memilih (bisa beberapa sekaligus), lalu tambahkan.
// items = master (ribuan boleh); sering = kode yang paling sering dipesan pengguna; taken = kode yang sudah ada di request ini.
// single: ketuk satu barang langsung memilih (dipakai untuk "Ganti barang").
export function ItemSheet({ items, sering = [], taken = [], single = false, title = 'Pilih barang', onDone, onBaru, onClose }) {
  const index = useMemo(() => buildIndex(items), [items])
  const [q, setQ] = useState('')
  const [f, setF] = useState(sering.length ? 'sering' : '')
  const [pick, setPick] = useState([])
  const [lim, setLim] = useState(STEP)
  const dq = useDeferredValue(q)
  const inRef = useRef(null)
  const ada = useMemo(() => new Set(taken), [taken])
  const boost = useMemo(() => new Map(sering.map((k, i) => [k, (5 * (sering.length - i)) / sering.length])), [sering])
  // "Sering saya pesan" hanya mempersempit daftar awal; saat mengetik, pencarian menjangkau seluruh master (yang sering dipesan tetap diurutkan lebih atas).
  const filter = useMemo(() => (f == 'sering' ? (dq.trim() ? undefined : m => boost.has(m.k)) : byFilter[f]), [f, boost, dq])
  const { out, total } = useMemo(() => searchItems(index, dq, { limit: lim, filter, boost }), [index, dq, lim, filter, boost])

  useEffect(() => {
    const t = setTimeout(() => inRef.current?.focus(), 60) // setelah dialog memindahkan fokus ke kontainernya
    const key = e => { if (e.key == 'Escape') onClose() }
    document.addEventListener('keydown', key)
    return () => { clearTimeout(t); document.removeEventListener('keydown', key) }
  }, [onClose])

  const toggle = m => {
    if (ada.has(m.k)) return
    if (single) { onDone([m.k]); return }
    setPick(p => (p.includes(m.k) ? p.filter(k => k != m.k) : [...p, m.k]))
  }
  const chips = sering.length ? [['sering', 'Sering saya pesan'], ...FILTERS] : FILTERS
  const kosong = !out.length

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <Dialog label={title} className="sheet pk-sheet">
        <div className="pk-hd">
          <h2>{title}</h2>
          <button type="button" className="pk-x" aria-label="Tutup" onClick={onClose}>×</button>
        </div>
        <div className="pk-se">
          <input
            ref={inRef} type="search" value={q} onChange={e => { setQ(e.target.value); setLim(STEP) }}
            enterKeyHint="search" autoComplete="off" autoCapitalize="none" spellCheck={false}
            placeholder="Ketik kode atau nama barang" aria-label="Cari barang"
            onKeyDown={e => { if (e.key == 'Enter') e.currentTarget.blur() }}
          />
        </div>
        <div className="pk-ch" role="group" aria-label="Saring barang">
          {chips.map(([k, l]) => (
            <button key={k} type="button" className="chip" aria-pressed={f == k} onClick={() => { setF(k); setLim(STEP) }}>{l}</button>
          ))}
        </div>
        <p className="pk-n mut" role="status" aria-live="polite">
          {kosong ? 'Tidak ada barang yang cocok' : total + (dq.trim() ? ' hasil' : ' barang')}
        </p>
        <div className="pk-body">
          {out.length ? (
            <ul className="pk-l">
              {out.map(m => {
                const sudah = ada.has(m.k)
                const on = pick.includes(m.k)
                return (
                  <li key={m.k}>
                    <button type="button" className={'pk-r' + (on ? ' on' : '')} aria-pressed={single ? undefined : on} disabled={sudah} onClick={() => toggle(m)}>
                      {single ? null : <span className="pk-ck" aria-hidden="true" />}
                      <span className="pk-t">
                        <b><Hl text={m.n} q={dq} /></b>
                        <small className="mut"><Hl text={m.k} q={dq} />, {m.sat}{m.spek ? ', ' + m.spek : ''}</small>
                        {m.buf == '1' || m.kons == '1' || m.cls ? (
                          <span className="pk-p">
                            {m.buf == '1' ? <Pill t="t-info">Buffer</Pill> : null}
                            {m.kons == '1' ? <Pill t="t-vio">Konsinyasi</Pill> : null}
                            {m.cls && m.buf != '1' && m.kons != '1' ? <Pill t="t-gray">{m.cls}</Pill> : null}
                          </span>
                        ) : null}
                      </span>
                      {sudah ? <Pill t="t-gray">Sudah ada</Pill> : null}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : null}
          {total > out.length ? (
            <button type="button" className="btn alt pk-more" onClick={() => setLim(l => l + STEP)}>
              Tampilkan {Math.min(STEP, total - out.length)} lagi ({total - out.length} belum terlihat)
            </button>
          ) : null}
          {onBaru ? (
            <div className="pk-new">
              <span className="mut">{kosong ? 'Barang tidak ada di daftar?' : 'Tidak menemukan yang dicari?'}</span>
              <button type="button" className="btn alt" onClick={() => onBaru(q.trim())}>
                Ajukan{q.trim() ? ' “' + q.trim().slice(0, 30) + '”' : ''} sebagai item baru
              </button>
            </div>
          ) : null}
        </div>
        {single ? null : (
          <div className="pk-ft">
            <button type="button" className="btn grow" disabled={!pick.length} onClick={() => onDone(pick)}>
              {pick.length ? 'Tambahkan ' + pick.length + ' barang' : 'Pilih barang dulu'}
            </button>
          </div>
        )}
      </Dialog>
    </>
  )
}
