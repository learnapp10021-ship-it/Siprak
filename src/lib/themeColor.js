// Warna bilah status HP (meta theme-color) mengikuti permukaan paling atas yang BENAR-BENAR tampil: header aplikasi bila sudah masuk,
// layar login bila belum, dan tetap biru selama splash biru masih tampil. Dibaca dari gaya yang berlaku, jadi otomatis benar untuk
// semua tema (biru, smoke) dan mode gelap sistem tanpa daftar warna yang harus dirawat.
import { useEffect } from 'react'

export const SPLASH_COLOR = '#25507C' // sama dengan latar splash di index.html dan background_color di manifest

// "rgb(17, 20, 28)" / "rgba(17,20,28,1)" -> "#11141C"; transparan atau tak terbaca -> null
export function hexOf(css) {
  const m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+%?))?\s*\)$/.exec(String(css || '').trim())
  if (!m) return null
  const a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
  if (!(a > 0.5)) return null
  return '#' + [m[1], m[2], m[3]].map(n => Math.min(255, +n).toString(16).padStart(2, '0')).join('').toUpperCase()
}

export function syncThemeColor() {
  if (typeof document == 'undefined') return
  const metas = document.querySelectorAll('meta[name="theme-color"]')
  if (!metas.length) return
  let hex = SPLASH_COLOR
  const sp = document.getElementById('splash')
  if (!sp || sp.classList.contains('sp-out')) { // splash mulai memudar = permukaan di bawahnya yang tampil
    for (const sel of ['header', '.login']) {
      const el = document.querySelector(sel)
      const h = el && hexOf(getComputedStyle(el).backgroundColor)
      if (h) { hex = h; break }
    }
    if (hex == SPLASH_COLOR) hex = hexOf(getComputedStyle(document.body).backgroundColor) || SPLASH_COLOR
  }
  metas.forEach(m => { if (m.getAttribute('content') != hex) m.setAttribute('content', hex) })
}

let terpasang = false
const jadwalkan = () => requestAnimationFrame(syncThemeColor)
function pasangPendengar() {
  if (terpasang || typeof window == 'undefined') return
  terpasang = true
  window.addEventListener('siprak-tema', jadwalkan) // ganti tema tampilan
  try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', jadwalkan) } catch { /* peramban lama */ }
}

// Dipanggil oleh layar yang menjadi "permukaan paling atas" (Shell dan Login) saat dipasang.
export function useThemeColor() {
  useEffect(() => {
    pasangPendengar()
    const id = requestAnimationFrame(syncThemeColor)
    return () => cancelAnimationFrame(id)
  }, [])
}
