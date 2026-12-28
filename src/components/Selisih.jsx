// Panel "Perlu tindakan" (Admin Dept): selisih antara laporan Pra RO dan request di sistem.
import { useState } from 'react'
import { useApp } from '../store'
import { Pill } from './ui'
import { Dialog } from './Dialog'
import { tglJam, pmAktif, samaDept } from '../lib/utils'

const JENIS = [
  ['tambah', 'Belum tercatat di sistem', 'Ada di laporan. Catat pemiliknya.'],
  ['tanpaSrl', 'Pra RO tanpa SRL di sistem', 'Tidak tampil di daftar. Isi alasannya.'],
  ['tanpaFile', 'Belum ada di laporan', 'Ada di sistem, tidak ada di laporan.'],
  ['lebih', 'Jumlah sistem lebih besar', 'Jelaskan selisih jumlahnya.'],
]

function Form({ x, jenis, api, onClose, onDone }) {
  const { db, me, act, toast } = useApp()
  const catat = jenis == 'tambah'
  const pm = (db.PM || []).filter(p => samaDept(p.dept, me.dept) && pmAktif(p))
  const usr = db.U.filter(u => u.role == 'User' && u.dept == me.dept && !u.off)
  const pilihan = pm.length ? pm : usr.length ? usr : [me]
  const [pemilik, setPemilik] = useState('')
  const [qty, setQty] = useState(String(x.qty || ''))
  const [al, setAl] = useState((x.alasan && x.alasan.alasan) || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const kirim = async e => {
    e.preventDefault()
    setErr('')
    if (catat && !pemilik) return setErr('Pilih pemohon.')
    if (catat && !(+qty > 0)) return setErr('Isi jumlah barang.')
    if (!al.trim()) return setErr('Isi alasan.')
    setBusy(true)
    try {
      if (catat) {
        if (!(await act('susulan', { srl: x.srl, kode: x.kode, nama: x.nama, um: x.um, qty, ada: x.ada, pemilik, alasan: al.trim(), me }))) return setBusy(false)
      } else {
        await api.alasanSet({ key: x.key, pra: x.pra, kode: x.kode || '', nama: x.nama, alasan: al.trim() })
        toast('Alasan disimpan.')
      }
    } catch (er) {
      setBusy(false)
      return setErr(er.message || 'Gagal menyimpan.')
    }
    onDone()
  }
  return (
    <>
      <div className="scrim" onClick={busy ? undefined : onClose} />
      <Dialog label={catat ? 'Catat barang susulan' : 'Alasan selisih'}>
        <h2>{catat ? 'Catat barang susulan' : 'Alasan selisih'}</h2>
        <p className="mut" style={{ margin: '0 0 8px' }}>
          Pra RO {x.pra}: {x.nama}{x.kode ? ' (' + x.kode + ')' : ''}
          {catat && x.pemohon ? <><br />Nama di laporan: <b>{x.pemohon}</b></> : null}
        </p>
        <form onSubmit={kirim}>
          <div className="f">
            {catat ? (
              <>
                <label>Pemohon
                  <select value={pemilik} onChange={e => setPemilik(e.target.value)}>
                    <option value="">Pilih pemohon</option>
                    {pilihan.map(p => <option key={p.id} value={p.id}>{p.n}</option>)}
                  </select>
                </label>
                <label>Jumlah{x.um ? ' (' + x.um + ')' : ''}<input type="number" inputMode="decimal" min="0" step="any" value={qty} onChange={e => setQty(e.target.value)} /></label>
              </>
            ) : null}
            <label>Alasan<input value={al} maxLength={200} onChange={e => setAl(e.target.value)} placeholder={catat ? 'Mis. diajukan lewat form kertas' : 'Tulis penyebab selisih'} /></label>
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

export function Selisih({ data, api, onDone }) {
  const [buka, setBuka] = useState(false)
  const [form, setForm] = useState(null) // { x, jenis }
  const [batas, setBatas] = useState({})
  const total = JENIS.reduce((n, [k]) => n + data[k].length, 0)
  if (!total) return null
  return (
    <section className="row mn-sel" style={{ gridColumn: '1/-1' }} aria-label="Perlu tindakan">
      <button type="button" className="urow" aria-expanded={buka} onClick={() => setBuka(v => !v)}>
        <span><b>Perlu tindakan</b><br /><small className="mut">Selisih laporan Pra RO dengan request di sistem</small></span>
        <Pill t={data.belum ? 't-bad' : 't-ok'}>{data.belum ? data.belum + ' belum selesai' : 'Semua sudah beralasan'}</Pill>
      </button>
      {buka ? JENIS.filter(([k]) => data[k].length).map(([k, judul, ket]) => {
        const l = [...data[k]].sort((a, b) => !!a.alasan - !!b.alasan)
        const n = batas[k] || 10
        return (
          <div key={k} role="group" aria-label={judul}>
            <h3>{judul} ({l.length})</h3>
            <small className="mut">{ket}</small>
            {l.slice(0, n).map(x => (
              <div key={x.key} className="mon-it">
                <b>{x.pra}</b> {x.nama}{k == 'tanpaSrl' && x.n > 1 ? ' +' + (x.n - 1) + ' barang lain' : ''}<br />
                <small className="mut">
                  {[
                    x.kode,
                    k == 'tambah' ? (x.ada ? `sistem ${x.ada}, kurang ${x.qty}` : x.qty ? `${x.qty} ${x.um || ''}` : '') : '',
                    k == 'lebih' ? `sistem ${x.sistem}, laporan ${x.laporan} ${x.um || ''}` : '',
                    k == 'tanpaFile' ? `${x.sistem} ${x.um}` : '',
                    x.pemohon,
                  ].filter(Boolean).join(' · ')}
                </small>
                {x.lain && x.lain.length ? <><br /><small className="t-warn">Cek dulu: SRL ini punya kode {x.lain.join(', ')} yang tidak ada di laporan. Bisa jadi salah kode.</small></> : null}
                {x.alasan ? <><br /><small>Alasan: {x.alasan.alasan} <span className="mut">({x.alasan.by_id}, {tglJam(x.alasan.at)})</span></small></> : null}
                <br />
                {k == 'tambah' || (api && api.alasanSet) ? (
                  <button type="button" className="lnk" onClick={() => setForm({ x, jenis: k })}>{k == 'tambah' ? 'Catat barang' : x.alasan ? 'Ubah alasan' : 'Isi alasan'}</button>
                ) : null}
              </div>
            ))}
            {l.length > n ? <button type="button" className="btn alt" onClick={() => setBatas(b => ({ ...b, [k]: n + 30 }))}>Tampilkan lagi ({l.length - n})</button> : null}
          </div>
        )
      }) : null}
      {form ? <Form {...form} api={api} onClose={() => setForm(null)} onDone={() => { setForm(null); onDone() }} /> : null}
    </section>
  )
}
