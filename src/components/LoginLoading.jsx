import { useEffect, useRef, useState } from 'react'
import './loginloading.css'

// Tahap login. `phase` dari luar adalah tahap NYATA (dari respons autentikasi dan sinkronisasi data).
// Tampilan boleh menyusul dengan jeda singkat supaya tiap tahap terbaca, tetapi tidak pernah mendahului
// tahap nyata: "Login Successful" baru muncul setelah server benar-benar membalas sukses.
export const LL_STEPS = [
  ['connecting', 'Connecting'],
  ['authenticating', 'Authenticating'],
  ['syncing', 'Synchronizing Data'],
  ['success', 'Login Successful'],
]
const ORDER = LL_STEPS.map(s => s[0])

export const DWELL_MS = 380 // waktu tampil minimum per tahap
export const HOLD_MS = 900 // layar sukses ditahan sebentar sebelum menutup
export const FADE_MS = 350
export const SLOW_MS = 8000

// Progress bar: sasaran per tahap. Saat menunggu data (syncing) bar merayap pelan ke 90% dan tidak pernah penuh sebelum sukses.
const TARGET = { connecting: 0.22, authenticating: 0.5, syncing: 0.9, success: 1 }

// Mengembalikan tahap yang ditampilkan: melangkah satu per satu menuju tahap nyata, tidak pernah melewatinya.
export function useSteppedPhase(real, dwell = DWELL_MS) {
  const [shown, setShown] = useState(real)
  const since = useRef(Date.now())
  useEffect(() => {
    if (shown === real) return
    const ir = ORDER.indexOf(real)
    const is = ORDER.indexOf(shown)
    if (ir < is) { setShown(real); return }
    const t = setTimeout(() => {
      since.current = Date.now()
      setShown(ORDER[is + 1])
    }, Math.max(0, dwell - (Date.now() - since.current)))
    return () => clearTimeout(t)
  }, [real, shown, dwell])
  return shown
}

const Check = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path className="ll-tick" d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
)

export function LoginLoading({ phase = 'connecting', ms = null, onDone }) {
  const shown = useSteppedPhase(phase)
  const idx = ORDER.indexOf(shown)
  const ok = shown === 'success'
  const [leaving, setLeaving] = useState(false)
  const [slow, setSlow] = useState(false)
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false)
  const root = useRef(null)

  useEffect(() => { root.current?.focus() }, [])

  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  // Petunjuk bila satu tahap menunggu terlalu lama
  useEffect(() => {
    setSlow(false)
    if (ok) return
    const t = setTimeout(() => setSlow(true), SLOW_MS)
    return () => clearTimeout(t)
  }, [shown, ok])

  // Setelah sukses: tahan sebentar, pudar, lalu serahkan layar ke aplikasi
  useEffect(() => {
    if (!ok) return
    const t1 = setTimeout(() => setLeaving(true), HOLD_MS)
    const t2 = setTimeout(() => onDone && onDone(), HOLD_MS + FADE_MS)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [ok, onDone])

  const hint = !online ? 'Perangkat tidak terhubung ke internet.' : slow ? 'Koneksi lambat. Masih mencoba menghubungi server…' : ''
  const waiting = shown === 'syncing'

  return (
    <div
      ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="ll-t" aria-busy={ok ? 'false' : 'true'}
      className={'ll ll-' + shown + (leaving ? ' ll-out' : '') + (online ? '' : ' ll-off')}
    >
      <div className="ll-body">
        <div className="ll-link" aria-hidden="true">
          <span className="ll-node ll-dev">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" focusable="false">
              <rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" />
            </svg>
          </span>
          <span className="ll-wirew">
            <span className="ll-wire"><i className="ll-pkt" /><i className="ll-pkt ll-b" /><i className="ll-pkt ll-c" /></span>
            <span className="ll-ok"><Check size={14} /></span>
          </span>
          <span className="ll-node ll-srv">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" focusable="false">
              <rect x="3.5" y="3.5" width="17" height="7" rx="2" /><rect x="3.5" y="13.5" width="17" height="7" rx="2" /><path d="M7.5 7h.01M7.5 17h.01" />
            </svg>
          </span>
        </div>

        <h2 id="ll-t" className="ll-t">{ok ? 'Terhubung ke Server' : 'Menghubungkan ke Server'}</h2>

        <div className="ll-bar" role="progressbar" aria-label="Progres login" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(TARGET[shown] * 100)}>
          <i style={{ transform: `scaleX(${TARGET[shown]})`, transitionDuration: waiting ? '9s' : '.55s' }} />
        </div>

        <ul className="ll-steps">
          {LL_STEPS.map(([k, label], i) => {
            const st = i < idx || (ok && i === idx) ? 'done' : i === idx ? 'active' : 'wait'
            return (
              <li key={k} className={'ll-s ll-s-' + st} aria-current={st === 'active' ? 'step' : undefined}>
                <span className="ll-ic" aria-hidden="true">{st === 'done' ? <Check /> : st === 'active' ? <b className="ll-spin" /> : <b className="ll-dot" />}</span>
                <span className="ll-lb">{label}</span>
                {k === 'authenticating' && ms != null && idx >= 1 ? <span className="ll-ms">{ms} ms</span> : null}
              </li>
            )
          })}
        </ul>

        <p className="ll-hint" aria-live="polite">{hint}</p>
        <p className="ll-sr" role="status" aria-live="polite">{LL_STEPS[idx][1]}</p>
      </div>
    </div>
  )
}
