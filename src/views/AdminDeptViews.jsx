import { useDeferredValue, useState } from 'react'
import { useApp } from '../store'
import { Hd, Confirm, Empty, Pill, ReqCard, TabStatus, useMore } from '../components/ui'
import { CekSrl, useMonitorIdx } from '../components/CekSrl'
import { Dialog } from '../components/Dialog'
import { cocokkan } from '../lib/cocok'
import { D, TODAY, days, sum } from '../lib/utils'
import { useMedia } from '../lib/useMedia'

// Menahan satu barang: alasan diisi di dialog, jadi daftar tidak penuh kotak alasan
function TahanSheet({ i, onClose }) {
  const { sel, act } = useApp()
  const [a, setA] = useState('')
  const m = sel.mi(i.kode)
  const simpan = async e => {
    e.preventDefault()
    if (await act('tahan', i.id, a.trim())) onClose()
  }
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <Dialog label="Tahan barang">
        <h2>Tahan barang</h2>
        <p className="mut">{m.n}, {i.qty} {m.sat} untuk {sel.pemohonName(sel.RQ(i.req))}. Barang tidak ikut ERO sampai dilepas.</p>
        <form onSubmit={simpan}>
          <div className="f"><label>Alasan<input value={a} onChange={e => setA(e.target.value)} placeholder="Contoh: menunggu ukuran dari teknisi" /></label></div>
          <div className="acts">
            <button type="button" className="btn alt" onClick={onClose}>Batal</button>
            <button type="submit" className="btn grow" disabled={!a.trim()}>Tahan</button>
          </div>
        </form>
      </Dialog>
    </>
  )
}

// Keadaan satu barang di pool: label pendek, keterangan panjang di bawahnya
const keadaan = i =>
  i.tahan ? ['t-warn', 'Ditahan', i.alasan]
    : i.alasan ? ['t-warn', /^Dikeluarkan /.test(i.alasan) ? 'Dikembalikan' : 'Catatan', i.alasan.replace(/^Dikeluarkan /, 'oleh ')]
      : i.datang < TODAY ? ['t-bad', 'Terlewat', '']
        : ['', 'Siap', '']

// Isian nomor SRL, sama untuk HP dan desktop
function IsiSrl({ no, setNo, ro, setRo, est, setEst, ready }) {
  return (
    <>
      <label>No. SRL dari ERO<input id="po-srl" value={no} onChange={e => setNo(e.target.value)} placeholder="SRL-2611-003" autoComplete="off" /></label>
      <CekPool no={no} items={ready} />
      <div className="po-2">
        <label>No. RO (opsional)<input value={ro} onChange={e => setRo(e.target.value)} placeholder="Nomor RO" /></label>
        <label>Estimasi datang (opsional)<input type="date" min={TODAY} value={est} onChange={e => setEst(e.target.value)} />{est ? <small className="mut">{D(est)}</small> : null}</label>
      </div>
    </>
  )
}

// Bawa kolom nomor SRL ke tengah layar (tidak tertutup tombol bawah), lalu buka papan ketik
const keNomor = () => {
  const el = document.getElementById('po-srl')
  el?.scrollIntoView?.({ block: 'center' })
  el?.focus({ preventScroll: true })
}

