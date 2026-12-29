import { useDeferredValue, useMemo, useState } from 'react'
import { useApp, useStatus, newLine } from '../store'
import { Hd, Judul, Empty, Pill, ReqCard, Confirm, useMore } from '../components/ui'
import { lineErrors, TIPE } from '../lib/actions'
import { useOwnRequests } from '../lib/useOwnRequests'
import { NewWide, Cepat } from './NewRequestWide'
import { ItemPicker } from '../components/ItemPicker'
import { PemohonPicker } from '../components/PemohonPicker'
import { StokPill, StokCek, StokMini } from '../components/StokInfo'
import { useMedia } from '../lib/useMedia'
import { CATS, CAT_ORDER, bySiapFirst, itemCat, reqSummary } from '../lib/reqStage'
import { D, TODAY, addDays, days, samaDept, pmAktif, gabungStok, stokTerakhir } from '../lib/utils'
import './reqsaya.css'

// Hanya request yang belum 100%. Yang sudah selesai, ditolak, atau dibatalkan pindah ke tab Histori.
// Ringkasan per tahap bisa diketuk untuk menyaring; barang siap diambil selalu di atas karena itu yang butuh tindakan pemohon.
// Ikon garis kecil untuk tampilan Request saya (hanya hiasan, selalu aria-hidden)
const Gi = ({ d, s = 20 }) => (
  <svg className="gi" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={d} /></svg>
)
const GI = {
  req: 'M9 4h6v3H9zM7 5.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6.5a1 1 0 0 0-1-1h-1M9 12h6M9 16h4',
  box: 'M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8',
  all: 'M8 12l3 3 5-6M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  siap: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  approval: 'M12 8v5M12 16.5v.01M10.3 4l-8 14a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0z',
  proses: 'M4 7h16M10 3h4M6 7l1 13h10l1-13M10 11v5M14 11v5',
  tahan: 'M10 5H8v14h2zM16 5h-2v14h2z',
  draft: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.5-4.5',
  arrow: 'M5 12h14M13 6l6 6-6 6',
}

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
      <Judul>Request saya</Judul>
      {aktif.length ? (
        <>
          {!cat && ready.length ? (
            <section className="rs-ready" aria-label="Barang siap diambil">
              <div className="rs-rh">
                <h3>{ready.length} barang siap diambil di Warehouse</h3>
                {ready.length > 3 ? <button type="button" className="lnk" onClick={() => setCat('siap')}>Lihat semua <Gi d={GI.arrow} s={16} /></button> : null}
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
            <div className="rs-sw">
              <Gi d={GI.search} s={20} />
              <input className="rs-q-in" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Cari nomor request atau nama barang" aria-label="Cari request" />
            </div>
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

// Format tanggal di input mengikuti bahasa peramban (sering bulan/hari/tahun); teks ini memastikan tanggalnya terbaca benar
const tglPanjang = t => { const d = new Date(t + 'T00:00:00'); return isNaN(d) ? '' : d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) }

export function VNew() {
  const { db: db0, sel: sel0, ui, setUi, me, act, toast } = useApp()
  const { dismissToast } = useStatus()
  // Stok hasil impor ada di tabel terpisah (db.ST): gabungkan ke barang supaya stok tampil di pilihan dan di tiap baris
  const [db, sel] = useMemo(() => {
    const M = gabungStok(db0.M, db0.ST)
    if (M === db0.M) return [db0, sel0]
    const by = new Map(M.map(m => [m.k, m]))
    return [{ ...db0, M }, { ...sel0, mi: k => by.get(k) || sel0.mi(k) }]
  }, [db0, sel0])
  const [tried, setTried] = useState(false)
  const [ganti, setGanti] = useState(false) // HP: daftar pemohon dibuka lagi setelah ada yang dipilih
  const [open, setOpen] = useState(0) // hanya satu barang yang terbuka; lainnya jadi baris ringkas
  const wide = useMedia('(min-width:1024px)') // desktop: grid baris barang ala ERP; HP: kartu yang bisa dilipat
  const f = ui.draft
  const adm = me.role == 'Admin Dept' // Admin Dept: langsung ke Buat ERO, tanpa atasan dan tanpa draft
  if (me.off) return <Empty>Akun Anda nonaktif. Hubungi admin departemen untuk mengaktifkan kembali.</Empty>

  const sats = [...new Set(db.M.map(m => m.sat).filter(Boolean))].sort()
  // Pemohon: wajib bila departemen sudah punya daftar pemohon. Hanya yang aktif yang bisa dipilih.
  const semua = (db.PM || []).filter(p => samaDept(p.dept, me.dept))
  const pm = {
    list: semua.filter(pmAktif).sort((a, b) => a.n.localeCompare(b.n, 'id')),
    need: semua.length > 0,
    value: ui.pemohon || '',
    set: v => setUi({ pemohon: v }),
    err: tried && semua.length > 0 && !(ui.pemohon && semua.some(p => p.id == ui.pemohon && pmAktif(p))) ? 'Pilih pemohon.' : '',
  }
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
    const pmBad = pm.need && !(ui.pemohon && pm.list.some(p => p.id == ui.pemohon))
    if (pmBad) {
      setTried(true)
      setTimeout(() => document.getElementById('nr-pemohon')?.focus(), 0)
      toast('Pilih pemohon terlebih dahulu.', true)
      return
    }
    if (i >= 0) {
      setTried(true)
      setOpen(i)
      const fld = FIELDS.find(k => errs[i][k])
      setTimeout(() => document.getElementById(`nr-${i}-${fld}`)?.focus(), 0)
      toast('Lengkapi isian yang belum benar (lihat pesan di bawah kolom).', true)
      return
    }
    if (await act('saveRequest', { status, lines: f, me, pemohon: ui.pemohon || '' })) {
      setTried(false)
      setUi({ draft: [newLine()], tab: adm ? 'pool' : 'req', pemohon: '' })
    }
  }


  if (wide) return <NewWide db={db} sel={sel} me={me} pm={pm} f={f} set={set} setUi={setUi} tried={tried} save={save} sats={sats} />

  const satu = f.length == 1
  const dipilih = pm.list.find(p => p.id == pm.value)
  return (
    <>
      <Hd t="Buat request" />
      <div className={'row frm-pm' + (pm.err ? ' bad' : '')}>
        {dipilih && !ganti ? (
          <div className="frm-sel">
            <span><small className="mut">Pemohon</small><b>{dipilih.n}</b><small className="mut">{dipilih.id}</small></span>
            <button type="button" className="btn alt" onClick={() => setGanti(true)}>Ganti</button>
          </div>
        ) : (
        <div className="f">
          {pm.need ? <label htmlFor="nr-pemohon">Pemohon (wajib)</label> : <b>Pemohon: {me.n}</b>}
          {pm.need ? <PemohonPicker id="nr-pemohon" items={pm.list} value={pm.value} onChange={v => { pm.set(v); setGanti(false); dismissToast() }} invalid={!!pm.err} describedBy={pm.err ? 'nr-pemohon-e' : undefined} /> : null}
          <Err id="nr-pemohon-e" m={pm.err} />
          {!pm.need ? <p className="mut">{adm ? 'Daftar pemohon belum diisi. Tambahkan di menu Pengguna & Pemohon.' : 'Request tercatat atas nama akun Anda.'}</p> : !pm.list.length ? <p className="mut">Belum ada pemohon aktif. Minta Admin Dept menambahkan atau mengaktifkan di menu Pengguna & Pemohon.</p> : null}
        </div>
        )}
      </div>
      {stokTerakhir(db.M) ? <StokMini M={db.M} /> : null}
      {f.map((x, i) => {
        const m = !x.baru && x.kode && sel.mi(x.kode)
        const min = x.baru ? TODAY : m ? addDays(TODAY, +m.lead) : TODAY
        const nonBuf = x.baru || (m && m.buf == '0')
        const E = tried ? lineErrors(sel, x) : {}
        const full = !Object.keys(lineErrors(sel, x)).length
        const id = k => `nr-${i}-${k}`
        const buka = satu || open == i // satu barang: form langsung tampil tanpa baris lipat
        const isi = [x.tipe && x.tipe != 'Local' ? x.tipe : '', !nonBuf && x.pakai ? 'Pakai ' + D(x.pakai) : '', x.spek, x.mesin, x.ket].filter(Boolean).length
        const tglPakai = (
              <div className="frm-k">
                <label htmlFor={id('pakai')}>Tanggal pakai {nonBuf ? '(wajib)' : '(opsional)'}</label>
                {x.datang ? <Cepat label="Pilih tanggal pakai cepat" value={x.pakai} onPick={v => set(i, 'pakai', v)} opts={[['Sama dengan tanggal butuh', x.datang], ['+1 minggu', addDays(x.datang, 7)]]} /> : null}
                <input id={id('pakai')} type="date" value={x.pakai} onChange={e => set(i, 'pakai', e.target.value)} {...bad(E.pakai, id('pakai') + '-e')} />
                {x.pakai && !E.pakai ? <span className="hint tgl">{tglPanjang(x.pakai)}</span> : null}
                <Err id={id('pakai') + '-e'} m={E.pakai} />
              </div>
        )
        return (
          <div className={'row ln' + (buka ? ' ln-open' : '')} key={i}>
            {satu ? null : <button type="button" className="ln-top" aria-expanded={open == i} aria-controls={`ln-${i}`} onClick={() => setOpen(open == i ? -1 : i)}>
              <span className="ln-no" aria-hidden="true">{i + 1}</span>
              <span className="ln-main">
                <b className="ln-n">{m ? m.n : x.baru ? x.nama || 'Item baru' : 'Barang belum dipilih'}</b>
                <span className="mut ln-s">
                  {[x.qty ? x.qty + ' ' + (m ? m.sat : x.um || '') : 'Jumlah belum diisi', x.tipe || 'Local', x.urgent == 'Urgent' ? 'Urgent' : '', x.baru ? 'Item baru' : ''].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className={'ln-st ' + (full ? 't-ok' : tried ? 't-bad' : 't-gray')}>{full ? 'Lengkap' : 'Lengkapi'}</span>
              <i className="itm-ch" aria-hidden="true" />
            </button>}
            <div className="ln-body" id={`ln-${i}`} hidden={!buka}>
            <div className="f">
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
                <>
                  <div className="f">
                    <label htmlFor={id('kode')}>Barang</label>
                    <ItemPicker id={id('kode')} label={`Barang, baris ${i + 1}`} items={db.M} value={x.kode} onChange={v => set(i, 'kode', v)}
                      onPicked={() => setTimeout(() => document.getElementById(id('qty'))?.focus(), 30)}
                      onBaru={q => { set(i, 'baru', true); if (q.trim()) set(i, 'nama', q.trim()) }}
                      invalid={!!E.kode} describedBy={E.kode ? id('kode') + '-e' : undefined} />
                    <Err id={id('kode') + '-e'} m={E.kode} />
                  </div>
                  {m && (
                    <div className="chips">
                      <StokPill m={m} />
                      <Pill t="t-info">{m.buf == '1' ? 'Buffer' : 'Non buffer'}</Pill>
                      {m.kons == '1' ? <Pill t="t-vio">Konsinyasi</Pill> : null}
                      <Pill t="t-gray">Paling cepat datang {m.lead} hari</Pill>
                    </div>
                  )}
                </>
              )}
              {x.kode ? null : (
                <label className="chk">
                  <input type="checkbox" checked={!!x.baru} onChange={e => set(i, 'baru', e.target.checked)} />
                  Item baru (belum terdaftar)
                </label>
              )}
              {x.baru ? <p className="mut qnew">Kode sementara (NEW-0001, dst) dibuat otomatis. Admin Warehouse mengisi article number setelah kodenya dibuat.</p> : null}

              <div className="frm-k">
                <label htmlFor={id('qty')}>Jumlah{m ? ' (' + m.sat + ')' : x.baru && x.um ? ' (' + x.um + ')' : ''}</label>
                <div className="stpr">
                  <button type="button" aria-label="Kurangi 1" disabled={!(+x.qty > 1)} onClick={() => set(i, 'qty', String(+x.qty - 1))}>−</button>
                  <input id={id('qty')} type="number" min="0" step="any" inputMode="decimal" placeholder="0" value={x.qty} onChange={e => set(i, 'qty', e.target.value)} {...bad(E.qty, id('qty') + '-e')} />
                  <button type="button" aria-label="Tambah 1" onClick={() => set(i, 'qty', String((+x.qty || 0) + 1))}>+</button>
                </div>
                <Err id={id('qty') + '-e'} m={E.qty} />
                <StokCek m={m} qty={x.qty} />
              </div>

              <div className="frm-k">
                <label htmlFor={id('datang')}>Tanggal butuh</label>
                <Cepat label="Pilih tanggal butuh cepat" value={x.datang} onPick={v => set(i, 'datang', v)}
                  opts={[...(m && +m.lead > 0 && ![3, 7, 14].includes(+m.lead) ? [['Lead time', min]] : []), ['+3 hari', addDays(TODAY, 3)], ['+1 minggu', addDays(TODAY, 7)], ['+2 minggu', addDays(TODAY, 14)]]} />
                <input id={id('datang')} type="date" min={TODAY} value={x.datang} onChange={e => set(i, 'datang', e.target.value)} {...bad(E.datang, id('datang') + '-e')} />
                {x.datang && !E.datang ? <span className="hint tgl">{tglPanjang(x.datang)}</span> : null}
                {(m || x.baru) && !E.datang && x.datang && x.datang < min ? <span className="hint" style={{ color: 'var(--warn, #9a6700)' }}>Lebih cepat dari lead time normal ({m ? m.lead : 0} hari, sekitar {D(min)}). Tetap bisa diajukan, kedatangan bisa terlambat.</span> : null}
                <Err id={id('datang') + '-e'} m={E.datang} />
              </div>

              {nonBuf ? tglPakai : null}

              <label className="chk">
                <input type="checkbox" checked={x.urgent == 'Urgent'} onChange={e => set(i, 'urgent', e.target.checked ? 'Urgent' : 'Non Urgent')} />
                Urgent
              </label>

              <details className="frm-d" ref={el => { if (el && (E.spek || E.mesin || E.ket || (!nonBuf && E.pakai))) el.open = true }}>
                <summary>Pilihan lain (opsional){isi ? <small className="mut"> {isi} terisi</small> : null}</summary>
                <div className="f">
                  {nonBuf ? null : tglPakai}
                  <Seg label="Type" value={x.tipe || 'Local'} opts={TIPE} onChange={v => set(i, 'tipe', v)} />
                  <label>Spek/Type (opsional)
                    <input id={id('spek')} value={x.spek || ''} onChange={e => set(i, 'spek', e.target.value)} {...bad(E.spek, id('spek') + '-e')} />
                    <Err id={id('spek') + '-e'} m={E.spek} />
                  </label>
                  <label>Pengguna / Mesin (opsional)
                    <input id={id('mesin')} value={x.mesin || ''} onChange={e => set(i, 'mesin', e.target.value)} placeholder="Contoh: PM 1000" {...bad(E.mesin, id('mesin') + '-e')} />
                    <Err id={id('mesin') + '-e'} m={E.mesin} />
                  </label>
                  <label>Keterangan detail (opsional)
                    <textarea id={id('ket')} rows="2" value={x.ket || ''} onChange={e => set(i, 'ket', e.target.value)} {...bad(E.ket, id('ket') + '-e')} />
                    <Err id={id('ket') + '-e'} m={E.ket} />
                  </label>
                </div>
              </details>
            </div>
            {satu ? null : (
              <div className="ln-hps">
                <Confirm className="btn bad" onConfirm={() => { setUi(s => ({ draft: s.draft.filter((_, n) => n != i) })); setOpen(-1) }}>Hapus barang ini</Confirm>
              </div>
            )}
            </div>
          </div>
        )
      })}
      {/* Muncul setelah semua barang lengkap, supaya selama mengisi hanya ada satu tombol: simpan */}
      {f.length < 50 && f.every(x => !Object.keys(lineErrors(sel, x)).length) ? (
        <button type="button" className="lnk ln-tbh" onClick={() => { setTried(false); setUi(s => ({ draft: [...s.draft, newLine()] })); setOpen(f.length) }}>+ Tambah barang lain</button>
      ) : null}
      {f.length >= 50 ? <p className="mut">Maksimal 50 barang per request.</p> : null}
      <div className="fbar" role="group" aria-label="Simpan request">
        <span className="fbar-n"><b>{f.length}</b> barang</span>
        {adm ? null : <button className="btn alt" onClick={() => save('Draft')}>Simpan draft</button>}
        <button className="btn" onClick={() => save(adm ? 'Disetujui' : 'Menunggu Approval')}>{adm ? 'Simpan, lanjut ke ERO' : 'Ajukan ke atasan'}</button>
      </div>
    </>
  )
}
