import { flushSync } from 'react-dom'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useApp, useStatus } from '../store'
import { Empty, Judul, Pill, useMore } from '../components/ui'
import { D, TODAY, addDays, avg, days, dayDiff, f1, pmAktif, sum } from '../lib/utils'
import { deptChoices, POLL_MS } from '../config'
import './dash.css'

// Kartu angka. d = { n, teks, baik }: selisih dengan periode sebelumnya; baik true/false memberi warna, null = netral (naik/turun tidak berarti baik/buruk)
const Kpi = ({ l, v, u, s, d }) => (
  <div className="kpi">
    <small className="kl">{l}</small>
    <b>{v}{u ? <i>{u}</i> : null}</b>
    {d ? <small className={'dl' + (d.n == 0 || d.baik == null ? '' : d.baik ? ' ok' : ' bad')}>{d.n > 0 ? '▲ ' : d.n < 0 ? '▼ ' : ''}{d.teks}</small> : null}
    {s ? <small className="mut">{s}</small> : null}
  </div>
)
// Selisih terhadap periode sebelumnya. lebih = true bila naik itu baik, false bila turun itu baik, null bila netral
const beda = (kini, lalu, satuan, lebih) => {
  if (kini == null || lalu == null || isNaN(kini) || isNaN(lalu)) return null
  const n = Math.round((kini - lalu) * 10) / 10
  return { n, baik: lebih == null ? null : n > 0 == lebih, teks: n == 0 ? 'tetap' : f1(Math.abs(n)) + (satuan ? ' ' + satuan : '') + ', tadinya ' + f1(lalu) + (satuan == 'poin' ? '%' : '') }
}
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

// Batas atas sumbu yang bulat (1, 2, 5, 10, 20, 50, ...) supaya garis bantu berangka enak dibaca
const bulat = n => { const p = 10 ** Math.floor(Math.log10(Math.max(1, n))); return [1, 2, 4, 5, 10].map(k => k * p).find(x => x >= n) }
const batang = (x, y, w, h) => { const r = Math.min(4, w / 2, h); return `M${x} ${y + h}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y + h}z` }

