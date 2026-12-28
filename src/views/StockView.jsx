import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useApp, newLine } from '../store'
import { Hd, Empty, Pill, useMore, Filters } from '../components/ui'
import { StokWaktu } from '../components/StokWaktu'
import { ImportSheet } from './MasterView'
import { isBaru, addDays, TODAY, gabungStok } from '../lib/utils'
import { useMedia } from '../lib/useMedia'

const adaStok = m => String(m.stok ?? '') !== ''
const Stok = ({ m }) => (adaStok(m) ? <Pill t={+m.stok > 0 ? 't-ok' : 't-bad'}>{(+m.stok).toLocaleString('id-ID')} {m.sat}</Pill> : <span className="mut">-</span>)

// Menu Stock = katalog sparepart untuk semua peran: stok, class, lead time, dept, dan waktu terakhir diperbarui.
export function VStk() {
  const { db, me, ui, setUi } = useApp()
  const wide = useMedia('(min-width:1024px)')
  const [imp, setImp] = useState(false)
  const [q, setQ] = useState(ui.kq || '')
  // Dibuka dari pencarian global: langsung tersaring ke barang yang dipilih
  useEffect(() => { if (ui.kq) { setQ(ui.kq); setUi({ kq: '' }) } }, [ui.kq, setUi])
  const [cls, setCls] = useState('')
  const [dept, setDept] = useState('')
  const [sisa, setSisa] = useState('') // '' | 'ada' | 'habis'
  const key = useDeferredValue(q).trim().toLowerCase()
  // Item sementara (NEW-xxxx, belum ada article number) bukan stock
  const master = useMemo(() => gabungStok(db.M, db.ST), [db.M, db.ST])
  const all = useMemo(() => master.filter(m => !isBaru(m.k)), [master])
  const kelas = useMemo(() => [...new Set(all.map(m => m.cls).filter(Boolean))].sort(), [all])
  const depts = useMemo(() => [...new Set(all.map(m => m.dept).filter(Boolean))].sort(), [all])
  const l = useMemo(() => {
    const kata = key.split(/\s+/).filter(Boolean) // semua kata harus ada, urutan bebas
    return all.filter(m =>
      (!cls || m.cls == cls) && (!dept || m.dept == dept) &&
      (!sisa || (adaStok(m) && (sisa == 'ada' ? +m.stok > 0 : +m.stok <= 0))) &&
      kata.every(w => (m.k + ' ' + m.n + ' ' + (m.cls || '') + ' ' + (m.dept || '')).toLowerCase().includes(w)))
  }, [all, cls, dept, sisa, key])
  const [vis, more] = useMore(l, 30)
  // User dan Admin Dept bisa membuat request: barang langsung masuk ke formulir
  const minta = me.role == 'User' || me.role == 'Admin Dept' ? m => setUi(s => ({
    tab: 'new',
    draft: [...s.draft.filter(x => x.kode || x.nama), { ...newLine(), kode: m.k, datang: addDays(TODAY, +m.lead || 0) }],
  })) : null
  const tombol = m => (minta ? <button type="button" className="eb sm" onClick={() => minta(m)} aria-label={'Request ' + m.n}>+ Request</button> : null)
  return (
    <>
      <Hd t="Katalog Sparepart" s={(l.length == all.length ? all.length : l.length + ' dari ' + all.length) + ' item stock dari master'}
        a={me.role == 'Admin Dept' ? <button className="btn alt" onClick={() => setImp(true)}>Impor dari Excel</button> : null} />
      <StokWaktu M={master} mode={me.role == 'Admin Dept' ? 'impor' : 'lihat'} />
      <Filters q={q} setQ={setQ} placeholder="Cari kode atau nama barang" active={(cls ? 1 : 0) + (dept ? 1 : 0) + (sisa ? 1 : 0)}>
        <label>Class
          <select value={cls} onChange={e => setCls(e.target.value)}>
            <option value="">Semua</option>
            {kelas.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label>Dept
          <select value={dept} onChange={e => setDept(e.target.value)}>
            <option value="">Semua</option>
            {depts.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label>Stok
          <select value={sisa} onChange={e => setSisa(e.target.value)}>
            <option value="">Semua</option>
            <option value="ada">Ada stok</option>
            <option value="habis">Kosong</option>
          </select>
        </label>
      </Filters>
      {!l.length ? <Empty>{all.length ? 'Tidak ada item yang cocok.' : 'Stock belum ada. Admin Warehouse perlu mengimpor master item.'}</Empty>
        : wide ? (
          <div className="tblw">
            <table className="dtbl">
              <thead><tr><th>Part No</th><th>Deskripsi</th><th>Stok</th><th>UOM</th><th>Class</th><th className="num">Lead (hari)</th><th>Dept</th>{minta ? <th><span className="sr-only">Aksi</span></th> : null}</tr></thead>
              <tbody>
                {vis.map(m => (
                  <tr key={m.k}>
                    <td>{m.k}</td><td><b>{m.n}</b></td><td><Stok m={m} /></td><td>{m.sat}</td>
                    <td>{m.cls || (m.buf == '1' ? 'Buffer' : 'Non buffer')}</td><td className="num">{m.lead}</td><td>{m.dept || '-'}</td>
                    {minta ? <td>{tombol(m)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : vis.map(m => (
          <div key={m.k} className="urow">
            <span><b>{m.n}</b><br /><small className="mut">{[m.k, m.sat, 'lead ' + m.lead + ' hari', m.dept].filter(Boolean).join(', ')}<br />Stok: {adaStok(m) ? (+m.stok).toLocaleString('id-ID') : 'belum diisi'}</small></span>
            <span>
                            <Pill t="t-info">{m.cls || (m.buf == '1' ? 'Buffer' : 'Non buffer')}</Pill>
              {minta ? <><br />{tombol(m)}</> : null}
            </span>
          </div>
        ))}
      {more}
      {imp && <ImportSheet onClose={() => setImp(false)} />}
    </>
  )
}
