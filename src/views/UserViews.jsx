import { useDeferredValue, useMemo, useState } from 'react'
import { useApp, newLine } from '../store'
import { Hd, Empty, ReqCard, useMore } from '../components/ui'
import { lineErrors } from '../lib/actions'
import { useOwnRequests } from '../lib/useOwnRequests'
import { NewMobile } from './NewRequestMobile'
import { NewDesktop } from './NewRequestDesktop'
import { useMedia } from '../lib/useMedia'
import { CATS, CAT_ORDER, bySiapFirst, itemCat, reqSummary } from '../lib/reqStage'
import { D, TODAY, addDays, days, samaDept, pmAktif } from '../lib/utils'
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
      <Hd t="Request saya" s="Pantau barang Anda sampai diambil" />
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

export function VNew() {
  const { db, sel, ui, setUi, me, act, toast } = useApp()
  const [tried, setTried] = useState(false)
  const [open, setOpen] = useState(0) // hanya satu barang yang terbuka; lainnya jadi baris ringkas
  const wide = useMedia('(min-width:1024px)') // desktop: daftar kiri + panel isian; HP: kartu satu per satu
  const f = ui.draft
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
  // Aturan yang sama dengan server (lineErrors): tandai kolom yang salah dan pindahkan fokus ke yang pertama
  const check = () => {
    const errs = f.map(x => lineErrors(sel, x))
    const i = errs.findIndex(e => Object.keys(e).length)
    const pmBad = pm.need && !(ui.pemohon && pm.list.some(p => p.id == ui.pemohon))
    if (i < 0 && !pmBad) return true
    setTried(true)
    if (pmBad) {
      setTimeout(() => document.getElementById('nr-pemohon')?.focus(), 0)
      toast('Pilih pemohon terlebih dahulu.', true)
      return false
    }
    setOpen(i)
    const fld = FIELDS.find(k => errs[i][k])
    setTimeout(() => document.getElementById(`nr-${i}-${fld}`)?.focus(), 0)
    toast('Lengkapi isian yang belum benar (lihat pesan di bawah kolom).', true)
    return false
  }
  // Form baru dikosongkan HANYA setelah server memverifikasi data tersimpan
  const save = async status => {
    if (!check()) return
    if (await act('saveRequest', { status, lines: f, me, pemohon: ui.pemohon || '' })) {
      setTried(false)
      setUi({ draft: [newLine()], tab: 'req', pemohon: '' })
    }
  }

  const Form = wide ? NewDesktop : NewMobile
  return <Form db={db} sel={sel} me={me} pm={pm} f={f} set={set} setUi={setUi} tried={tried} check={check} save={save} sats={sats} open={open} setOpen={setOpen} />
}
