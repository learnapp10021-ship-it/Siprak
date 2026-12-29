import { PlantBaru } from '../components/PlantBaru'
import { useDeferredValue, useState } from 'react'
import { useApp } from '../store'
import { Hd, Pill, Filters, AddBar, Empty } from '../components/ui'
import { disp } from '../lib/utils'
import { deptChoices } from '../config'
import { WaFonnte } from '../components/WaFonnte'
import { VPmh } from './PemohonView'

export function VUsr() {
  const { db, me, ui, setUi } = useApp()
  const wh = me.role == 'Admin Warehouse'
  const [tab, setTab] = useState('usr') // Admin Dept: satu menu untuk pengguna dan pemohon
  const d = wh ? ui.ud : me.dept
  const deps = deptChoices(db.U.map(u => u.dept))
  const q = useDeferredValue(ui.uq).toLowerCase()
  const l = db.U.filter(u => (!d || u.dept == d) && (!q || (u.n + u.id).toLowerCase().includes(q)))
  const sw = !wh ? (
    <div className="seg" role="group" aria-label="Pilih daftar">
      <button type="button" className="chip" aria-pressed={tab == 'usr'} onClick={() => setTab('usr')}>Pengguna</button>
      <button type="button" className="chip" aria-pressed={tab == 'pmh'} onClick={() => setTab('pmh')}>Pemohon</button>
    </div>
  ) : null
  if (!wh && tab == 'pmh') return <>{sw}<VPmh /></>
  return (
    <>
      {sw}
      <Hd t="Pengguna" s={l.length + ' pengguna. Ketuk untuk mengubah.'} />
      {wh ? <PlantBaru /> : null}
      {wh ? <WaFonnte /> : null}
      <AddBar onClick={() => setUi({ eu: 'new', self: false })}>+ Tambah pengguna</AddBar>
      <Filters q={ui.uq} setQ={v => setUi({ uq: v })} placeholder="Cari nama atau email" active={wh && d ? 1 : 0}>
        {wh && (
          <label>Departemen
            <select value={d} onChange={e => setUi({ ud: e.target.value })}>
              <option value="">Semua</option>
              {deps.map(x => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
        )}
      </Filters>
      {l.length ? null : <Empty>Tidak ada pengguna yang cocok.</Empty>}
      {l.map(u => (
        <button key={u.id} className="urow" onClick={() => setUi({ eu: u.id, self: false })}>
          <span><b>{u.n}</b><br /><small className="mut">{u.role}, {u.dept}</small></span>
          <span>
            <Pill t={u.off ? 't-gray' : 't-ok'}>{u.off ? 'Nonaktif' : 'Aktif'}</Pill><br />
            <small className="mut">{db.HP[u.id] ? disp(db.HP[u.id]) : 'Belum ada nomor WA'}</small>
          </span>
        </button>
      ))}
    </>
  )
}
