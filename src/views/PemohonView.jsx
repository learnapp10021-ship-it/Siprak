import { useDeferredValue, useMemo, useRef, useState } from 'react'
import { useApp } from '../store'
import { Hd, Empty, Pill, useMore, Filters, AddBar, Confirm } from '../components/ui'
import { Dialog } from '../components/Dialog'
import { D, parsePemohon, parsePemohonRows, pmAktif, pmKey, samaDept } from '../lib/utils'
import { readSheets, cellStr, MAX_ROWS } from '../lib/qad'
import { buildTemplatePemohon, downloadBytes } from '../lib/storage'

function PemohonSheet({ item, onClose }) {
  const { act, me } = useApp()
  const nw = !item
  const [id, setId] = useState(item ? item.id : '')
  const [n, setN] = useState(item ? item.n : '')
  const idRef = useRef(null)
  const save = async () => {
    const ok = nw
      ? await act('savePemohon', { mode: 'new', id, n, me })
      : await act('savePemohon', { mode: 'edit', id: item.id, n, me })
    if (!ok) return
    if (nw) { // tambah: dialog tetap terbuka supaya bisa langsung input pemohon berikutnya
      setId(''); setN('')
      idRef.current && idRef.current.focus()
    } else onClose()
  }
  const enter = e => { if (e.key === 'Enter') { e.preventDefault(); save() } }
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <Dialog label={nw ? 'Tambah pemohon' : 'Ubah pemohon'}>
        <h2>{nw ? 'Tambah pemohon' : 'Ubah pemohon'}</h2>
        <div className="f">
          <label>ID pemohon
            <input ref={idRef} autoFocus={nw} onKeyDown={enter} value={id} disabled={!nw} onChange={e => setId(e.target.value)} placeholder="Contoh: MT-007 atau NIK" autoCapitalize="characters" maxLength={30} />
          </label>
          <label>Nama pemohon
            <input onKeyDown={enter} value={n} onChange={e => setN(e.target.value)} placeholder="Nama lengkap" maxLength={80} />
          </label>
          {!nw ? <p className="hint mut">ID tidak bisa diubah karena dipakai di request dan serah terima. Yang bisa diubah hanya nama.</p> : null}
        </div>
        <div className="acts">
          <button className="btn grow" onClick={save}>Simpan</button>
          <button className="btn alt" onClick={onClose}>Batal</button>
        </div>
      </Dialog>
    </>
  )
}

