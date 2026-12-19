import { syncThemeColor } from './themeColor'

// Menutup splash di index.html. Aman dipanggil berkali-kali atau saat splash tidak ada (mode uji).
const MIN_MS = 1200 // waktu tampil minimum (sejak halaman dibuka) supaya tidak berkedip
let done = false

export function hideSplash() {
  if (done) return
  done = true
  const el = document.getElementById('splash')
  if (!el) return
  setTimeout(() => {
    el.classList.add('sp-done') // penuhkan progress bar
    setTimeout(() => {
      el.classList.add('sp-out')
      syncThemeColor() // bilah status HP berganti dari biru splash ke warna header/login bersamaan dengan splash memudar
      setTimeout(() => el.remove(), 450)
    }, 280)
  }, Math.max(0, MIN_MS - performance.now()))
}
