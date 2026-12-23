// Logo NRB (simbol rumah): berkas, ikon aplikasi, manifest, dan penempatannya di header dan layar login.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import fs from 'node:fs'
import path from 'node:path'
import { Login } from '../components/Login'
import { AppProvider } from '../store'
import { Shell } from '../App'

const root = p => path.resolve(process.cwd(), p)
const png = p => {
  const b = fs.readFileSync(root(p))
  expect(b.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a') // tanda tangan PNG
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), colorType: b[25] }
}

describe('berkas logo dan ikon', () => {
  it('nrb-mark.svg: tiga bidang warna merek (biru tua, oranye, abu-abu), tanpa gambar raster tertanam', () => {
    const s = fs.readFileSync(root('src/assets/nrb-mark.svg'), 'utf8')
    expect(s).toMatch(/^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
    expect(s.match(/<polygon /g)).toHaveLength(3)
    for (const c of ['#1A313F', '#ED3F24', '#4D5D6C']) expect(s).toContain(c)
    expect(s).not.toMatch(/<image|data:image|<script/i)
    expect(s).toMatch(/viewBox="[\d. -]+"/)
  })
  it('ikon PWA berukuran tepat dan favicon.svg memakai simbol yang sama', () => {
    expect(png('public/icon-192.png')).toMatchObject({ w: 192, h: 192 })
    expect(png('public/icon-512.png')).toMatchObject({ w: 512, h: 512 })
    expect(png('public/icon-maskable-512.png')).toMatchObject({ w: 512, h: 512 })
    const a = png('public/apple-touch-icon.png')
    expect(a).toMatchObject({ w: 180, h: 180 })
    expect(a.colorType).toBe(2) // RGB tanpa alfa: iOS mengisi transparan dengan hitam
    const fav = fs.readFileSync(root('public/favicon.svg'), 'utf8')
    for (const c of ['#1A313F', '#ED3F24', '#4D5D6C']) expect(fav).toContain(c)
    expect(fav).not.toContain('#B8975A') // sisa desain ikon lama
    const ico = fs.readFileSync(root('public/favicon.ico'))
    expect(ico.readUInt16LE(0)).toBe(0)
    expect(ico.readUInt16LE(2)).toBe(1) // tipe ICO
    expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(3) // 16, 32, 48
  })
  it('manifest dan index.html merujuk ikon yang benar-benar ada', () => {
    const m = JSON.parse(fs.readFileSync(root('public/manifest.webmanifest'), 'utf8'))
    for (const i of m.icons) {
      const { w, h } = png('public/' + i.src)
      expect(`${w}x${h}`).toBe(i.sizes)
    }
    expect(m.icons.some(i => i.purpose == 'maskable')).toBe(true)
    const html = fs.readFileSync(root('index.html'), 'utf8')
    for (const f of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'manifest.webmanifest']) {
      expect(html).toContain('./' + f)
      expect(fs.existsSync(root('public/' + f))).toBe(true)
    }
  })
  it('logo DBC tetap ada di layar muat (tidak lagi di bawah form login)', () => {
    expect(fs.existsSync(root('src/assets/logo-dbc.png'))).toBe(true)
    expect(fs.readFileSync(root('index.html'), 'utf8')).toContain('logo-dbc.png')
    expect(fs.readFileSync(root('src/components/Login.jsx'), 'utf8')).not.toContain('logo-dbc.png')
  })
})

describe('penempatan logo', () => {
  beforeEach(() => { window.scrollTo = () => {}; localStorage.clear() })
  afterEach(cleanup)

  it('layar login: simbol NRB di atas judul, tanpa logo DBC di bawah form, teks NRB tetap terbaca', async () => {
    const { container } = render(<Login signIn={async () => ({ ok: true })} loadUsers={async () => []} />)
    const mark = container.querySelector('img.login-mark')
    expect(mark).toBeTruthy()
    expect(mark.getAttribute('alt')).toBe('') // dekoratif: judul NRB di bawahnya sudah menjelaskan
    expect(screen.getByRole('heading', { name: 'NRB' })).toBeTruthy()
    expect(screen.queryByAltText('DBC, Inspired to Exceed')).toBeNull()
    // urutan: simbol dulu, baru judul
    expect(mark.compareDocumentPosition(container.querySelector('h1.login-t')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('header aplikasi: simbol NRB di samping judul; judul tetap "NRB" untuk pembaca layar', async () => {
    localStorage.setItem('siprak.me', 'dewi.admin')
    const { container } = render(<AppProvider><Shell /></AppProvider>)
    await waitFor(() => expect(container.querySelector('header h1')).toBeTruthy())
    const h1 = container.querySelector('header h1')
    const mark = h1.querySelector('img.brand-mark')
    expect(mark).toBeTruthy()
    expect(mark.getAttribute('alt')).toBe('')
    expect(mark.getAttribute('src')).toBeTruthy()
    expect(h1.textContent.startsWith('NRB')).toBe(true)
    expect(screen.getByRole('heading', { level: 1, name: /^NRB/ })).toBeTruthy()
  })
})
