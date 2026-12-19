import { syncThemeColor } from './themeColor'

// Tema tampilan: "" = biru (bawaan), "smoke" = White Smoke Premium. Disimpan per perangkat.
const KEY = 'siprak.tema'
export const TEMA = [['', 'Biru'], ['smoke', 'White smoke']]

export const getTema = () => {
  try { return localStorage.getItem(KEY) == 'smoke' ? 'smoke' : '' } catch { return '' }
}
export const applyTema = t => {
  const el = document.documentElement
  if (t) el.setAttribute('data-theme', t)
  else if (el.getAttribute('data-theme') == 'smoke') el.removeAttribute('data-theme')
  // warna bilah browser HP mengikuti header yang tampil (lihat themeColor.js); tidak ada daftar warna di sini
  requestAnimationFrame(syncThemeColor)
}
export const setTema = t => {
  try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY) } catch { /* penyimpanan dinonaktifkan: tema berlaku sesi ini saja */ }
  applyTema(t)
  try { window.dispatchEvent(new Event('siprak-tema')) } catch { /* abaikan */ }
}
