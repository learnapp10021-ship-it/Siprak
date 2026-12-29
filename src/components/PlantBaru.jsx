import { useCallback, useEffect, useState } from 'react'
import { plantLain } from '../lib/api'
import { useApp } from '../store'
import { PIN_OK, pinAcak } from './Overlays'
import { copyText } from './ui'

// Admin Warehouse plant asal menyiapkan admin pertama plant lain. Kartu hilang sendiri setelah semua plant punya admin.
export function PlantBaru({ api = plantLain }) {
  const { toast } = useApp()
  const [l, setL] = useState([])
  const [jadi, setJadi] = useState([]) // PIN tidak bisa dilihat lagi: tetap tampil sampai ditutup
  const load = useCallback(() => api && api.daftar().then(setL, () => {}), [api])
  useEffect(() => { load() }, [load])
  if (!l.length && !jadi.length) return null
  return (
    <div className="row pln">
      <b>Siapkan plant lain</b>
      {l.length ? <p className="mut">Buat satu admin untuk tiap plant. Setelah itu admin plant tersebut mengatur pengguna dan Spreadsheet-nya sendiri.</p> : null}
      {jadi.map(j => (
        <div className="pln-j" key={j.kode}>
          <p>Admin <b>{j.nama}</b> siap: {j.orang}, PIN <b>{j.pin}</b>. Catat sekarang, PIN tidak bisa dilihat lagi.</p>
          <div className="acts">
            <button className="btn alt" onClick={() => copyText(`NRB ${location.origin}${location.pathname}\nPlant: ${j.nama}\nNama: ${j.orang}\nPIN: ${j.pin}`, toast)}>Salin untuk dikirim</button>
            <button className="btn alt" onClick={() => setJadi(a => a.filter(x => x.kode != j.kode))}>Sudah dicatat</button>
          </div>
        </div>
      ))}
      {l.map(p => <Baris key={p.kode} p={p} api={api} toast={toast} onJadi={(orang, pin) => { setJadi(a => [...a, { ...p, orang, pin }]); setL(a => a.filter(x => x.kode != p.kode)) }} />)}
    </div>
  )
}

function Baris({ p, api, toast, onJadi }) {
  const [n, setN] = useState('')
  const [pin, setPin] = useState(pinAcak)
  const [busy, setBusy] = useState(false)
  const buat = async e => {
    e.preventDefault()
    setBusy(true)
    const r = await api.buat(p.kode, n.trim(), pin).catch(() => ({ ok: false, err: 'Tidak bisa terhubung ke server. Coba lagi.' }))
    setBusy(false)
    if (!r.ok) { toast(r.err, true); return }
    onJadi(n.trim(), pin)
  }
  return (
    <form className="pln-f f" onSubmit={buat}>
      <label>Nama admin {p.nama}<input value={n} onChange={e => setN(e.target.value)} placeholder="Nama lengkap" autoComplete="off" /></label>
      <label>PIN {p.nama} (3 sampai 6 angka)<input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="off" /></label>
      <button className="btn" disabled={busy || !n.trim() || !PIN_OK.test(pin)}>{busy ? 'Membuat…' : 'Buat admin'}</button>
    </form>
  )
}
