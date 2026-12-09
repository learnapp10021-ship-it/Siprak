import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store'
import { monitor } from '../lib/api'
import { Hd, Empty, Pill, useMore, Filters } from '../components/ui'
import { Dialog } from '../components/Dialog'
import { D, TODAY, days, tglJam, lalu, minsAgo } from '../lib/utils'
import { MAX_ROWS, PROGRESS, SELESAI, canImportMonitor, kelompok, urut, progTone, readMonitorFile, rantai, terakhir } from '../lib/monitor'

const isSelesai = p => String(p || '').toLowerCase() == SELESAI.toLowerCase()
const lewat = g => (g.butuh && g.butuh < TODAY && !isSelesai(g.prog) ? days(g.butuh) : 0)
const newBatch = () => 'B-' + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '').slice(0, 28)
const pesanGalat = e => {
  const m = String((e && e.message) || e || '')
  return /nrb_monitor_import|schema cache|does not exist|relation .*monitor/i.test(m)
    ? 'Database belum diperbarui. Jalankan supabase/migrasi-monitoring.sql di Supabase > SQL Editor.'
    : m || 'Gagal.'
}

function ImportSheet({ api, onClose, onDone }) {
  const { me, toast } = useApp()
  const [fr, setFr] = useState(null) // { name, p } hasil baca file
  const [fe, setFe] = useState('')
  const [busy, setBusy] = useState(false)
  const [rep, setRep] = useState(true)
  const run = useRef(0)

  const onFile = async e => {
    const f = e.target.files && e.target.files[0]
    e.target.value = '' // file yang sama boleh dipilih lagi
    if (!f) return
    const my = ++run.current
    setFe(''); setFr(null); setBusy(true)
    const p = await readMonitorFile(f)
    if (my !== run.current) return
    if (p.err) setFe(p.err)
    else setFr({ name: f.name, p })
    setBusy(false)
  }
  const ringkas = useMemo(() => {
    if (!fr) return null
    const rows = fr.p.rows
    const prog = {}
    rows.forEach(r => { prog[r.prog || '(kosong)'] = (prog[r.prog || '(kosong)'] || 0) + 1 })
    return { pra: new Set(rows.map(r => r.pra)).size, depts: [...new Set(rows.map(r => r.dept).filter(Boolean))].sort(), prog }
  }, [fr])

  const go = async () => {
    if (!fr || !api) return
    setBusy(true); setFe('')
    const rows = fr.p.rows
    const batch = newBatch()
    let tersimpan = 0
    let dihapus = 0
    try {
      // Server menerima maksimal 3000 baris per kiriman; bagian terakhir yang memicu penghapusan baris lama (bila "ganti")
      for (let i = 0; i < rows.length; i += MAX_ROWS) {
        const r = await api.import(rows.slice(i, i + MAX_ROWS), { batch, last: i + MAX_ROWS >= rows.length, replace: rep })
        tersimpan += (r && r.tersimpan) || 0
        dihapus += (r && r.dihapus) || 0
      }
    } catch (e) {
      setFe(pesanGalat(e)); setBusy(false)
      return
    }
    toast(`Monitoring diperbarui: ${tersimpan} baris tersimpan${dihapus ? ', ' + dihapus + ' baris lama dihapus' : ''}.`)
    setBusy(false)
    onDone()
  }

  return (
    <>
      <div className="scrim" onClick={busy ? undefined : onClose} />
      <Dialog label="Impor monitoring">
        <h2>Impor monitoring</h2>
        <p className="mut" style={{ margin: '0 0 8px' }}>
          Pilih file laporan <b>Report Pra RO</b> (.xls, .xlsx, atau .csv) dari sistem. Isi file dibaca dan ditampilkan dulu; data baru tersimpan setelah Anda menekan Impor.
        </p>
        <div className="f">
          <label className="btn alt qad-pick" aria-disabled={busy ? 'true' : undefined}>
            {fr ? 'Pilih file lain' : 'Pilih file laporan'}
            <input className="qad-file" type="file" accept=".xlsx,.xls,.csv" onChange={onFile} disabled={busy} />
          </label>
          {fr ? <p className="qad-name">{fr.name}</p> : null}
          {fe ? <div className="login-err" role="alert">{fe}</div> : null}
          {fr ? (
            <div role="status">
              <Pill t="t-ok">{fr.p.rows.length} baris</Pill>{' '}
              <Pill t="t-info">{ringkas.pra} No. Pra RO</Pill>{' '}
              {fr.p.dilewati ? <Pill t="t-gray">{fr.p.dilewati} dilewati</Pill> : null}
              <div className="mon-chips">
                {Object.entries(ringkas.prog).map(([k, n]) => <Pill key={k} t={progTone(k)}>{k}: {n}</Pill>)}
              </div>
              {ringkas.depts.length ? <div className="hint mut">Departemen RO di file: {ringkas.depts.join(', ')}</div> : null}
              {fr.p.rows.length > MAX_ROWS ? <div className="hint mut">{fr.p.rows.length} baris akan dikirim bertahap, {MAX_ROWS} baris per bagian.</div> : null}
              <label className="chk" style={{ marginTop: 10 }}>
                <input type="checkbox" checked={rep} onChange={e => setRep(e.target.checked)} />
                Ganti data impor sebelumnya{me.dept ? ' dari ' + me.dept : ''}: baris yang sudah tidak ada di file ini ikut dihapus
              </label>
            </div>
          ) : null}
        </div>
        <div className="acts">
          <button className="btn grow" disabled={!fr || busy} onClick={go}>{busy ? 'Memproses…' : fr ? `Impor ${fr.p.rows.length} baris` : 'Impor'}</button>
          <button className="btn alt" onClick={onClose} disabled={busy}>Batal</button>
        </div>
      </Dialog>
    </>
  )
}

