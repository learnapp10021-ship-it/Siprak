import { useCallback, useEffect, useRef, useState } from 'react'
import nrbMark from '../assets/nrb-mark.svg'
import { useThemeColor } from '../lib/themeColor'
import { UkuranSwitch } from './UkuranSwitch'
import { PLANT } from '../config'
import { BUILD_ID, adaVersiBaru, idServer } from '../lib/versi'
import { daftarPlant } from '../lib/plant'

const ORDER = ['User', 'Atasan', 'Admin Dept', 'Admin Warehouse', 'Spv Warehouse']

const pesanMuat = e => (e && e.jelas ? e.message : 'Daftar pengguna tidak bisa dimuat. Periksa koneksi, lalu coba lagi.')

const groupByRole = users =>
  [...new Set([...ORDER, ...users.map(u => u.role)])]
    .map(r => [r, users.filter(u => u.role == r).sort((a, b) => String(a.n).localeCompare(String(b.n)))])
    .filter(([, a]) => a.length)

// Masuk. Jalur database (signIn + loadUsers): pilih nama dari daftar pengguna aktif, lalu PIN angka.
// Jalur lokal (onPick): pilih pengguna saja, hanya untuk pengembangan.
export function Login({ users = [], onPick, signIn, loadUsers, loadPlants, plant, onPlant, onNama }) {
  useThemeColor()
  const [uid, setUid] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [list, setList] = useState(signIn ? null : users) // null = sedang memuat
  const [loadErr, setLoadErr] = useState('')
  const sel = useRef(null)
  const pin = useRef(null)

  const load = useCallback(() => {
    if (!signIn || !loadUsers) return
    setList(null)
    setLoadErr('')
    return loadUsers().then(
      a => setList(a),
      e => setLoadErr(pesanMuat(e))
    )
  }, [signIn, loadUsers])

  useEffect(() => {
    let live = true
    if (signIn && loadUsers) {
      loadUsers().then(
        a => live && setList(a),
        e => live && setLoadErr(pesanMuat(e))
      )
    }
    return () => { live = false }
  }, [signIn, loadUsers])

  // Pilihan plant: hanya tampil bila databasenya berisi lebih dari satu plant
  const [info, setInfo] = useState('')
  const [plants, setPlants] = useState(() => (loadPlants ? daftarPlant.baca() : []))
  useEffect(() => {
    if (!loadPlants) return
    let live = true
    loadPlants().then(a => {
      if (!live) return
      setInfo(a.length ? `${a.length} plant` : 'daftar plant kosong')
      if (!a.length) return // gagal dimuat atau hanya satu plant: biarkan seperti terakhir
      setPlants(a)
      daftarPlant.simpan(a)
      const p = a.find(x => x.kode == plant)
      if (a.length > 1 && p) onNama?.(p)
    }, e => live && setInfo(e?.code == 'PGRST202' ? 'daftar plant belum terpasang di database' : `daftar plant gagal dimuat (${e?.code || 'jaringan'})`))
    return () => { live = false }
  }, [loadPlants, plant, onNama])
  // Belum ada yang diisi di layar login, jadi versi lama dari simpanan perangkat aman diganti langsung (sekali per versi).
  useEffect(() => {
    if (!import.meta.env.PROD || !signIn) return
    idServer().then(s => {
      if (!adaVersiBaru(BUILD_ID, s)) return
      try { if (sessionStorage.getItem('nrb.versi') === s) return; sessionStorage.setItem('nrb.versi', s) } catch { return }
      location.reload()
    })
  }, [signIn])

  const roles = groupByRole(list || [])

  const submit = async e => {
    e.preventDefault()
    if (busy) return
    if (!uid) {
      setErr('Pilih nama Anda terlebih dahulu.')
      sel.current?.focus()
      return
    }
    if (signIn) {
      if (!pw) { setErr('Isi PIN.'); pin.current?.focus(); return }
      setBusy(true)
      const r = await signIn(uid, pw).catch(() => ({ ok: false, err: 'Tidak bisa terhubung ke server. Coba lagi.' }))
      if (!r.ok) { setErr(r.err); setPw(''); setBusy(false); pin.current?.focus() }
      return
    }
    onPick(uid)
  }

  const picker = (
    <select
      ref={sel} className="login-in" value={uid} aria-label="Nama pengguna" aria-invalid={err && !uid ? 'true' : undefined}
      disabled={signIn && list === null}
      onChange={e => { setUid(e.target.value); setErr('') }}
    >
      <option value="">{signIn && list === null ? 'Memuat daftar nama…' : 'Pilih nama'}</option>
      {roles.map(([r, a]) => (
        <optgroup key={r} label={r}>
          {a.map(u => <option key={u.id} value={u.id} disabled={!!u.off}>{u.n} ({u.dept}){u.off ? ', nonaktif' : ''}</option>)}
        </optgroup>
      ))}
    </select>
  )

  return (
    <div className="login">
      <aside className="login-side" aria-hidden="true">
        <p className="ls-h">Dari request sampai barang di tangan, terpantau di satu tempat.</p>
        <ol>{[['Ajuan', 'Pemohon membuat request'], ['Setuju', 'Atasan menyetujui'], ['ERO', 'Admin membuat SRL'], ['Tiba', 'Warehouse menerima barang'], ['Ambil', 'Pemohon menerima barang']].map(([a, b]) => <li key={a}><b>{a}</b><span>{b}</span></li>)}</ol>
      </aside>
      <div className="login-main">
      <img className="login-mark" src={nrbMark} width="58" height="56" alt="" decoding="async" />
      <h1 className="login-t">NRB</h1>
      <p className="login-sub">Nota Request Barang</p>
      {PLANT && plants.length < 2 ? <p className="login-plant">{PLANT}</p> : null}
      <form className="login-card" onSubmit={submit} noValidate>
        {plants.length > 1 ? (
          <div className="login-pl" role="group" aria-label="Plant">
            {plants.map(p => <button key={p.kode} type="button" aria-pressed={p.kode == plant} onClick={() => p.kode != plant && onPlant(p)}>{p.nama}</button>)}
          </div>
        ) : null}
        {err ? <div className="login-err" role="alert">{err}</div> : null}
        {signIn && loadErr ? (
          <div className="login-err" role="alert">
            {loadErr}
            <button type="button" className="login-retry" onClick={load}>Coba lagi</button>
          </div>
        ) : picker}
        {signIn && loadErr ? null : (
          <input
            ref={pin} className="login-in" type="password" placeholder={signIn ? 'PIN' : 'Password'} aria-label={signIn ? 'PIN' : 'Password'}
            value={pw} onChange={e => { setPw(signIn ? e.target.value.replace(/\D/g, '') : e.target.value); setErr('') }}
            autoComplete="current-password" inputMode={signIn ? 'numeric' : undefined} pattern={signIn ? '[0-9]*' : undefined}
          />
        )}
        {signIn && list && !list.length && plants.length > 1 ? <p className="login-kosong">Plant ini belum punya pengguna. Admin Warehouse {plants[0].nama} membuat admin pertamanya di menu Pengguna.</p> : null}
        <button type="submit" className="login-btn" disabled={busy || (signIn && (list === null || !!loadErr))}>{busy ? 'Memeriksa…' : 'Login'}</button>
      </form>
      <div className="login-uk"><span>Ukuran huruf</span><UkuranSwitch terang /></div>
      {signIn && info ? <p className="login-v">Versi {BUILD_ID} · {info}</p> : null}
      </div>
    </div>
  )
}
