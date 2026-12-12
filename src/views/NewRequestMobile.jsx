import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useApp, newLine } from '../store'
import { Hd, Pill, Confirm } from '../components/ui'
import { Dialog } from '../components/Dialog'
import { PemohonPicker } from '../components/PemohonPicker'
import { ItemSheet } from '../components/ItemSheet'
import { lineErrors, TIPE, URGENT } from '../lib/actions'
import { seringDipesan, mesinSering, indexFor, searchItems, segments } from '../lib/itemSearch'
import { D, TODAY, addDays } from '../lib/utils'
import './newm.css'

const MAX = 50
const FIELDS = ['kode', 'nama', 'um', 'qty', 'datang', 'pakai']
const LABEL = { kode: 'barang', nama: 'nama barang', um: 'satuan', qty: 'jumlah', datang: 'tanggal butuh', pakai: 'tanggal pakai' }
// Baris yang belum disentuh sama sekali (draft awal selalu berisi satu baris kosong). Tidak ikut tersimpan.
const blank = x => !x.kode && !x.nama && !x.qty && !x.baru
const Err = ({ id, m }) => (m ? <span className="hint" id={id} aria-hidden="true">{m}</span> : null)
const bad = (m, id) => (m ? { 'aria-invalid': 'true', 'aria-describedby': id } : {})
const Hl = ({ text, q }) => segments(text, q).map((x, i) => (x.hit ? <mark key={i}>{x.t}</mark> : x.t))
const round = n => Math.round(n * 1e4) / 1e4

const Seg = ({ label, value, opts, onChange }) => (
  <div className="nm-seg">
    <span className="nm-lb">{label}</span>
    <div className="seg" role="group" aria-label={label}>
      {opts.map(o => <button type="button" key={o} className="chip" aria-pressed={value === o} onClick={() => onChange(o)}>{o}</button>)}
    </div>
  </div>
)

