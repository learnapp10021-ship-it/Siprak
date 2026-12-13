// Deteksi versi baru: build menulis version.json berisi id unik; aplikasi yang sedang terbuka membandingkan id-nya sendiri
// (__BUILD_ID__, tertanam saat build) dengan yang ada di server. Berbeda -> tampilkan tanda "Versi baru tersedia".
import { useEffect, useState } from 'react'

export const BUILD_ID = typeof __BUILD_ID__ == 'undefined' ? 'dev' : __BUILD_ID__
const CEK_MS = 10 * 60 * 1000

// Mengembalikan id versi di server, atau null bila tidak bisa dibaca (offline, mode dev, dll.).
export async function idServer(fetcher = fetch) {
  try {
    const r = await fetcher('./version.json?t=' + Date.now(), { cache: 'no-store' })
    if (!r.ok) return null
    const j = await r.json()
    return typeof j.id == 'string' && j.id ? j.id : null
  } catch {
    return null
  }
}

export const adaVersiBaru = (lokal, server) => !!server && lokal != 'dev' && server != lokal

export function useVersiBaru({ aktif = import.meta.env.PROD, fetcher } = {}) {
  const [baru, setBaru] = useState(false)
  useEffect(() => {
    if (!aktif || baru) return
    let mati = false
    const cek = async () => {
      const s = await idServer(fetcher)
      if (!mati && adaVersiBaru(BUILD_ID, s)) setBaru(true)
    }
    const t0 = setTimeout(cek, 4000)
    const iv = setInterval(cek, CEK_MS)
    const vis = () => document.visibilityState == 'visible' && cek()
    document.addEventListener('visibilitychange', vis)
    window.addEventListener('online', cek)
    return () => { mati = true; clearTimeout(t0); clearInterval(iv); document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', cek) }
  }, [aktif, baru, fetcher])
  return baru
}

// Muat ulang dengan versi baru: cache cangkang lama dibuang, lalu halaman diambil ulang dari jaringan.
export async function muatUlang() {
  try {
    for (const k of await caches.keys()) if (k.startsWith('siprak-shell-')) await caches.delete(k)
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) || []
    await Promise.all(regs.map(r => r.update().catch(() => {})))
  } catch { /* tetap muat ulang */ }
  location.reload()
}
