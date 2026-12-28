import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store'
import { monitor } from '../lib/api'
import { Hd, Judul, Empty, Pill, useMore, Filters } from '../components/ui'
import { Dialog } from '../components/Dialog'
import { Gi } from '../components/Gi'
import './monitor.css'
import { muatMonitor } from '../components/CekSrl'
import { useMedia } from '../lib/useMedia'
import { Selisih } from '../components/Selisih'
import { selisih, srlDiSistem } from '../lib/selisih'
import { D, TODAY, addDays, days, tglJam, lalu, minsAgo, kunciSrl } from '../lib/utils'
import { MAX_ROWS, PROGRESS, SELESAI, SORTS, WAKTU, TAHAP, namaTahap, gabungDok, canImportMonitor, kelompok, katakunci, keCsv, pengurut, progTone, readMonitorFile, rantai, saring, siapkan, terakhir } from '../lib/monitor'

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
              {fr.p.bukanSrl ? <Pill t="t-gray">{fr.p.bukanSrl} bukan SRL</Pill> : null}
              <div className="mon-chips">
                {Object.entries(ringkas.prog).map(([k, n]) => <Pill key={k} t={progTone(k)}>{k}: {n}</Pill>)}
              </div>
              {fr.p.bukanSrl ? <div className="hint mut">Hanya baris ber-SRL yang diimpor. {fr.p.bukanSrl} baris dengan nomor Pra RO bukan SRL (mis. sumber QAD) dilewati.</div> : null}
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

const PI = { 'Approval User': 'user', 'Proses Pricing': 'tag', 'Proses Buyer': 'users', 'Parsial Proses Item': 'box', 'Proses Selesai': 'ok' }
const MonHero = ({ s }) => (
  <div className="rs-hero mn-hero">
    <span className="rs-hico" aria-hidden="true"><Gi d="chart" s={30} /></span>
    <div><Judul>Monitoring</Judul>{s ? <p className="mut">{s}</p> : null}</div>
  </div>
)
const TONE = { PRA_RO: 't-warn', RO: 't-info', PO: 't-ok' }
const fmt = n => Number(n).toLocaleString('id-ID')

// Daftar barang dalam satu Pra RO + rantai persetujuannya (dipakai kartu HP dan baris tabel desktop)
function Items({ g, isiDok }) {
  return (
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
            {x.ro || x.po || x.eam_no ? <><br /><small className="mut">{[x.ro ? 'No. RO ' + x.ro : '', x.po ? 'No. PO ' + x.po : '', x.eam_no ? 'RO EAM ' + x.eam_no : ''].filter(Boolean).join(' · ')}</small></> : null}
            {isiDok ? <><br /><button type="button" className="lnk" onClick={() => isiDok(g, x)}>{x.ro || x.po ? 'Ubah No. RO / PO' : '+ No. RO / PO'}</button></> : null}
          </div>
        )
      })}
    </div>
  )
}

function DokSheet({ api, g, x, onClose, onDone }) {
  const { toast } = useApp()
  const [ro, setRo] = useState(x.ro_manual || '')
  const [po, setPo] = useState(x.po || '')
  const [semua, setSemua] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const go = async e => {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      await api.dokSet(semua ? g.items.map(i => i.id) : [x.id], { ro: ro.trim(), po: po.trim() })
    } catch (er) {
      setErr(pesanGalat(er)); setBusy(false)
      return
    }
    toast('No. RO / PO disimpan.')
    onDone()
  }
  return (
    <>
      <div className="scrim" onClick={busy ? undefined : onClose} />
      <Dialog label="No. RO dan No. PO">
        <h2>No. RO / No. PO</h2>
        <p className="mut" style={{ margin: '0 0 8px' }}>Pra RO {g.pra}: {x.nama}</p>
        <form onSubmit={go}>
          <div className="f">
            <label>No. RO<input value={ro} onChange={e => setRo(e.target.value)} maxLength={60} placeholder={x.ro && !x.ro_manual ? 'Dari laporan: ' + x.ro : 'Nomor RO'} /></label>
            <label>No. PO<input value={po} onChange={e => setPo(e.target.value)} maxLength={60} placeholder="Nomor PO" /></label>
            {g.items.length > 1 ? <label className="chk"><input type="checkbox" checked={semua} onChange={e => setSemua(e.target.checked)} />Isi sama untuk semua {g.items.length} barang di Pra RO ini</label> : null}
            <small className="mut">Isian ini tidak tertimpa saat laporan diimpor ulang.</small>
            {err ? <div className="login-err" role="alert">{err}</div> : null}
          </div>
          <div className="acts">
            <button className="btn grow" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</button>
            <button type="button" className="btn alt" onClick={onClose} disabled={busy}>Batal</button>
          </div>
        </form>
      </Dialog>
    </>
  )
}

