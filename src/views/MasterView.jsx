import { useDeferredValue, useRef, useState, useMemo } from 'react'
import { useApp } from '../store'
import { Hd, Empty, Pill, useMore, Filters, AddBar } from '../components/ui'
import { Dialog } from '../components/Dialog'
import { cleanMaster, parseMaster, isBaru, bufDariClass, stokTerbaru, minsAgo, STOK_BARU_MENIT, fmtWaktu, agoLabel } from '../lib/utils'
import { readMasterFile, unduhTemplatMaster } from '../lib/masterFile'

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

function ImportSheet({ onClose }) {
  const { db, act } = useApp()
  const [t, setT] = useState('')
  const [file, setFile] = useState(null) // { name, rows } dari file Excel/CSV; null = pakai teks tempel
  const [reading, setReading] = useState(false)
  const [ferr, setFerr] = useState('')
  const run = useRef(0)
  const rows = file ? file.rows : parseMaster(t)
  const bad = rows.filter(r => r.err)
  const good = rows.filter(r => !r.err)
  const exist = new Set(db.M.map(m => m.k))
  const ubah = good.filter(r => exist.has(r.k)).length
  const kebanyakan = good.length > 3000
  const adaStokDiFile = good.some(r => 'stok' in r)
  const stokAt = stokTerbaru(db.M)
  const barusan = adaStokDiFile && stokAt && minsAgo(stokAt) < STOK_BARU_MENIT // stok baru diimpor: kemungkinan impor ganda
  const go = async () => { if (await act('importMaster', good)) onClose() } // hanya baris valid yang dikirim
  const onFile = async e => {
    const f = e.target.files && e.target.files[0]
    e.target.value = '' // file yang sama boleh dipilih lagi
    if (!f) return
    const my = ++run.current
    setFerr(''); setFile(null); setReading(true)
    const p = await readMasterFile(f)
    if (my !== run.current) return
    setReading(false)
    if (p.err) { setFerr(p.err); return }
    setFile({ name: f.name, rows: p.rows })
  }
  const ketik = v => { run.current++; setReading(false); setFile(null); setFerr(''); setT(v) }
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <Dialog label="Impor master item">
        <h2>Impor master item</h2>
        <p className="mut" style={{ margin: '0 0 8px' }}>
          Pilih file Excel (.xlsx, .xls, .csv) atau tempel dari Excel. Kode yang sudah ada diperbarui, maksimal 3000 baris sekali impor.
        </p>
        <details className="imp-fmt">
          <summary>Format kolom</summary>
          <p className="mut">
            Dengan baris judul (dikenali otomatis): <b>Part No, Description, UOM, Class, Lead Days, Stock</b>. Buffer dan konsinyasi diturunkan dari Class.
            Kolom <b>Stock</b> atau <b>Qty</b> (opsional) mengisi menu Stock beserta waktu pembaruannya; baris tanpa stok tidak mengubah stok lama.
            Tanpa judul, urutan kolom: <b>Kode, Nama, Satuan, Buffer, Konsinyasi, Lead time (hari), Class, Stock</b> (Buffer/Konsinyasi isi 1 atau 0, boleh Ya/Tidak).
          </p>
        </details>
        <p style={{ margin: '0 0 8px' }}>
          <button type="button" className="btn alt" onClick={() => unduhTemplatMaster()}>Unduh templat Excel</button>
        </p>
        <div className="f">
          {stokAt ? (
            <div className={'qad-banner ' + (barusan ? 't-warn' : 't-info')} role={barusan ? 'alert' : 'note'}>
              Stok terakhir diperbarui {fmtWaktu(stokAt)} ({agoLabel(stokAt)}).
              {barusan ? ' File ini juga berisi stok, dan baru saja diimpor. Pastikan memang perlu mengimpor lagi.' : ''}
            </div>
          ) : null}
          <label className="btn alt qad-pick" aria-disabled={reading ? 'true' : undefined}>
            {file ? 'Pilih file lain' : 'Pilih file Excel'}
            <input className="qad-file" type="file" accept=".xlsx,.xls,.csv" onChange={onFile} disabled={reading} aria-label="File master item" />
          </label>
          {reading ? <p role="status" className="mut">Membaca file…</p> : null}
          {file ? <p className="qad-name">{file.name}</p> : null}
          {ferr ? <div className="login-err" role="alert">{ferr}</div> : null}
          <textarea rows={file ? 2 : 8} value={file ? '' : t} onChange={e => ketik(e.target.value)} disabled={!!file} placeholder={file ? 'Data dibaca dari file. Pilih file lain untuk mengganti.' : 'BRG-204\tBearing 6204\tPcs\t1\t0\t7'} aria-label="Data master item" />
          {rows.length ? (
            <div role="status">
              <Pill t="t-ok">{good.length - ubah} baru</Pill>{' '}
              {ubah ? <Pill t="t-info">{ubah} diperbarui</Pill> : null}{' '}
              {bad.length ? <Pill t="t-bad">{bad.length} bermasalah</Pill> : null}
            </div>
          ) : null}
          {bad.slice(0, 5).map((r, n) => <div key={n} className="hint">{r.k || '(tanpa kode)'}: {r.err}</div>)}
          {bad.length > 5 ? <div className="hint">dan {bad.length - 5} baris lain bermasalah.</div> : null}
          {kebanyakan ? <div className="hint">Terlalu banyak: {good.length} baris valid, maksimal 3000 sekali impor. Bagi file menjadi beberapa bagian.</div> : null}
        </div>
        <div className="acts">
          <button className="btn grow" disabled={!good.length || kebanyakan || reading} onClick={go}>
            {good.length ? `Impor ${good.length} item` : 'Impor'}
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
