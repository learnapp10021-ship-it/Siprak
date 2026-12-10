import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Dialog } from './Dialog'

const MAX = 40 // master bisa ribuan item: tampilkan 40 teratas, sisanya lewat pencarian

// Sheet pencarian barang: ketik kode atau nama, ketuk hasil. Menggantikan dropdown berisi ribuan opsi.
// `recent` = barang yang terakhir dipesan pemohon (tampil saat kolom cari kosong supaya pesan ulang cukup 1 ketukan).
export function ItemSearchSheet({ items, recent = [], onPick, onNew, onClose }) {
  const [q, setQ] = useState('')
  const dq = useDeferredValue(q)
  const ref = useRef(null)
  useEffect(() => { const t = setTimeout(() => ref.current?.focus(), 60); return () => clearTimeout(t) }, [])
  const { out, total } = useMemo(() => {
    const w = dq.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const o = []
    let n = 0
    for (const m of items) {
      if (w.length && !w.every(t => (m.k + ' ' + m.n).toLowerCase().includes(t))) continue
      n++
      if (o.length < MAX) o.push(m)
    }
    return { out: o, total: n }
  }, [items, dq])
  const cari = q.trim() !== ''
  const row = m => (
    <button type="button" key={m.k} className="nf-res" onClick={() => onPick(m)}>
      <b>{m.n}</b>
      <small>{[m.k, m.sat, m.buf == '1' ? 'Buffer' : '', m.kons == '1' ? 'Konsinyasi' : ''].filter(Boolean).join(' · ')}</small>
    </button>
  )
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <Dialog label="Cari barang" className="sheet nf-sheet">
        <div onKeyDown={e => { if (e.key == 'Escape') onClose() }}>
          <div className="nf-sh-h">
            <h2>Pilih barang</h2>
            <button type="button" className="nf-x" onClick={onClose}>Tutup</button>
          </div>
          <input ref={ref} type="search" className="nf-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Ketik kode atau nama barang" aria-label="Cari barang" autoComplete="off" enterKeyHint="search" />
          <div className="nf-resl" role="group" aria-label="Hasil pencarian barang">
            {!cari && recent.length ? <><p className="nf-sub">Terakhir dipesan</p>{recent.map(row)}<p className="nf-sub">Semua barang</p></> : null}
            {out.map(row)}
            {!out.length ? <p className="nf-empty">Tidak ada barang yang cocok dengan "{q.trim()}".</p> : null}
            {total > out.length ? <p className="nf-more-n">{total - out.length} barang lain tidak ditampilkan. Ketik lebih spesifik untuk mempersempit.</p> : null}
          </div>
          <button type="button" className="nf-newitem" onClick={onNew}>Barang tidak ada di daftar? Input sebagai item baru</button>
        </div>
      </Dialog>
    </>
  )
}