// Buat request di HP, satu layar: cari barang di kolom atas (hasil muncul langsung di bawahnya), ketuk untuk menambah,
// lalu ketik jumlah di barisnya. Tanggal terisi otomatis; tipe, prioritas, mesin, spek, dan keterangan ada di sheet "detail" yang hanya dibuka bila perlu.
export function NewMobile({ db, sel, me, pm, f, set, setUi, sats }) {
  const { act, toast } = useApp()
  const [tried, setTried] = useState(false)
  const [q, setQ] = useState('')
  const [cari, setCari] = useState(false) // kolom cari sedang dipakai
  const [pick, setPick] = useState('') // '' | 'ganti'
  const [detail, setDetail] = useState(-1)
  const [arm, setArm] = useState(-1) // baris yang menunggu ketukan kedua untuk dihapus
  const boss = sel.user(me.boss)
  const sering = useMemo(() => seringDipesan(db, me.id), [db, me.id])
  const mesinOpts = useMemo(() => mesinSering(db, me.id), [db, me.id])
  const index = useMemo(() => indexFor(db.M), [db.M])
  const dq = useDeferredValue(q)
  const boost = useMemo(() => new Map(sering.map((k, i) => [k, (5 * (sering.length - i)) / sering.length])), [sering])

  const lines = f.map((x, i) => ({ x, i })).filter(({ x }) => !blank(x))
  const info = lines.map(l => ({ ...l, E: lineErrors(sel, l.x), m: !l.x.baru && l.x.kode ? sel.mi(l.x.kode) : null }))
  const lengkap = info.filter(l => !Object.keys(l.E).length).length
  const taken = useMemo(() => new Set(f.filter(x => !x.baru && x.kode).map(x => x.kode)), [f])
  const penuh = lines.length >= MAX
  const hasil = useMemo(() => (dq.trim() ? searchItems(index, dq, { limit: 8, boost }) : { out: [], total: 0 }), [index, dq, boost])
  const cepat = useMemo(() => sering.map(k => sel.mi(k)).filter(m => m && !taken.has(m.k)).slice(0, 6), [sering, taken, sel])

  const tambah = k => {
    if (penuh) { toast(`Maksimal ${MAX} barang per request.`, true); return }
    if (taken.has(k)) { toast('Barang itu sudah ada di request ini.', true); return }
    const m = sel.mi(k)
    let at = -1
    setUi(st => {
      const draft = [...st.draft]
      const line = { ...newLine(), kode: k, datang: m ? addDays(TODAY, +m.lead) : '' }
      const b = draft.findIndex(blank)
      if (b >= 0) { draft[b] = line; at = b } else { draft.push(line); at = draft.length - 1 }
      return { draft }
    })
    setQ('')
    // Kursor langsung ke jumlah barang yang baru ditambahkan, supaya cukup mengetik angka.
    setTimeout(() => { const el = document.getElementById(`nr-${at}-qty`); el?.scrollIntoView?.({ block: 'center' }); el?.focus() }, 60)
  }
  const addBaru = nama => {
    const i = f.findIndex(blank) >= 0 ? f.findIndex(blank) : f.length
    setUi(st => {
      const draft = [...st.draft]
      const b = draft.findIndex(blank)
      const line = { ...newLine(), baru: true, nama }
      if (b >= 0) draft[b] = line
      else draft.push(line)
      return { draft }
    })
    setQ('')
    setDetail(i)
  }
  const ganti = k => { set(detail, 'kode', k); setPick('') }
  const bump = (i, x, d) => {
    const n = Math.max(0, round((parseFloat(x.qty) || 0) + d))
    set(i, 'qty', n ? String(n) : '')
  }
  const salin = i => { setUi(st => ({ draft: [...st.draft.slice(0, i + 1), { ...st.draft[i] }, ...st.draft.slice(i + 1)] })); setDetail(-1) }
  const hapus = i => {
    setUi(st => { const d = st.draft.filter((_, n) => n != i); return { draft: d.length ? d : [newLine()] } })
    setDetail(-1)
    setArm(-1)
  }
  const hapusCepat = i => {
    if (arm == i) hapus(i)
    else { setArm(i); setTimeout(() => setArm(a => (a == i ? -1 : a)), 3000) }
  }

  // Departemen yang punya daftar pemohon: pemohon wajib dipilih sebelum request dikirim.
  const pmBad = !!(pm && pm.need && !(pm.value && pm.list.some(p => p.id == pm.value)))
  const submit = async status => {
    if (pmBad) {
      setTried(true)
      toast('Pilih pemohon terlebih dahulu.', true)
      setTimeout(() => { const el = document.getElementById('nr-pemohon'); el?.scrollIntoView?.({ block: 'center' }); el?.focus() }, 0)
      return
    }
    if (!lines.length) { toast('Tambahkan minimal satu barang dulu.', true); document.getElementById('nm-cari')?.focus(); return }
    const first = info.findIndex(l => Object.keys(l.E).length)
    if (first >= 0) {
      setTried(true)
      const { i, E } = info[first]
      const fld = FIELDS.find(k => E[k])
      toast(`Barang ${first + 1}: ${E[fld] || 'lengkapi isian yang belum benar.'}`, true)
      if (fld == 'qty') setTimeout(() => { const el = document.getElementById(`nr-${i}-qty`); el?.scrollIntoView?.({ block: 'center' }); el?.focus() }, 0)
      else setDetail(i)
      return
    }
    if (await act('saveRequest', { status, lines: lines.map(l => l.x), me, pemohon: pm && pm.need ? pm.value : '' })) {
      setTried(false)
      setUi({ draft: [newLine()], tab: 'req', pemohon: '' })
    }
  }

  const d = detail >= 0 ? info.find(l => l.i == detail) : null
  const ketik = dq.trim()
  return (
    <div className="nm">
      <Hd t="Buat request" s={boss ? 'Diajukan ke ' + boss.n : 'Belum ada atasan. Hubungi admin departemen.'} />

      {pm && pm.need ? (
        <section className={'nm-pm' + (tried && pmBad ? ' bad' : '')} aria-label="Pemohon">
          <label className="nm-lb" htmlFor="nr-pemohon">Pemohon (wajib)</label>
          <PemohonPicker id="nr-pemohon" items={pm.list} value={pm.value} onChange={pm.set} invalid={tried && pmBad} describedBy={tried && pmBad ? 'nr-pemohon-e' : undefined} />
          {tried && pmBad ? <span className="hint" id="nr-pemohon-e" role="alert">Pilih pemohon.</span> : null}
          {!pm.list.length ? <p className="mut">Belum ada pemohon aktif. Minta Admin Dept menambahkan di menu Pemohon.</p> : null}
        </section>
      ) : null}

      <div className="nm-q">
        <input
          id="nm-cari" type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false}
          aria-label="Cari barang" placeholder="Cari barang: kode atau nama" value={q} disabled={penuh}
          onChange={e => setQ(e.target.value)} onFocus={() => setCari(true)} onBlur={() => setTimeout(() => setCari(false), 150)}
        />
        {ketik ? (
          <ul className="nm-hits" aria-label="Hasil pencarian">
            {hasil.out.map(m => {
              const sudah = taken.has(m.k)
              return (
                <li key={m.k}>
                  <button type="button" className="nm-hit" disabled={sudah} onClick={() => tambah(m.k)}>
                    <b><Hl text={m.n} q={dq} /></b>
                    <small className="mut"><Hl text={m.k} q={dq} />, {m.sat}{m.buf == '1' ? ', Buffer' : ''}{sudah ? ' · sudah ada' : ''}</small>
                  </button>
                </li>
              )
            })}
            {hasil.total > hasil.out.length ? <li className="nm-more mut">{hasil.total - hasil.out.length} hasil lain. Ketik lebih spesifik.</li> : null}
            {!hasil.out.length ? <li className="nm-none mut">Tidak ada barang yang cocok.</li> : null}
            <li><button type="button" className="nm-new" onClick={() => addBaru(ketik)}>Tidak ketemu? Ajukan “{ketik}” sebagai item baru</button></li>
          </ul>
        ) : cari || !lines.length ? (
          cepat.length ? (
            <div className="nm-fast" role="group" aria-label="Sering Anda pesan">
              <span className="mut">Sering Anda pesan</span>
              <div>{cepat.map(m => <button type="button" key={m.k} className="chip" onClick={() => tambah(m.k)}>{m.n}</button>)}</div>
            </div>
          ) : null
        ) : null}
      </div>

      {lines.length ? (
        <ul className="nm-l">
          {info.map(({ x, i, E, m }, n) => {
            const unit = m ? m.sat : x.um || ''
            const full = !Object.keys(E).length
            const fk = FIELDS.find(k => E[k])
            const galat = tried && !full
            const qtyBad = tried && !!E.qty
            return (
              <li key={i} className={'nm-r' + (galat ? ' bad' : '')}>
                <div className="nm-r1">
                  <button type="button" className="nm-name" onClick={() => setDetail(i)} aria-label={`Ubah detail barang ${n + 1}: ${m ? m.n : x.nama || 'item baru'}`}>
                    <b>{m ? m.n : x.nama || 'Item baru'}</b>
                    <small className="mut">
                      {x.baru ? 'Item baru' : x.kode}{unit ? ' · ' + unit : ''}
                      {x.urgent == 'Urgent' ? ' · Urgent' : ''}{x.tipe == 'Import' ? ' · Import' : ''}
                    </small>
                  </button>
                  <div className="nm-qty" role="group" aria-label={`Jumlah barang ${n + 1}`}>
                    <button type="button" aria-label="Kurangi jumlah" disabled={!(parseFloat(x.qty) > 0)} onClick={() => bump(i, x, -1)}>−</button>
                    <input
                      id={`nr-${i}-qty`} type="number" min="0" step="any" inputMode="decimal" placeholder="0" aria-label={`Jumlah${unit ? ' (' + unit + ')' : ''}, barang ${n + 1}`}
                      value={x.qty} onChange={e => set(i, 'qty', e.target.value)} onFocus={e => e.target.select?.()}
                      aria-invalid={qtyBad ? 'true' : undefined} aria-describedby={galat ? `nr-${i}-qty-e` : undefined}
                    />
                    <button type="button" aria-label="Tambah jumlah" onClick={() => bump(i, x, 1)}>+</button>
                  </div>
                  <button type="button" className={'nm-x' + (arm == i ? ' on' : '')} aria-label={arm == i ? `Ketuk lagi untuk menghapus barang ${n + 1}` : `Hapus barang ${n + 1}`} onClick={() => hapusCepat(i)}>{arm == i ? 'Hapus?' : '×'}</button>
                </div>
                {galat ? (
                  <button type="button" className="nm-s bad" id={`nr-${i}-qty-e`} role="alert" onClick={() => (fk == 'qty' ? document.getElementById(`nr-${i}-qty`)?.focus() : setDetail(i))}>{E[fk] || 'Lengkapi isian yang belum benar.'}</button>
                ) : E.pakai || E.um || E.nama ? (
                  <button type="button" className="nm-todo" onClick={() => setDetail(i)}>{E.nama ? 'Isi nama barang' : E.um ? 'Isi satuan' : 'Isi tanggal pakai'} ›</button>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="nm-hint mut">Ketik nama atau kode barang di atas, ketuk hasilnya, lalu isi jumlah.</p>
      )}
      {penuh ? <p className="mut">Maksimal {MAX} barang per request.</p> : null}

      {lines.length ? (
        <div className="fbar" role="group" aria-label="Simpan request">
          <button className="btn alt" onClick={() => submit('Draft')}>Simpan draft</button>
          <button className="btn" onClick={() => submit('Menunggu Approval')}>Ajukan ke atasan ({lines.length})</button>
        </div>
      ) : null}

      {pick == 'ganti' && d ? (
        <ItemSheet items={db.M} sering={sering} taken={[...taken]} single title="Ganti barang" onDone={([k]) => ganti(k)} onClose={() => setPick('')} />
      ) : null}
      {d && pick != 'ganti' ? (
        <LineDetail
          key={d.i} i={d.i} x={d.x} m={d.m} E={tried ? d.E : {}} sats={sats} mesinOpts={mesinOpts} set={set}
          canCopy={!penuh} canDelete onGanti={() => setPick('ganti')} onCopy={() => salin(d.i)} onDelete={() => hapus(d.i)} onClose={() => setDetail(-1)} bump={bump} unit={d.m ? d.m.sat : d.x.um || ''} sisa={0}
        />
      ) : null}
    </div>
  )
}

// Sheet detail satu barang: tipe, prioritas, tanggal (dengan pilihan cepat), spek, mesin, keterangan.
function LineDetail({ i, x, m, E, sats, mesinOpts, set, canCopy, canDelete, onGanti, onCopy, onDelete, onClose, bump, unit, sisa }) {
  const id = k => `nr-${i}-${k}`
  // Buka popup -> kursor langsung di kolom jumlah (kalau masih kosong), supaya cukup mengetik angka.
  useEffect(() => {
    if (x.qty !== '' && x.qty != null) return
    const t = setTimeout(() => document.getElementById(`nr-${i}-dqty`)?.focus({ preventScroll: true }), 120)
    return () => clearTimeout(t)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const min = x.baru ? TODAY : m ? addDays(TODAY, +m.lead) : TODAY
  const nonBuf = x.baru || (m && m.buf == '0')
  const quick = [...new Set([min, addDays(min, 7), addDays(min, 14), addDays(min, 30)])]
  const quickLabel = (d, n) => (n == 0 ? 'Paling cepat' : '+' + Math.round((new Date(d) - new Date(min)) / 864e5) + ' hari')
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <Dialog label="Detail barang" className="sheet nm-sheet">
        <div className="nm-dh">
          <div>
            <h2>{m ? m.n : x.nama || 'Item baru'}</h2>
            <p className="mut">{x.baru ? 'Item baru (belum ada article number)' : x.kode}</p>
          </div>
          <button type="button" className="pk-x" aria-label="Tutup" onClick={onClose}>×</button>
        </div>
        <div className="nm-body" onFocus={e => { const el = e.target; setTimeout(() => el.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 250) }}>
        {m ? (
          <div className="chips">
            <Pill t="t-info">{m.buf == '1' ? 'Buffer' : 'Non buffer'}</Pill>
            {m.kons == '1' ? <Pill t="t-vio">Konsinyasi</Pill> : null}
            {m.cls ? <Pill t="t-gray">{m.cls}</Pill> : null}
            <Pill t="t-gray">Paling cepat datang {m.lead} hari</Pill>
          </div>
        ) : null}
        <div className="f">
          <div className="nm-seg">
            <span className="nm-lb" id={id('dqty-l')}>Jumlah{unit ? ' (' + unit + ')' : ''}</span>
            <div className="nm-qty" role="group" aria-labelledby={id('dqty-l')}>
              <button type="button" aria-label="Kurangi jumlah" disabled={!(parseFloat(x.qty) > 0)} onClick={() => bump(i, x, -1)}>−</button>
              <input id={id('dqty')} type="number" min="0" step="any" inputMode="decimal" placeholder="0" aria-label="Jumlah diminta" value={x.qty}
                onChange={e => set(i, 'qty', e.target.value)} onFocus={e => e.target.select?.()}
                aria-invalid={E.qty ? 'true' : undefined} aria-describedby={E.qty ? id('dqty') + '-e' : undefined} />
              <button type="button" aria-label="Tambah jumlah" onClick={() => bump(i, x, 1)}>+</button>
            </div>
            <Err id={id('dqty') + '-e'} m={E.qty} />
          </div>
          {x.baru ? (
            <>
              <label>Nama barang
                <input id={id('nama')} value={x.nama || ''} onChange={e => set(i, 'nama', e.target.value)} placeholder="Contoh: BEARING 6204 2RS" {...bad(E.nama, id('nama') + '-e')} />
                <Err id={id('nama') + '-e'} m={E.nama} />
              </label>
              <label>Satuan (UM)
                <input id={id('um')} list={id('um-dl')} value={x.um || ''} onChange={e => set(i, 'um', e.target.value)} placeholder="PC, SET, LB" {...bad(E.um, id('um') + '-e')} />
                <datalist id={id('um-dl')}>{sats.map(s => <option key={s} value={s} />)}</datalist>
                <Err id={id('um') + '-e'} m={E.um} />
              </label>
            </>
          ) : (
            <button type="button" className="btn alt" onClick={onGanti}>Ganti barang</button>
          )}
          <label>Spek/Type (opsional)
            <input id={id('spek')} value={x.spek || ''} onChange={e => set(i, 'spek', e.target.value)} {...bad(E.spek, id('spek') + '-e')} />
            <Err id={id('spek') + '-e'} m={E.spek} />
          </label>
          <div className="nm-pair">
            <Seg label="Type" value={x.tipe || 'Local'} opts={TIPE} onChange={v => set(i, 'tipe', v)} />
            <Seg label="Prioritas" value={x.urgent || 'Non Urgent'} opts={URGENT} onChange={v => set(i, 'urgent', v)} />
          </div>
          <div className="nm-seg">
            <span className="nm-lb">Tanggal butuh</span>
            <div className="seg nm-quick" role="group" aria-label="Pilihan cepat tanggal butuh">
              {quick.map((d, n) => <button type="button" key={d} className="chip" aria-pressed={x.datang === d} onClick={() => set(i, 'datang', d)}>{quickLabel(d, n)}</button>)}
            </div>
            <input id={id('datang')} type="date" min={min} aria-label="Tanggal butuh" value={x.datang} onChange={e => set(i, 'datang', e.target.value)} {...bad(E.datang, id('datang') + '-e')} />
            {!E.datang ? <span className="hint mut">Paling cepat {D(min)}</span> : null}
            <Err id={id('datang') + '-e'} m={E.datang} />
          </div>
          <label>Tanggal pakai {nonBuf ? '(wajib)' : '(opsional)'}
            <input id={id('pakai')} type="date" value={x.pakai} onChange={e => set(i, 'pakai', e.target.value)} {...bad(E.pakai, id('pakai') + '-e')} />
            <Err id={id('pakai') + '-e'} m={E.pakai} />
          </label>
          <label>Pengguna / Mesin (opsional)
            <input id={id('mesin')} value={x.mesin || ''} onChange={e => set(i, 'mesin', e.target.value)} placeholder="Contoh: PM 1000" {...bad(E.mesin, id('mesin') + '-e')} />
            <Err id={id('mesin') + '-e'} m={E.mesin} />
          </label>
          {mesinOpts.length ? (
            <div className="seg nm-quick" role="group" aria-label="Mesin yang pernah dipakai">
              {mesinOpts.map(v => <button type="button" key={v} className="chip" aria-pressed={x.mesin === v} onClick={() => set(i, 'mesin', x.mesin === v ? '' : v)}>{v}</button>)}
            </div>
          ) : null}
          <label>Keterangan detail (opsional)
            <textarea id={id('ket')} rows="2" value={x.ket || ''} onChange={e => set(i, 'ket', e.target.value)} {...bad(E.ket, id('ket') + '-e')} />
            <Err id={id('ket') + '-e'} m={E.ket} />
          </label>
        </div>
        <div className="acts nm-more">
          {canCopy ? <button type="button" className="btn alt" onClick={onCopy}>Salin barang ini</button> : null}
          {canDelete ? <Confirm className="btn bad" onConfirm={onDelete}>Hapus barang ini</Confirm> : null}
        </div>
        </div>
        <div className="nm-ft">
          <button type="button" className="btn grow" onClick={onClose}>{sisa ? `Simpan, lanjut (${sisa} lagi)` : 'Selesai'}</button>
        </div>
      </Dialog>
    </>
  )
}
