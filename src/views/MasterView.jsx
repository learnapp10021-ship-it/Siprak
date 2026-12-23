import { useDeferredValue, useState, useMemo } from 'react'
import { useApp } from '../store'
import { Hd, Empty, Pill, useMore, Filters, AddBar } from '../components/ui'
import { Dialog } from '../components/Dialog'
import { StokWaktu } from '../components/StokWaktu'
import { cleanMaster, parseMaster, parseMasterRows, isBaru, bufDariClass, gabungStok } from '../lib/utils'
import { readSheets, cellStr, MAX_ROWS } from '../lib/qad'

const NEW = { k: '', n: '', sat: '', buf: '0', kons: '0', lead: '3', cls: '' }
const CLASSES = ['BUFFER STOCK', 'NO-BUFFER STOCK', 'KONSINYASI', 'JASA']

function ItemSheet({ item, sats, onClose }) {
  const { act } = useApp()
  const nw = !item
  const [f, setF] = useState(item || NEW)
  const set = (k, v) => setF(s => ({ ...s, [k]: v }))
  const baru = !nw && isBaru(item.k) // item baru: masih memakai kode sementara NEW-xxxx
  const artikel = baru && f.k.trim() && !isBaru(f.k.trim().toUpperCase())
  const setCls = v => setF(s => ({ ...s, cls: v.toUpperCase(), ...(CLASSES.includes(v.toUpperCase()) ? bufDariClass(v) : {}) }))
  const save = async () => {
    // Kode sementara diganti article number: semua request yang memakainya ikut berganti
    if (artikel) { if (await act('isiArticle', { from: item.k, to: f.k, n: f.n, sat: f.sat, buf: f.buf, kons: f.kons, lead: f.lead, cls: f.cls })) onClose(); return }
    if (await act('saveMaster', { mode: nw ? 'new' : 'edit', f: baru ? { ...f, k: item.k } : f })) onClose()
  }
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <Dialog label={nw ? 'Tambah item' : 'Ubah item'}>
        <h2>{nw ? 'Tambah item' : 'Ubah item'}</h2>
        <div className="f">
          {baru ? (
            <div className="qad-banner t-warn" role="note">
              Item baru, belum ada article number. Isi article number di bawah setelah kodenya dibuat; request dan SRL yang memakai {item.k} ikut berganti.
              {item.spek ? <><br />Spek/Type: {item.spek}</> : null}
            </div>
          ) : null}
          <label>{baru ? 'Article number' : 'Kode item'}
            <input value={baru ? (isBaru(f.k) ? '' : f.k) : f.k} disabled={!nw && !baru} onChange={e => set('k', e.target.value.toUpperCase())} placeholder={baru ? 'Isi bila sudah dibuat (kode sementara: ' + item.k + ')' : 'Contoh: BRG-204'} autoCapitalize="characters" inputMode={baru ? 'numeric' : undefined} />
          </label>
          <label>Nama item<input value={f.n} onChange={e => set('n', e.target.value)} /></label>
          <div className="grid">
            <label>Satuan
              <input list="sat-dl" value={f.sat} onChange={e => set('sat', e.target.value)} placeholder="Pcs, Box, Kg" />
              <datalist id="sat-dl">{sats.map(s => <option key={s} value={s} />)}</datalist>
            </label>
            <label>Lead time (hari)
              <input type="number" inputMode="numeric" min="0" step="1" value={f.lead} onChange={e => set('lead', e.target.value)} />
            </label>
          </div>
          <label>Class (jenis stok)
            <input list="cls-dl" value={f.cls || ''} onChange={e => setCls(e.target.value)} placeholder="BUFFER STOCK, NO-BUFFER STOCK, ..." autoCapitalize="characters" />
            <datalist id="cls-dl">{CLASSES.map(c => <option key={c} value={c} />)}</datalist>
          </label>
          <label className="chk"><input type="checkbox" checked={f.buf == '1'} onChange={e => set('buf', e.target.checked ? '1' : '0')} />Barang buffer (tanggal pakai opsional)</label>
          <label className="chk"><input type="checkbox" checked={f.kons == '1'} onChange={e => set('kons', e.target.checked ? '1' : '0')} />Barang konsinyasi</label>
        </div>
        <div className="acts">
          <button className="btn grow" onClick={save}>Simpan</button>
          <button className="btn alt" onClick={onClose}>Batal</button>
        </div>
      </Dialog>
    </>
  )
}

