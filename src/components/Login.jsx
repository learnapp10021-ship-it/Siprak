import { useCallback, useEffect, useRef, useState } from 'react'
import logo from '../assets/logo-dbc.png'
import './login.css'

const ORDER = ['User', 'Atasan', 'Admin Dept', 'Admin Warehouse', 'Spv Warehouse']

const groupByRole = users =>
  [...new Set([...ORDER, ...users.map(u => u.role)])]
    .map(r => [r, users.filter(u => u.role == r).sort((a, b) => String(a.n).localeCompare(String(b.n)))])
    .filter(([, a]) => a.length)

// Masuk. Jalur database (signIn + loadUsers): pilih nama dari daftar pengguna aktif, lalu PIN angka.
// Jalur lokal (onPick): pilih pengguna saja, hanya untuk pengembangan.
export function Login({ users = [], onPick, signIn, loadUsers }) {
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
      () => setLoadErr('Daftar pengguna tidak bisa dimuat. Periksa koneksi, lalu coba lagi.')
    )
  }, [signIn, loadUsers])

  useEffect(() => {
    let live = true
    if (signIn && loadUsers) {
      loadUsers().then(
        a => live && setList(a),
        () => live && setLoadErr('Daftar pengguna tidak bisa dimuat. Periksa koneksi, lalu coba lagi.')
      )
    }
    return () => { live = false }
  }, [signIn, loadUsers])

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

  const loading = !!signIn && list === null
  const picker = (
    <div className={'login-field' + (loading ? ' is-load' : '')} aria-busy={loading ? 'true' : undefined}>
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
    </div>
  )

  return (
    <div className="login">
      <h1 className="login-t">NRB</h1>
      <p className="login-sub">Nota Request Barang</p>
      <form className="login-card" onSubmit={submit} noValidate>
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
        <button type="submit" className={'login-btn' + (busy ? ' is-busy' : '')} aria-busy={busy ? 'true' : undefined} disabled={busy || (signIn && (list === null || !!loadErr))}>
          {busy ? <><span className="login-spin" aria-hidden="true" /><span>Menghubungkan…</span></> : 'Login'}
        </button>
        <img className="login-logo" src={logo} width="334" height="167" decoding="async" alt="DBC, Inspired to Exceed" />
      </form>
    </div>
  )
}
