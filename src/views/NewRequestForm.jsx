import { useEffect, useMemo, useState } from 'react'
import { Hd, Pill, Confirm } from '../components/ui'
import { Dialog } from '../components/Dialog'
import { ItemSearchSheet } from '../components/ItemSearchSheet'
import { lineErrors, TIPE, URGENT } from '../lib/actions'
import { newLine } from '../store'
import { D, TODAY, addDays, isBaru } from '../lib/utils'
import './newreq.css'

const Err = ({ id, m }) => (m ? <span className="nf-err" id={id} aria-hidden="true">{m}</span> : null)
const bad = (m, id) => (m ? { 'aria-invalid': 'true', 'aria-describedby': id } : {})
const MORE = ['tipe', 'urgent', 'spek', 'mesin', 'ket']
const dateOpts = min => {
  const o = [[min, 'Paling cepat']]
  for (const n of [7, 14, 30]) { const d = addDays(TODAY, n); if (d > min && !o.some(x => x[0] == d)) o.push([d, n + ' hari lagi']) }
  return o.slice(0, 4)
}
const fokus = (id, pilih) => setTimeout(() => { const el = document.getElementById(id); el?.focus?.(); if (pilih) el?.select?.() }, 80)

// Form Buat request: mobile-first, satu barang dibuka sekali, cari barang lewat sheet pencarian, jumlah dengan tombol +/-,
// tanggal dengan pilihan cepat, isian opsional disembunyikan di "Detail tambahan", ringkasan sebelum diajukan.
export function NewForm({ db, sel, me, f, set, setUi, tried, check, save, sats, open, setOpen }) {
  const [pick, setPick] = useState(null) // indeks barang yang sedang dicari lewat sheet
  const [more, setMore] = useState({}) // indeks -> detail tambahan terbuka
  const [rev, setRev] = useState(false) // ringkasan sebelum ajukan
  const [busy, setBusy] = useState(false)
  const boss = sel.user(me.boss)

  const recent = useMemo(() => {
    const order = new Map(db.R.filter(r => r.by == me.id).sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).map((r, n) => [r.id, n]))
    const its = db.I.filter(i => order.has(i.req)).sort((a, b) => order.get(a.req) - order.get(b.req))
    const seen = new Set()
    const out = []
    for (const it of its) {
      if (seen.has(it.kode)) continue
      seen.add(it.kode)
      const m = sel.mi(it.kode)
      if (m && !isBaru(m.k)) out.push(m)
      if (out.length >= 6) break
    }
    return out
  }, [db.R, db.I, me.id, sel])

  const rows = f.map(x => {
    const m = !x.baru && x.kode ? sel.mi(x.kode) : null
    const e = lineErrors(sel, x)
    return { x, m, e, full: !Object.keys(e).length, um: m ? m.sat : x.um || '', nm: m ? m.n : x.baru ? (x.nama || 'Item baru') : 'Barang belum dipilih' }
  })
  const lengkap = rows.filter(r => r.full).length

  useEffect(() => { if (open >= 0) document.getElementById(`nfc-${open}`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }) }, [open])

  const tambah = () => {
    setUi(s => ({ draft: [...s.draft, newLine()] }))
    setOpen(f.length)
    setPick(f.length) // langsung buka pencarian: tambah barang = cari, pilih, isi jumlah
  }
  const pilih = m => {
    const i = pick
    set(i, 'kode', m.k)
    setPick(null)
    fokus(`nr-${i}-qty`, true)
  }
  const baruSaja = () => {
    const i = pick
    set(i, 'baru', true)
    setPick(null)
    fokus(`nr-${i}-nama`)
  }
  const ajukan = () => { if (check()) setRev(true) }
  const kirim = async () => {
    setBusy(true)
    await save('Menunggu Approval')
    setBusy(false)
    setRev(false)
  }

  return (
    <div className="nf">
      <Hd t="Buat request" s="Cari barang, isi jumlah dan tanggal. Selesai." />
      {rows.map(({ x, m, e, full, um, nm }, i) => {
        const id = k => `nr-${i}-${k}`
        const E = tried ? e : {}
        const nonBuf = x.baru || (m && m.buf == '0')
        const min = x.baru ? TODAY : m ? addDays(TODAY, +m.lead) : TODAY
        const adaGalatTambahan = !!(MORE.some(k => E[k]) || (!nonBuf && E.pakai))
        const buka = !!more[i] || adaGalatTambahan
        const qtyN = +x.qty || 0
        if (open != i) {
          return (
            <button type="button" key={i} id={`nfc-${i}`} className={'nf-it nf-mini' + (tried && !full ? ' bad' : '')} onClick={() => setOpen(i)} aria-label={`${nm}${x.qty ? ', ' + x.qty + ' ' + um : ''}. Ketuk untuk mengubah`}>
              <span className="nf-no" aria-hidden="true">{i + 1}</span>
              <span className="nf-mn">
                <b>{nm}</b>
                <small>{x.qty ? `${x.qty} ${um}` : 'Jumlah belum diisi'}{x.datang ? ` · butuh ${D(x.datang)}` : ''}</small>
              </span>
              <span className={'nf-st ' + (full ? 'ok' : tried ? 'bad' : '')}>{full ? 'Lengkap' : 'Lengkapi'}</span>
            </button>
          )
        }
        return (
          <section key={i} id={`nfc-${i}`} className={'nf-it nf-open' + (tried && !full ? ' bad' : '')} aria-label={`Barang ${i + 1}`}>
            <div className="nf-h">
              <span className="nf-no" aria-hidden="true">{i + 1}</span>
              <b className="nf-ht">Barang {i + 1}</b>
              <span className="nf-hx">
                {f.length < 50 && <button type="button" className="nf-link" onClick={() => { setUi(s => ({ draft: [...s.draft.slice(0, i + 1), { ...s.draft[i] }, ...s.draft.slice(i + 1)] })); setOpen(i + 1) }}>Salin</button>}
                {f.length > 1 && <Confirm className="nf-link bad" onConfirm={() => { setUi(s => ({ draft: s.draft.filter((_, n) => n != i) })); setOpen(-1) }}>Hapus barang ini</Confirm>}
              </span>
            </div>

            {x.baru ? (
              <div className="nf-f">
                <label className="nf-l" htmlFor={id('nama')}>Nama barang</label>
                <input id={id('nama')} value={x.nama || ''} onChange={ev => set(i, 'nama', ev.target.value)} placeholder="Contoh: BEARING 6204 2RS" autoComplete="off" {...bad(E.nama, id('nama') + '-e')} />
                <Err id={id('nama') + '-e'} m={E.nama} />
                <label className="nf-l" htmlFor={id('um')}>Satuan (UM)</label>
                <input id={id('um')} list={id('um-dl')} value={x.um || ''} onChange={ev => set(i, 'um', ev.target.value)} placeholder="PC, SET, LB" autoComplete="off" {...bad(E.um, id('um') + '-e')} />
                <datalist id={id('um-dl')}>{sats.map(s => <option key={s} value={s} />)}</datalist>
                <Err id={id('um') + '-e'} m={E.um} />
                <p className="nf-note">Kode sementara (NEW-0001, dst) dibuat otomatis. Admin Warehouse mengisi article number setelahnya.</p>
                <button type="button" className="nf-link" onClick={() => set(i, 'baru', false)}>Cari di daftar barang</button>
              </div>
            ) : (
              <div className="nf-f">
                <label className="nf-l" htmlFor={id('kode')}>Barang</label>
                <button type="button" id={id('kode')} className={'nf-pick' + (m ? ' has' : '')} onClick={() => setPick(i)} aria-haspopup="dialog" {...bad(E.kode, id('kode') + '-e')}>
                  {m ? <span className="nf-pk"><b>{m.n}</b><small>{m.k} · {m.sat}</small></span> : <span className="nf-ph">Cari barang (kode atau nama)</span>}
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                </button>
                <Err id={id('kode') + '-e'} m={E.kode} />
                {m ? (
                  <div className="nf-chips">
                    <Pill t="t-info">{m.buf == '1' ? 'Buffer' : 'Non buffer'}</Pill>
                    {m.kons == '1' ? <Pill t="t-vio">Konsinyasi</Pill> : null}
                    {m.cls ? <Pill t="t-gray">{m.cls}</Pill> : null}
                  </div>
                ) : <button type="button" className="nf-link" onClick={() => set(i, 'baru', true)}>Tidak ada di daftar? Input sebagai item baru</button>}
              </div>
            )}

            <div className="nf-f">
              <label className="nf-l" htmlFor={id('qty')}>Jumlah{um ? ` (${um})` : ''}</label>
              <div className="nf-qty">
                <button type="button" className="nf-stp" aria-label="Kurangi jumlah" disabled={qtyN <= 0} onClick={() => set(i, 'qty', qtyN - 1 > 0 ? String(qtyN - 1) : '')}>−</button>
                <input id={id('qty')} type="number" min="0" step="any" inputMode="decimal" placeholder="0" value={x.qty} onChange={ev => set(i, 'qty', ev.target.value)} {...bad(E.qty, id('qty') + '-e')} />
                <button type="button" className="nf-stp" aria-label="Tambah jumlah" onClick={() => set(i, 'qty', String(qtyN + 1))}>+</button>
              </div>
              <Err id={id('qty') + '-e'} m={E.qty} />
            </div>

            <div className="nf-f">
              <label className="nf-l" htmlFor={id('datang')}>Tanggal butuh</label>
              <div className="nf-chipsr" role="group" aria-label="Pilihan cepat tanggal butuh">
                {dateOpts(min).map(([d, t]) => (
                  <button type="button" key={d} className="nf-chip" aria-pressed={x.datang == d} onClick={() => set(i, 'datang', d)}><b>{t}</b><small>{D(d)}</small></button>
                ))}
              </div>
              <input id={id('datang')} type="date" min={min} value={x.datang} onChange={ev => set(i, 'datang', ev.target.value)} aria-label="Tanggal butuh (pilih tanggal lain)" {...bad(E.datang, id('datang') + '-e')} />
              {!E.datang && (m || x.baru) ? <span className="nf-hint">Paling cepat {D(min)}{m && +m.lead ? ` (lead time ${m.lead} hari)` : ''}</span> : null}
              <Err id={id('datang') + '-e'} m={E.datang} />
            </div>

            {nonBuf ? (
              <div className="nf-f">
                <label className="nf-l" htmlFor={id('pakai')}>Tanggal pakai <span className="nf-req">wajib untuk non buffer</span></label>
                <input id={id('pakai')} type="date" value={x.pakai} onChange={ev => set(i, 'pakai', ev.target.value)} {...bad(E.pakai, id('pakai') + '-e')} />
                {x.datang && x.pakai != x.datang ? <button type="button" className="nf-link" onClick={() => set(i, 'pakai', x.datang)}>Samakan dengan tanggal butuh</button> : null}
                <Err id={id('pakai') + '-e'} m={E.pakai} />
              </div>
            ) : null}

            <button type="button" className="nf-more" aria-expanded={buka} aria-controls={`nfm-${i}`} onClick={() => setMore(s => ({ ...s, [i]: !buka }))}>
              <span>Detail tambahan <small>(opsional)</small></span>
              <small className="nf-mv">{[x.tipe && x.tipe != 'Local' ? x.tipe : '', x.urgent == 'Urgent' ? 'Urgent' : '', x.mesin, x.spek, x.ket].filter(Boolean).join(' · ') || 'Type, prioritas, mesin, catatan'}</small>
              <i className="nf-chv" aria-hidden="true" />
            </button>
            <div className="nf-mb" id={`nfm-${i}`} hidden={!buka}>
              <div className="nf-2">
                <div className="nf-f">
                  <span className="nf-l">Type</span>
                  <div className="nf-seg" role="group" aria-label="Type">
                    {TIPE.map(o => <button type="button" key={o} aria-pressed={(x.tipe || 'Local') === o} onClick={() => set(i, 'tipe', o)}>{o}</button>)}
                  </div>
                </div>
                <div className="nf-f">
                  <span className="nf-l">Prioritas</span>
                  <div className="nf-seg" role="group" aria-label="Prioritas">
                    {URGENT.map(o => <button type="button" key={o} aria-pressed={(x.urgent || 'Non Urgent') === o} onClick={() => set(i, 'urgent', o)}>{o}</button>)}
                  </div>
                </div>
              </div>
              {!nonBuf ? (
                <div className="nf-f">
                  <label className="nf-l" htmlFor={id('pakai')}>Tanggal pakai (opsional)</label>
                  <input id={id('pakai')} type="date" value={x.pakai} onChange={ev => set(i, 'pakai', ev.target.value)} {...bad(E.pakai, id('pakai') + '-e')} />
                  <Err id={id('pakai') + '-e'} m={E.pakai} />
                </div>
              ) : null}
              <div className="nf-f">
                <label className="nf-l" htmlFor={id('mesin')}>Pengguna / Mesin</label>
                <input id={id('mesin')} value={x.mesin || ''} onChange={ev => set(i, 'mesin', ev.target.value)} placeholder="Contoh: PM 1000" {...bad(E.mesin, id('mesin') + '-e')} />
                <Err id={id('mesin') + '-e'} m={E.mesin} />
              </div>
              <div className="nf-f">
                <label className="nf-l" htmlFor={id('spek')}>Spek / Type</label>
                <input id={id('spek')} value={x.spek || ''} onChange={ev => set(i, 'spek', ev.target.value)} {...bad(E.spek, id('spek') + '-e')} />
                <Err id={id('spek') + '-e'} m={E.spek} />
              </div>
              <div className="nf-f">
                <label className="nf-l" htmlFor={id('ket')}>Keterangan</label>
                <textarea id={id('ket')} rows="2" value={x.ket || ''} onChange={ev => set(i, 'ket', ev.target.value)} {...bad(E.ket, id('ket') + '-e')} />
                <Err id={id('ket') + '-e'} m={E.ket} />
              </div>
            </div>
          </section>
        )
      })}

      <button type="button" className="nf-add" disabled={f.length >= 50} onClick={tambah}>Tambah barang</button>
      {f.length >= 50 ? <p className="nf-note">Maksimal 50 barang per request.</p> : <p className="nf-note nf-cnt">{f.length} dari 50 barang</p>}

      <div className="fbar nf-bar" role="group" aria-label="Simpan request">
        <span className="fbar-n" title="Barang yang sudah lengkap" aria-label={`${lengkap} dari ${f.length} barang lengkap`}><b>{lengkap}/{f.length}</b></span>
        <button type="button" className="btn alt" onClick={() => save('Draft')}>Simpan draft</button>
        <button type="button" className="btn" onClick={ajukan}>Ajukan ke atasan</button>
      </div>

      {pick != null ? <ItemSearchSheet items={db.M} recent={recent} onPick={pilih} onNew={baruSaja} onClose={() => setPick(null)} /> : null}

      {rev ? (
        <>
          <div className="scrim" onClick={() => !busy && setRev(false)} />
          <Dialog label="Ringkasan request" className="sheet nf-sheet">
            <h2>Periksa sebelum diajukan</h2>
            <p className="nf-note">{boss ? <>Request dikirim ke atasan: <b>{boss.n}</b></> : 'Akun Anda belum punya atasan, request tidak bisa diajukan. Simpan sebagai draft.'}</p>
            <ol className="nf-sum">
              {rows.map(({ x, m, um, nm }, i) => (
                <li key={i}>
                  <span className="nf-no" aria-hidden="true">{i + 1}</span>
                  <span className="nf-sm">
                    <b>{nm}</b>
                    <small>{x.qty} {um} · butuh {D(x.datang)}{x.urgent == 'Urgent' ? ' · Urgent' : ''}{x.tipe == 'Import' ? ' · Import' : ''}{x.baru ? ' · Item baru' : ''}</small>
                  </span>
                  <button type="button" className="nf-link" onClick={() => { setRev(false); setOpen(i) }}>Ubah</button>
                </li>
              ))}
            </ol>
            <div className="nf-sumt"><b>{f.length}</b> barang</div>
            <div className="acts">
              <button type="button" className="btn alt" disabled={busy} onClick={() => setRev(false)}>Kembali</button>
              <button type="button" className="btn grow" disabled={busy} onClick={kirim}>{busy ? 'Mengirim…' : 'Kirim ke atasan'}</button>
            </div>
          </Dialog>
        </>
      ) : null}
    </div>
  )
}
