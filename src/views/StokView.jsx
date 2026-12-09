import { useDeferredValue, useMemo, useState } from 'react'
import { useApp } from '../store'
import { Hd, Empty, Pill, Filters, useMore } from '../components/ui'
import { adaStok, agoLabel, fmtQty, fmtWaktu, minsAgo, stokTerbaru, STOK_BARU_MENIT } from '../lib/utils'

// Menu Stok: dibaca semua peran. Stok berasal dari impor master (kolom Stock/Qty), bukan diubah di sini.
// Waktu "diperbarui" ditampilkan jelas supaya tidak ada yang mengimpor ulang dalam waktu dekat.
export function VStok() {
  const { db, me, setUi } = useApp()
  const [q, setQ] = useState('')
  const [sat, setSat] = useState('')
  const [st, setSt] = useState('') // '' | ada | kosong | habis
  const key = useDeferredValue(q).trim().toLowerCase()
  const at = useMemo(() => stokTerbaru(db.M), [db.M])
  const sats = useMemo(() => [...new Set(db.M.map(m => m.sat))].sort(), [db.M])
  const n = useMemo(() => {
    const ada = db.M.filter(adaStok)
    return { ada: ada.length, habis: ada.filter(m => Number(m.stok) <= 0).length }
  }, [db.M])
  const list = db.M.filter(m => {
    if (sat && m.sat != sat) return false
    if (key && !(m.k + ' ' + m.n).toLowerCase().includes(key)) return false
    if (st == 'ada') return adaStok(m) && Number(m.stok) > 0
    if (st == 'habis') return adaStok(m) && Number(m.stok) <= 0
    if (st == 'kosong') return !adaStok(m)
    return true
  })
  const [vis, more] = useMore(list, 30)
  const baru = at && minsAgo(at) < STOK_BARU_MENIT
  return (
    <>
      <Hd t="Stock" s={at ? `${n.ada} dari ${db.M.length} item punya data stok.` : 'Belum ada data stok. Admin Warehouse mengisinya lewat Impor master item (kolom Stock atau Qty).'} />
      {at ? (
        <div className={'qad-banner ' + (baru ? 't-ok' : 't-info')} role="status" style={{ gridColumn: '1/-1' }}>
          Stok diperbarui {fmtWaktu(at)} ({agoLabel(at)}).
          {baru ? ' Baru saja diimpor, tidak perlu impor ulang.' : ''}
        </div>
      ) : null}
      <Filters q={q} setQ={setQ} placeholder="Cari kode atau nama barang" active={(sat ? 1 : 0) + (st ? 1 : 0)}>
        <label>Satuan
          <select value={sat} onChange={e => setSat(e.target.value)}>
            <option value="">Semua</option>
            {sats.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Status stok
          <select value={st} onChange={e => setSt(e.target.value)}>
            <option value="">Semua</option>
            <option value="ada">Ada stok</option>
            <option value="habis">Habis ({n.habis})</option>
            <option value="kosong">Belum ada data</option>
          </select>
        </label>
      </Filters>
      {!at ? (
        <div className="empty stok-empty" role="status">
          <b>Belum ada data stok</b>
          <br />Stok muncul di sini setelah Admin Warehouse mengimpor file master yang berisi kolom Stock atau Qty.
          {me.role == 'Admin Warehouse' ? (
            <><br /><button className="btn" onClick={() => setUi({ tab: 'mst' })}>Buka Impor master item</button></>
          ) : null}
        </div>
      ) : list.length ? vis.map(m => (
        <div key={m.k} className="row stok-row">
          <span>
            <b>{m.n}</b>
            <br /><small className="mut">{m.k}{m.cls ? ', ' + m.cls : ''}</small>
          </span>
          <span className="stok-q">
            {adaStok(m) ? (
              <>
                <b>{fmtQty(m.stok)}</b> <small className="mut">{m.sat}</small>
                <br />{Number(m.stok) <= 0 ? <Pill t="t-bad">Habis</Pill> : null}
                {m.stok_at ? <small className="mut">per {fmtWaktu(m.stok_at)}</small> : null}
              </>
            ) : <small className="mut">Belum ada data</small>}
          </span>
        </div>
      )) : <Empty>Tidak ada item yang cocok.</Empty>}
      {more}
    </>
  )
}
