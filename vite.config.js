import { defineConfig } from 'vite'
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

// base './' agar hasil build bisa dihosting di subpath (mis. GitHub Pages)
export default defineConfig({
  base: './',
  plugins: [react(), versiJson()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  test: { environment: 'jsdom', include: ['src/test/**/*.test.{js,jsx}'] },
})
