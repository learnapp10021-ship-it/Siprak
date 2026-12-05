import { useDeferredValue, useMemo, useState } from 'react'
import { useApp, newLine } from '../store'
import { Hd, Empty, Pill, ReqCard, Confirm, useMore } from '../components/ui'
import { lineErrors, TIPE, URGENT } from '../lib/actions'
import { useOwnRequests } from '../lib/useOwnRequests'
import { useMedia } from '../lib/useMedia'
import { CATS, CAT_ORDER, bySiapFirst, itemCat, reqSummary } from '../lib/reqStage'
import { D, TODAY, addDays, days } from '../lib/utils'
import './reqsaya.css'

// Hanya request yang belum 100%. Yang sudah selesai, ditolak, atau dibatalkan pindah ke tab Histori.
// Ringkasan per tahap bisa diketuk untuk menyaring; barang siap diambil selalu di atas karena itu yang butuh tindakan pemohon.
export function VReq() {
  const { sel, setUi } = useApp()
  const { aktif, histori } = useOwnRequests()
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const dq = useDeferredValue(q).trim().toLowerCase()

  // dihitung sekali per perubahan data, bukan tiap mengetik
  const sums = useMemo(() => aktif.map(r => reqSummary(r, sel)), [aktif, sel])
  const total = useMemo(() => {
    const t = { all: 0, siap: 0, approval: 0, proses: 0, tahan: 0, draft: 0 }
    sums.forEach(s => { t.all += s.n; CAT_ORDER.forEach(k => { t[k] += s.c[k] }) })
    return t
  }, [sums])
  const ready = useMemo(
    () => sums
      .flatMap(s => s.items.filter(i => itemCat(i, sel) == 'siap').map(i => ({ i, r: s.r, b: sel.siap(i), m: sel.mi(i.kode), w: days(sel.lastArrival(i.kon) || TODAY) })))
      .sort((x, y) => y.w - x.w),
    [sums, sel]
  )
  const list = useMemo(() => {
    let l = sums
    if (cat) l = l.filter(x => x.c[cat] > 0)
    if (dq) l = l.filter(x => (x.r.id + ' ' + x.items.map(i => (sel.mi(i.kode)?.n || '') + ' ' + i.kode).join(' ')).toLowerCase().includes(dq))
    return cat ? l : [...l].sort(bySiapFirst) // sort stabil: urutan terbaru tetap terjaga di tiap kelompok
  }, [sums, cat, dq, sel])
  const [rows, more] = useMore(list.map(x => x.r), 10)

  return (
    <>
      <Hd t="Request saya" s="Pantau barang Anda sampai diambil." />
      {aktif.length ? (
        <>
          {!cat && ready.length ? (
            <section className="rs-ready" aria-label="Barang siap diambil">
              <div className="rs-rh">
                <h3>{ready.length} barang siap diambil di Warehouse</h3>
                {ready.length > 3 ? <button type="button" className="lnk" onClick={() => setCat('siap')}>Lihat semua</button> : null}
              </div>
              <ul>
                {ready.slice(0, 3).map(x => (
                  <li key={x.i.id}>
                    <span className="rs-n"><b>{x.m?.n || x.i.kode}</b><small className="mut">{x.r.id}, di gudang {x.w} hari</small></span>
                    <span className="rs-q">{x.b} {x.m?.sat}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="rs-chips" role="group" aria-label="Saring menurut tahap">
            <button type="button" className="chip" aria-pressed={!cat} onClick={() => setCat('')}>Semua ({total.all})</button>
            {CAT_ORDER.filter(k => total[k] > 0).map(k => (
              <button key={k} type="button" className="chip" aria-pressed={cat == k} onClick={() => setCat(cat == k ? '' : k)}>{CATS[k].l} ({total[k]})</button>
            ))}
          </div>
          {aktif.length > 5 ? (
            <input className="rs-q-in" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Cari nomor request atau nama barang" aria-label="Cari request" />
          ) : null}
          <p className="mut rs-cnt" aria-live="polite">{cat || dq ? list.length + ' dari ' + aktif.length + ' request' : ''}</p>

          {rows.length ? (
            rows.map(r => <ReqCard key={r.id} r={r} mode="own" />)
          ) : (
            <Empty>
              Tidak ada request yang cocok.{' '}
              <button type="button" className="lnk" onClick={() => { setCat(''); setQ('') }}>Hapus filter</button>
            </Empty>
          )}
          {more}
        </>
      ) : (
        <Empty>
          {histori.length
            ? 'Tidak ada request yang sedang berjalan. Semua request Anda sudah selesai dan ada di Histori.'
            : 'Belum ada request. Buka tab Buat request untuk mulai.'}
        </Empty>
      )}
      {histori.length ? (
        <div style={{ marginTop: 12 }}>
          <button className="lnk" onClick={() => setUi({ tab: 'his' })}>Lihat Histori ({histori.length} request)</button>
        </div>
      ) : null}
    </>
  )
}

const FIELDS = ['kode', 'nama', 'um', 'qty', 'datang', 'pakai']

// Pesan galat di bawah kolom. aria-hidden agar tidak ikut menjadi nama <label>; dibacakan lewat aria-describedby.
const Err = ({ id, m }) => (m ? <span className="hint" id={id} aria-hidden="true">{m}</span> : null)
const bad = (m, id) => (m ? { 'aria-invalid': 'true', 'aria-describedby': id } : {})

// Pilihan dua/tiga opsi (Local/Import, Urgent/Non Urgent): tombol besar, mudah diketuk di HP
const Seg = ({ label, value, opts, onChange }) => (
  <div className="seg-w">
    <span className="seg-l">{label}</span>
    <div className="seg" role="group" aria-label={label}>
      {opts.map(o => <button type="button" key={o} className="chip" aria-pressed={value === o} onClick={() => onChange(o)}>{o}</button>)}
    </div>
  </div>
)

export function VNew() {
  const { db, sel, ui, setUi, me, act, toast } = useApp()
  const [tried, setTried] = useState(false)
  const [open, setOpen] = useState(0) // hanya satu barang yang terbuka; lainnya jadi baris ringkas
  const wide = useMedia('(min-width:1024px)') // desktop: grid baris barang ala ERP; HP: kartu yang bisa dilipat
  const f = ui.draft
  if (me.off) return <Empty>Akun Anda nonaktif. Hubungi admin departemen untuk mengaktifkan kembali.</Empty>

  const sats = [...new Set(db.M.map(m => m.sat).filter(Boolean))].sort()
  const set = (i, k, v) =>
    setUi(s => {
      const draft = s.draft.map((x, n) => (n == i ? { ...x, [k]: v } : x))
      if (k == 'kode') {
        const m = sel.mi(v)
        if (m && !draft[i].datang) draft[i].datang = addDays(TODAY, +m.lead)
      }
      // Beralih antara barang master dan item baru: kosongkan isian yang tidak berlaku
      if (k == 'baru') draft[i] = v ? { ...draft[i], kode: '' } : { ...draft[i], nama: '', um: '' }
      return { draft }
    })
  // Form baru dikosongkan HANYA setelah server memverifikasi data tersimpan
  const save = async status => {
    // Aturan yang sama dengan server (lineErrors): tandai kolom yang salah dan pindahkan fokus ke yang pertama
    const errs = f.map(x => lineErrors(sel, x))
    const i = errs.findIndex(e => Object.keys(e).length)
    if (i >= 0) {
      setTried(true)
      setOpen(i)
      const fld = FIELDS.find(k => errs[i][k])
      setTimeout(() => document.getElementById(`nr-${i}-${fld}`)?.focus(), 0)
      toast('Lengkapi isian yang belum benar (lihat pesan di bawah kolom).', true)
      return
    }
    if (await act('saveRequest', { status, lines: f, me })) {
      setTried(false)
      setUi({ draft: [newLine()], tab: 'req' })
    }
  }


  // ---------- Desktop: grid baris barang (satu baris = satu barang, isi langsung di tabel) ----------
  if (wide) {
    const boss = sel.user(me.boss)
    const W = [40, 86, 120, 48, 240, 130, 64, 76, 136, 136, 124, 130, 170, 110]
    const H = ['No', 'Type', 'Prioritas', 'Baru', 'Barang', 'Spek/Type', 'UM', 'Qty', 'Tgl butuh', 'Tgl pakai', 'Jenis', 'Pengguna / Mesin', 'Ket. detail', '']
    const rows = f.map(x => ({ x, e: lineErrors(sel, x), m: !x.baru && x.kode ? sel.mi(x.kode) : null }))
    const msgs = tried ? rows.flatMap((r, i) => FIELDS.concat(['tipe', 'urgent', 'spek', 'mesin', 'ket']).filter(k => r.e[k]).map(k => `Baris ${i + 1}: ${r.e[k]}`)) : []
    const add = () => setUi(st => ({ draft: [...st.draft, newLine()] }))
    return (
      <>
        <Hd t="Buat request" s="Isi baris barang di tabel, lalu simpan sebagai draft atau ajukan ke atasan." />
        <div className="rg-info" role="group" aria-label="Informasi request">
          <div><span>Pemohon</span><b>{me.n}</b></div>
          <div><span>Departemen</span><b>{me.dept || '-'}</b></div>
          <div><span>Atasan</span><b>{boss ? boss.n : 'Belum ada'}</b></div>
          <div><span>Tanggal</span><b>{D(TODAY)}</b></div>
        </div>
        <div className="rg-bar">
          <div className="rg-tools">
            <button type="button" className="btn alt" disabled={f.length >= 50} onClick={add}>+ Tambah baris</button>
            <span className="mut">{f.length} dari 50 baris</span>
          </div>
          <div className="rg-save" role="group" aria-label="Simpan request">
            <button className="btn alt" onClick={() => save('Draft')}>Simpan draft</button>
            <button className="btn" onClick={() => save('Menunggu Approval')}>Ajukan ke atasan</button>
          </div>
        </div>
        <div className="rg-wrap">
          <table className="rg">
            <colgroup>{W.map((w, n) => <col key={n} style={{ width: w }} />)}</colgroup>
            <thead>
              <tr>{H.map((h, n) => <th key={n} className={n == 0 ? 'c-no' : n == 7 ? 'num' : ''} scope="col">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map(({ x, e, m }, i) => {
                const id = k => `nr-${i}-${k}`
                const E = tried ? e : {}
                const nonBuf = x.baru || (m && m.buf == '0')
                const min = x.baru ? TODAY : m ? addDays(TODAY, +m.lead) : TODAY
                const td = (k, children, cls = '') => <td className={(E[k] ? 'bad ' : '') + cls} title={E[k] || undefined}>{children}</td>
                return (
                  <tr key={i}>
                    <td className="c-no"><span className={'rg-dot ' + (Object.keys(e).length ? (tried ? 'bad' : '') : 'ok')} aria-label={Object.keys(e).length ? 'Belum lengkap' : 'Lengkap'} role="img" />{i + 1}</td>
                    {td('tipe', <select aria-label={`Type, baris ${i + 1}`} value={x.tipe || 'Local'} onChange={ev => set(i, 'tipe', ev.target.value)}>{TIPE.map(o => <option key={o}>{o}</option>)}</select>)}
                    {td('urgent', <select aria-label={`Prioritas, baris ${i + 1}`} value={x.urgent || 'Non Urgent'} onChange={ev => set(i, 'urgent', ev.target.value)}>{URGENT.map(o => <option key={o}>{o}</option>)}</select>)}
                    <td><input type="checkbox" aria-label={`Item baru, baris ${i + 1}`} checked={!!x.baru} onChange={ev => set(i, 'baru', ev.target.checked)} /></td>
                    {x.baru
                      ? td('nama', <input id={id('nama')} aria-label={`Nama barang baru, baris ${i + 1}`} value={x.nama || ''} onChange={ev => set(i, 'nama', ev.target.value)} placeholder="Nama barang baru" {...bad(E.nama, id('nama') + '-e')} />)
                      : td('kode', <select id={id('kode')} aria-label={`Barang, baris ${i + 1}`} value={x.kode} onChange={ev => set(i, 'kode', ev.target.value)} {...bad(E.kode, id('kode') + '-e')}><option value="">Pilih barang</option>{db.M.map(o => <option key={o.k} value={o.k}>{o.n} ({o.k})</option>)}</select>)}
                    {td('spek', <input id={id('spek')} aria-label={`Spek/Type, baris ${i + 1}`} value={x.spek || ''} onChange={ev => set(i, 'spek', ev.target.value)} />)}
                    {x.baru
                      ? td('um', <><input id={id('um')} list="rg-um" aria-label={`Satuan, baris ${i + 1}`} value={x.um || ''} onChange={ev => set(i, 'um', ev.target.value)} placeholder="PC" /></>)
                      : <td className="rg-ro">{m ? m.sat : '-'}</td>}
                    {td('qty', <input id={id('qty')} type="number" min="0" step="any" inputMode="decimal" aria-label={`Qty, baris ${i + 1}`} value={x.qty} onChange={ev => set(i, 'qty', ev.target.value)} />, 'num')}
                    {td('datang', <input id={id('datang')} type="date" min={min} aria-label={`Tanggal butuh, baris ${i + 1}`} value={x.datang} onChange={ev => set(i, 'datang', ev.target.value)} />)}
                    {td('pakai', <input id={id('pakai')} type="date" aria-label={`Tanggal pakai${nonBuf ? ' (wajib)' : ''}, baris ${i + 1}`} aria-required={nonBuf ? 'true' : undefined} value={x.pakai} onChange={ev => set(i, 'pakai', ev.target.value)} />)}
                    <td className="rg-jenis">
                      {x.baru ? <Pill t="t-warn">Item baru</Pill> : m ? <><Pill t="t-info">{m.buf == '1' ? 'Buffer' : 'Non buffer'}</Pill>{m.kons == '1' ? <Pill t="t-vio">Konsinyasi</Pill> : null}</> : <span className="mut">-</span>}
                    </td>
                    {td('mesin', <input id={id('mesin')} aria-label={`Pengguna / Mesin, baris ${i + 1}`} value={x.mesin || ''} onChange={ev => set(i, 'mesin', ev.target.value)} placeholder="Contoh: PM 1000" />)}
                    {td('ket', <input id={id('ket')} aria-label={`Keterangan detail, baris ${i + 1}`} value={x.ket || ''} onChange={ev => set(i, 'ket', ev.target.value)} />)}
                    <td className="rg-act">
                      {f.length < 50 && <button type="button" className="lnk" onClick={() => setUi(st => ({ draft: [...st.draft.slice(0, i + 1), { ...st.draft[i] }, ...st.draft.slice(i + 1)] }))}>Salin</button>}
                      {f.length > 1 && <Confirm className="lnk bad" onConfirm={() => setUi(st => ({ draft: st.draft.filter((_, n) => n != i) }))}>Hapus</Confirm>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <datalist id="rg-um">{sats.map(u => <option key={u} value={u} />)}</datalist>
        </div>
        {msgs.length ? (
          <div className="rg-err" role="alert">
            <b>{msgs.length} isian perlu diperbaiki</b>
            <ul>{msgs.slice(0, 6).map((t, n) => <li key={n}>{t}</li>)}</ul>
            {msgs.length > 6 ? <span className="mut">dan {msgs.length - 6} lainnya.</span> : null}
          </div>
        ) : null}
        <p className="mut rg-note">Item baru (belum ada article number) mendapat kode sementara NEW-0001, dst; Admin Warehouse mengisi article number kemudian. Buffer atau non buffer diambil dari master.</p>
      </>
    )
  }

  return (
    <>
      <Hd t="Buat request" s="Satu request bisa berisi beberapa barang." />
      {f.map((x, i) => {
        const m = !x.baru && x.kode && sel.mi(x.kode)
        const min = x.baru ? TODAY : m ? addDays(TODAY, +m.lead) : TODAY
        const nonBuf = x.baru || (m && m.buf == '0')
        const E = tried ? lineErrors(sel, x) : {}
        const full = !Object.keys(lineErrors(sel, x)).length
        const id = k => `nr-${i}-${k}`
        return (
          <div className={'row ln' + (open == i ? ' ln-open' : '')} key={i}>
            <button type="button" className="ln-top" aria-expanded={open == i} aria-controls={`ln-${i}`} onClick={() => setOpen(open == i ? -1 : i)}>
              <span className="ln-no" aria-hidden="true">{i + 1}</span>
              <span className="ln-main">
                <b className="ln-n">{m ? m.n : x.baru ? x.nama || 'Item baru' : 'Barang belum dipilih'}</b>
                <span className="mut ln-s">
                  {[x.qty ? x.qty + ' ' + (m ? m.sat : x.um || '') : 'Jumlah belum diisi', x.tipe || 'Local', x.urgent == 'Urgent' ? 'Urgent' : '', x.baru ? 'Item baru' : ''].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className={'ln-st ' + (full ? 't-ok' : tried ? 't-bad' : 't-gray')}>{full ? 'Lengkap' : 'Lengkapi'}</span>
              <i className="itm-ch" aria-hidden="true" />
            </button>
            <div className="ln-body" id={`ln-${i}`} hidden={open != i}>
            <div className="f">
              <div className="seg-row">
                <Seg label="Type" value={x.tipe || 'Local'} opts={TIPE} onChange={v => set(i, 'tipe', v)} />
                <Seg label="Prioritas" value={x.urgent || 'Non Urgent'} opts={URGENT} onChange={v => set(i, 'urgent', v)} />
              </div>
              <label className="chk">
                <input type="checkbox" checked={!!x.baru} onChange={e => set(i, 'baru', e.target.checked)} />
                Item baru (belum ada article number)
              </label>
              {x.baru ? (
                <>
                  <label>Nama barang
                    <input id={id('nama')} value={x.nama || ''} onChange={e => set(i, 'nama', e.target.value)} placeholder="Contoh: BEARING 6204 2RS" {...bad(E.nama, id('nama') + '-e')} />
                    <Err id={id('nama') + '-e'} m={E.nama} />
                  </label>
                  <div className="grid">
                    <label>Spek/Type (opsional)
                      <input id={id('spek')} value={x.spek || ''} onChange={e => set(i, 'spek', e.target.value)} {...bad(E.spek, id('spek') + '-e')} />
                      <Err id={id('spek') + '-e'} m={E.spek} />
                    </label>
                    <label>Satuan (UM)
                      <input id={id('um')} list={id('um-dl')} value={x.um || ''} onChange={e => set(i, 'um', e.target.value)} placeholder="PC, SET, LB" {...bad(E.um, id('um') + '-e')} />
                      <datalist id={id('um-dl')}>{sats.map(s => <option key={s} value={s} />)}</datalist>
                      <Err id={id('um') + '-e'} m={E.um} />
                    </label>
                  </div>
                  <p className="mut qnew">Kode sementara (NEW-0001, dst) dibuat otomatis. Admin Warehouse mengisi article number setelah kodenya dibuat.</p>
                  <div className="chips"><Pill t="t-warn">Item baru</Pill><Pill t="t-info">Non buffer</Pill></div>
                </>
              ) : (
                <>
                  <label>Barang
                    <select id={id('kode')} value={x.kode} onChange={e => set(i, 'kode', e.target.value)} {...bad(E.kode, id('kode') + '-e')}>
                      <option value="">Pilih barang</option>
                      {db.M.map(o => <option key={o.k} value={o.k}>{o.n} ({o.k})</option>)}
                    </select>
                    <Err id={id('kode') + '-e'} m={E.kode} />
                  </label>
                  {m && (
                    <div className="chips">
                      <Pill t="t-info">{m.buf == '1' ? 'Buffer' : 'Non buffer'}</Pill>
                      <Pill t="t-vio">{m.kons == '1' ? 'Konsinyasi' : 'Non konsinyasi'}</Pill>
                      {m.cls ? <Pill t="t-gray">{m.cls}</Pill> : null}
                      <Pill t="t-gray">Paling cepat datang {m.lead} hari</Pill>
                    </div>
                  )}
                  <label>Spek/Type (opsional)
                    <input id={id('spek')} value={x.spek || ''} onChange={e => set(i, 'spek', e.target.value)} {...bad(E.spek, id('spek') + '-e')} />
                    <Err id={id('spek') + '-e'} m={E.spek} />
                  </label>
                </>
              )}
            </div>
            <div className="grid">
              <label>Jumlah{m ? ' (' + m.sat + ')' : x.baru && x.um ? ' (' + x.um + ')' : ''}
                <input id={id('qty')} type="number" min="0" step="any" inputMode="decimal" value={x.qty} onChange={e => set(i, 'qty', e.target.value)} {...bad(E.qty, id('qty') + '-e')} />
                <Err id={id('qty') + '-e'} m={E.qty} />
              </label>
              <label>Tanggal butuh
                <input id={id('datang')} type="date" min={min} value={x.datang} onChange={e => set(i, 'datang', e.target.value)} {...bad(E.datang, id('datang') + '-e')} />
                {(m || x.baru) && !E.datang ? <span className="hint mut">Paling cepat {D(min)}</span> : null}
                <Err id={id('datang') + '-e'} m={E.datang} />
              </label>
              <label>Tanggal pakai {nonBuf ? '(wajib)' : '(opsional)'}
                <input id={id('pakai')} type="date" value={x.pakai} onChange={e => set(i, 'pakai', e.target.value)} {...bad(E.pakai, id('pakai') + '-e')} />
                <Err id={id('pakai') + '-e'} m={E.pakai} />
              </label>
            </div>
            <div className="f">
              <label>Pengguna / Mesin (opsional)
                <input id={id('mesin')} value={x.mesin || ''} onChange={e => set(i, 'mesin', e.target.value)} placeholder="Contoh: PM 1000" {...bad(E.mesin, id('mesin') + '-e')} />
                <Err id={id('mesin') + '-e'} m={E.mesin} />
              </label>
              <label>Keterangan detail (opsional)
                <textarea id={id('ket')} rows="2" value={x.ket || ''} onChange={e => set(i, 'ket', e.target.value)} {...bad(E.ket, id('ket') + '-e')} />
                <Err id={id('ket') + '-e'} m={E.ket} />
              </label>
            </div>
            <div className="acts">
              {f.length < 50 && <button type="button" className="btn alt" onClick={() => { setUi(s => ({ draft: [...s.draft.slice(0, i + 1), { ...s.draft[i] }, ...s.draft.slice(i + 1)] })); setOpen(i + 1) }}>Salin barang ini</button>}
              {f.length > 1 && <Confirm className="btn bad" onConfirm={() => { setUi(s => ({ draft: s.draft.filter((_, n) => n != i) })); setOpen(-1) }}>Hapus barang ini</Confirm>}
              <button type="button" className="btn alt" onClick={() => setOpen(-1)}>Selesai</button>
            </div>
            </div>
          </div>
        )
      })}
      <div className="acts">
        <button className="btn alt grow" disabled={f.length >= 50} onClick={() => { setUi(s => ({ draft: [...s.draft, newLine()] })); setOpen(f.length) }}>Tambah barang</button>
      </div>
      {f.length >= 50 ? <p className="mut">Maksimal 50 barang per request.</p> : null}
      <div className="fbar" role="group" aria-label="Simpan request">
        <span className="fbar-n"><b>{f.length}</b> barang</span>
        <button className="btn alt" onClick={() => save('Draft')}>Simpan draft</button>
        <button className="btn" onClick={() => save('Menunggu Approval')}>Ajukan ke atasan</button>
      </div>
    </>
  )
}
