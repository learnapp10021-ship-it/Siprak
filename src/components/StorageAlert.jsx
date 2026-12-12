import { useEffect, useState } from 'react'
import { useApp } from '../store'
import { sys } from '../lib/api'
import { AUTO_KEY, fmtBytes, isAdminSys, perluAutoBackup, statusOf, unduhBackup } from '../lib/storage'

// Banner peringatan untuk admin saat penyimpanan >= 70% (kuning) atau >= 90% (merah). Saat merah, backup Excel
// diunduh otomatis di perangkat admin (paling sering sekali per 24 jam per perangkat).
export function StorageAlert({ api = sys }) {
  const { me, ui, setUi, toast } = useApp()
  const on = !!api && isAdminSys(me.role)
  const [u, setU] = useState(null)
  useEffect(() => {
    if (!on) return undefined
    let live = true
    const go = () => api.usage().then(x => live && setU(x)).catch(() => {})
    go()
    const t = setInterval(go, 30 * 60e3)
    return () => { live = false; clearInterval(t) }
  }, [on, api])
  const st = u ? statusOf(u) : null
  const level = st ? st.level : 'ok'
  useEffect(() => {
    if (!on || level != 'bad') return
    let last = null
    try { last = localStorage.getItem(AUTO_KEY) } catch { /* penyimpanan perangkat tidak tersedia */ }
    if (!perluAutoBackup(last)) return
    try { localStorage.setItem(AUTO_KEY, String(Date.now())) } catch { /* abaikan */ }
    unduhBackup(api)
      .then(r => toast(`Penyimpanan hampir penuh. Backup otomatis diunduh: ${r.nama}`))
      .catch(() => { try { localStorage.removeItem(AUTO_KEY) } catch { /* abaikan */ } })
  }, [on, level]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!on || !st || level == 'ok' || ui.tab == 'sys') return null
  return (
    <div className={'sto-alert ' + level} role="alert">
      <span>
        {level == 'bad' ? 'Penyimpanan database hampir penuh' : 'Penyimpanan database mulai terisi'}: {st.pctText} terpakai, sisa {fmtBytes(st.sisa)}.
      </span>
      <button type="button" className="btn alt" onClick={() => setUi({ tab: 'sys', menu: false })}>Lihat</button>
    </div>
  )
}
