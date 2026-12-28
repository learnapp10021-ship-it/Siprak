// Status SRL dari hasil impor Monitoring. Data dibaca sekali lalu dipakai bersama semua kartu.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { monitor } from '../lib/api'
import { gabungDok } from '../lib/monitor'
import { cocokkan, indeksMonitor, pilahValidasi } from '../lib/cocok'
import { useApp } from '../store'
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

// Berjalan di latar untuk Admin Warehouse: barang SRL yang persis sama dengan laporan Monitoring langsung divalidasi,
// sehingga menu Validasi SRL hanya berisi yang benar-benar perlu diperiksa.
const ULANG_MS = 5 * 60e3
export function ValidasiOtomatis() {
  const { db, sel, act } = useApp()
  const idx = useMonitorIdx()
  const tunggu = useMemo(() => db.K.filter(k => k.tahap == 'Validasi Warehouse').map(k => k.id).join(), [db.K])
  const sudah = useRef('') // daftar yang sama tidak dikirim ulang terus-menerus bila gagal
  // Laporan bisa diimpor Admin Dept kapan saja: baca ulang saat ada SRL baru dan berkala, hanya selama masih ada yang menunggu
  useEffect(() => {
    if (!tunggu) return
    muatMonitor()
    const t = setInterval(() => { if (!document.hidden) muatMonitor() }, ULANG_MS)
    return () => clearInterval(t)
  }, [tunggu])
  useEffect(() => {
    if (!tunggu || !idx) return
    const { lolos } = pilahValidasi(db, sel, idx)
    const tanda = lolos.map(x => x.id + ':' + x.total).join()
    if (!lolos.length || tanda == sudah.current) return
    sudah.current = tanda
    act('validasiOtomatis', lolos)
  }, [tunggu, idx, db, sel, act])
  return null
}