export function ImportSheet({ onClose }) {
  const { db, act } = useApp()
  const [t, setT] = useState('')
  const [fr, setFr] = useState(null) // { name, rows } hasil baca file Excel
  const [fe, setFe] = useState('')
  const [busy, setBusy] = useState(false)
  const rows = useMemo(() => (fr ? fr.rows : parseMaster(t)), [fr, t])
  const bad = rows.filter(r => r.err)
  const good = rows.filter(r => !r.err)
  const exist = useMemo(() => new Set(db.M.map(m => m.k)), [db.M])
  const ubah = good.filter(r => exist.has(r.k)).length
  const onFile = async e => {
    const f = e.target.files && e.target.files[0]
    e.target.value = '' // file yang sama boleh dipilih lagi
    if (!f) return
    setFe(''); setFr(null); setBusy(true)
    try {
      const sheets = await readSheets(f)
      // sheet pertama yang punya judul kolom master (Part No/Kode, Description/Nama, UOM/Satuan); bila tak ada, sheet pertama berisi
      let pick = null
      for (const sh of sheets) {
        const r = parseMasterRows(sh.rows.map(x => x.map(cellStr)))
        if (r.some(x => !x.err)) { pick = { name: f.name, rows: r }; break }
        if (r.length && !pick) pick = { name: f.name, rows: r }
      }
      if (!pick) setFe('File kosong atau tidak ada baris yang terbaca.')
      else setFr(pick)
    } catch {
      setFe('File tidak bisa dibaca. Pakai file .xlsx, .xls, atau .csv.')
    }
    setBusy(false)
  }
  const reset = () => { setFr(null); setFe('') }
  // Server menerima maksimal 3000 baris per kiriman: file besar dikirim bertahap (tiap bagian transaksi sendiri)
  const go = async () => {
    setBusy(true)
    for (let i = 0; i < good.length; i += MAX_ROWS) {
      if (!(await act('importMaster', good.slice(i, i + MAX_ROWS)))) { setBusy(false); return }
    }
    setBusy(false)
    onClose()
  }
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <Dialog label="Impor master item">
        <h2>Impor master item</h2>
        <p className="mut" style={{ margin: '0 0 8px' }}>
          Pilih file Excel (.xlsx, .xls, .csv) atau tempel dari Excel di kotak bawah. Baris judul dikenali otomatis, mis. <b>Part No, Description, UOM, Class, Lead Days, Stok, Dept</b> (format Stock_Sparepart):
          buffer dan konsinyasi diturunkan dari Class. Tanpa judul, urutan kolom: <b>Kode, Nama, Satuan, Buffer, Konsinyasi, Lead time (hari), Class</b>
          (Buffer/Konsinyasi isi 1 atau 0, boleh Ya/Tidak). Kode yang sudah ada diperbarui.
        </p>
        <StokWaktu M={gabungStok(db.M, db.ST)} mode="impor" />
        <div className="f">
          <label className="btn alt qad-pick" aria-disabled={busy ? 'true' : undefined}>
            {fr ? 'Pilih file lain' : 'Pilih file Excel'}
            <input className="qad-file" type="file" accept=".xlsx,.xls,.csv" onChange={onFile} disabled={busy} />
          </label>
          {fr ? <p className="qad-name">{fr.name}, {fr.rows.length} baris terbaca. <button type="button" className="chip" onClick={reset}>Pakai tempel teks</button></p> : null}
          {fe ? <div className="login-err" role="alert">{fe}</div> : null}
          {!fr ? <textarea rows="6" value={t} onChange={e => setT(e.target.value)} placeholder={'atau tempel di sini:\nBRG-204\tBearing 6204\tPcs\t1\t0\t7'} aria-label="Data master item" /> : null}
          {rows.length ? (
            <div role="status">
              <Pill t="t-ok">{good.length - ubah} baru</Pill>{' '}
              {ubah ? <Pill t="t-info">{ubah} diperbarui</Pill> : null}{' '}
              {bad.length ? <Pill t="t-bad">{bad.length} bermasalah</Pill> : null}
              {good.length > MAX_ROWS ? <div className="hint mut">{good.length} baris akan dikirim bertahap, {MAX_ROWS} baris per bagian.</div> : null}
            </div>
          ) : null}
          {bad.slice(0, 5).map((r, n) => <div key={n} className="hint">{r.k || '(tanpa kode)'}: {r.err}</div>)}
          {bad.length > 5 ? <div className="hint">dan {bad.length - 5} baris lain bermasalah.</div> : null}
        </div>
        <div className="acts">
          <button className="btn grow" disabled={!good.length || busy} onClick={go}>
            {busy ? 'Memproses…' : good.length ? `Impor ${good.length} item` : 'Impor'}
          </button>
          <button className="btn alt" onClick={onClose}>Batal</button>
        </div>
      </Dialog>
    </>
  )
}

