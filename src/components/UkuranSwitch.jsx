import { useEffect, useState } from 'react'
import { UKURAN, getUkuran, setUkuran } from '../lib/ukuran'

// Tiga tombol ukuran huruf (A, A+, A++). terang = dipakai di latar terang (layar login, menu HP).
export function UkuranSwitch({ terang }) {
  const [u, setU] = useState(getUkuran)
  useEffect(() => {
    const h = () => setU(getUkuran())
    window.addEventListener('siprak-ukuran', h)
    return () => window.removeEventListener('siprak-ukuran', h)
  }, [])
  return (
    <div className={'usw' + (terang ? ' terang' : '')} role="group" aria-label="Ukuran huruf">
      {UKURAN.map(([k, t, n]) => (
        <button key={k} type="button" aria-pressed={u == k} aria-label={n} title={n} onClick={() => setUkuran(k)}>{t}</button>
      ))}
    </div>
  )
}
