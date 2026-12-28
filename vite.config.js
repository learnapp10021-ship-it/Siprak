import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// Id build unik per `npm run build`. Dipakai aplikasi untuk membandingkan dirinya dengan version.json di server,
// sehingga pengguna diberi tanda bila ada versi baru (lihat src/lib/versi.js).
const BUILD_ID = Date.now().toString(36)
const versiJson = () => ({
  name: 'siprak-version-json',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID }) })
  },
})

// Pengaman salinan untuk plant lain: .env.production di repo ini menunjuk database plant asal. Bila aplikasi dibangun di project Vercel lain
// tanpa environment variable sendiri, build dihentikan supaya plant baru tidak diam-diam membaca dan menulis data plant asal.
const DB_ASAL = 'zwmdmtsuqazjoerplnec'
const SITUS_ASAL = 'siprak-xi.vercel.app'
export function cekDatabase(env, vercel = process.env) {
  const situs = vercel.VERCEL_PROJECT_PRODUCTION_URL
  if (vercel.VERCEL && situs && situs !== SITUS_ASAL && String(env.VITE_SUPABASE_URL || '').includes(DB_ASAL))
    throw new Error(`Build dihentikan: ${situs} belum punya database sendiri. Isi VITE_SUPABASE_URL dan VITE_SUPABASE_PUBLISHABLE_KEY di Vercel > Settings > Environment Variables (lihat PASANG-PLANT-BARU.md).`)
}

// base './' agar hasil build bisa dihosting di subpath (mis. GitHub Pages)
export default defineConfig(({ mode }) => {
  cekDatabase({ ...loadEnv(mode, process.cwd(), 'VITE_') })
  return {
  base: './',
  plugins: [react(), versiJson()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  test: { environment: 'jsdom', include: ['src/test/**/*.test.{js,jsx}'] },
}
})