export function VMst() {
  const { db } = useApp()
  const [q, setQ] = useState('')
  const [sat, setSat] = useState('')
  const [ed, setEd] = useState(null) // null | 'new' | item
  const [imp, setImp] = useState(false)
  const use = useMemo(() => {
    const u = {}
    db.I.forEach(i => { u[i.kode] = (u[i.kode] || 0) + 1 })
    return u
  }, [db.I])
  const sats = useMemo(() => [...new Set(db.M.map(m => m.sat))].sort(), [db.M])
  const key = useDeferredValue(q).trim().toLowerCase()
  const l = db.M.filter(m => (!sat || m.sat == sat) && (!key || (m.k + ' ' + m.n).toLowerCase().includes(key)))
  const [vis, more] = useMore(l, 20)
  const tanpa = db.M.filter(m => isBaru(m.k))
  return (
    <>
      <Hd t="Master item" s={db.M.length + ' item. Ketuk untuk mengubah. Kode tidak bisa diubah karena dipakai di request.'} />
      <StokWaktu M={gabungStok(db.M, db.ST)} />
      <AddBar onClick={() => setEd('new')}>+ Tambah item</AddBar>
      <Filters q={q} setQ={setQ} placeholder="Cari kode atau nama barang" active={sat ? 1 : 0}>
        <label>Satuan
          <select value={sat} onChange={e => setSat(e.target.value)}>
            <option value="">Semua</option>
            {sats.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      </Filters>
      <div className="acts" style={{ gridColumn: '1/-1' }}>
        <button className="btn alt" onClick={() => setImp(true)}>Impor dari Excel</button>
      </div>
      {tanpa.length ? (
        <div className="row baru-box" role="region" aria-label="Item belum ada article number">
          <b>Belum ada article number ({tanpa.length})</b>
          <p className="mut" style={{ margin: '4px 0 8px' }}>Item baru dari request. Ketuk untuk mengisi article number setelah kodenya dibuat.</p>
          {tanpa.map(m => (
            <button key={m.k} className="urow" onClick={() => setEd(m)}>
              <span><b>{m.n}</b><br /><small className="mut">{m.k}{m.spek ? ', ' + m.spek : ''}, {m.sat}</small></span>
              <span><Pill t="t-warn">Isi article</Pill><br /><small className="mut">{use[m.k] ? 'Dipakai di ' + use[m.k] + ' request' : 'Belum dipakai'}</small></span>
            </button>
          ))}
        </div>
      ) : null}
      {l.length ? vis.map(m => (
        <button key={m.k} className="urow" onClick={() => setEd(m)}>
          <span><b>{m.n}</b><br /><small className="mut">{m.k}, {m.sat}, lead {m.lead} hari</small></span>
          <span>
            {isBaru(m.k) ? <><Pill t="t-warn">Belum ada article</Pill>{' '}</> : null}<Pill t="t-info">{m.buf == '1' ? 'Buffer' : 'Non buffer'}</Pill>{m.kons == '1' ? <> <Pill t="t-vio">Konsinyasi</Pill></> : null}<br />
            <small className="mut">{use[m.k] ? 'Dipakai di ' + use[m.k] + ' request' : 'Belum dipakai'}</small>
          </span>
        </button>
      )) : <Empty>{db.M.length ? 'Tidak ada item yang cocok.' : 'Master item masih kosong. Tambah satu per satu atau impor dari Excel.'}</Empty>}
      {more}
      {ed && <ItemSheet key={ed == 'new' ? 'new' : ed.k} item={ed == 'new' ? null : ed} sats={sats} onClose={() => setEd(null)} />}
      {imp && <ImportSheet onClose={() => setImp(false)} />}
    </>
  )
}
