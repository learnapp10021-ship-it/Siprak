import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useApp, newLine } from '../store'
import { Hd, Empty, Pill, useMore, Filters } from '../components/ui'
import { StokWaktu } from '../components/StokWaktu'
import { ImportSheet, ItemSheet } from './MasterView'
import { isBaru, addDays, TODAY, gabungStok } from '../lib/utils'
import { useMedia } from '../lib/useMedia'

const adaStok = m => String(m.stok ?? '') !== ''
const Stok = ({ m }) => (adaStok(m) ? <Pill t={+m.stok > 0 ? 't-ok' : 't-bad'}>{(+m.stok).toLocaleString('id-ID')} {m.sat}</Pill> : <span className="mut">-</span>)

// Menu Stock = katalog sparepart untuk semua peran: stok, class, lead time, dept, dan waktu terakhir diperbarui.
export function VStk() {
  const { db, me, ui, setUi } = useApp()
  const wide = useMedia('(min-width:1024px)')
  const [imp, setImp] = useState(false)
  const [ed, setEd] = useState(null) // null | 'new' | item (Admin Warehouse)
  const aw = me.role == 'Admin Warehouse' // mengelola barang langsung dari katalog
  const impor = aw || me.role == 'Admin Dept'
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
  const pakai = useMemo(() => { const u = {}; if (aw) db.I.forEach(i => { u[i.kode] = (u[i.kode] || 0) + 1 }); return u }, [aw, db.I])
  const sats = useMemo(() => [...new Set(db.M.map(m => m.sat).filter(Boolean))].sort(), [db.M])
  const tanpa = aw ? db.M.filter(m => isBaru(m.k)) : []
  const buka = m => setEd(db.M.find(x => x.k == m.k) || null) // baris master asli, tanpa gabungan stok
  // User dan Admin Dept bisa membuat request: barang langsung masuk ke formulir
  const minta = me.role == 'User' || me.role == 'Admin Dept' ? m => setUi(s => ({
    tab: 'new',
    draft: [...s.draft.filter(x => x.kode || x.nama), { ...newLine(), kode: m.k, datang: addDays(TODAY, +m.lead || 0) }],
  })) : null
  const tombol = m => (aw ? <button type="button" className="eb sm" onClick={() => buka(m)} aria-label={'Ubah ' + m.n}>Ubah</button> : minta ? <button type="button" className="eb sm" onClick={() => minta(m)} aria-label={'Request ' + m.n}>+ Request</button> : null)
  return (
    <>
      <Hd t={aw ? 'Katalog dan master item' : 'Katalog Sparepart'} s={(l.length == all.length ? all.length : l.length + ' dari ' + all.length) + ' item stock dari master'}
        a={impor ? <><button className="btn alt" onClick={() => setImp(true)}>Impor dari Excel</button>{aw ? <button className="btn" onClick={() => setEd('new')}>+ Tambah item</button> : null}</> : null} />
      <StokWaktu M={master} mode={impor ? 'impor' : 'lihat'} />
      {tanpa.length ? (
        <div className="row baru-box" role="region" aria-label="Item belum ada article number">
          <b>Belum ada article number ({tanpa.length})</b>
          <p className="mut" style={{ margin: '4px 0 8px' }}>Item baru dari request. Ketuk untuk mengisi article number setelah kodenya dibuat.</p>
          {tanpa.map(m => (
            <button key={m.k} className="urow" onClick={() => setEd(m)}>
              <span><b>{m.n}</b><br /><small className="mut">{m.k}{m.spek ? ', ' + m.spek : ''}, {m.sat}</small></span>
              <span><Pill t="t-warn">Isi article</Pill><br /><small className="mut">{pakai[m.k] ? 'Dipakai di ' + pakai[m.k] + ' request' : 'Belum dipakai'}</small></span>
            </button>
          ))}
        </div>
      ) : null}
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
      {!l.length ? <Empty>{all.length ? 'Tidak ada item yang cocok.' : (impor ? 'Katalog masih kosong. Impor dari Excel dulu.' : 'Katalog masih kosong. Admin perlu mengimpor stock.')}</Empty>
        : wide ? (
          <div className="tblw">
            <table className="dtbl">
              <thead><tr><th>Part No</th><th>Deskripsi</th><th>Stok</th><th>UOM</th><th>Class</th><th className="num">Lead (hari)</th><th>Dept</th>{aw ? <th className="num">Request</th> : null}{minta || aw ? <th><span className="sr-only">Aksi</span></th> : null}</tr></thead>
              <tbody>
                {vis.map(m => (
                  <tr key={m.k}>
                    <td>{m.k}</td><td><b>{m.n}</b></td><td><Stok m={m} /></td><td>{m.sat}</td>
                    <td>{m.cls || (m.buf == '1' ? 'Buffer' : 'Non buffer')}</td><td className="num">{m.lead}</td><td>{m.dept || '-'}</td>
                    {aw ? <td className="num">{pakai[m.k] || '-'}</td> : null}
                    {minta || aw ? <td>{tombol(m)}</td> : null}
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
              {minta || aw ? <><br />{tombol(m)}</> : null}
            </span>
          </div>
        ))}
      {more}
      {imp && <ImportSheet onClose={() => setImp(false)} />}
      {ed && <ItemSheet key={ed == 'new' ? 'new' : ed.k} item={ed == 'new' ? null : ed} sats={sats} onClose={() => setEd(null)} />}
    </>
  )
}