function Kartu({ g, buka, toggle, isiDok }) {
  const tl = lewat(g)
  return (
    <div className={'row mon-card mn-card ' + progTone(g.prog)}>
      <button type="button" className="urow mon-h" aria-expanded={buka} onClick={toggle}>
        <span className="mn-l">
          <span className="mn-t"><b>{g.pra}</b> <small className="mut">{g.src}{g.dept ? ' · ' + g.dept : ''}</small></span>
        </span>
        <small className="mut mn-m"><Gi d="box" s={20} /><span>{g.items.length} barang · butuh {D(g.butuh)}{g.req ? ' · ' + g.req : ''}</span></small>
        <span className="mn-r">
          <Pill t={TONE[g.tahap]}>{namaTahap(g.tahap)}</Pill>
          <Pill t={progTone(g.prog)}>{g.prog || '-'}</Pill>
        </span>
        {tl ? <span className="mn-x"><Pill t="t-bad">Lewat {tl} hari</Pill></span> : <span className="mn-x" />}
        <span className="mn-d" aria-hidden="true">Detail<Gi d="arrow" s={16} /></span>
      </button>
      {buka ? <Items g={g} isiDok={isiDok} /> : null}
    </div>
  )
}

// Tabel desktop: satu baris = satu Pra RO; klik No. Pra RO untuk melihat barang dan persetujuan
function Tabel({ list, open, toggle, isiDok }) {
  return (
    <div className="tblw mon-tbl">
      <table className="dtbl">
        <thead>
          <tr>
            <th scope="col">No. Pra RO</th><th scope="col">Tahap</th><th scope="col">No. RO</th><th scope="col">No. PO</th><th scope="col">Departemen</th><th scope="col">Pemohon</th><th scope="col">Barang</th>
            <th scope="col">Progress</th><th scope="col">Tgl butuh</th><th scope="col">Persetujuan terakhir</th>
          </tr>
        </thead>
        <tbody>
          {list.map(g => {
            const tl = lewat(g)
            const buka = open.has(g.pra)
            return [
              <tr key={g.pra} className={buka ? 'mon-on' : undefined}>
                <td><button type="button" className="lnk mon-t" aria-expanded={buka} onClick={() => toggle(g.pra)}><b>{g.pra}</b></button><small className="mut">{g.src}</small></td>
                <td><Pill t={TONE[g.tahap]}>{namaTahap(g.tahap)}</Pill></td>
                <td>{g.ro || '-'}</td>
                <td>{g.po || '-'}</td>
                <td>{g.dept || '-'}</td>
                <td>{g.pemohon || g.req || '-'}</td>
                <td>{g.items[0].nama}{g.items.length > 1 ? <small className="mut">+{g.items.length - 1} barang lain</small> : null}</td>
                <td><Pill t={progTone(g.prog)}>{g.prog || '-'}</Pill></td>
                <td>{D(g.butuh)}{tl ? <small><Pill t="t-bad">Lewat {tl} hari</Pill></small> : null}</td>
                <td>{g.last ? <>{g.last[0]}<small className="mut">{D(g.last[2])}</small></> : <span className="mut">-</span>}</td>
              </tr>,
              buka ? <tr key={g.pra + '#'} className="sub"><td colSpan={10}><Items g={g} isiDok={isiDok} /></td></tr> : null,
            ]
          })}
        </tbody>
      </table>
    </div>
  )
}

