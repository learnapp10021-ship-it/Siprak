import { useDeferredValue, useMemo, useState } from 'react'
import { useApp, useStatus } from '../store'
import { Hd, Empty, Pill, Srl, useMore } from '../components/ui'
import { D, TODAY, addDays, avg, days, dayDiff, f1, pmAktif, sum } from '../lib/utils'
import { deptChoices, POLL_MS } from '../config'
import './dash.css'

const Kpi = ({ l, v, s }) => (
  <div className="kpi"><small className="mut">{l}</small><b>{v}</b>{s ? <small className="mut">{s}</small> : null}</div>
)
const KpiBtn = ({ l, v, s, on, onClick }) => (
  <button className={'kpi kbtn' + (on ? ' on' : '')} onClick={onClick} aria-pressed={on}>
    <small className="mut">{l}</small><b>{v}</b><small className="mut">{s}</small>
  </button>
)
const jam = t => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/\./g, ':')
const keBagian = id => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }
const Th = ({ a }) => <tr>{a.map(x => <th key={x}>{x}</th>)}</tr>
const agePill = w => (w >= 7 ? 't-bad' : w >= 3 ? 't-warn' : 't-gray')
const rowKey = fn => e => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    fn()
  }
}

// Grafik batang harian: barang tiba vs diserahkan. Sorot batang dengan hover atau fokus; nilai tampil di bawah grafik.
function Trend({ kd, sr, ps: p0, pe }) {
  const [hi, setHi] = useState(null)
  let ps = dayDiff(p0, pe) < 6 ? addDays(pe, -6) : p0 // minimal 7 hari agar batang tidak raksasa
  const panjang = dayDiff(ps, pe) + 1 > 35
  if (panjang) ps = addDays(pe, -34) // periode panjang (Semua): grafik menampilkan 35 hari terakhir
  const n = Math.min(35, dayDiff(ps, pe) + 1)
  const rows = Array.from({ length: n }, (_, k) => {
    const d = addDays(ps, k)
    return { d, a: sum(kd.filter(x => x.tgl.slice(0, 10) == d), x => x.qty), h: sum(sr.filter(x => x.tgl.slice(0, 10) == d), x => x.qty) }
  })
  const mx = Math.max(1, ...rows.flatMap(r => [r.a, r.h]))
  const H = 110
  const cur = hi != null ? rows[hi] : null
  if (rows.every(r => !r.a && !r.h)) // periode tanpa aktivitas: cukup satu baris, bukan grafik kosong setinggi 270px
    return (
      <div className="trend trend-kosong" style={{ gridColumn: '1/-1' }}>
        <b>Tiba dan diserahkan per hari</b>
        <small className="mut">Belum ada barang tiba atau diserahkan pada periode ini.</small>
      </div>
    )
  return (
    <div className="trend" style={{ gridColumn: '1/-1' }}>
      <div className="trend-h">
        <b>Tiba dan diserahkan per hari{panjang ? <small className="mut"> (35 hari terakhir)</small> : null}</b>
        <span className="trend-lg"><i className="a" /> Tiba <i className="h" /> Diserahkan <span className="trend-mx">maks {mx}/hari</span></span>
      </div>
      <svg viewBox={`0 0 ${n * 24} ${H}`} preserveAspectRatio="none" role="group" aria-label="Grafik harian barang tiba dan diserahkan" onMouseLeave={() => setHi(null)}>
        {[0.25, 0.5, 0.75].map(g => <line key={g} className="gl" x1="0" x2={n * 24} y1={H * g} y2={H * g} vectorEffect="non-scaling-stroke" aria-hidden="true" />)}
        {rows.map((r, k) => (
          <g key={r.d} tabIndex={0} role="img" aria-label={`${D(r.d)}: tiba ${r.a}, diserahkan ${r.h}`}
            onMouseEnter={() => setHi(k)} onFocus={() => setHi(k)} onBlur={() => setHi(null)} className={hi == k ? 'on' : ''}>
            <rect className="hit" x={k * 24} y="0" width="24" height={H} />
            <rect className="ba" x={k * 24 + 3} y={H - (r.a / mx) * H} width="8" height={(r.a / mx) * H} rx="1" />
            <rect className="bh" x={k * 24 + 12} y={H - (r.h / mx) * H} width="8" height={(r.h / mx) * H} rx="1" />
          </g>
        ))}
      </svg>
      <div className="trend-x" aria-hidden="true">{rows.map((r, k) => <span key={r.d}>{n <= 8 || k % Math.ceil(n / 8) == 0 ? D(r.d).split(' ').slice(0, 2).join(' ') : ''}</span>)}</div>
      <small className="mut trend-v">{cur ? `${D(cur.d)}: tiba ${cur.a}, diserahkan ${cur.h}` : <><span className="hov">Arahkan kursor ke batang untuk melihat angka harian.</span><span className="tch">Ketuk batang untuk melihat angka harian.</span></>}</small>
    </div>
  )
}