export function PemohonImportSheet({ onClose }) {
  const { db, act, me } = useApp()
  const [t, setT] = useState('')
  const [fr, setFr] = useState(null) // { name, rows } hasil baca file Excel
  const [fe, setFe] = useState('')
  const [busy, setBusy] = useState(false)
  const rows = useMemo(() => (fr ? fr.rows : parsePemohon(t)), [fr, t])
  const bad = rows.filter(r => r.err)
  const good = rows.filter(r => !r.err)
  const exist = useMemo(() => new Set((db.PM || []).map(p => pmKey(p.id))), [db.PM])
  const ubah = good.filter(r => exist.has(pmKey(r.id))).length
  const onFile = async e => {
    const f = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!f) return
    setFe(''); setFr(null); setBusy(true)
    try {
      const sheets = await readSheets(f)
      let pick = null
      for (const sh of sheets) {
        if (/^petunjuk$/i.test(sh.name)) continue // sheet petunjuk dari template
        const r = parsePemohonRows(sh.rows.map(x => x.map(cellStr)))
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
  const go = async () => {
    setBusy(true)
    for (let i = 0; i < good.length; i += MAX_ROWS) {
      const part = good.slice(i, i + MAX_ROWS).map(r => ({ id: r.id, n: r.n }))
      if (!(await act('importPemohon', part, me))) { setBusy(false); return }
    }
    setBusy(false)
    onClose()
  }
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <Dialog label="Impor pemohon">
        <h2>Impor pemohon</h2>
        <p className="mut" style={{ margin: '0 0 8px' }}>
          Tempel dari Excel dengan dua kolom: <b>ID, Nama</b> (satu pemohon per baris), atau pilih file Excel/CSV. Baris judul dikenali otomatis.
          ID yang sudah ada diperbarui namanya dan diaktifkan kembali bila nonaktif.
        </p>
        <div className="f">
          <label className="btn alt qad-pick" aria-disabled={busy ? 'true' : undefined}>
            {fr ? 'Pilih file lain' : 'Pilih file Excel'}
            <input className="qad-file" type="file" accept=".xlsx,.xls,.csv" onChange={onFile} disabled={busy} />
          </label>
          <button type="button" className="btn alt" disabled={busy} onClick={async () => downloadBytes(await buildTemplatePemohon(), 'template-impor-pemohon.xlsx')}>Unduh template Excel</button>
          {fr ? <p className="qad-name">{fr.name}, {fr.rows.length} baris terbaca. <button type="button" className="chip" onClick={() => { setFr(null); setFe('') }}>Pakai tempel teks</button></p> : null}
          {fe ? <div className="login-err" role="alert">{fe}</div> : null}
          {!fr ? <textarea rows="7" value={t} onChange={e => setT(e.target.value)} placeholder={'atau tempel di sini:\nMT-007\tGunawan Setiadi\nMT-008\tHendri Saputra'} aria-label="Data pemohon" /> : null}
          {rows.length ? (
            <div role="status">
              <Pill t="t-ok">{good.length - ubah} baru</Pill>{' '}
              {ubah ? <Pill t="t-info">{ubah} sudah ada</Pill> : null}{' '}
              {bad.length ? <Pill t="t-bad">{bad.length} bermasalah</Pill> : null}
            </div>
          ) : null}
          {bad.slice(0, 5).map((r, i) => <div key={i} className="hint">{r.id || '(tanpa ID)'}: {r.err}</div>)}
          {bad.length > 5 ? <div className="hint">dan {bad.length - 5} baris lain bermasalah.</div> : null}
        </div>
        <div className="acts">
          <button className="btn grow" disabled={!good.length || busy} onClick={go}>
            {busy ? 'Memproses…' : good.length ? `Impor ${good.length} pemohon` : 'Impor'}
          </button>
          <button className="btn alt" onClick={onClose}>{nw ? 'Selesai' : 'Batal'}</button>
        </div>
      </Dialog>
    </>
  )
}

// Request lama yang dibuat sebelum ada pilihan pemohon: isi nama pemohonnya sekaligus.
function IsiLama({ aktif }) {
  const { db, sel, me, act } = useApp()
  const kosong = useMemo(
    () => db.R.filter(r => !r.pemohon && r.st != 'Draft' && samaDept(sel.user(r.by)?.dept, me.dept)).sort((a, b) => (a.tgl < b.tgl ? 1 : -1)),
    [db.R, sel, me.dept],
  )
  const [pilih, setPilih] = useState(() => new Set())
  const [pm, setPm] = useState('')
  const [busy, setBusy] = useState(false)
  const [vis, more] = useMore(kosong, 15)
  if (!kosong.length) return null
  const ada = kosong.filter(r => pilih.has(r.id)).length
  const toggle = id => setPilih(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const semua = ada == kosong.length
  const ringkas = r => {
    const it = db.I.filter(i => i.req == r.id)
    return it.length ? sel.mi(it[0].kode).n + (it.length > 1 ? ` dan ${it.length - 1} barang lain` : '') : 'Tanpa barang'
  }
  const go = async () => {
    setBusy(true)
    const ok = await act('isiPemohon', { ids: kosong.filter(r => pilih.has(r.id)).map(r => r.id), pemohon: pm, me })
    setBusy(false)
    if (ok !== false) setPilih(new Set())
  }
  return (
    <section className="pm-lama" aria-label="Request belum ada pemohon">
      <h3>Request belum ada pemohon ({kosong.length})</h3>
      <p className="mut">Request ini dibuat sebelum ada pilihan pemohon, jadi tampil dengan nama akun bersama. Pilih request, pilih pemohon, lalu Isi pemohon.</p>
      <label className="pm-all"><input type="checkbox" checked={semua} onChange={() => setPilih(semua ? new Set() : new Set(kosong.map(r => r.id)))} /> Pilih semua ({kosong.length})</label>
      {vis.map(r => (
        <label key={r.id} className="row pm-l">
          <input type="checkbox" checked={pilih.has(r.id)} onChange={() => toggle(r.id)} />
          <span><b>{r.id}</b> <small className="mut">{D(r.tgl)}, {r.st}</small><br /><small>{ringkas(r)}</small></span>
        </label>
      ))}
      {more}
      <div className="acts pm-go">
        <select value={pm} onChange={e => setPm(e.target.value)} aria-label="Pemohon untuk request terpilih">
          <option value="">Pilih pemohon</option>
          {aktif.map(p => <option key={p.id} value={p.id}>{p.n} ({p.id})</option>)}
        </select>
        <button className="btn grow" disabled={!ada || !pm || busy} onClick={go}>{busy ? 'Memproses…' : `Isi pemohon (${ada})`}</button>
      </div>
    </section>
  )
}

export function VPmh() {
  const { db, me, act } = useApp()
  const [q, setQ] = useState('')
  const [st, setSt] = useState('') // '' semua | 'aktif' | 'nonaktif'
  const [ed, setEd] = useState(null) // null | 'new' | pemohon
  const [imp, setImp] = useState(false)
  const all = useMemo(() => (db.PM || []).filter(p => samaDept(p.dept, me.dept)), [db.PM, me.dept])
  const pakai = useMemo(() => {
    const u = {}
    db.R.forEach(r => { if (r.pemohon) u[r.pemohon] = (u[r.pemohon] || 0) + 1 })
    return u
  }, [db.R, db.SR])
  const dipakai = p => !!pakai[p.id] || (db.SR || []).some(s => s.to == p.id)
  const key = useDeferredValue(q).trim().toLowerCase()
  const l = all
    .filter(p => (!st || (st == 'aktif') == pmAktif(p)) && (!key || (p.id + ' ' + p.n).toLowerCase().includes(key)))
    .sort((a, b) => a.n.localeCompare(b.n, 'id'))
  const [vis, more] = useMore(l, 30)
  const nAktif = all.filter(pmAktif).length
  return (
    <>
      <Hd t="Pemohon" s={`${nAktif} aktif dari ${all.length} pemohon ${me.dept}. Pemohon dipilih di form request. Yang nonaktif tidak muncul di pilihan, request lama tetap menampilkan namanya.`} />
      <AddBar onClick={() => setEd('new')}>+ Tambah pemohon</AddBar>
      <Filters q={q} setQ={setQ} placeholder="Cari nama atau ID pemohon" active={st ? 1 : 0}>
        <label>Status
          <select value={st} onChange={e => setSt(e.target.value)}>
            <option value="">Semua</option>
            <option value="aktif">Aktif</option>
            <option value="nonaktif">Nonaktif</option>
          </select>
        </label>
      </Filters>
      <div className="acts" style={{ gridColumn: '1/-1' }}>
        <button className="btn alt" onClick={() => setImp(true)}>Impor banyak (tempel dari Excel)</button>
      </div>
      {l.length ? vis.map(p => {
        const on = pmAktif(p)
        const n = db.R.filter(r => r.pemohon == p.id).length
        return (
          <div key={p.id} className="row pm-row">
            <button className="urow" onClick={() => setEd(p)} aria-label={'Ubah ' + p.n}>
              <span><b>{p.n}</b><br /><small className="mut">{p.id}</small></span>
              <span>{on ? <Pill t="t-ok">Aktif</Pill> : <Pill t="t-bad">Nonaktif</Pill>}<br /><small className="mut">{n ? n + ' request' : 'Belum dipakai'}</small></span>
            </button>
            <div className="acts">
              <button className="btn alt" onClick={() => act('savePemohon', { mode: 'edit', id: p.id, aktif: !on, me })}>{on ? 'Nonaktifkan' : 'Aktifkan'}</button>
              {!dipakai(p) ? <Confirm className="btn alt" onConfirm={() => act('hapusPemohon', { id: p.id, me })}>Hapus</Confirm> : null}
            </div>
          </div>
        )
      }) : <Empty>{all.length ? 'Tidak ada pemohon yang cocok.' : 'Belum ada pemohon. Tambah satu per satu atau impor dari Excel.'}</Empty>}
      {more}
      <IsiLama aktif={all.filter(pmAktif).sort((a, b) => a.n.localeCompare(b.n, 'id'))} />
      {ed && <PemohonSheet key={ed == 'new' ? 'new' : ed.id} item={ed == 'new' ? null : ed} onClose={() => setEd(null)} />}
      {imp && <PemohonImportSheet onClose={() => setImp(false)} />}
    </>
  )
}
