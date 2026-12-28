// Admin Dept: barang departemennya yang sudah ada di warehouse. "Siap diambil" dikelompokkan per pemohon supaya mudah dikabari,
// "Sudah diambil" adalah bukti serah terima terakhir. Hanya membaca; pencatatan tetap dilakukan Admin Warehouse.
import { useDeferredValue, useMemo, useState } from 'react'
import { useApp } from '../store'
import { Empty, Hd, Pill, TabStatus, copyText, useMore } from '../components/ui'
import { D, TODAY, addDays, days } from '../lib/utils'
import './gudang.css'

const HARI = 30 // "Sudah diambil" menampilkan serah terima selama ini
const usia = w => (w >= 7 ? 't-bad' : w >= 3 ? 't-warn' : 't-gray')
const lamaTeks = w => (w > 0 ? w + ' hari di gudang' : 'Tiba hari ini')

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
const pesan = g => `Halo ${g.nama}, barang Anda sudah siap diambil di Warehouse:\n${g.items.map(x => `- ${x.n} (${x.kode}): ${x.siap} ${x.sat}, ${srl(x.srl)}`).join('\n')}`

export function VGdg() {
  const { db, sel, me, toast } = useApp()
  const [tb, setTb] = useState('')
  const [q, setQ] = useState('')
  const key = useDeferredValue(q).trim().toLowerCase()
  const siap = useMemo(() => siapDiambil(db, sel, me.dept), [db, sel, me.dept])
  const ambil = useMemo(() => sudahDiambil(db, sel, me.dept), [db, sel, me.dept])
  const kena = (...t) => !key || t.join(' ').toLowerCase().includes(key)
  // Nama pemohon cocok: tampilkan semua barangnya; selain itu hanya barang yang cocok
  const g = siap.map(x => (kena(x.nama) ? x : { ...x, items: x.items.filter(i => kena(i.n, i.kode, i.req, i.srl)) })).filter(x => x.items.length)
  const h = ambil.filter(x => kena(x.ke, x.n, x.kode, x.req, x.srl))
  const [gv, gMore] = useMore(g, 12)
  const [hv, hMore] = useMore(h, 25)
  const nSiap = siap.reduce((a, x) => a + x.items.length, 0)
  return (
    <>
      <Hd t="Barang di warehouse" s={tb ? `Serah terima ${HARI} hari terakhir.` : 'Barang yang sudah tiba dan menunggu diambil. Kabari pemohonnya.'} />
      <TabStatus label="Status barang" value={tb} onChange={setTb} opts={[['', 'Siap diambil', nSiap], ['ambil', 'Sudah diambil', ambil.length]]} />
      <input className="cr" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Cari pemohon, barang, atau SRL" aria-label="Cari pemohon, barang, atau SRL" />
      {tb ? (
        hv.length ? (
          <section className="row gd" aria-label="Sudah diambil">
            <ul>
              {hv.map(x => (
                <li key={x.id}>
                  <div><b>{x.n}</b><small className="mut">{x.kode}, {x.req}, {srl(x.srl)}</small></div>
                  <span className="gd-q">{x.qty} {x.sat}</span>
                  <span className="gd-s"><b>{x.ke}</b><small className="mut">{D(x.tgl)}</small></span>
                </li>
              ))}
            </ul>
          </section>
        ) : <Empty>{key ? 'Tidak ada yang cocok.' : `Belum ada barang yang diambil dalam ${HARI} hari terakhir.`}</Empty>
      ) : gv.length ? gv.map(x => (
        <section className="row gd" key={x.id} aria-label={'Barang ' + x.nama}>
          <div className="gd-h">
            <div><b>{x.nama}</b><small className="mut">{x.items.length} barang siap diambil</small></div>
            <div className="gd-a">
              <button type="button" className="btn alt" onClick={() => copyText(pesan(x), toast)} aria-label={'Salin pesan untuk ' + x.nama}>Salin pesan</button>
              <a className="btn alt" target="_blank" rel="noopener" href={'https://wa.me/?text=' + encodeURIComponent(pesan(x))} aria-label={'Kabari ' + x.nama + ' lewat WhatsApp'}>Kabari via WA</a>
            </div>
          </div>
          <ul>
            {x.items.map(i => (
              <li key={i.id}>
                <div><b>{i.n}</b><small className="mut">{i.kode}, {i.req}, {srl(i.srl)}</small></div>
                <span className="gd-q"><b>{i.siap} {i.sat}</b><small className="mut">{i.siap + i.ambil >= i.qty ? (i.ambil ? `${i.ambil} sudah diambil` : 'lengkap') : `dari ${i.qty} dipesan`}</small></span>
                <span className="gd-s"><Pill t={usia(i.w)}>{lamaTeks(i.w)}</Pill><small className="mut">Tiba {D(i.tiba)}</small></span>
              </li>
            ))}
          </ul>
        </section>
      )) : <Empty>{key ? 'Tidak ada yang cocok.' : 'Belum ada barang yang menunggu diambil. Barang muncul di sini begitu Admin Warehouse mencatat kedatangannya.'}</Empty>}
      {tb ? hMore : gMore}
    </>
  )
}