const SORT = {
  w: (a, b) => a.w - b.w,
  q: (a, b) => a.b - b.b,
  n: (a, b) => a.m.n.localeCompare(b.m.n),
}

export function VDash() {
  const { db, sel, ui, setUi } = useApp()
  const { net } = useStatus()
  const f = ui.df
  const pr = ui.dp
  const [qs, setQs] = useState('')
  const dqs = useDeferredValue(qs)
  const [fd, setFd] = useState('')
  const [so, setSo] = useState({ k: 'w', dir: -1 })

  const m = useMemo(() => {
    const dayOfWeek = new Date(TODAY + 'T00:00:00Z').getUTCDay()
    const ws = addDays(TODAY, -((dayOfWeek + 6) % 7))
    // "Semua": dari data tertua (kedatangan, serah terima, pengingat, request) sampai hari ini
    const tgls = [...db.KD.map(x => x.tgl), ...db.SR.map(x => x.tgl), ...db.RM.map(x => x.at), ...db.R.map(x => x.tgl)].filter(Boolean).map(x => String(x).slice(0, 10)).sort()
    const awal = tgls[0] && tgls[0] < TODAY ? tgls[0] : TODAY
    const ps = pr == 'all' ? awal : pr == 'm0' ? TODAY.slice(0, 8) + '01' : pr == 'w1' ? addDays(ws, -7) : pr == 'w4' ? addDays(ws, -21) : ws
    const pe = pr == 'w1' ? addDays(ws, -1) : TODAY
    const inP = d => !!d && d.slice(0, 10) >= ps && d.slice(0, 10) <= pe

    const w = db.I.filter(i => i.status == 'Sudah di ERO' && sel.siap(i) > 0)
      .map(i => {
        const r = sel.RQ(i.req)
        const a = sel.lastArrival(i.kon)
        return { i, m: sel.mi(i.kode), b: sel.siap(i), u: sel.pemohonId(r), by: sel.pemohonName(r), d: sel.deptOf(i), a, w: days(a || TODAY), rm: sel.reminders(i.id) }
      })
      .sort((x, y) => y.w - x.w)

    const kd = db.KD.filter(d => inP(d.tgl))
    const sr = db.SR.filter(s => inP(s.tgl))
    const rmP = db.RM.filter(x => inP(x.at))
    const pk = db.SR.filter(s => s.tgl)
      .map(s => {
        const it = db.I.find(x => x.id == s.item)
        const a = it && sel.firstArrival(it.kon)
        return a ? { d: sel.deptOf(it), v: dayDiff(a, s.tgl), t: s.tgl } : null
      })
      .filter(x => x && x.v >= 0)
    const pkP = pk.filter(x => inP(x.t))

    const sl = [...new Set(db.K.filter(k => k.srl).map(k => k.srl))].sort().reverse().map(no => {
      const ks = db.K.filter(k => k.srl == no)
      const ids = ks.map(k => k.id)
      const ap = db.I.filter(i => ids.includes(i.kon) && sel.live(i) && i.appr).map(i => i.appr.slice(0, 10)).sort()[0]
      const ds = db.KD.filter(d => ids.includes(d.kon)).map(d => d.tgl).sort()
      const est = sel.SRLof(no)?.est
      const first = ds[0]
      return {
        no, d: ks[0].dept, ap, first, est,
        tot: sum(ks, sel.total), dt: sum(ks, sel.datang),
        open: ks.some(k => sel.sisa(k) > 0),
        lt: ap && first ? dayDiff(ap, first) : null,
        late: !!est && (first ? first > est : est < TODAY),
      }
    })
    const slP = sl.filter(x => inP(x.first))
    return {
      ps, pe, inP, w, kd, sr, rmP, pkP, slP,
      slT: sl.filter(x => inP(x.first) || x.open),
      ot: slP.filter(x => x.est),
      deps: deptChoices(db.U.map(u => u.dept)),
      adm: db.U.filter(u => u.role == 'Admin Warehouse' && !u.off),
    }
  }, [db, sel, pr])

  const { ps, pe, inP, w, kd, sr, rmP, pkP, slP, slT, ot, deps, adm } = m
  const qq = dqs.trim().toLowerCase()
  const lw = w
    .filter(x => (f == 'late' ? x.w >= 3 : f == 'urgent' ? x.i.urgent == 'Urgent' : f == 'import' ? x.i.tipe == 'Import' : f == 'none' ? !x.rm.length : f == 'a0' ? x.w < 3 : f == 'a1' ? x.w >= 3 && x.w < 7 : f == 'a2' ? x.w >= 7 : true))
    .filter(x => !fd || x.d == fd)
    .filter(x => !qq || (x.m.n + ' ' + x.i.id + ' ' + x.by + ' ' + x.d).toLowerCase().includes(qq))
    .sort((x, y) => so.dir * SORT[so.k](x, y))
  const pics0 = Object.values(lw.reduce((o, x) => ((o[x.u] = o[x.u] || []).push(x), o), {}))
    .map(a => ({ u: a[0].u, by: a[0].by, d: a[0].d, a }))
    .sort((p, q) => Math.max(...q.a.map(x => x.w)) - Math.max(...p.a.map(x => x.w)))
  // Semua pemohon aktif ikut tampil (juga yang tidak punya barang menunggu) agar bisa dilacak. Saat filter status aktif hanya yang punya barang.
  const adaU = new Set(pics0.map(r => r.u))
  const kosong = f
    ? []
    : (db.PM || [])
        .filter(p => pmAktif(p) && !adaU.has(p.id) && (!fd || p.dept == fd) && (!qq || (p.n + ' ' + p.dept).toLowerCase().includes(qq)))
        .map(p => ({ u: p.id, by: p.n, d: p.dept || '', a: [] }))
        .sort((x, y) => x.by.localeCompare(y.by, 'id'))
  const pics = [...pics0, ...kosong]
  const [lwV, lwMore] = useMore(lw)
  const [picV, picMore] = useMore(pics)
  const [slV, slMore] = useMore(slT)
  const nUrg = w.filter(x => x.i.urgent == 'Urgent').length
  const nImp = w.filter(x => x.i.tipe == 'Import').length
  const a0 = w.filter(x => x.w < 3).length
  const a1 = w.filter(x => x.w >= 3 && x.w < 7).length
  const a2 = w.filter(x => x.w >= 7).length
  const pct = n => (w.length ? (n / w.length) * 100 : 0)
  const nrAll = w.filter(x => !x.rm.length && x.w >= 3).length
  const slLate = slT.filter(x => x.late && x.open).length

  return (
    <>
      <Hd t="Dashboard Warehouse" s="Posisi barang di gudang dan kinerja per periode. Pengingat oleh Admin Warehouse." />
      <div className="dstat" style={{ gridColumn: '1/-1' }}>
        <span className={'live' + (net.ok ? '' : ' off')} role="status"><i aria-hidden="true" />{net.ok ? 'Tersinkron ' + jam(net.at) : 'Terputus, data per ' + jam(net.at)}</span>
        <small className="mut">Diperbarui otomatis tiap {Math.round(POLL_MS / 1000)} detik</small>
      </div>
      <div className="dnav" role="group" aria-label="Loncat ke bagian">
        {[['d-pos', 'Posisi'], ['d-kin', 'Kinerja'], ['d-brg', 'Barang'], ['d-pem', 'Pemohon'], ['d-dep', 'Departemen'], ['d-adm', 'Admin']].map(([id, t]) => <button key={id} type="button" onClick={() => keBagian(id)}>{t}</button>)}
      </div>
      <p className="print-only"><b>Periode: {D(ps)} sampai {D(pe)}</b>. Posisi barang per {D(TODAY)}. Dicetak {D(TODAY)}.</p>
      <div className="grid dtop" style={{ gridColumn: '1/-1' }}>
        <label><span>Periode <small className="mut">({D(ps)} sampai {D(pe)})</small></span>
          <select value={pr} onChange={e => setUi({ dp: e.target.value })}>
            <option value="w0">Minggu ini</option>
            <option value="w1">Minggu lalu</option>
            <option value="w4">4 minggu terakhir</option>
            <option value="m0">Bulan ini</option>
            <option value="all">Semua (sejak data pertama)</option>
          </select>
        </label>
        <div style={{ alignSelf: 'end' }}>
          <button className="btn alt" style={{ width: '100%' }} onClick={() => window.print()}><span className="m-hide">Cetak atau simpan PDF</span><span className="only-m-i">Cetak / PDF</span></button>
        </div>
      </div>

      {(a2 || nrAll || slLate) ? (
        <section className="prio" aria-label="Perlu perhatian">
          <h3>Perlu perhatian</h3>
          <ul>
            {a2 ? <li><button type="button" onClick={() => { setUi({ df: 'a2' }); setTimeout(() => keBagian('d-brg'), 50) }}><i className="d bad" aria-hidden="true" /><span><b>{a2} barang</b> menunggu lebih dari seminggu</span><em>Lihat</em></button></li> : null}
            {nrAll ? <li><button type="button" onClick={() => { setUi({ df: 'none' }); setTimeout(() => keBagian('d-brg'), 50) }}><i className="d warn" aria-hidden="true" /><span><b>{nrAll} barang</b> belum pernah diingatkan, sudah 3 hari atau lebih</span><em>Lihat</em></button></li> : null}
            {slLate ? <li><div><i className="d warn" aria-hidden="true" /><span><b>{slLate} SRL</b> melewati estimasi kedatangan</span></div></li> : null}
          </ul>
        </section>
      ) : <p className="prio ok" role="status"><i className="d ok" aria-hidden="true" />Tidak ada yang mendesak: tidak ada barang menunggu lebih dari seminggu.</p>}

      <span id="d-pos" className="anch" />
      <Srl>Posisi hari ini</Srl>
      <div className="kpis">
        <KpiBtn l="Belum diambil" v={w.length} s="barang di gudang" on={f == ''} onClick={() => setUi({ df: '' })} />
        <KpiBtn l="Menunggu 3 hari atau lebih" v={a1 + a2} s={a2 + ' di antaranya 7 hari atau lebih'} on={f == 'late'} onClick={() => setUi({ df: 'late' })} />
        <KpiBtn l="Belum pernah diingatkan" v={w.filter(x => !x.rm.length).length} s={'dari ' + w.length + ' barang'} on={f == 'none'} onClick={() => setUi({ df: 'none' })} />
        <Kpi l="Pemohon belum mengambil" v={new Set(w.map(x => x.u)).size} s="orang pemohon" />
      </div>
      <div style={{ gridColumn: '1/-1', marginTop: 10 }}>
        <div className="agb" role="group" aria-label="Lama barang di gudang. Ketuk bagian untuk menyaring tabel">
          {[['a0', a0, 'var(--gray)', 'Kurang dari 3 hari'], ['a1', a1, 'var(--warn)', '3 sampai 6 hari'], ['a2', a2, 'var(--bad)', '7 hari atau lebih']].map(([k, n, c, t]) => (
            <button key={k} type="button" style={{ width: pct(n) + '%', background: c }} aria-pressed={f == k} title={t + ': ' + n + ' barang'} aria-label={t + ': ' + n + ' barang'} onClick={() => setUi({ df: f == k ? '' : k })} />
          ))}
        </div>
        <div className="chips agl">
          {[['a0', a0, 'Kurang dari 3 hari'], ['a1', a1, '3 sampai 6 hari'], ['a2', a2, '7 hari atau lebih']].map(([k, n, t]) => (
            <button key={k} type="button" className="chip" aria-pressed={f == k} onClick={() => setUi({ df: f == k ? '' : k })}>{t} ({n})</button>
          ))}
        </div>
      </div>

      {w.length && deps.length ? (
        <div className="dbars" style={{ gridColumn: '1/-1' }} role="group" aria-label="Barang belum diambil per departemen. Ketuk batang untuk menyaring tabel">
          <b>Belum diambil per departemen</b>
          {deps.map(d => {
            const n = w.filter(x => x.d == d).length
            const mxd = Math.max(1, ...deps.map(z => w.filter(x => x.d == z).length))
            return (
              <button key={d} type="button" aria-pressed={fd == d} onClick={() => { setFd(fd == d ? '' : d); setTimeout(() => keBagian('d-brg'), 50) }}>
                <span>{d}</span><i><u style={{ width: (n / mxd) * 100 + '%' }} /></i><em>{n}</em>
              </button>
            )
          })}
        </div>
      ) : null}

      <span id="d-kin" className="anch" />
      <Srl>Kinerja periode</Srl>
      <Trend kd={kd} sr={sr} ps={ps} pe={pe} />
      <div className="kpis">
        <Kpi l="Barang tiba" v={sum(kd, d => d.qty)} s={kd.length + ' pencatatan'} />
        <Kpi l="Diserahkan" v={sum(sr, s => s.qty)} s={sr.length + ' serah terima'} />
        <Kpi l="Lead time kedatangan" v={f1(avg(slP.map(x => x.lt).filter(v => v != null))) + (slP.length ? ' hari' : '')} s="disetujui sampai datang pertama" />
        <Kpi l="Lead time pengambilan" v={f1(avg(pkP.map(x => x.v))) + (pkP.length ? ' hari' : '')} s="datang sampai diserahkan" />
        <Kpi l="SRL tepat waktu" v={ot.length ? Math.round((ot.filter(x => !x.late).length / ot.length) * 100) + '%' : '-'} s={ot.length ? ot.filter(x => !x.late).length + ' dari ' + ot.length + ' SRL' : 'belum ada SRL datang'} />
        <Kpi l="Pengingat terkirim" v={rmP.length} s="oleh admin warehouse" />
      </div>

      <span id="d-brg" className="anch" />
      <Srl>Sudah sampai, belum diambil</Srl>
      <div className="grid dfil" style={{ gridColumn: '1/-1' }}>
        <label>Tampilkan
          <select value={f} onChange={e => setUi({ df: e.target.value })}>
            <option value="">Semua</option>
            <option value="late">Menunggu 3 hari atau lebih</option>
            <option value="none">Belum pernah diingatkan</option>
            <option value="urgent">Urgent ({nUrg})</option>
            <option value="import">Import ({nImp})</option>
            <option value="a0">Kurang dari 3 hari</option>
            <option value="a1">3 sampai 6 hari</option>
            <option value="a2">7 hari atau lebih</option>
          </select>
        </label>
        <label>Cari
          <input type="search" value={qs} placeholder="Barang, pemohon, departemen" onChange={e => setQs(e.target.value)} />
        </label>
        <label className="only-m">Urutkan
          <select value={so.k} onChange={e => setSo({ k: e.target.value, dir: e.target.value == 'n' ? 1 : -1 })}>
            <option value="w">Terlama di gudang</option>
            <option value="q">Qty terbanyak</option>
            <option value="n">Nama barang A sampai Z</option>
          </select>
        </label>
      </div>
      <div className="chips" style={{ gridColumn: '1/-1' }}>
        <button type="button" className="chip" aria-pressed={!fd} onClick={() => setFd('')}>Semua dept</button>
        {deps.map(d => <button key={d} type="button" className="chip" aria-pressed={fd == d} onClick={() => setFd(fd == d ? '' : d)}>{d} ({w.filter(x => x.d == d).length})</button>)}
        {(f || fd || qs) && <button type="button" className="chip lnk-reset" onClick={() => { setUi({ df: '' }); setFd(''); setQs('') }}>Hapus semua filter</button>}
      </div>
      <p className="mut" style={{ gridColumn: '1/-1', margin: '6px 0 6px' }}>{lw.length} dari {w.length} barang. <span className="m-hide">Ketuk kartu atau grafik untuk menyaring, klik judul kolom untuk mengurutkan, ketuk baris untuk detail barang.</span><span className="only-m-i">Ketuk kartu atau grafik untuk menyaring, ketuk barang untuk detail.</span></p>
      {lw.length ? (
        <div className="tw tw-c" tabIndex={0} role="region" aria-label="Barang yang sudah sampai dan belum diambil">
          <table className="tbl cards">
            <thead>
              <tr>
                {[['Barang', 'n'], ['Qty', 'q'], ['Pemohon'], ['Datang'], ['Di gudang', 'w'], ['Pengingat'], ['Dipakai']].map(([t, k]) => (
                  <th key={t} aria-sort={k && so.k == k ? (so.dir > 0 ? 'ascending' : 'descending') : undefined}>
                    {k ? <button type="button" className="sortb" onClick={() => setSo(o => ({ k, dir: o.k == k ? -o.dir : k == 'w' || k == 'q' ? -1 : 1 }))}>{t}{so.k == k ? (so.dir > 0 ? ' ▲' : ' ▼') : ''}</button> : t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lwV.map(x => {
                const l = x.rm[x.rm.length - 1]
                const open = () => setUi({ di: x.i.id })
                return (
                  <tr key={x.i.id} className="clk" onClick={open} onKeyDown={rowKey(open)} tabIndex={0} role="button">
                    <td className="ttl h">{x.m.n} <small className="mut">{x.i.id}</small>{x.i.urgent == 'Urgent' ? <> <Pill t="t-bad">Urgent</Pill></> : null}{x.i.tipe == 'Import' ? <> <small className="mut">Import</small></> : null}</td>
                    <td data-l="Qty">{x.b} {x.m.sat}</td>
                    <td data-l="Pemohon">{x.by}<br /><small className="mut">{x.d}</small></td>
                    <td data-l="Datang">{D(x.a)}</td>
                    <td data-l="Di gudang" className="hd"><Pill t={agePill(x.w)}>{x.w} hari</Pill></td>
                    <td data-l="Pengingat" className="wide">
                      {l ? <>{x.rm.length} kali<br /><small className="mut">{D(l.at)}, {sel.nm(l.by)}</small></> : <Pill t={x.w >= 3 ? 't-bad' : 't-gray'}>Belum</Pill>}
                    </td>
                    <td data-l="Dipakai">{x.i.pakai ? D(x.i.pakai) : '-'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Tidak ada barang yang cocok. Ubah kata kunci atau filter.</Empty>
      )}
      {lwMore}

      <span id="d-pem" className="anch" />
      <Srl>Pemohon yang belum mengambil ({pics.length} orang)</Srl>
      {pics.length ? (
        <div className="tw tw-c" tabIndex={0} role="region" aria-label="Barang menunggu per pemohon">
          <table className="tbl cards">
            <thead><Th a={['Pemohon', 'Barang', 'Isi', 'Terlama', 'Pengingat']} /></thead>
            <tbody>
              {picV.map(({ u, by, d, a }) => {
                const mx = a.length ? Math.max(...a.map(y => y.w)) : 0
                const nr = a.filter(y => !y.rm.length && y.w >= 3).length
                const open = () => setUi({ dpic: u })
                return (
                  <tr key={u} className="clk" onClick={open} onKeyDown={rowKey(open)} tabIndex={0} role="button">
                    <td className="ttl h">{by} <small className="mut">{d}</small></td>
                    <td data-l="Barang">{a.length}</td>
                    <td data-l="Isi" className="isi">
                      {a.length ? a.slice(0, 2).map(y => y.m.n + ' ' + y.b).join(', ') + (a.length > 2 ? ' +' + (a.length - 2) + ' lainnya' : '') : <span className="mut">Tidak ada barang menunggu</span>}
                    </td>
                    <td data-l="Terlama" className="hd">{a.length ? <Pill t={agePill(mx)}>{mx} hari</Pill> : <span className="mut">-</span>}</td>
                    <td data-l="Pengingat">{a.length ? <>{sum(a, y => y.rm.length)} kali{nr ? <> <Pill t="t-bad">{nr} belum diingatkan</Pill></> : null}</> : <span className="mut">-</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Tidak ada pemohon yang menunggu.</Empty>
      )}
      {picMore}

      <Srl>Lead time kedatangan per SRL</Srl>
      {slT.length ? (
        <div className="tw tw-c" tabIndex={0} role="region" aria-label="Kinerja kedatangan per SRL">
          <table className="tbl cards">
            <thead><Th a={['SRL', 'Dept', 'Disetujui', 'Datang pertama', 'Lead time', 'Estimasi', 'Status', 'Datang']} /></thead>
            <tbody>
              {slV.map(x => (
                <tr key={x.no}>
                  <td className="ttl h">{x.no}</td><td data-l="Dept">{x.d}</td>
                  <td data-l="Disetujui">{x.ap ? D(x.ap) : '-'}</td>
                  <td data-l="Datang pertama">{x.first ? D(x.first) : '-'}</td>
                  <td data-l="Lead time">{x.lt == null ? '-' : x.lt + ' hari'}</td>
                  <td data-l="Estimasi">{x.est ? D(x.est) : '-'}</td>
                  <td data-l="Status" className="hd">
                    {x.first
                      ? x.late ? <Pill t="t-bad">Telat {dayDiff(x.est, x.first)} hari</Pill> : <Pill t="t-ok">Tepat waktu</Pill>
                      : x.late ? <Pill t="t-bad">Lewat estimasi</Pill> : <Pill t="t-gray">Belum datang</Pill>}
                  </td>
                  <td data-l="Datang">{x.dt} dari {x.tot}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Tidak ada SRL pada periode ini.</Empty>
      )}
      {slMore}

      <span id="d-dep" className="anch" />
      <Srl>Per departemen</Srl>
      <div className="tw tw-c" tabIndex={0} role="region" aria-label="Ringkasan per departemen">
        <table className="tbl cards">
          <thead><Th a={['Dept', 'Belum diambil', 'Rata-rata menunggu', 'Pengingat (periode)', 'Lead time pengambilan (periode)']} /></thead>
          <tbody>
            {deps.map(d => {
              const a = w.filter(x => x.d == d)
              const p = pkP.filter(x => x.d == d)
              return (
                <tr key={d}>
                  <td className="ttl">{d}</td><td data-l="Belum diambil">{a.length}</td>
                  <td data-l="Rata-rata menunggu">{a.length ? f1(avg(a.map(x => x.w))) + ' hari' : '-'}</td>
                  <td data-l="Pengingat (periode)">{sum(a, x => x.rm.filter(r => inP(r.at)).length)}</td>
                  <td data-l="Lead time pengambilan">{p.length ? f1(avg(p.map(x => x.v))) + ' hari' : '-'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <span id="d-adm" className="anch" />
      <Srl>Aktivitas admin warehouse (periode)</Srl>
      <div className="tw tw-c" tabIndex={0} role="region" aria-label="Kinerja admin warehouse">
        <table className="tbl cards">
          <thead><Th a={['Admin', 'Kedatangan dicatat', 'Pengingat terkirim']} /></thead>
          <tbody>
            {adm.map(u => (
              <tr key={u.id}><td className="ttl">{u.n}</td><td data-l="Kedatangan dicatat">{kd.filter(d => d.by == u.id).length}</td><td data-l="Pengingat terkirim">{rmP.filter(x => x.by == u.id).length}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