// Grafik batang harian: barang tiba vs diserahkan. Arahkan, ketuk, atau fokus ke satu hari untuk melihat angkanya; tabel angka tersedia di bawah.
function Trend({ kd, sr, ps: p0, pe: p1 }) {
  const [hi, setHi] = useState(null)
  const [W, setW] = useState(720)
  const box = useRef(null)
  useEffect(() => {
    if (!box.current || typeof ResizeObserver == 'undefined') return
    const o = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))))
    o.observe(box.current)
    return () => o.disconnect()
  }, [])
  let pe = p1
  let ps = dayDiff(p0, pe) < 6 ? addDays(pe, -6) : p0 // minimal 7 hari agar batang tidak raksasa
  const panjang = dayDiff(ps, pe) + 1 > 35
  if (panjang) { // periode panjang (Semua): 35 hari terakhir yang ada aktivitasnya, supaya grafik tidak kosong saat gudang lama tidak bergerak
    const akhir = [...kd, ...sr].reduce((m, x) => (x.tgl.slice(0, 10) > m ? x.tgl.slice(0, 10) : m), '')
    if (akhir && akhir < pe) pe = akhir
    ps = addDays(pe, -34)
  }
  const n = Math.min(35, dayDiff(ps, pe) + 1)
  const rows = Array.from({ length: n }, (_, k) => {
    const d = addDays(ps, k)
    return { d, a: sum(kd.filter(x => x.tgl.slice(0, 10) == d), x => x.qty), h: sum(sr.filter(x => x.tgl.slice(0, 10) == d), x => x.qty) }
  })
  if (rows.every(r => !r.a && !r.h)) // periode tanpa aktivitas: satu keterangan, bukan grafik kosong
    return (
      <div className="trend trend-kosong">
        <b>Tiba dan diserahkan per hari</b>
        <small className="mut">Belum ada barang tiba atau diserahkan pada periode ini.</small>
      </div>
    )
  const H = 220, L = 34, B = 24, T = 8
  const mx = bulat(Math.max(...rows.flatMap(r => [r.a, r.h])))
  const pita = (W - L) / n, bw = Math.max(2, Math.min(16, (pita - 6) / 2))
  const y = v => T + (H - T - B) * (1 - v / mx)
  const tiap = Math.ceil(n / Math.max(2, Math.floor((W - L) / 62)))
  const cur = hi != null ? rows[hi] : null
  return (
    <div className="trend">
      <div className="trend-h">
        <b>Tiba dan diserahkan per hari{panjang ? <small className="mut"> ({D(ps)} sampai {D(pe)})</small> : null}</b>
        <span className="trend-lg"><i className="a" /> Tiba <i className="h" /> Diserahkan</span>
      </div>
      <div className="trend-p" ref={box} onMouseLeave={() => setHi(null)}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Grafik harian barang tiba dan diserahkan">
          {[0, mx / 2, mx].map(g => <g key={g} aria-hidden="true"><line className="gl" x1={L} x2={W} y1={y(g)} y2={y(g)} /><text className="ax" x={L - 8} y={y(g) + 4} textAnchor="end">{f1(g)}</text></g>)}
          {rows.map((r, k) => {
            const x = L + k * pita, t = x + pita / 2
            return (
              <g key={r.d} tabIndex={0} role="img" aria-label={`${D(r.d)}: tiba ${r.a}, diserahkan ${r.h}`} className={hi == k ? 'day on' : 'day'}
                onMouseEnter={() => setHi(k)} onClick={() => setHi(k)} onFocus={() => setHi(k)} onBlur={() => setHi(null)}>
                <rect className="hit" x={x} y={T} width={pita} height={H - T - B} rx="4" />
                {r.a ? <path className="ba" d={batang(t - bw - 1, y(r.a), bw, y(0) - y(r.a))} /> : null}
                {r.h ? <path className="bh" d={batang(t + 1, y(r.h), bw, y(0) - y(r.h))} /> : null}
                {(n - 1 - k) % tiap == 0 ? <text className="ax" x={k == n - 1 && pita < 46 ? W : t} y={H - 6} textAnchor={k == n - 1 && pita < 46 ? 'end' : 'middle'} aria-hidden="true">{D(r.d).split(' ').slice(0, 2).join(' ')}</text> : null}
              </g>
            )
          })}
        </svg>
        {cur ? (
          <div className="trend-t" role="status" style={{ left: Math.min(W - 84, Math.max(84, L + hi * pita + pita / 2)) }}>
            <span>{D(cur.d)}</span>
            <span><i className="a" /><b>{cur.a}</b> tiba</span>
            <span><i className="h" /><b>{cur.h}</b> diserahkan</span>
          </div>
        ) : null}
      </div>
      <details className="trend-d">
        <summary>Lihat angka harian</summary>
        <table><thead><tr><th>Tanggal</th><th>Tiba</th><th>Diserahkan</th></tr></thead>
          <tbody>{rows.filter(r => r.a || r.h).map(r => <tr key={r.d}><td>{D(r.d)}</td><td>{r.a}</td><td>{r.h}</td></tr>)}</tbody></table>
      </details>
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
  const [tb, setTb] = useState('brg') // panel rincian yang terbuka
  const [ctk, setCtk] = useState(false) // sedang dicetak: tabel tampil utuh, tanpa tombol "Tampilkan lagi"
  useEffect(() => {
    const a = () => flushSync(() => setCtk(true)), b = () => setCtk(false)
    window.addEventListener('beforeprint', a); window.addEventListener('afterprint', b)
    return () => { window.removeEventListener('beforeprint', a); window.removeEventListener('afterprint', b) }
  }, [])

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
    // Periode pembanding: minggu dibanding minggu sebelumnya, selain itu panjang yang sama tepat sebelumnya. "Semua", atau periode yang mundur melewati data pertama, tidak punya pembanding.
    const geser = pr == 'w0' || pr == 'w1' ? 7 : dayDiff(ps, pe) + 1
    const p0 = addDays(ps, -geser), p1 = addDays(pe, -geser)
    const inQ = d => !!d && d.slice(0, 10) >= p0 && d.slice(0, 10) <= p1
    const slQ = sl.filter(x => inQ(x.first)), otQ = slQ.filter(x => x.est)
    const rata = a => (a.length ? avg(a) : null)
    const lalu = pr == 'all' || !awal || p0 < awal ? null : {
      kd: sum(db.KD.filter(d => inQ(d.tgl)), d => d.qty), sr: sum(db.SR.filter(x => inQ(x.tgl)), x => x.qty), rm: db.RM.filter(x => inQ(x.at)).length,
      lt: rata(slQ.map(x => x.lt).filter(v => v != null)), pk: rata(pk.filter(x => inQ(x.t)).map(x => x.v)),
      ot: otQ.length ? (otQ.filter(x => !x.late).length / otQ.length) * 100 : null,
    }
    return {
      p0, p1, lalu, ps, pe, inP, w, kd, sr, rmP, pkP, slP,
      slT: sl.filter(x => inP(x.first) || x.open),
      ot: slP.filter(x => x.est),
      deps: deptChoices(db.U.map(u => u.dept)),
      adm: db.U.filter(u => u.role == 'Admin Warehouse' && !u.off),
    }
  }, [db, sel, pr])

  const { p0, p1, lalu, ps, pe, inP, w, kd, sr, rmP, pkP, slP, slT, ot, deps, adm } = m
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
  const [lwP, lwB] = useMore(lw), lwV = ctk ? lw : lwP, lwMore = ctk ? null : lwB
  const [picP, picB] = useMore(pics), picV = ctk ? pics : picP, picMore = ctk ? null : picB
  const [slB0, slB] = useMore(slT), slV = ctk ? slT : slB0, slMore = ctk ? null : slB
  const nUrg = w.filter(x => x.i.urgent == 'Urgent').length
  const nImp = w.filter(x => x.i.tipe == 'Import').length
  const a0 = w.filter(x => x.w < 3).length
  const a1 = w.filter(x => x.w >= 3 && x.w < 7).length
  const a2 = w.filter(x => x.w >= 7).length
  const nrAll = w.filter(x => !x.rm.length && x.w >= 3).length
  const slLate = slT.filter(x => x.late && x.open).length

  const ltK = slP.map(x => x.lt).filter(v => v != null), pkV = pkP.map(x => x.v)
  const otN = ot.filter(x => !x.late).length, otP = ot.length ? (otN / ot.length) * 100 : null
  const kini = { lt: ltK.length ? avg(ltK) : null, pk: pkV.length ? avg(pkV) : null }
  const orang = Object.values(w.reduce((o, x) => { (o[x.u] = o[x.u] || { u: x.u, by: x.by, n: 0, w: 0 }).n++; o[x.u].w = Math.max(o[x.u].w, x.w); return o }, {})).sort((p, q) => q.n - p.n || q.w - p.w)
  const buka = (k, df) => { setTb(k); if (df != null) setUi({ df }); setTimeout(() => keBagian('d-rinci'), 50) }
  const umur = [['a0', a0, 'Kurang dari 3 hari'], ['a1', a1, '3 sampai 6 hari'], ['a2', a2, '7 hari atau lebih']]
  const dept = w.some(x => !deps.includes(x.d)) ? [...deps, ''] : deps // '' = departemen lain di data lama, supaya jumlahnya cocok dengan total
  const TAB = [['brg', 'Belum diambil', w.length], ['pem', 'Pemohon', orang.length], ['srl', 'Kedatangan SRL', slT.length], ['dep', 'Departemen', dept.length], ['adm', 'Admin', adm.length]]

  return (
    <>
      <div className="hd dhd">
        <div>
          <Judul>Dashboard Warehouse</Judul>
          <p className="mut"><span className={'live' + (net.ok ? '' : ' off')} role="status"><i aria-hidden="true" />{net.ok ? 'Tersinkron ' + jam(net.at) : 'Terputus, data per ' + jam(net.at)}</span><span className="m-hide">Diperbarui otomatis tiap {Math.round(POLL_MS / 1000)} detik</span></p>
        </div>
        <div className="grid dtop">
          <label><span>Periode <small className="mut">({D(ps)} sampai {D(pe)})</small></span>
            <select value={pr} onChange={e => setUi({ dp: e.target.value })}>
              <option value="w0">Minggu ini</option>
              <option value="w1">Minggu lalu</option>
              <option value="w4">4 minggu terakhir</option>
              <option value="m0">Bulan ini</option>
              <option value="all">Semua (sejak data pertama)</option>
            </select>
          </label>
          <button className="btn alt" onClick={() => window.print()}>Cetak / PDF</button>
        </div>
      </div>
      <p className="print-only"><b className="cj">Dashboard Warehouse</b><b>Periode: {D(ps)} sampai {D(pe)}</b>. Posisi barang per {D(TODAY)}. Dicetak {D(TODAY)}.</p>

      <div className="dr dr-1">
        <section className="pnl" aria-label="Barang di gudang hari ini">
          <h3>Di gudang hari ini, belum diambil</h3>
          <div className="hero">
            <button type="button" className="hero-n" onClick={() => buka('brg', '')}><b>{w.length}</b><span>barang</span></button>
            <button type="button" className="hero-n k2" onClick={() => buka('pem')}><b>{orang.length}</b><span>Pemohon belum mengambil</span></button>
          </div>
          {w.length ? <>
            <div className="agb" aria-hidden="true">{umur.map(([k, n]) => (n ? <i key={k} className={k} style={{ flex: n }} /> : null))}</div>
            <div className="agk" role="group" aria-label="Lama barang di gudang. Ketuk untuk menyaring daftar">
              {umur.map(([k, n, t]) => <button key={k} type="button" className={k} aria-pressed={f == k} onClick={() => buka('brg', f == k ? '' : k)}><b>{n}</b><span>{t}</span></button>)}
            </div>
          </> : <p className="mut">Semua barang yang tiba sudah diambil.</p>}
        </section>

        <section className="pnl prio" aria-label="Perlu perhatian">
          <h3>Perlu perhatian</h3>
          {(a2 || nrAll || slLate) ? (
            <ul>
              {a2 ? <li><button type="button" onClick={() => buka('brg', 'a2')}><i className="d bad" aria-hidden="true" /><span><b>{a2} barang</b> menunggu 7 hari atau lebih</span><em>Lihat</em></button></li> : null}
              {nrAll ? <li><button type="button" onClick={() => buka('brg', 'none')}><i className="d warn" aria-hidden="true" /><span><b>{nrAll} barang</b> belum pernah diingatkan, sudah 3 hari atau lebih</span><em>Lihat</em></button></li> : null}
              {slLate ? <li><button type="button" onClick={() => buka('srl')}><i className="d warn" aria-hidden="true" /><span><b>{slLate} SRL</b> melewati estimasi kedatangan</span><em>Lihat</em></button></li> : null}
            </ul>
          ) : <p className="aman" role="status"><i className="d ok" aria-hidden="true" />Tidak ada yang mendesak.</p>}
        </section>
      </div>

      <h3 className="dsec">Kinerja {{ w0: 'minggu ini', w1: 'minggu lalu', w4: '4 minggu terakhir', m0: 'bulan ini', all: 'sejak data pertama' }[pr]}{lalu ? <small className="mut"> dibanding {D(p0)} sampai {D(p1)}</small> : null}</h3>
      <div className="kpis">
        <Kpi l="Barang tiba" v={f1(sum(kd, d => d.qty))} s={kd.length + ' pencatatan'} d={lalu && beda(sum(kd, d => d.qty), lalu.kd, '', null)} />
        <Kpi l="Diserahkan" v={f1(sum(sr, s => s.qty))} s={sr.length + ' serah terima'} d={lalu && beda(sum(sr, s => s.qty), lalu.sr, '', null)} />
        <Kpi l="Lead time kedatangan" v={kini.lt == null ? '-' : f1(kini.lt)} u={kini.lt == null ? '' : 'hari'} s="disetujui sampai tiba" d={lalu && beda(kini.lt, lalu.lt, 'hari', false)} />
        <Kpi l="Lead time pengambilan" v={kini.pk == null ? '-' : f1(kini.pk)} u={kini.pk == null ? '' : 'hari'} s="tiba sampai diserahkan" d={lalu && beda(kini.pk, lalu.pk, 'hari', false)} />
        <Kpi l="SRL tepat waktu" v={otP == null ? '-' : Math.round(otP) + '%'} s={ot.length ? otN + ' dari ' + ot.length + ' SRL' : 'belum ada SRL datang'} d={lalu && beda(otP == null ? null : Math.round(otP), lalu.ot == null ? null : Math.round(lalu.ot), 'poin', true)} />
        <Kpi l="Pengingat terkirim" v={rmP.length} s="oleh admin warehouse" d={lalu && beda(rmP.length, lalu.rm, '', null)} />
      </div>

      <div className="dr dr-2">
        <Trend kd={kd} sr={sr} ps={ps} pe={pe} />
        <section className="pnl dbars" aria-label="Pemohon dengan barang menunggu terbanyak">
          <h3>Barang menunggu terbanyak</h3>
          {orang.length ? orang.slice(0, 5).map(o => (
            <button key={o.u} type="button" onClick={() => setUi({ dpic: o.u })}>
              <span>{o.by}</span><em>{o.n} barang, {o.w} hari</em><i aria-hidden="true"><u style={{ width: (o.n / orang[0].n) * 100 + '%' }} /></i>
            </button>
          )) : <p className="mut">Tidak ada pemohon yang menunggu.</p>}
        </section>
      </div>

      <span id="d-rinci" className="anch" />
      <h3 className="dsec">Rincian</h3>
      <div className="tabs" role="group" aria-label="Pilih rincian">
        {TAB.map(([k, l, n]) => <button key={k} type="button" aria-pressed={tb == k} onClick={() => setTb(k)}>{l}<span>{n}</span></button>)}
      </div>

      <section className="dpn" hidden={tb != 'brg'} aria-label="Sudah sampai, belum diambil">
        <h3 className="dpn-h">Sudah sampai, belum diambil</h3>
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
        {deps.length > 1 ? <button type="button" className="chip" aria-pressed={!fd} onClick={() => setFd('')}>Semua dept</button> : null}
        {(deps.length > 1 ? deps : []).map(d => <button key={d} type="button" className="chip" aria-pressed={fd == d} onClick={() => setFd(fd == d ? '' : d)}>{d} ({w.filter(x => x.d == d).length})</button>)}
        {(f || fd || qs) && <button type="button" className="chip lnk-reset" onClick={() => { setUi({ df: '' }); setFd(''); setQs('') }}>Hapus semua filter</button>}
      </div>
      <p className="mut" style={{ gridColumn: '1/-1', margin: '6px 0 6px' }}>{lw.length} dari {w.length} barang. <span className="m-hide">Klik judul kolom untuk mengurutkan, ketuk baris untuk detail barang.</span><span className="only-m-i">Ketuk barang untuk detail.</span></p>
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

      </section>
      <section className="dpn" hidden={tb != 'pem'} aria-label="Barang menunggu per pemohon">
        <h3 className="dpn-h">Barang menunggu per pemohon</h3>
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

      </section>
      <section className="dpn" hidden={tb != 'srl'} aria-label="Lead time kedatangan per SRL">
        <h3 className="dpn-h">Lead time kedatangan per SRL</h3>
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

      </section>
      <section className="dpn" hidden={tb != 'dep'} aria-label="Per departemen">
        <h3 className="dpn-h">Per departemen</h3>
      <div className="tw tw-c" tabIndex={0} role="region" aria-label="Ringkasan per departemen">
        <table className="tbl cards">
          <thead><Th a={['Dept', 'Belum diambil', 'Rata-rata menunggu', 'Pengingat (periode)', 'Lead time pengambilan (periode)']} /></thead>
          <tbody>
            {dept.map(d => {
              const ini = x => (d ? x.d == d : !deps.includes(x.d))
              const a = w.filter(ini)
              const p = pkP.filter(ini)
              return (
                <tr key={d}>
                  <td className="ttl">{d || 'Departemen lain'}</td><td data-l="Belum diambil">{a.length}</td>
                  <td data-l="Rata-rata menunggu">{a.length ? f1(avg(a.map(x => x.w))) + ' hari' : '-'}</td>
                  <td data-l="Pengingat (periode)">{sum(a, x => x.rm.filter(r => inP(r.at)).length)}</td>
                  <td data-l="Lead time pengambilan">{p.length ? f1(avg(p.map(x => x.v))) + ' hari' : '-'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      </section>
      <section className="dpn" hidden={tb != 'adm'} aria-label="Aktivitas admin warehouse (periode)">
        <h3 className="dpn-h">Aktivitas admin warehouse (periode)</h3>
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
      </section>
    </>
  )
}