function Pager({ total, page, size, setPage, setSize }) {
  const pages = Math.max(1, Math.ceil(total / size))
  const dari = total ? page * size + 1 : 0
  const ke = Math.min(total, (page + 1) * size)
  return (
    <div className="mon-pg" role="navigation" aria-label="Halaman daftar">
      <span>{fmt(dari)}–{fmt(ke)} dari {fmt(total)}</span>
      <span className="mon-pg-r">
        <label>Per halaman
          <select value={size} onChange={e => setSize(+e.target.value)}>{[25, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}</select>
        </label>
        <button type="button" className="btn alt" disabled={page <= 0} onClick={() => setPage(page - 1)}>Sebelumnya</button>
        <span>Halaman {fmt(page + 1)} dari {fmt(pages)}</span>
        <button type="button" className="btn alt" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Berikutnya</button>
      </span>
    </div>
  )
}

function unduh(groups) {
  const blob = new Blob([keCsv(groups)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `monitoring-pra-ro-${TODAY}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

// Menu Monitoring: semua peran melihat daftar Pra RO hasil impor laporan (dikelompokkan per No. Pra RO); hanya Admin Dept yang mengimpor.
// Dibuat untuk ribuan baris: pencarian multi-kata, filter, urutan, halaman (desktop: tabel; HP: kartu), unduh hasil saringan.
export function VMon({ api = monitor }) {
  const { me, toast, db, sel } = useApp()
  const wide = useMedia('(min-width:1024px)')
  const [st, setSt] = useState({ k: api ? 'load' : 'off', rows: [], alasan: [], err: '' })
  const [imp, setImp] = useState(false)
  const [dok, setDok] = useState(null) // { g, x } barang yang sedang diisi No. RO / PO
  const [tf, setTf] = useState('') // '' | 'PRA_RO' | 'RO' | 'PO'
  const [q, setQ] = useState('')
  const [pf, setPf] = useState('') // '' | 'late' | nama progress
  const [df, setDf] = useState('')
  const [sf, setSf] = useState('')
  const [uf, setUf] = useState('') // '' | 'urgent' | 'non'
  const [wf, setWf] = useState('') // filter tanggal butuh
  const [mine, setMine] = useState(false)
  const [so, setSo] = useState('mendesak')
  const [page, setPage] = useState(0)
  const [size, setSize] = useState(25)
  const [open, setOpen] = useState(() => new Set())
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, []) // true lagi saat dipasang ulang (StrictMode)

  const load = useCallback(async () => {
    if (!api) return
    setSt(s => ({ ...s, k: 'load' }))
    try {
      // Alasan selisih hanya dibaca Admin Dept; gagal membacanya tidak boleh menghalangi daftar Monitoring
      const bacaAlasan = canImportMonitor(me.role) && api.alasanList ? api.alasanList().catch(() => []) : []
      const [list, manual, alasan] = await Promise.all([api.list(), api.dokList ? api.dokList() : [], bacaAlasan])
      const rows = gabungDok(list, manual)
      if (alive.current) setSt({ k: 'ok', rows, alasan, err: '' })
    } catch (e) {
      if (alive.current) setSt(s => ({ k: 'err', rows: s.rows, alasan: s.alasan, err: pesanGalat(e) }))
    }
  }, [api, me.role])
  useEffect(() => { load() }, [load])

  // Persiapan berat hanya sekali per data (kelompok + teks pencarian); mengetik/mengganti filter hanya menyaring
  // Hanya Pra RO yang punya request (SRL) di sistem yang tampil; yang tidak punya muncul di panel "Perlu tindakan" (Admin Dept)
  const ada = useMemo(() => srlDiSistem(db), [db])
  const groups = useMemo(() => siapkan(kelompok(st.rows)).filter(g => ada.has(kunciSrl(g.pra))), [st.rows, ada])
  const sd = useMemo(() => (canImportMonitor(me.role) ? selisih({ rows: st.rows, db, sel, me, alasan: st.alasan }) : null), [st.rows, st.alasan, db, sel, me])
  const key = useDeferredValue(q)
  const depts = useMemo(() => [...new Set(groups.map(g => g.dept).filter(Boolean))].sort(), [groups])
  const srcs = useMemo(() => [...new Set(groups.map(g => g.src).filter(Boolean))].sort(), [groups])
  const prog = useMemo(() => {
    const c = {}
    groups.forEach(g => { c[g.prog] = (c[g.prog] || 0) + 1 })
    const urutan = [...PROGRESS.filter(p => c[p]), ...Object.keys(c).filter(p => !PROGRESS.includes(p))]
    return urutan.map(p => [p, c[p]])
  }, [groups])
  const nTahap = useMemo(() => groups.reduce((c, g) => ({ ...c, [g.tahap]: (c[g.tahap] || 0) + 1 }), {}), [groups])
  const nLate = useMemo(() => groups.filter(g => lewat(g)).length, [groups])
  const nMine = useMemo(() => groups.filter(g => (String(g.pemohon) + ' ' + String(g.req)).toLowerCase().includes(String(me.n || '\u0000').toLowerCase())).length, [groups, me.n])
  const t = useMemo(() => ({ today: TODAY, plus7: addDays(TODAY, 7), plus30: addDays(TODAY, 30) }), [])
  const l = useMemo(
    () => saring(groups, { q: katakunci(key), tf, pf, df, sf, uf, wf, mine, me: me.n }, t).sort(pengurut(so)),
    [groups, key, tf, pf, df, sf, uf, wf, mine, me.n, so, t]
  )
  const aktif = (df ? 1 : 0) + (sf ? 1 : 0) + (uf ? 1 : 0) + (wf ? 1 : 0) + (mine ? 1 : 0) + (pf ? 1 : 0) + (tf ? 1 : 0) + (key.trim() ? 1 : 0)
  const reset = () => { setTf(''); setQ(''); setPf(''); setDf(''); setSf(''); setUf(''); setWf(''); setMine(false) }
  useEffect(() => { setPage(0) }, [key, tf, pf, df, sf, uf, wf, mine, so, size, st.rows])
  const [vis, more] = useMore(l, 15)
  const hal = l.slice(page * size, page * size + size)
  const imported = useMemo(() => st.rows.reduce((a, r) => (r.imp_at > a.at ? { at: r.imp_at, by: r.imp_by } : a), { at: '', by: '' }), [st.rows])
  const toggle = p => setOpen(s => { const n = new Set(s); n.has(p) ? n.delete(p) : n.add(p); return n })

  const isiDok = canImportMonitor(me.role) && api && api.dokSet ? (g, x) => setDok({ g, x }) : null

  if (st.k == 'off') return <><Hd t="Monitoring" /><Empty>Monitoring hanya tersedia bila aplikasi terhubung ke Supabase.</Empty></>
  const m = imported.at ? minsAgo(imported.at) : Infinity
  const selects = (
    <>
      <label>Departemen RO
        <select value={df} onChange={e => setDf(e.target.value)}>
          <option value="">Semua</option>
          {depts.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
      </label>
      <label>Source
        <select value={sf} onChange={e => setSf(e.target.value)}>
          <option value="">Semua</option>
          {srcs.map(x => <option key={x} value={x}>{x}</option>)}
        </select>
      </label>
      <label>Prioritas
        <select value={uf} onChange={e => setUf(e.target.value)}>
          <option value="">Semua</option>
          <option value="urgent">Urgent</option>
          <option value="non">Non Urgent</option>
        </select>
      </label>
      <label>Tanggal butuh
        <select value={wf} onChange={e => setWf(e.target.value)}>
          {WAKTU.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </select>
      </label>
      <label>Urutkan
        <select value={so} onChange={e => setSo(e.target.value)}>
          {SORTS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </select>
      </label>
    </>
  )
  return (
    <>
      <MonHero s={groups.length ? `${fmt(groups.length)} Pra RO, ${fmt(st.rows.length)} baris barang dari laporan terakhir` : (canImportMonitor(me.role) ? 'Impor laporan Pra RO untuk melihat progresnya di sini.' : 'Belum ada data. Admin Dept akan mengimpor laporan Pra RO.')} />
      {imported.at ? (
        <div className="qad-banner stok-n mn-upd" role="status">
          <span className="mn-ui" aria-hidden="true"><Gi d="cal" s={26} /></span>
          <div>
            <b>Data diperbarui: {tglJam(imported.at)}</b> ({lalu(m)}){imported.by ? <>, oleh {imported.by}</> : null}
            {canImportMonitor(me.role) ? null : <><br />Data diimpor oleh Admin Dept.</>}
          </div>
        </div>
      ) : null}
      <div className="acts mn-acts" style={{ gridColumn: '1/-1' }}>
        {canImportMonitor(me.role) ? <button className="btn alt" onClick={() => setImp(true)}><Gi d="up" s={20} />Impor laporan Pra RO</button> : null}
        <button className="btn alt" onClick={load} disabled={st.k == 'load'}><Gi d="refresh" s={20} />{st.k == 'load' ? 'Memuat…' : 'Muat ulang'}</button>
        {l.length ? <button className="btn alt" onClick={() => { try { unduh(l) } catch { toast('Gagal membuat file unduhan.', true) } }}>Unduh hasil (CSV)<Gi d="down" s={20} /></button> : null}
      </div>
      {st.k == 'err' ? <div className="login-err" role="alert">{st.err}</div> : null}
      {sd ? <Selisih data={sd} api={api} onDone={() => { load(); muatMonitor(true) }} /> : null}
      {groups.length ? (
        <div className="mon-tahap" role="group" aria-label="Filter tahap">
          {[['', 'Total'], ...TAHAP].map(([k, n]) => (
            <button type="button" key={k || 'all'} aria-pressed={tf == k} onClick={() => setTf(tf == k ? '' : k)}>
              <small>{k ? n : <><Gi d="box" s={22} />{n}</>}</small><b>{fmt(k ? nTahap[k] || 0 : groups.length)}</b>
            </button>
          ))}
        </div>
      ) : null}
      {groups.length ? (
        <div className="mon-chips mn-fl" role="group" aria-label="Filter progress">
          <button type="button" className="chip" aria-pressed={!pf} onClick={() => setPf('')}><Gi d="list" s={20} />Semua ({fmt(groups.length)})</button>
          {nLate ? <button type="button" className="chip" aria-pressed={pf == 'late'} onClick={() => setPf(pf == 'late' ? '' : 'late')}><Gi d="cal" s={20} />Lewat tgl butuh ({fmt(nLate)})</button> : null}
          {prog.map(([p, n]) => <button type="button" key={p} className="chip" aria-pressed={pf == p} onClick={() => setPf(pf == p ? '' : p)}><Gi d={PI[p] || 'tag'} s={20} />{p} ({fmt(n)})</button>)}
          {nMine ? <button type="button" className="chip" aria-pressed={mine} onClick={() => setMine(v => !v)}><Gi d="user" s={20} />Milik saya ({fmt(nMine)})</button> : null}
        </div>
      ) : null}
      {wide ? (
        <div className="mon-bar">
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Cari No. Pra RO, No. RO, No. PO, barang, pemohon, keterangan" aria-label="Cari" />
          {selects}
        </div>
      ) : (
        <Filters q={q} setQ={setQ} placeholder="Cari No. Pra RO, barang, atau pemohon" active={(df ? 1 : 0) + (sf ? 1 : 0) + (uf ? 1 : 0) + (wf ? 1 : 0) + (so != 'mendesak' ? 1 : 0)}>{selects}</Filters>
      )}
      {groups.length ? (
        <div className="mon-res" role="status">
          <span>{aktif ? <>Menampilkan <b>{fmt(l.length)}</b> dari {fmt(groups.length)} Pra RO</> : <>{fmt(l.length)} Pra RO</>}</span>
          {aktif ? <button type="button" className="lnk" onClick={reset}>Reset filter</button> : null}
        </div>
      ) : null}
      {l.length
        ? wide
          ? <><Tabel list={hal} open={open} toggle={toggle} isiDok={isiDok} /><Pager total={l.length} page={page} size={size} setPage={setPage} setSize={setSize} /></>
          : vis.map(g => <Kartu key={g.pra} g={g} buka={open.has(g.pra)} toggle={() => toggle(g.pra)} isiDok={isiDok} />)
        : <Empty>{st.k == 'load' ? 'Memuat…' : groups.length ? <>Tidak ada Pra RO yang cocok. <button type="button" className="lnk" onClick={reset}>Reset filter</button></> : (canImportMonitor(me.role) ? 'Belum ada data. Impor laporan Pra RO dulu.' : 'Belum ada data. Admin Dept perlu mengimpor laporan Pra RO.')}</Empty>}
      {wide ? null : more}
      {dok && <DokSheet api={api} {...dok} onClose={() => setDok(null)} onDone={() => { setDok(null); load(); muatMonitor(true) }} />}
      {imp && <ImportSheet api={api} onClose={() => setImp(false)} onDone={() => { setImp(false); load(); muatMonitor(true) }} />}
    </>
  )
}
