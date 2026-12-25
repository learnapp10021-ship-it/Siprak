// Ukuran huruf dan kontrol: biasa | besar (bawaan) | sangat besar. Disimpan per perangkat, berlaku juga di layar login.
const KEY = 'siprak.ukuran'
export const UKURAN = [['biasa', 'A', 'Huruf biasa'], ['besar', 'A+', 'Huruf besar'], ['xl', 'A++', 'Huruf sangat besar']]
export const getUkuran = () => {
  try { const v = localStorage.getItem(KEY); return UKURAN.some(u => u[0] == v) ? v : 'besar' } catch { return 'besar' }
}
export const applyUkuran = u => document.documentElement.setAttribute('data-ukuran', u)
export const setUkuran = u => {
  try { localStorage.setItem(KEY, u) } catch { /* penyimpanan dinonaktifkan: berlaku sesi ini saja */ }
  applyUkuran(u)
  try { window.dispatchEvent(new Event('siprak-ukuran')) } catch { /* abaikan */ }
}
