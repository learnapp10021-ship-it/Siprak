// Admin Dept: barang departemennya yang sudah ada di warehouse. "Belum diambil" diurutkan dari yang paling lama,
// "Sudah diambil" adalah riwayat serah terima terakhir. Hanya untuk mengecek status; pencatatan tetap dilakukan Admin Warehouse.
import { useDeferredValue, useMemo, useState } from 'react'
import { useApp } from '../store'
import { Empty, Hd, Pill, TabStatus, useMore } from '../components/ui'
import { D, TODAY, addDays, days } from '../lib/utils'
import './gudang.css'

const HARI = 30 // "Sudah diambil" menampilkan serah terima selama ini

export function siapDiambil(db, sel, dept) {
  const m = new Map()
  for (const i of db.I) {
    if (i.status != 'Sudah di ERO' || sel.deptOf(i) != dept) continue
    const n = sel.siap(i)
    if (!(n > 0)) continue
    const r = sel.RQ(i.req), id = sel.pemohonId(r), b = sel.mi(i.kode), tiba = sel.lastArrival(i.kon) || TODAY
    if (!m.has(id)) m.set(id, { id, nama: sel.pemohonSapa(r), items: [], lama: 0 })
    const g = m.get(id), w = Math.max(0, days(tiba))
    g.items.push({ id: i.id, kode: i.kode, n: b?.n || i.kode, sat: b?.sat || '', siap: n, qty: +i.qty, ambil: sel.diambil(i), req: i.req, srl: sel.KN(i.kon)?.srl || '-', tiba, w })
    g.lama = Math.max(g.lama, w)
  }
  const g = [...m.values()].sort((a, b) => b.lama - a.lama || a.nama.localeCompare(b.nama))
  g.forEach(x => x.items.sort((a, b) => b.w - a.w || a.n.localeCompare(b.n)))
  return g
}

export function sudahDiambil(db, sel, dept) {
  const dari = addDays(TODAY, -HARI), it = new Map(db.I.map(i => [i.id, i]))
  return db.SR.filter(s => String(s.tgl).slice(0, 10) >= dari).map(s => ({ s, i: it.get(s.item) })).filter(x => x.i && sel.deptOf(x.i) == dept)
    .map(({ s, i }) => ({ id: s.id, tgl: String(s.tgl), qty: +s.qty, ke: sel.toName(s.to), kode: i.kode, n: sel.mi(i.kode)?.n || i.kode, sat: sel.mi(i.kode)?.sat || '', req: i.req, srl: sel.KN(i.kon)?.srl || '-' }))
    .reverse().sort((a, b) => (a.tgl.slice(0, 10) < b.tgl.slice(0, 10) ? 1 : a.tgl.slice(0, 10) > b.tgl.slice(0, 10) ? -1 : 0))
}

const srl = no => (/^SRL/i.test(no) ? no : 'SRL ' + no)

// Status satu barang dalam kata sederhana: [warna, label, keterangan]
const status = i => (i.siap + i.ambil >= i.qty
  ? ['t-ok', 'Siap diambil', i.ambil ? `${i.ambil} sudah diambil` : '']
  : ['t-warn', 'Datang sebagian', `Dipesan ${i.qty}${i.ambil ? `, ${i.ambil} sudah diambil` : ''}`])

export function VGdg() {
  const { db, sel, me } = useApp()
  const [tb, setTb] = useState('')
  const [q, setQ] = useState('')
  const key = useDeferredValue(q).trim().toLowerCase()
  const siap = useMemo(() => siapDiambil(db, sel, me.dept).flatMap(g => g.items.map(i => ({ ...i, ke: g.nama }))).sort((a, b) => b.w - a.w), [db, sel, me.dept])
  const ambil = useMemo(() => sudahDiambil(db, sel, me.dept), [db, sel, me.dept])
  const l = (tb ? ambil : siap).filter(x => !key || [x.ke, x.n, x.kode, x.req, x.srl].join(' ').toLowerCase().includes(key))
  const [vis, more] = useMore(l, 25)
  return (
    <>
      <Hd t="Di warehouse" s={tb ? `Barang yang sudah diambil, ${HARI} hari terakhir.` : 'Barang yang sudah tiba di warehouse dan belum diambil.'} />
      <TabStatus label="Status barang" value={tb} onChange={setTb} opts={[['', 'Belum diambil', siap.length], ['ambil', 'Sudah diambil', ambil.length]]} />
      <input className="cr" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Cari pemohon, barang, atau SRL" aria-label="Cari pemohon, barang, atau SRL" />
      {vis.length ? (
        <div className="row gd">
          <div className="gd-r gd-t" aria-hidden="true"><span>Barang</span><span>Pemohon</span><span>Jumlah</span><span>Status</span><span>{tb ? 'Diambil' : 'Tiba'}</span></div>
          <ul aria-label={tb ? 'Sudah diambil' : 'Belum diambil'}>
            {vis.map(x => {
              const [t, lb, ket] = tb ? ['t-gray', 'Sudah diambil', ''] : status(x)
              return (
                <li key={x.id} className="gd-r">
                  <div className="gd-b"><b>{x.n}</b><small className="mut">{x.kode}, {x.req}, {srl(x.srl)}</small></div>
                  <span className="gd-p">{x.ke}</span>
                  <b className="gd-q">{tb ? x.qty : x.siap} {x.sat}</b>
                  <span className="gd-s"><Pill t={t}>{lb}</Pill>{ket ? <small className="mut">{ket}</small> : null}</span>
                  <span className="gd-w">{D(tb ? x.tgl : x.tiba)}{tb ? null : <small className={x.w >= 7 ? 'lama' : 'mut'}>{x.w > 0 ? x.w + ' hari lalu' : 'Hari ini'}</small>}</span>
                </li>
              )
            })}
          </ul>
        </div>
      ) : <Empty>{key ? 'Tidak ada yang cocok.' : tb ? `Belum ada barang yang diambil dalam ${HARI} hari terakhir.` : 'Tidak ada barang yang menunggu diambil. Barang muncul di sini begitu Admin Warehouse mencatat kedatangannya.'}</Empty>}
      {more}
    </>
  )
}
