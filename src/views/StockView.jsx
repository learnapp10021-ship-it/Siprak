import { useDeferredValue, useMemo, useState } from 'react'
import { useApp } from '../store'
import { Hd, Empty, Pill, useMore, Filters } from '../components/ui'
import { StokWaktu } from '../components/StokWaktu'
import { ImportSheet } from './MasterView'
import { isBaru, tglJam } from '../lib/utils'

// Menu Stock (hanya lihat) untuk semua peran: daftar item hasil impor master + waktu terakhir diperbarui.
export function VStk() {
  const { db, me } = useApp()
  const [imp, setImp] = useState(false)
  const [q, setQ] = useState('')
  const [cls, setCls] = useState('')
  const key = useDeferredValue(q).trim().toLowerCase()
  // Item sementara (NEW-xxxx, belum ada article number) bukan stock
  const all = useMemo(() => db.M.filter(m => !isBaru(m.k)), [db.M])
  const kelas = useMemo(() => [...new Set(all.map(m => m.cls).filter(Boolean))].sort(), [all])
  const l = useMemo(
    () => all.filter(m => (!cls || m.cls == cls) && (!key || (m.k + ' ' + m.n).toLowerCase().includes(key))),
    [all, cls, key]
  )
  const [vis, more] = useMore(l, 30)
  return (
    <>
      <Hd t="Stock" s={(l.length == all.length ? all.length : l.length + ' dari ' + all.length) + ' item stock dari master'} />
      <StokWaktu M={db.M} mode={me.role == 'Admin Dept' ? 'impor' : 'lihat'} />
      {me.role == 'Admin Dept' ? (
        <div className="acts" style={{ gridColumn: '1/-1' }}>
          <button className="btn alt" onClick={() => setImp(true)}>Impor dari Excel</button>
        </div>
      ) : null}
      <Filters q={q} setQ={setQ} placeholder="Cari kode atau nama barang" active={cls ? 1 : 0}>
        <label>Class
          <select value={cls} onChange={e => setCls(e.target.value)}>
            <option value="">Semua</option>
            {kelas.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </Filters>
      {l.length ? vis.map(m => (
        <div key={m.k} className="urow">
          <span><b>{m.n}</b><br /><small className="mut">{m.k}, {m.sat}, lead {m.lead} hari</small></span>
          <span>
            <Pill t="t-info">{m.cls || (m.buf == '1' ? 'Buffer' : 'Non buffer')}</Pill>
            {m.at ? <><br /><small className="mut">Diperbarui {tglJam(m.at)}</small></> : null}
          </span>
        </div>
      )) : <Empty>{all.length ? 'Tidak ada item yang cocok.' : 'Stock belum ada. Admin Warehouse perlu mengimpor master item.'}</Empty>}
      {more}
      {imp && <ImportSheet onClose={() => setImp(false)} />}
    </>
  )
}
