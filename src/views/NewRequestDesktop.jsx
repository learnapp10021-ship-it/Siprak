import { useMemo, useState } from 'react'
import { PasteItems } from '../components/PasteItems'
import { seringDipesan } from '../lib/itemSearch'
import { Hd, Pill, Confirm } from '../components/ui'
import { ItemPicker } from '../components/ItemPicker'
import { PemohonPicker } from '../components/PemohonPicker'
import { ReviewSheet } from './ReviewSheet'
import { TIPE, URGENT } from '../lib/actions'
import { newLine } from '../store'
import { D, TODAY, addDays } from '../lib/utils'
import { Err, bad, dateOpts, fokus, hitung } from './NewRequestForm'
import './newreq.css'

// Buat request di desktop (>=1024px): daftar barang di kiri, satu panel isian yang rapi di kanan, ringkasan + tombol aksi tetap di sisi.
// Semua isian terlihat (tanpa menu lipat) karena ruangnya cukup; keyboard: Tab mengikuti urutan, pencarian barang langsung di kolomnya.
export function NewDesktop({ db, sel, me, pm, f, set, setUi, tried, check, save, sats, open, setOpen }) {
  const [rev, setRev] = useState(false)
  const [busy, setBusy] = useState(false)
  const [paste, setPaste] = useState(false)
  const sering = useMemo(() => seringDipesan(db, me.id, 8), [db, me.id])
  const boss = sel.user(me.boss)
  const rows = hitung(f, sel)
  const lengkap = rows.filter(r => r.full).length
  const i = open >= 0 && open < f.length ? open : 0
  const { x, m, e, um } = rows[i]
  const id = k => `nr-${i}-${k}`
  const E = tried ? e : {}
  const nonBuf = x.baru || (m && m.buf == '0')
  const min = x.baru ? TODAY : m ? addDays(TODAY, +m.lead) : TODAY
  const qtyN = +x.qty || 0

  const tambah = () => {
    setUi(s => ({ draft: [...s.draft, newLine()] }))
    setOpen(f.length)
    fokus(`nr-${f.length}-kode`)
  }
  // Tempel daftar dari Excel: baris kosong terisi dulu, sisanya ditambahkan di bawah (maks. 50).
  const kosong = x => !x.kode && !x.nama && !x.qty && !x.baru
  const tempel = list => {
    setUi(s => {
      const draft = [...s.draft]
      for (const { k, qty, m } of list) {
        const line = { ...newLine(), kode: k, qty, datang: m ? addDays(TODAY, +m.lead) : '' }
        const b = draft.findIndex(kosong)
        if (b >= 0) draft[b] = line
        else if (draft.length < 50) draft.push(line)
      }
      return { draft }
    })
    setPaste(false)
    setOpen(0)
  }
  const ajukan = () => { if (check()) setRev(true) }
  const kirim = async () => {
    setBusy(true)
    await save('Menunggu Approval')
    setBusy(false)
    setRev(false)
  }
  const salin = () => { setUi(s => ({ draft: [...s.draft.slice(0, i + 1), { ...s.draft[i] }, ...s.draft.slice(i + 1)] })); setOpen(i + 1) }
  const hapus = () => { setUi(s => ({ draft: s.draft.filter((_, n) => n != i) })); setOpen(Math.max(0, i - 1)) }

  return (
    <div className="nd">
      <Hd t="Buat request" s="Pilih barang di daftar kiri, isi detailnya di kanan, lalu ajukan ke atasan" />
      <div className="nd-grid">
        <aside className="nd-side" aria-label="Daftar barang dan ringkasan">
          <div className="nd-box">
            <h3>Daftar barang <span className="nd-n">{f.length}</span></h3>
            <ol className="nd-list">
              {rows.map((r, n) => (
                <li key={n}>
                  <button type="button" className={'nd-li' + (n == i ? ' on' : '') + (tried && !r.full ? ' bad' : '')} aria-current={n == i ? 'true' : undefined} onClick={() => setOpen(n)}>
                    <span className="nf-no" aria-hidden="true">{n + 1}</span>
                    <span className="nd-lm">
                      <b>{r.nm}</b>
                      <small>{r.x.qty ? `${r.x.qty} ${r.um}` : 'Jumlah belum diisi'}{r.x.datang ? ` · butuh ${D(r.x.datang)}` : ''}</small>
                    </span>
                    <span className={'nf-st ' + (r.full ? 'ok' : tried ? 'bad' : '')}>{r.full ? 'Lengkap' : 'Lengkapi'}</span>
                  </button>
                </li>
              ))}
            </ol>
            <button type="button" className="nd-add" disabled={f.length >= 50} onClick={tambah}>Tambah barang</button>
            <button type="button" className="nd-add nd-paste" disabled={f.length >= 50} onClick={() => setPaste(true)}>Tempel daftar dari Excel</button>
            {paste ? <PasteItems items={db.M} room={50 - f.filter(x => !kosong(x)).length} onDone={tempel} onClose={() => setPaste(false)} /> : null}
            {f.length >= 50 ? <p className="nf-note">Maksimal 50 barang per request.</p> : null}
          </div>
          <div className="nd-box nd-info" role="group" aria-label="Informasi request">
            <h3>Informasi request</h3>
            {pm && pm.need ? (
              <div className="nf-f nd-pm">
                <label className="nf-l" htmlFor="nr-pemohon">Pemohon <span className="nf-req">wajib</span></label>
                <PemohonPicker id="nr-pemohon" items={pm.list} value={pm.value} onChange={pm.set} invalid={!!pm.err} describedBy={pm.err ? 'nr-pemohon-e' : undefined} />
                <Err id="nr-pemohon-e" m={pm.err} />
              </div>
            ) : null}
            <dl>
              {pm && pm.need ? null : <div><dt>Pemohon</dt><dd>{me.n}</dd></div>}
              <div><dt>Akun</dt><dd>{me.n}</dd></div>
              <div><dt>Departemen</dt><dd>{me.dept || '-'}</dd></div>
              <div><dt>Atasan</dt><dd>{boss ? boss.n : 'Belum ada'}</dd></div>
              <div><dt>Tanggal</dt><dd>{D(TODAY)}</dd></div>
            </dl>
          </div>
          <div className="nd-box nd-sum">
            <p><b>{lengkap}</b> dari <b>{f.length}</b> barang lengkap</p>
            <div className="nd-bar" aria-hidden="true"><i style={{ width: Math.round((lengkap / f.length) * 100) + '%' }} /></div>
            <div className="nd-act" role="group" aria-label="Simpan request">
              <button type="button" className="btn" onClick={ajukan}>Ajukan ke atasan</button>
              <button type="button" className="btn alt" onClick={() => save('Draft')}>Simpan draft</button>
            </div>
          </div>
        </aside>

        <section className="nd-edit" aria-label={`Barang ${i + 1}`}>
          <div className="nd-eh">
            <span className="nf-no" aria-hidden="true">{i + 1}</span>
            <h2>Barang {i + 1}</h2>
            <span className={'nf-st ' + (rows[i].full ? 'ok' : tried ? 'bad' : '')}>{rows[i].full ? 'Lengkap' : 'Belum lengkap'}</span>
            <span className="nd-ex">
              {f.length < 50 && <button type="button" className="nf-link" onClick={salin}>Salin</button>}
              {f.length > 1 && <Confirm className="nf-link bad" onConfirm={hapus}>Hapus barang ini</Confirm>}
            </span>
          </div>

          <div className="nd-sec">
            <h3>Data barang</h3>
            <div className="nd-g">
              {x.baru ? (
                <>
                  <div className="nf-f c8">
                    <label className="nf-l" htmlFor={id('nama')}>Nama barang</label>
                    <input id={id('nama')} value={x.nama || ''} onChange={ev => set(i, 'nama', ev.target.value)} placeholder="Contoh: BEARING 6204 2RS" autoComplete="off" {...bad(E.nama, id('nama') + '-e')} />
                    <Err id={id('nama') + '-e'} m={E.nama} />
                  </div>
                  <div className="nf-f c4">
                    <label className="nf-l" htmlFor={id('um')}>Satuan (UM)</label>
                    <input id={id('um')} list={id('um-dl')} value={x.um || ''} onChange={ev => set(i, 'um', ev.target.value)} placeholder="PC, SET, LB" autoComplete="off" {...bad(E.um, id('um') + '-e')} />
                    <datalist id={id('um-dl')}>{sats.map(s => <option key={s} value={s} />)}</datalist>
                    <Err id={id('um') + '-e'} m={E.um} />
                  </div>
                  <p className="nf-note c12">Kode sementara (NEW-0001, dst) dibuat otomatis. Admin Warehouse mengisi article number setelahnya. <button type="button" className="nf-link" onClick={() => set(i, 'baru', false)}>Cari di daftar barang</button></p>
                </>
              ) : (
                <>
                  <div className="nf-f c8">
                    <label className="nf-l" htmlFor={id('kode')}>Barang</label>
                    <ItemPicker sering={sering} onBaru={() => set(i, 'baru', true)} id={id('kode')} label={`Barang, baris ${i + 1}`} items={db.M} value={x.kode} onChange={v => { set(i, 'kode', v); if (v) fokus(id('qty'), true) }} invalid={!!E.kode} describedBy={E.kode ? id('kode') + '-e' : undefined} />
                    <Err id={id('kode') + '-e'} m={E.kode} />
                  </div>
                  <div className="nf-f c4">
                    <span className="nf-l">Satuan</span>
                    <div className="nd-ro">{m ? m.sat : '-'}</div>
                  </div>
                  <div className="c12 nd-meta">
                    {m ? (
                      <>
                        <Pill t="t-info">{m.buf == '1' ? 'Buffer' : 'Non buffer'}</Pill>
                        {m.kons == '1' ? <Pill t="t-vio">Konsinyasi</Pill> : null}
                        {m.cls ? <Pill t="t-gray">{m.cls}</Pill> : null}
                        <Pill t="t-gray">Lead time {m.lead} hari</Pill>
                      </>
                    ) : null}
                    <button type="button" className="nf-link" onClick={() => set(i, 'baru', true)}>Tidak ada di daftar? Input sebagai item baru</button>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="nd-sec">
            <h3>Jumlah dan tanggal</h3>
            <div className="nd-g">
              <div className="nf-f c4">
                <label className="nf-l" htmlFor={id('qty')}>Jumlah{um ? ` (${um})` : ''}</label>
                <div className="nf-qty">
                  <button type="button" className="nf-stp" aria-label="Kurangi jumlah" disabled={qtyN <= 0} onClick={() => set(i, 'qty', qtyN - 1 > 0 ? String(qtyN - 1) : '')}>−</button>
                  <input id={id('qty')} type="number" min="0" step="any" inputMode="decimal" placeholder="0" value={x.qty} onChange={ev => set(i, 'qty', ev.target.value)} {...bad(E.qty, id('qty') + '-e')} />
                  <button type="button" className="nf-stp" aria-label="Tambah jumlah" onClick={() => set(i, 'qty', String(qtyN + 1))}>+</button>
                </div>
                <Err id={id('qty') + '-e'} m={E.qty} />
              </div>
              <div className="nf-f c4">
                <label className="nf-l" htmlFor={id('datang')}>Tanggal butuh</label>
                <input id={id('datang')} type="date" min={min} value={x.datang} onChange={ev => set(i, 'datang', ev.target.value)} {...bad(E.datang, id('datang') + '-e')} />
                {!E.datang && (m || x.baru) ? <span className="nf-hint">Paling cepat {D(min)}</span> : null}
                <Err id={id('datang') + '-e'} m={E.datang} />
              </div>
              <div className="nf-f c4">
                <label className="nf-l" htmlFor={id('pakai')}>Tanggal pakai {nonBuf ? <span className="nf-req">wajib</span> : <span className="nf-opt">opsional</span>}</label>
                <input id={id('pakai')} type="date" value={x.pakai} onChange={ev => set(i, 'pakai', ev.target.value)} {...bad(E.pakai, id('pakai') + '-e')} />
                {x.datang && x.pakai != x.datang ? <button type="button" className="nf-link nd-lk" onClick={() => set(i, 'pakai', x.datang)}>Samakan dengan tanggal butuh</button> : null}
                <Err id={id('pakai') + '-e'} m={E.pakai} />
              </div>
              <div className="c12 nd-quick" role="group" aria-label="Pilihan cepat tanggal butuh">
                <span className="nf-l">Pilihan cepat</span>
                {dateOpts(min).map(([d, t]) => (
                  <button type="button" key={d} className="nd-chip" aria-pressed={x.datang == d} onClick={() => set(i, 'datang', d)}>{t}<small>{D(d)}</small></button>
                ))}
              </div>
            </div>
          </div>

          <div className="nd-sec">
            <h3>Detail tambahan <small>opsional</small></h3>
            <div className="nd-g">
              <div className="nf-f c4">
                <span className="nf-l">Type</span>
                <div className="nf-seg" role="group" aria-label="Type">
                  {TIPE.map(o => <button type="button" key={o} aria-pressed={(x.tipe || 'Local') === o} onClick={() => set(i, 'tipe', o)}>{o}</button>)}
                </div>
              </div>
              <div className="nf-f c4">
                <span className="nf-l">Prioritas</span>
                <div className="nf-seg" role="group" aria-label="Prioritas">
                  {URGENT.map(o => <button type="button" key={o} aria-pressed={(x.urgent || 'Non Urgent') === o} onClick={() => set(i, 'urgent', o)}>{o}</button>)}
                </div>
              </div>
              <div className="nf-f c4">
                <label className="nf-l" htmlFor={id('mesin')}>Pengguna / Mesin</label>
                <input id={id('mesin')} value={x.mesin || ''} onChange={ev => set(i, 'mesin', ev.target.value)} placeholder="Contoh: PM 1000" {...bad(E.mesin, id('mesin') + '-e')} />
                <Err id={id('mesin') + '-e'} m={E.mesin} />
              </div>
              <div className="nf-f c6">
                <label className="nf-l" htmlFor={id('spek')}>Spek / Type</label>
                <input id={id('spek')} value={x.spek || ''} onChange={ev => set(i, 'spek', ev.target.value)} {...bad(E.spek, id('spek') + '-e')} />
                <Err id={id('spek') + '-e'} m={E.spek} />
              </div>
              <div className="nf-f c6">
                <label className="nf-l" htmlFor={id('ket')}>Keterangan</label>
                <input id={id('ket')} value={x.ket || ''} onChange={ev => set(i, 'ket', ev.target.value)} {...bad(E.ket, id('ket') + '-e')} />
                <Err id={id('ket') + '-e'} m={E.ket} />
              </div>
            </div>
          </div>

          <div className="nd-foot">
            <button type="button" className="btn alt" disabled={f.length >= 50} onClick={tambah}>Tambah barang lain</button>
          </div>
        </section>
      </div>
      {rev ? <ReviewSheet rows={rows} count={f.length} boss={boss} pemohon={pm && pm.need ? (pm.list.find(p => p.id == pm.value) || {}).n : ''} busy={busy} onBack={() => setRev(false)} onSend={kirim} onEdit={n => { setRev(false); setOpen(n) }} /> : null}
    </div>
  )
}
