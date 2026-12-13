// Mengatur dan menutup splash di index.html. Aman dipanggil berkali-kali atau saat splash tidak ada (mode uji).
const MIN_MS = 1200 // waktu tampil minimum (sejak halaman dibuka) supaya tidak berkedip
let done = false

// Tahap nyata boot: p = 0..1 (lebar progress bar), teks = keterangan di bawah bar.
// Hanya maju: tahap yang lebih awal tidak menarik bar mundur.
let last = 0
export function setSplash(p, teks) {
  if (done || p <= last) return
  last = p
  const el = document.getElementById('splash')
  if (!el) return
  el.style.setProperty('--p', String(p))
  const t = el.querySelector('#sp-st')
  if (t && teks) t.textContent = teks
}

export function hideSplash() {
  if (done) return
  done = true
  const el = document.getElementById('splash')
  if (!el) return
  setTimeout(() => {
    const t = el.querySelector('#sp-st')
    if (t) t.textContent = 'Siap'
    el.classList.add('sp-done') // penuhkan progress bar
    setTimeout(() => {
      el.classList.add('sp-out')
      setTimeout(() => el.remove(), 500)
    }, 320)
  }, Math.max(0, MIN_MS - performance.now()))
}
