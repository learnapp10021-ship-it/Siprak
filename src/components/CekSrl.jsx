// Status SRL dari hasil impor Monitoring. Data dibaca sekali lalu dipakai bersama semua kartu.
import { useEffect, useSyncExternalStore } from 'react'
import { monitor } from '../lib/api'
import { gabungDok } from '../lib/monitor'
import { cocokkan, indeksMonitor } from '../lib/cocok'
import { Pill } from './ui'
import { D } from '../lib/utils'

const UMUR_MS = 60e3
let idx = null // null = belum termuat
let at = 0
let jalan = null
const subs = new Set()
const subscribe = f => (subs.add(f), () => subs.delete(f))
const ambil = () => idx

export function muatMonitor(paksa) {
  if (!monitor || jalan || (!paksa && Date.now() - at < UMUR_MS)) return
  jalan = Promise.all([monitor.list(), monitor.dokList ? monitor.dokList() : []])
    .then(([rows, dok]) => {
      idx = indeksMonitor(gabungDok(rows, dok))
      at = Date.now()
      subs.forEach(f => f())
    })
    .catch(() => {}) // gagal memuat: status tidak ditampilkan, bukan ditampilkan salah
    .finally(() => { jalan = null })
}

export function useMonitorIdx() {
  const v = useSyncExternalStore(subscribe, ambil, ambil)
  useEffect(() => { muatMonitor() }, [])
  return v
}

// ringkas: untuk kartu barang (qty SRL adalah gabungan beberapa request, jadi tidak dibandingkan di sana)
export function CekSrl({ srl, kode, qty, ringkas }) {
  const i = useMonitorIdx()
  if (!i || !srl) return null
  const c = cocokkan(i, srl, kode, ringkas ? null : qty)
  if (c.status === 'belum') return <span className="cek"><Pill t="t-gray">Belum ada di impor</Pill></span>
  if (c.status === 'baru') return <span className="cek"><Pill t="t-gray">Article belum diisi</Pill></span>
  if (c.status === 'kode') return <span className="cek"><Pill t="t-bad">Kode beda, cek lagi</Pill>{ringkas ? null : <small className="mut">Di laporan: {c.kodeLaporan.join(', ') || '-'}</small>}</span>
  return (
    <span className="cek">
      <Pill t="t-ok">Cocok</Pill> <b>{c.prog || '-'}</b>
      {c.status === 'qty' ? <Pill t="t-warn">Qty beda: laporan {c.qtyLap} {c.um}</Pill> : null}
      <small className="mut">
        {[c.ap ? `${c.ap[0]} ${D(c.ap[2])}` : '', c.ro ? 'No. RO ' + c.ro : '', c.po ? 'No. PO ' + c.po : ''].filter(Boolean).join(' · ')}
      </small>
    </span>
  )
}
