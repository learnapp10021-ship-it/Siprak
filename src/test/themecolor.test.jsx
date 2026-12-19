// Bilah status HP (meta theme-color) harus mengikuti permukaan paling atas yang tampil, bukan warna tetap.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import fs from 'node:fs'
import path from 'node:path'
import { hexOf, syncThemeColor, useThemeColor, SPLASH_COLOR } from '../lib/themeColor'

const meta = () => document.querySelector('meta[name="theme-color"]').getAttribute('content')
const el = (html, parent = document.body) => { const d = document.createElement('div'); d.innerHTML = html; const n = d.firstElementChild; parent.appendChild(n); return n }
const raf = () => act(async () => { await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) })

beforeEach(() => {
  document.head.innerHTML = '<meta name="theme-color" content="#25507C"><style>header{background:#ffffff}.login{background:#f5f7fa}</style>'
  document.body.innerHTML = ''
  document.body.removeAttribute('style')
})
afterEach(cleanup)

describe('hexOf', () => {
  it('mengubah rgb/rgba opak ke heksa huruf besar; transparan atau tak terbaca = null', () => {
    expect(hexOf('rgb(255, 255, 255)')).toBe('#FFFFFF')
    expect(hexOf('rgb(17, 20, 28)')).toBe('#11141C')
    expect(hexOf('rgba(37,80,124,1)')).toBe('#25507C')
    expect(hexOf('rgb(0 0 0 / 80%)')).toBe('#000000')
    expect(hexOf('rgba(0, 0, 0, 0)')).toBeNull()
    expect(hexOf('transparent')).toBeNull()
    expect(hexOf('')).toBeNull()
    expect(hexOf(undefined)).toBeNull()
  })
})

describe('syncThemeColor', () => {
  it('selama splash tampil: tetap biru splash (bilah status menyatu dengan splash)', () => {
    el('<div id="splash"></div>'); el('<header></header>')
    syncThemeColor()
    expect(meta()).toBe(SPLASH_COLOR)
  })
  it('splash mulai memudar (sp-out): ikut warna header, tidak menunggu splash dibuang', () => {
    el('<div id="splash" class="sp-out"></div>'); el('<header></header>')
    syncThemeColor()
    expect(meta()).toBe('#FFFFFF')
  })
  it('header mengikuti gaya yang berlaku (mode gelap, tema lain)', () => {
    el('<header style="background:#11141c"></header>')
    syncThemeColor()
    expect(meta()).toBe('#11141C')
    document.querySelector('header').style.background = '#fbfaf8'
    syncThemeColor()
    expect(meta()).toBe('#FBFAF8')
  })
  it('belum masuk: memakai latar layar login; header menang bila keduanya ada', () => {
    el('<div class="login"></div>')
    syncThemeColor()
    expect(meta()).toBe('#F5F7FA')
    el('<header></header>')
    syncThemeColor()
    expect(meta()).toBe('#FFFFFF')
  })
  it('tanpa header dan login: latar body; bila transparan kembali ke biru splash', () => {
    document.body.style.background = '#eeeeee'
    syncThemeColor()
    expect(meta()).toBe('#EEEEEE')
    document.body.style.background = ''
    syncThemeColor()
    expect(meta()).toBe(SPLASH_COLOR)
  })
  it('aman tanpa meta theme-color', () => {
    document.head.innerHTML = ''
    expect(() => syncThemeColor()).not.toThrow()
  })
})

describe('useThemeColor', () => {
  function Layar() { useThemeColor(); return <header data-testid="h" /> }
  it('menyelaraskan saat layar dipasang dan saat tema/mode gelap berubah', async () => {
    document.body.style.background = '#eeeeee'
    render(<Layar />)
    await raf()
    expect(meta()).toBe('#FFFFFF')
    document.querySelector('header').style.background = '#11141c' // tema diganti: gaya header berubah
    window.dispatchEvent(new Event('siprak-tema'))
    await raf()
    expect(meta()).toBe('#11141C')
  })
})

describe('splash menyerahkan bilah status ke header', () => {
  it('hideSplash: biru dulu, lalu berganti saat memudar', async () => {
    vi.useFakeTimers()
    vi.resetModules()
    const { hideSplash } = await import('../lib/splash')
    const tc = await import('../lib/themeColor')
    el('<div id="splash"></div>'); el('<header></header>')
    tc.syncThemeColor()
    expect(meta()).toBe('#25507C')
    hideSplash()
    const sp = document.getElementById('splash')
    // tidak bergantung pada waktu tunggu minimum: maju sedikit-sedikit sampai splash mulai memudar
    for (let t = 0; t < 4000 && !sp.classList.contains('sp-out'); t += 25) {
      await vi.advanceTimersByTimeAsync(25)
      if (!sp.classList.contains('sp-out')) expect(meta()).toBe('#25507C') // sebelum memudar, bilah status tetap biru
    }
    expect(sp.classList.contains('sp-out')).toBe(true)
    expect(meta()).toBe('#FFFFFF') // berganti tepat saat memudar
    await vi.advanceTimersByTimeAsync(600)
    expect(document.getElementById('splash')).toBeNull()
    expect(meta()).toBe('#FFFFFF')
    vi.useRealTimers()
  })
})

describe('manifest', () => {
  const m = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/manifest.webmanifest'), 'utf8'))
  it('tidak memakai id: id relatif dihitung dari origin, bukan path /Siprak/, sehingga mengubah identitas PWA yang sudah terpasang', () => {
    expect('id' in m).toBe(false)
    expect(m.start_url).toBe('./')
    expect(m.scope).toBe('./')
    expect(m.description.length).toBeGreaterThan(10)
    expect(m.background_color).toBe(SPLASH_COLOR) // latar splash bawaan OS = splash di index.html
  })
  it('index.html memuat warna awal yang sama dengan splash', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8')
    expect(html).toMatch(/<meta name="theme-color" content="#25507C"\s*\/>/)
  })
})
