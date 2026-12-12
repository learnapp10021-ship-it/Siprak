import { useMemo, useState } from 'react'
import { ItemPicker } from '../components/ItemPicker'
import { PasteItems } from '../components/PasteItems'
import { seringDipesan } from '../lib/itemSearch'
import { Hd, Pill, Confirm } from '../components/ui'
import { lineErrors, TIPE, URGENT } from '../lib/actions'
import { newLine } from '../store'
import { D, TODAY, addDays } from '../lib/utils'
import './newreq.css'

const FIELDS = ['kode', 'nama', 'um', 'qty', 'datang', 'pakai']
const Err = ({ id, m }) => (m ? <span className="hint" id={id} aria-hidden="true">{m}</span> : null)
const bad = (m, id) => (m ? { 'aria-invalid': 'true', 'aria-describedby': id } : {})
const Seg = ({ label, value, opts, onChange }) => (
  <div className="fld">
    <span className="fld-l">{label}</span>
    <div className="seg" role="group" aria-label={label}>
      {opts.map(o => <button type="button" key={o} className="chip" aria-pressed={value === o} onClick={() => onChange(o)}>{o}</button>)}
    </div>
  </div>
)

// Buat request di desktop (>=1024px): kartu per barang berlabel jelas + ringkasan dan tombol ajukan yang selalu terlihat di kanan.
export function NewWide({ db, sel, me, f, set, setUi, tried, save, sats }) {
  const boss = sel.user(me.boss)
  const rows = f.map(x => ({ x, e: lineErrors(sel, x), m: !x.baru && x.kode ? sel.mi(x.kode) : null }))
  const lengkap = rows.filter(r => !Object.keys(r.e).length).length
  const msgs = tried ? rows.flatMap((r, i) => FIELDS.concat(['tipe', 'urgent', 'spek', 'mesin', 'ket']).filter(k => r.e[k]).map(k => `Baris ${i + 1}: ${r.e[k]}`)) : []
  const [paste, setPaste] = useState(false)
  const sering = useMemo(() => seringDipesan(db, me.id, 8), [db, me.id])
  const fokus = id => setTimeout(() => document.getElementById(id)?.focus(), 30)
  // Tambah barang: kursor langsung ke kolom barang di baris baru.
  const add = () => { setUi(st => ({ draft: [...st.draft, newLine()] })); fokus(`nr-${f.length}-kode`) }
  const blank = x => !x.kode && !x.nama && !x.qty && !x.baru
  const addPaste = list => {
    setUi(st => {
      const draft = [...st.draft]
      for (const { k, qty, m } of list) {
        const line = { ...newLine(), kode: k, qty, datang: m ? addDays(TODAY, +m.lead) : '' }
        const b = draft.findIndex(blank)
        if (b >= 0) draft[b] = line
        else if (draft.length < 50) draft.push(line)
      }
      return { draft }
    })
    setPaste(false)
  }
  return (
    <>
      <Hd t="Buat request" s="Satu request bisa berisi beberapa barang. Isi tiap barang, lalu ajukan ke atasan" />
      <div className="nrw">
        <div className="nrw-main">
          {rows.map(({ x, e, m }, i) => {
            const id = k => `nr-${i}-${k}`
            const E = tried ? e : {}
            const full = !Object.keys(e).length
            const nonBuf = x.baru || (m && m.buf == '0')
            const min = x.baru ? TODAY : m ? addDays(TODAY, +m.lead) : TODAY
            return (
              <section key={i} className={'nrc' + (tried && !full ? ' bad' : '')} aria-label={`Barang ${i + 1}`}>
                <div className="nrc-h">
                  <span className="nrc-no" aria-hidden="true">{i + 1}</span>
                  <div className="nrc-t">
                    <b>{m ? m.n : x.baru ? x.nama || 'Item baru' : 'Barang belum dipilih'}</b>
                    <small className="mut">{m ? m.k : x.baru ? 'Kode sementara dibuat otomatis' : 'Cari barang di bawah'}</small>
                  </div>
                  <span className={'nrc-st ' + (full ? 'ok' : tried ? 'bad' : '')}>{full ? 'Lengkap' : 'Belum lengkap'}</span>
                  <div className="nrc-x">
                    {f.length < 50 && <button type="button" className="lnk" onClick={() => setUi(st => ({ draft: [...st.draft.slice(0, i + 1), { ...st.draft[i] }, ...st.draft.slice(i + 1)] }))}>Salin</button>}
                    {f.length > 1 && <Confirm className="lnk bad" onConfirm={() => setUi(st => ({ draft: st.draft.filter((_, n) => n != i) }))}>Hapus</Confirm>}
                  </div>
                </div>
                <div className="nrc-g">
                  {x.baru ? (
                    <div className="fld c8">
                      <label htmlFor={id('nama')}>Nama barang</label>
                      <input id={id('nama')} value={x.nama || ''} onChange={ev => set(i, 'nama', ev.target.value)} placeholder="Contoh: BEARING 6204 2RS" {...bad(E.nama, id('nama') + '-e')} />
                      <Err id={id('nama') + '-e'} m={E.nama} />
                    </div>
                  ) : (
                    <div className="fld c8">
                      <label htmlFor={id('kode')}>Barang</label>
                      <ItemPicker id={id('kode')} label={`Barang, baris ${i + 1}`} items={db.M} value={x.kode} onChange={v => set(i, 'kode', v)} sering={sering} onPicked={() => fokus(id('qty'))} onBaru={() => set(i, 'baru', true)} invalid={!!E.kode} describedBy={E.kode ? id('kode') + '-e' : undefined} />
                      <Err id={id('kode') + '-e'} m={E.kode} />
                    </div>
                  )}
                  <div className="fld c4 nrc-baru">
                    <label className="chk">
                      <input type="checkbox" checked={!!x.baru} onChange={ev => set(i, 'baru', ev.target.checked)} />
                      Item baru (belum ada article number)
                    </label>
                  </div>
                  {m ? (
                    <div className="c12 chips">
                      <Pill t="t-info">{m.buf == '1' ? 'Buffer' : 'Non buffer'}</Pill>
                      <Pill t="t-vio">{m.kons == '1' ? 'Konsinyasi' : 'Non konsinyasi'}</Pill>
                      {m.cls ? <Pill t="t-gray">{m.cls}</Pill> : null}
                      <Pill t="t-gray">Paling cepat datang {m.lead} hari</Pill>
                    </div>
                  ) : null}
                  <div className="fld c3">
                    <label htmlFor={id('qty')}>Jumlah</label>
                    <input id={id('qty')} type="number" min="0" step="any" inputMode="decimal" value={x.qty} onChange={ev => set(i, 'qty', ev.target.value)} {...bad(E.qty, id('qty') + '-e')} />
                    <Err id={id('qty') + '-e'} m={E.qty} />
                  </div>
                  <div className="fld c3">
                    <label htmlFor={x.baru ? id('um') : undefined}>Satuan (UM)</label>
                    {x.baru ? (
                      <>
                        <input id={id('um')} list="nrw-um" value={x.um || ''} onChange={ev => set(i, 'um', ev.target.value)} placeholder="PC, SET, LB" {...bad(E.um, id('um') + '-e')} />
                        <Err id={id('um') + '-e'} m={E.um} />
                      </>
                    ) : <div className="nrc-ro">{m ? m.sat : '-'}</div>}
                  </div>
                  <div className="fld c3">
                    <label htmlFor={id('datang')}>Tanggal butuh</label>
                    <input id={id('datang')} type="date" min={min} value={x.datang} onChange={ev => set(i, 'datang', ev.target.value)} {...bad(E.datang, id('datang') + '-e')} />
                    {(m || x.baru) && !E.datang ? <span className="hint mut">Paling cepat {D(min)}</span> : null}
                    <Err id={id('datang') + '-e'} m={E.datang} />
                  </div>
                  <div className="fld c3">
                    <label htmlFor={id('pakai')}>Tanggal pakai {nonBuf ? '(wajib)' : '(opsional)'}</label>
                    <input id={id('pakai')} type="date" value={x.pakai} onChange={ev => set(i, 'pakai', ev.target.value)} {...bad(E.pakai, id('pakai') + '-e')} />
                    <Err id={id('pakai') + '-e'} m={E.pakai} />
                  </div>
                  <Seg label="Type" value={x.tipe || 'Local'} opts={TIPE} onChange={v => set(i, 'tipe', v)} />
                  <Seg label="Prioritas" value={x.urgent || 'Non Urgent'} opts={URGENT} onChange={v => set(i, 'urgent', v)} />
                  <div className="fld c4">
                    <label htmlFor={id('mesin')}>Pengguna / Mesin (opsional)</label>
                    <input id={id('mesin')} value={x.mesin || ''} onChange={ev => set(i, 'mesin', ev.target.value)} placeholder="Contoh: PM 1000" {...bad(E.mesin, id('mesin') + '-e')} />
                    <Err id={id('mesin') + '-e'} m={E.mesin} />
                  </div>
                  <div className="fld c6">
                    <label htmlFor={id('spek')}>Spek/Type (opsional)</label>
                    <input id={id('spek')} value={x.spek || ''} onChange={ev => set(i, 'spek', ev.target.value)} {...bad(E.spek, id('spek') + '-e')} />
                    <Err id={id('spek') + '-e'} m={E.spek} />
                  </div>
                  <div className="fld c6">
                    <label htmlFor={id('ket')}>Keterangan detail (opsional)</label>
                    <input id={id('ket')} value={x.ket || ''} onChange={ev => set(i, 'ket', ev.target.value)} {...bad(E.ket, id('ket') + '-e')} />
                    <Err id={id('ket') + '-e'} m={E.ket} />
                  </div>
                </div>
              </section>
            )
          })}
          <datalist id="nrw-um">{sats.map(u => <option key={u} value={u} />)}</datalist>
          <div className="nrw-adds">
            <button type="button" className="nrw-add" disabled={f.length >= 50} onClick={add}>+ Tambah barang <span className="mut">({f.length} dari 50)</span></button>
            <button type="button" className="nrw-add nrw-paste" disabled={f.length >= 50} onClick={() => setPaste(true)}>Tempel daftar dari Excel</button>
          </div>
          {paste ? <PasteItems items={db.M} room={50 - f.filter(x => !blank(x)).length} onDone={addPaste} onClose={() => setPaste(false)} /> : null}
          <p className="mut rg-note">Item baru (belum ada article number) mendapat kode sementara NEW-0001, dst; Admin Warehouse mengisi article number kemudian. Buffer atau non buffer diambil dari master.</p>
        </div>
        <aside className="nrw-side" aria-label="Ringkasan request">
          <div className="nrw-box nrw-info" role="group" aria-label="Informasi request">
            <h3>Informasi request</h3>
            <dl>
              <div><dt>Pemohon</dt><dd>{me.n}</dd></div>
              <div><dt>Departemen</dt><dd>{me.dept || '-'}</dd></div>
              <div><dt>Atasan</dt><dd>{boss ? boss.n : 'Belum ada'}</dd></div>
              <div><dt>Tanggal</dt><dd>{D(TODAY)}</dd></div>
            </dl>
          </div>
          <div className="nrw-box">
            <h3>Ringkasan</h3>
            <p className="nrw-sum"><b>{f.length}</b> barang, <b>{lengkap}</b> sudah lengkap</p>
            <div className="nrw-bar" aria-hidden="true"><i style={{ width: Math.round((lengkap / f.length) * 100) + '%' }} /></div>
            {msgs.length ? (
              <div className="rg-err nrw-err" role="alert">
                <b>{msgs.length} isian perlu diperbaiki</b>
                <ul>{msgs.slice(0, 6).map((t, n) => <li key={n}>{t}</li>)}</ul>
                {msgs.length > 6 ? <span className="mut">dan {msgs.length - 6} lainnya.</span> : null}
              </div>
            ) : null}
          </div>
          <div className="nrw-act" role="group" aria-label="Simpan request">
            <button className="btn" onClick={() => save('Menunggu Approval')}>Ajukan ke atasan</button>
            <button className="btn alt" onClick={() => save('Draft')}>Simpan draft</button>
          </div>
        </aside>
      </div>
    </>
  )
}