// HP: satu daftar untuk dicentang sekaligus dibaca saat mengisi ERO. Barang yang sama digabung dengan total qty.
function PoolHp({ groups, p, off, flip, ready, isi, setTahan, simpan }) {
  const { sel, act } = useApp()
  const held = p.filter(i => i.tahan)
  const Baris = ({ i, banyak }) => {
    const m = sel.mi(i.kode), who = sel.pemohonName(sel.RQ(i.req)), [c, l, k] = keadaan(i)
    return (
      <li className="po-i">
        <label>
          <input type="checkbox" checked={!off.includes(i.id)} onChange={() => flip(i.id)} aria-label={'Ikut SRL: ' + who + ', ' + m.n} />
          <span>
            {banyak ? null : <b>{m.n}</b>}
            <small className="mut">{banyak ? '' : i.kode + ' · '}{who}</small>
            <small className="mut">{i.req} · <span className={i.datang < TODAY ? 't-bad-tx' : ''}>{i.datang < TODAY ? 'terlewat' : 'butuh'} {D(i.datang)}</span></small>
          </span>
          <b className="po-q">{i.qty} {m.sat}</b>
          {k ? <small className="po-k"><Pill t={c}>{l}</Pill> {k}</small> : null}
        </label>
        <button type="button" className="lnk" onClick={() => setTahan(i)} aria-label={'Tahan ' + m.n + ', ' + who}>Tahan</button>
      </li>
    )
  }
  const siap = groups.map(([k, a]) => [k, a.filter(i => !i.tahan)]).filter(([, a]) => a.length)
  return (
    <div className="po">
      <h3 className="stp-h"><i aria-hidden="true">1</i>Input barang ini ke ERO</h3>
      <p className="mut po-c">{ready.length} dipilih dari {p.length} request. Hapus centang bila belum mau diproses.</p>
      {siap.length ? (
        <div className="row po-l">
          {siap.map(([k, a]) => a.length > 1 ? (
            <section key={k}>
              <div className="po-g"><span><b>{sel.mi(k).n}</b><small className="mut">{k}</small></span><b className="po-q">Total {sum(a.filter(i => !off.includes(i.id)), i => i.qty)} {sel.mi(k).sat}</b></div>
              <ul>{a.map(i => <Baris key={i.id} i={i} banyak />)}</ul>
            </section>
          ) : <ul key={k}><Baris i={a[0]} /></ul>)}
        </div>
      ) : <Empty>Semua request sedang ditahan.</Empty>}
      {held.length ? (
        <details className="row po-h">
          <summary>Ditahan ({held.length})</summary>
          <ul>
            {held.map(i => (
              <li key={i.id}>
                <span><b>{sel.mi(i.kode).n}</b><small className="mut">{sel.pemohonName(sel.RQ(i.req))} · {i.req} · {i.qty} {sel.mi(i.kode).sat}</small><small>{i.alasan}</small></span>
                <button type="button" className="lnk" onClick={() => act('lepas', i.id)} aria-label={'Lepas ' + sel.mi(i.kode).n}>Lepas</button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {siap.length ? (
        <>
          <h3 className="stp-h"><i aria-hidden="true">2</i>Isi nomor SRL yang keluar</h3>
          <div className="row"><div className="f"><IsiSrl {...isi} ready={ready} /></div></div>
          <div className="fbar" role="group" aria-label="Simpan SRL">
            {/* Nomor belum diisi: tombol membawa ke kolomnya, bukan menampilkan galat */}
            <button type="button" className="btn" disabled={!ready.length} onClick={() => (isi.no.trim() ? simpan() : keNomor())}>
              {isi.no.trim() || !ready.length ? 'Simpan SRL' : 'Isi nomor SRL'} ({ready.length} request)
            </button>
          </div>
        </>
      ) : null}
    </div>
  )
}

function PoolGrid({ p, off, flip, setOff, ready, isi, setTahan, simpan }) {
  const { sel, act } = useApp()
  const [fq, setFq] = useState('')
  const [fs, setFs] = useState('')
  const dfq = useDeferredValue(fq)
  const rows = p
    .map(i => ({ i, m: sel.mi(i.kode), who: sel.pemohonName(sel.RQ(i.req)), w: days(i.appr) }))
    .sort((a, b) => ((a.i.datang || '9') < (b.i.datang || '9') ? -1 : (a.i.datang || '9') > (b.i.datang || '9') ? 1 : a.m.n.localeCompare(b.m.n)))
    .filter(({ i, m, who }) => {
      const st = i.tahan ? 'hold' : i.datang < TODAY ? 'late' : 'ok'
      if (fs && fs != st) return false
      const q = dfq.trim().toLowerCase()
      return !q || (m.n + ' ' + who + ' ' + i.req).toLowerCase().includes(q)
    })
  const vis = rows.filter(r => !r.i.tahan)
  const allOn = vis.length > 0 && vis.every(r => !off.includes(r.i.id))
  const tot = {}
  ready.forEach(i => (tot[i.kode] = (tot[i.kode] || 0) + +i.qty))
  const toggleAll = () => setOff(o => (allOn ? [...new Set([...o, ...vis.map(r => r.i.id)])] : o.filter(x => !vis.some(r => r.i.id == x))))
  return (
    <div className="erp">
      <h3 className="stp-h"><i aria-hidden="true">1</i>Pilih request yang masuk SRL<small className="po-n">{ready.length} dipilih dari {p.length} request</small></h3>
      <div className="erp-grid">
        <table className="egrid">
          <thead>
            <tr>
              <th className="c"><input type="checkbox" checked={allOn} onChange={toggleAll} aria-label="Pilih semua yang tampil" /></th>
              <th>Request</th><th>Pemohon</th><th>Barang</th><th className="n">Qty</th><th>Dibutuhkan</th><th className="n">Tunggu</th><th>Status</th><th><span className="sr-only">Aksi</span></th>
            </tr>
            <tr className="flt">
              <th role="presentation" />
              <th colSpan="3"><input value={fq} onChange={e => setFq(e.target.value)} placeholder="Cari request, peminta, barang" aria-label="Cari di pool" /></th>
              <th role="presentation" colSpan="3" />
              <th>
                <select value={fs} onChange={e => setFs(e.target.value)} aria-label="Filter status">
                  <option value="">Semua</option><option value="ok">Siap</option><option value="late">Terlewat</option><option value="hold">Ditahan</option>
                </select>
              </th>
              <th role="presentation" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ i, m, who, w }) => {
              const on = !i.tahan && !off.includes(i.id)
              const [sc, sl, sk] = keadaan(i)
              return (
                <tr key={i.id} className={(i.tahan ? 'held ' : '') + (on ? 'on' : '')}>
                  <td className="c">{i.tahan ? null : <input type="checkbox" checked={on} onChange={() => flip(i.id)} aria-label={'Ikut SRL: ' + who + ', ' + m.n} />}</td>
                  <td>{i.req}</td>
                  <td>{who}</td>
                  <td><b>{m.n}</b><small>{i.kode} · {m.buf == '1' ? 'Buffer' : 'Non buffer'}</small></td>
                  <td className="n">{i.qty} {m.sat}</td>
                  <td className={i.datang < TODAY && !i.tahan ? 'bad' : ''}>{D(i.datang)}</td>
                  <td className="n">{w} hr</td>
                  <td>{sc ? <span className={sc}>{sl}</span> : sl}{sk ? <small>{sk}</small> : null}</td>
                  <td className="c">{i.tahan
                    ? <button className="eb sm" onClick={() => act('lepas', i.id)}>Lepas</button>
                    : <button className="lnk po-t" onClick={() => setTahan(i)} aria-label={'Tahan ' + m.n + ', ' + who}>Tahan</button>}</td>
                </tr>
              )
            })}
            {!rows.length && <tr><td colSpan="9" className="none">Tidak ada request yang cocok dengan filter.</td></tr>}
          </tbody>
        </table>
      </div>
      <h3 className="stp-h"><i aria-hidden="true">2</i>Input ke ERO, lalu simpan nomor SRL</h3>
      <div className="erp-det">
        <div>
          <table className="egrid sm">
            <thead><tr><th>Article</th><th>Barang</th><th className="n">Request</th><th className="n">Total qty</th></tr></thead>
            <tbody>
              {Object.entries(tot).map(([k, q]) => (
                <tr key={k}><td>{k}</td><td>{sel.mi(k).n}</td><td className="n">{ready.filter(i => i.kode == k).length}</td><td className="n"><b>{q}</b> {sel.mi(k).sat}</td></tr>
              ))}
              {!ready.length && <tr><td colSpan="4" className="none">Belum ada request dipilih. Centang request di tabel atas.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="erp-form">
          <small className="mut">Input article dan total qty di kiri ke ERO, lalu isi nomor SRL yang keluar.</small>
          <IsiSrl {...isi} ready={ready} />
          <button className="btn" disabled={!ready.length} onClick={simpan}>Simpan SRL ({ready.length} request)</button>
        </div>
      </div>
    </div>
  )
}

export function VPool() {
  const { sel, me, act, setUi } = useApp()
  const wide = useMedia('(min-width:1024px)')
  const [off, setOff] = useState([])
  const [done, setDone] = useState(null)
  const [no, setNo] = useState('')
  const [ro, setRo] = useState('')
  const [est, setEst] = useState('')
  const [tahan, setTahan] = useState(null) // barang yang sedang diisi alasan tahannya
  const isi = { no, setNo, ro, setRo, est, setEst }
  const d = me.dept
  const p = sel.poolAll(d)
  const all = sel.poolOf(d)
  const ready = all.filter(i => !off.includes(i.id))
  const flip = id => setOff(o => (o.includes(id) ? o.filter(x => x != id) : [...o, id]))
  const g = {}
  p.forEach(i => (g[i.kode] = g[i.kode] || []).push(i))
  const groups = Object.entries(g).sort((x, y) =>
    (x[1].map(i => i.datang).sort()[0] || '9') < (y[1].map(i => i.datang).sort()[0] || '9') ? -1 : 1
  )
  const simpan = async () => {
    // ids = barang yang terlihat siap diproses; server menolak bila daftar sudah berubah
    const n = ready.length, nomor = no.trim()
    if (await act('simpanSrl', { no: nomor, ro: ro.trim(), est, me, ids: ready.map(i => i.id) })) { setNo(''); setRo(''); setEst(''); setOff([]); setDone({ no: nomor, n }) }
  }
  return (
    <>
      <Hd t="Buat ERO" />
      {done && (
        <div className="pool-done" role="status">
          <span><b>{done.no} tersimpan.</b> {done.n} request menunggu validasi Admin Warehouse.</span>
          <span><button className="btn alt" onClick={() => setUi({ tab: 'kon' })}>Lihat di SRL</button> <button className="btn alt" onClick={() => setDone(null)}>Tutup</button></span>
        </div>
      )}
      {groups.length > 0 && wide && <PoolGrid {...{ p, off, flip, setOff, ready, isi, setTahan, simpan }} />}
      {groups.length > 0 && !wide && <PoolHp {...{ groups, p, off, flip, ready, isi, setTahan, simpan }} />}
      {tahan && <TahanSheet i={tahan} onClose={() => setTahan(null)} />}
      {!groups.length && <Empty>Tidak ada request yang perlu dibuat ERO. Request baru akan muncul di sini.</Empty>}
    </>
  )
}

// No. RO milik satu SRL (dipakai bersama oleh semua barang di SRL itu)
function RoSrl({ no }) {
  const { db, act } = useApp()
  const l = db.L.find(x => x.no == no)
  const [edit, setEdit] = useState(false)
  const [v, setV] = useState('')
  const [ee, setEe] = useState(false)
  const [ev, setEv] = useState('')
  if (!l) return null
  if (ee) return (
    <div className="acts">
      <input type="date" value={ev} onChange={e => setEv(e.target.value)} aria-label={'Estimasi datang ' + no} />
      <button type="button" className="eb sm" onClick={async () => { if (await act('setEstSrl', { no, est: ev })) setEe(false) }}>Simpan</button>
      <button type="button" className="eb sm" onClick={() => setEe(false)}>Batal</button>
    </div>
  )
  if (!edit) return (
    <small className="mut ro-srl">
      <span>{l.ro ? 'No. RO ' + l.ro + ' ' : ''}<button type="button" className="lnk" onClick={() => { setV(l.ro || ''); setEdit(true) }}>{l.ro ? 'Ubah RO' : '+ No. RO'}</button></span>
      <span>{l.est ? 'Est. ' + D(l.est) + ' ' : ''}<button type="button" className="lnk" onClick={() => { setEv(l.est || ''); setEe(true) }}>{l.est ? 'Ubah estimasi' : '+ Estimasi'}</button></span>
    </small>
  )
  return (
    <div className="acts">
      <input value={v} onChange={e => setV(e.target.value)} placeholder="No. RO" aria-label={'No. RO untuk ' + no} />
      <button type="button" className="eb sm" onClick={async () => { if (await act('setRoSrl', { no, ro: v.trim() })) setEdit(false) }}>Simpan</button>
      <button type="button" className="eb sm" onClick={() => setEdit(false)}>Batal</button>
    </div>
  )
}

// Sebelum SRL disimpan: berapa barang terpilih yang sudah cocok dengan hasil impor. Hanya informasi, tidak mengunci.
function CekPool({ no, items }) {
  const idx = useMonitorIdx()
  const { sel } = useApp()
  if (!idx || !no.trim() || !items.length) return null
  const tot = {}
  items.forEach(i => (tot[i.kode] = (tot[i.kode] || 0) + +i.qty))
  const hasil = Object.entries(tot).map(([k, q]) => [k, q, cocokkan(idx, no, k, q)])
  if (hasil.every(h => h[2].status == 'belum')) return <small className="mut" role="status">No. SRL ini belum ada di hasil impor Monitoring. Tetap bisa disimpan; dicocokkan setelah impor berikutnya.</small>
  const ok = hasil.filter(h => h[2].status == 'cocok').length
  return (
    <div role="status">
      <small className={ok == hasil.length ? 't-ok' : 't-warn'}>{ok} dari {hasil.length} barang cocok dengan laporan.</small>
      {hasil.filter(h => h[2].status != 'cocok').map(([k, q, c]) => (
        <small key={k} className="mut" style={{ display: 'block' }}>
          {sel.mi(k).n}: {c.status == 'qty' ? `qty ${q}, di laporan ${c.qtyLap}` : c.status == 'kode' ? 'kode tidak ada di SRL ini' : 'article belum diisi'}
        </small>
      ))}
    </div>
  )
}

const TH = { 'Validasi Warehouse': ['t-warn', 'Menunggu validasi Warehouse'], Dikeluarkan: ['t-gray', 'Semua barang dikeluarkan'], Konsolidasi: ['t-vio', 'Konsolidasi'] }

function KonCard({ k }) {
  const { db, sel, act } = useApp()
  const [alasan, setAlasan] = useState('')
  const m = sel.mi(k.kode)
  const t = sel.total(k)
  const dt = sel.datang(k)
  const s = sel.sisa(k)
  const peminta = db.I.filter(i => i.kon == k.id && sel.live(i))
  const [tone, tl] = TH[k.tahap] || ['t-ok', k.tahap]
  const jalan = k.tahap == 'Sudah di ERO'
  return (
    <div className="row">
      <div className="between">
        <div><b>{m.n}</b> <small>{k.id}</small></div>
        <Pill t={tone}>{tl}</Pill>
      </div>
      <small className="mut">{peminta.length} request, total {t} {m.sat}{k.srl ? ', ' + k.srl : ''}{k.by ? ', dibuat ' + sel.nm(k.by) : ''}</small><br />
      {k.srl ? <RoSrl no={k.srl} /> : null}
      {k.srl && k.tahap != 'Dikeluarkan' ? <CekSrl srl={k.srl} kode={k.kode} qty={t} /> : null}
      <small className="mut">Pemohon: {peminta.map(i => sel.pemohonName(sel.RQ(i.req)).split(' ')[0] + ' ' + i.qty).join(', ')}</small>
      {jalan ? (
        <>
          <div className="bar"><b style={{ width: (t ? Math.min(100, (dt / t) * 100) : 0) + '%' }} /></div>
          <small className="mut">
            Datang {dt} dari {t}{k.tutup > 0 ? ', ditutup ' + k.tutup + ' (' + k.alasan + ')' : ''}{s > 0 ? ', sisa ' + s : ''}
          </small>
        </>
      ) : k.tahap == 'Dikeluarkan' ? <small className="mut">Alasan: {k.alasan}</small> : null}
      {jalan && s > 0 && (
        <div className="acts">
          <input value={alasan} onChange={e => setAlasan(e.target.value)} placeholder="Alasan menutup sisa" style={{ flex: 1 }} />
          <button className="btn alt" onClick={async () => { if (await act('tutup', k.id, alasan.trim())) setAlasan('') }}>Tutup sisa</button>
        </div>
      )}
    </div>
  )
}

function KonRow({ k }) {
  const { db, sel, act } = useApp()
  const [open, setOpen] = useState(false)
  const [alasan, setAlasan] = useState('')
  const m = sel.mi(k.kode)
  const t = sel.total(k), dt = sel.datang(k), s = sel.sisa(k)
  const peminta = db.I.filter(i => i.kon == k.id && sel.live(i))
  const [tone, tl] = TH[k.tahap] || ['t-ok', k.tahap]
  const jalan = k.tahap == 'Sudah di ERO'
  return (
    <>
      <tr>
        <td><b>{m.n}</b><small className="mut">{k.id}</small>{k.srl && k.tahap != 'Dikeluarkan' ? <CekSrl srl={k.srl} kode={k.kode} qty={t} /> : null}</td>
        <td><b>{k.srl || '-'}</b>{k.srl ? <RoSrl no={k.srl} /> : null}</td>
        <td>{peminta.map(i => sel.pemohonName(sel.RQ(i.req)).split(' ')[0] + ' ' + i.qty).join(', ')}<small className="mut">{peminta.length} request</small></td>
        <td className="n">{t} {m.sat}</td>
        <td>
          {jalan ? (
            <>
              <div className="bar"><b style={{ width: (t ? Math.min(100, (dt / t) * 100) : 0) + '%' }} /></div>
              <small className="mut">{dt} dari {t}{k.tutup > 0 ? ', ditutup ' + k.tutup : ''}{s > 0 ? ', sisa ' + s : ''}</small>
            </>
          ) : k.tahap == 'Dikeluarkan' ? <small className="mut">Alasan: {k.alasan}</small> : <small className="mut">-</small>}
        </td>
        <td><Pill t={tone}>{tl}</Pill></td>
        <td>{jalan && s > 0 ? <button className="eb sm" onClick={() => setOpen(o => !o)}>{open ? 'Batal' : 'Tutup sisa'}</button> : null}</td>
      </tr>
      {open && (
        <tr className="sub"><td colSpan="7">
          <div className="acts">
            <input value={alasan} onChange={e => setAlasan(e.target.value)} placeholder="Alasan menutup sisa" style={{ flex: 1 }} />
            <button className="btn" onClick={async () => { if (await act('tutup', k.id, alasan.trim())) { setAlasan(''); setOpen(false) } }}>Tutup sisa {s} {m.sat}</button>
          </div>
        </td></tr>
      )}
    </>
  )
}

const KRANK = { val: 0, run: 1, kon: 2, done: 3, out: 4 }
const KLAB = { val: 'Menunggu validasi', run: 'Sedang berjalan', kon: 'Konsolidasi', done: 'Selesai', out: 'Dikeluarkan' }

export function VKon() {
  const { db, sel, me } = useApp()
  const [q, setQ] = useState('')
  const [st, setSt] = useState('')
  const kst = k => (k.tahap == 'Validasi Warehouse' ? 'val' : k.tahap == 'Dikeluarkan' ? 'out' : k.tahap == 'Sudah di ERO' ? (sel.sisa(k) > 0 ? 'run' : 'done') : 'kon')
  const all = db.K.filter(k => k.dept == me.dept)
    .map(k => ({ k, s: kst(k) }))
    .sort((a, b) => KRANK[a.s] - KRANK[b.s] || b.k.id.localeCompare(a.k.id, undefined, { numeric: true }))
  const cnt = {}
  all.forEach(x => (cnt[x.s] = (cnt[x.s] || 0) + 1))
  const qq = useDeferredValue(q).trim().toLowerCase()
  const l = all.filter(({ k, s }) => {
    if (st && s != st) return false
    if (!qq) return true
    const names = db.I.filter(i => i.kon == k.id).map(i => sel.pemohonName(sel.RQ(i.req))).join(' ')
    return (sel.mi(k.kode).n + ' ' + k.id + ' ' + (k.srl || '') + ' ' + (db.L.find(x => x.no == k.srl)?.ro || '') + ' ' + names).toLowerCase().includes(qq)
  })
  const [vis, more] = useMore(l, 12)
  const wide = useMedia('(min-width:1024px)')
  return (
    <>
      <Hd t="SRL" s={!all.length ? 'Status tiap SRL dan barang yang sudah datang.' : qq ? l.length + ' dari ' + all.length + ' barang cocok.' : ''} />
      {all.length > 4 && (
        <>
          <TabStatus label="Status SRL" value={st} onChange={setSt} opts={[['', 'Semua', all.length], ...Object.keys(KLAB).filter(x => cnt[x]).map(x => [x, KLAB[x], cnt[x]])]} />
          <input className="cr" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Cari barang, SRL, No. RO, atau peminta" aria-label="Cari barang, SRL, atau peminta" />
        </>
      )}
      {l.length ? (
        wide ? (
          <div className="erp-grid">
            <table className="egrid">
              <thead><tr><th>Barang</th><th>No. SRL</th><th>Pemohon</th><th className="n">Total</th><th>Progres datang</th><th>Status</th><th><span className="sr-only">Aksi</span></th></tr></thead>
              <tbody>{vis.map(x => <KonRow key={x.k.id} k={x.k} />)}</tbody>
            </table>
          </div>
        ) : vis.map(x => <KonCard key={x.k.id} k={x.k} />)
      ) : <Empty>{all.length ? 'Tidak ada yang cocok dengan pencarian.' : 'Belum ada SRL. Mulai dari tab Buat ERO.'}</Empty>}
      {more}
    </>
  )
}

// Request yang dibuat sendiri oleh Admin Dept: bisa dibatalkan selama belum ada barangnya yang masuk SRL
function BatalSaya({ r, kecil }) {
  const { sel, me, act } = useApp()
  if (r.by != me.id || r.st != 'Disetujui' || !sel.itemsOf(r.id).every(i => i.status == 'Approved' && !i.kon)) return null
  const b = <Confirm className={kecil ? 'lnk bad' : 'btn bad'} onConfirm={() => act('batal', r.id)}>Batalkan</Confirm>
  return kecil ? <div>{b}</div> : <div className="acts">{b}</div>
}

export function VAll() {
  const { db, sel, me, ui, setUi } = useApp()
  const d = me.dept
  const q = useDeferredValue(ui.q).toLowerCase()
  const f = ui.sf
  const names = ['Diajukan', 'Disetujui', 'Dikonsolidasi', 'Di ERO', 'Telah tiba', 'Sudah diambil']
  const punya = db.R.filter(r => sel.user(r.by)?.dept == d && r.st != 'Draft')
  const jml = names.map((_, n) => punya.filter(r => db.I.some(i => i.req == r.id && sel.live(i) && sel.st(i)[0] == n)).length)
  const l = punya.filter(
    r =>
      (!q || (sel.pemohonName(r) + ' ' + sel.nm(r.by)).toLowerCase().includes(q) || db.I.some(i => i.req == r.id && sel.mi(i.kode).n.toLowerCase().includes(q))) &&
      (!f || db.I.some(i => i.req == r.id && sel.live(i) && sel.st(i)[0] == f))
  ).sort((a, b) => (b.tgl < a.tgl ? -1 : 1))
  const [vis, more] = useMore(l, 12)
  const wide = useMedia('(min-width:1024px)')
  return (
    <>
      <Hd t="Semua request" s={q ? l.length + ' request ditemukan.' : ''} />
      <TabStatus label="Tahap barang" value={f} onChange={v => setUi({ sf: v })} opts={[['', 'Semua', punya.length], ...names.map((n, i) => [String(i), n, jml[i]]).filter(x => x[2] || f == x[0])]} />
      <input className="cr" type="search" value={ui.q} onChange={e => setUi({ q: e.target.value })} placeholder="Cari nama atau barang" aria-label="Cari nama atau barang" />
      {l.length ? (
        wide ? (
          <div className="erp-grid">
            <table className="egrid">
              <thead><tr><th>Request</th><th>Tanggal</th><th>Pemohon</th><th>Barang dan status</th><th>Tahap</th></tr></thead>
              <tbody>
                {vis.map(r => (
                  <tr key={r.id}>
                    <td><b>{r.id}</b></td>
                    <td>{D(r.tgl)}</td>
                    <td>{sel.pemohonName(r)}{r.pemohon ? <><br /><small className="mut">akun {sel.nm(r.by)}</small></> : null}</td>
                    <td>
                      {db.I.filter(i => i.req == r.id).map(i => {
                        const [, tone, lbl] = sel.st(i)
                        const kk = sel.KN(i.kon)
                        return <div key={i.id}><div className="it"><span>{sel.mi(i.kode).n} <b>{i.qty} {sel.mi(i.kode).sat}</b></span>{r.st == 'Menunggu Approval' ? null : <Pill t={tone}>{lbl}</Pill>}</div>{kk && kk.srl && sel.live(i) ? <CekSrl srl={kk.srl} kode={i.kode} ringkas /> : null}</div>
                      })}
                    </td>
                    <td><Pill t={{ Draft: 't-gray', 'Menunggu Approval': 't-warn', Disetujui: 't-ok', Ditolak: 't-bad', Dibatalkan: 't-gray' }[r.st]}>{r.st}</Pill><BatalSaya r={r} kecil /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : vis.map(r => <ReqCard key={r.id} r={r} mode="tim" aksi={<BatalSaya r={r} />} />)
      ) : <Empty>Tidak ada request yang cocok dengan filter.</Empty>}
      {more}
    </>
  )
}