function Kartu({ g, buka, toggle }) {
  const tl = lewat(g)
  return (
    <div className="row mon-card">
      <button type="button" className="urow mon-h" aria-expanded={buka} onClick={toggle}>
        <span>
          <b>{g.pra}</b> <small className="mut">{g.src}{g.dept ? ' · ' + g.dept : ''}</small><br />
          <small className="mut">{g.items.length} barang · butuh {D(g.butuh)}{g.req ? ' · ' + g.req : ''}</small>
        </span>
        <span>
          <Pill t={progTone(g.prog)}>{g.prog || '-'}</Pill>
          {tl ? <><br /><Pill t="t-bad">Lewat {tl} hari</Pill></> : null}
        </span>
      </button>
      {buka ? (
        <div className="mon-items">
          {g.items.map(x => {
            const tr = terakhir(x.ap)
            const rt = rantai(x.ap).filter(a => a[2])
            return (
              <div key={x.id} className="mon-it">
                <b>{x.nama}</b>{x.prog && x.prog != g.prog ? <>{' '}<Pill t={progTone(x.prog)}>{x.prog}</Pill></> : null}<br />
                <small className="mut">
                  {[x.kode, x.qty ? x.qty + ' ' + x.um : '', x.spek && x.spek != '0' ? x.spek : '', x.urgent].filter(Boolean).join(' · ')}
                </small>
                {x.ket ? <><br /><small className="mut">{x.ket}</small></> : null}
                {tr ? <><br /><small>Terakhir: <b>{tr[0]}</b>, {tr[1]}, {D(tr[2])}</small></> : <><br /><small className="mut">Belum ada persetujuan.</small></>}
                {rt.length > 1 ? <><br /><small className="mut">{rt.map(a => a[0] + ' ' + D(a[2])).join(' → ')}</small></> : null}
                {x.ro || x.eam_no ? <><br /><small className="mut">{[x.ro ? 'No. RO ' + x.ro : '', x.eam_no ? 'RO EAM ' + x.eam_no : ''].filter(Boolean).join(' · ')}</small></> : null}
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

// Menu Monitoring: semua peran melihat daftar Pra RO hasil impor laporan (dikelompokkan per No. Pra RO); hanya Admin Dept yang mengimpor.
export function VMon({ api = monitor }) {
  const { me } = useApp()
  const [st, setSt] = useState({ k: api ? 'load' : 'off', rows: [], err: '' })
  const [imp, setImp] = useState(false)
  const [q, setQ] = useState('')
  const [pf, setPf] = useState('') // '' | 'late' | nama progress
  const [df, setDf] = useState('')
  const [sf, setSf] = useState('')
  const [open, setOpen] = useState(() => new Set())
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])

  const load = useCallback(async () => {
    if (!api) return
    setSt(s => ({ ...s, k: 'load' }))
    try {
      const rows = await api.list()
      if (alive.current) setSt({ k: 'ok', rows, err: '' })
    } catch (e) {
      if (alive.current) setSt(s => ({ k: 'err', rows: s.rows, err: pesanGalat(e) }))
    }
  }, [api])
  useEffect(() => { load() }, [load])

  const groups = useMemo(() => kelompok(st.rows).sort(urut), [st.rows])
  const key = useDeferredValue(q).trim().toLowerCase()
  const depts = useMemo(() => [...new Set(groups.map(g => g.dept).filter(Boolean))].sort(), [groups])
  const srcs = useMemo(() => [...new Set(groups.map(g => g.src).filter(Boolean))].sort(), [groups])
  const prog = useMemo(() => {
    const c = {}
    groups.forEach(g => { c[g.prog] = (c[g.prog] || 0) + 1 })
    const urutan = [...PROGRESS.filter(p => c[p]), ...Object.keys(c).filter(p => !PROGRESS.includes(p))]
    return urutan.map(p => [p, c[p]])
  }, [groups])
  const nLate = useMemo(() => groups.filter(g => lewat(g)).length, [groups])
  const l = useMemo(() => groups.filter(g =>
    (!pf || (pf == 'late' ? lewat(g) : g.prog == pf)) && (!df || g.dept == df) && (!sf || g.src == sf) &&
    (!key || (g.pra + ' ' + g.pemohon + ' ' + g.req + ' ' + g.items.map(x => x.nama + ' ' + x.kode + ' ' + x.ket).join(' ')).toLowerCase().includes(key))
  ), [groups, pf, df, sf, key])
  const [vis, more] = useMore(l, 15)
  const imported = useMemo(() => st.rows.reduce((a, r) => (r.imp_at > a.at ? { at: r.imp_at, by: r.imp_by } : a), { at: '', by: '' }), [st.rows])
  const toggle = p => setOpen(s => { const n = new Set(s); n.has(p) ? n.delete(p) : n.add(p); return n })

  if (st.k == 'off') return <><Hd t="Monitoring" /><Empty>Monitoring hanya tersedia bila aplikasi terhubung ke Supabase.</Empty></>
  const m = imported.at ? minsAgo(imported.at) : Infinity
  return (
    <>
      <Hd t="Monitoring" s={groups.length ? `${groups.length} Pra RO, ${st.rows.length} baris barang dari laporan terakhir` : (canImportMonitor(me.role) ? 'Impor laporan Pra RO untuk melihat progresnya di sini.' : 'Belum ada data. Admin Dept akan mengimpor laporan Pra RO.')} />
      {imported.at ? (
        <div className="qad-banner stok-n" role="status">
          <b>Data diperbarui: {tglJam(imported.at)}</b> ({lalu(m)}){imported.by ? <>, oleh {imported.by}</> : null}
          {canImportMonitor(me.role) ? null : <><br />Data diimpor oleh Admin Dept.</>}
        </div>
      ) : null}
      <div className="acts" style={{ gridColumn: '1/-1' }}>
        {canImportMonitor(me.role) ? <button className="btn alt" onClick={() => setImp(true)}>Impor laporan Pra RO</button> : null}
        <button className="btn alt" onClick={load} disabled={st.k == 'load'}>{st.k == 'load' ? 'Memuat…' : 'Muat ulang'}</button>
      </div>
      {st.k == 'err' ? <div className="login-err" role="alert">{st.err}</div> : null}
      {groups.length ? (
        <div className="mon-chips" role="group" aria-label="Filter progress">
          <button type="button" className="chip" aria-pressed={!pf} onClick={() => setPf('')}>Semua ({groups.length})</button>
          {nLate ? <button type="button" className="chip" aria-pressed={pf == 'late'} onClick={() => setPf(pf == 'late' ? '' : 'late')}>Lewat tgl butuh ({nLate})</button> : null}
          {prog.map(([p, n]) => <button type="button" key={p} className="chip" aria-pressed={pf == p} onClick={() => setPf(pf == p ? '' : p)}>{p} ({n})</button>)}
        </div>
      ) : null}
      <Filters q={q} setQ={setQ} placeholder="Cari No. Pra RO, barang, atau pemohon" active={(df ? 1 : 0) + (sf ? 1 : 0)}>
        <label>Departemen RO
          <select value={df} onChange={e => setDf(e.target.value)}>
            <option value="">Semua</option>
            {depts.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
        <label>Source
          <select value={sf} onChange={e => setSf(e.target.value)}>
            <option value="">Semua</option>
            {srcs.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      </Filters>
      {l.length ? vis.map(g => <Kartu key={g.pra} g={g} buka={open.has(g.pra)} toggle={() => toggle(g.pra)} />) : <Empty>{st.k == 'load' ? 'Memuat…' : groups.length ? 'Tidak ada Pra RO yang cocok.' : (canImportMonitor(me.role) ? 'Belum ada data. Impor laporan Pra RO dulu.' : 'Belum ada data. Admin Dept perlu mengimpor laporan Pra RO.')}</Empty>}
      {more}
      {imp && <ImportSheet api={api} onClose={() => setImp(false)} onDone={() => { setImp(false); load() }} />}
    </>
  )
}
