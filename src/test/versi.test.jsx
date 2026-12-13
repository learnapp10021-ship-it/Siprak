import { describe, it, expect } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { idServer, adaVersiBaru, useVersiBaru, BUILD_ID } from '../lib/versi'

const ok = id => async () => ({ ok: true, json: async () => ({ id }) })

describe('deteksi versi baru', () => {
  it('membandingkan id lokal dengan server; mode dev dan server tak terbaca tidak pernah memberi tanda', () => {
    expect(adaVersiBaru('a1', 'b2')).toBe(true)
    expect(adaVersiBaru('a1', 'a1')).toBe(false)
    expect(adaVersiBaru('a1', null)).toBe(false)
    expect(adaVersiBaru('dev', 'b2')).toBe(false)
  })
  it('idServer: null bila gagal atau bentuk salah', async () => {
    expect(await idServer(ok('x9'))).toBe('x9')
    expect(await idServer(async () => { throw new Error('offline') })).toBeNull()
    expect(await idServer(async () => ({ ok: false }))).toBeNull()
    expect(await idServer(async () => ({ ok: true, json: async () => ({}) }))).toBeNull()
  })
  it('nonaktif (dev/tes) tidak memeriksa apa pun', async () => {
    let n = 0
    const { result } = renderHook(() => useVersiBaru({ aktif: false, fetcher: async () => { n++; return ok('zzz')() } }))
    await new Promise(r => setTimeout(r, 50))
    expect(result.current).toBe(false); expect(n).toBe(0)
  })
  it('aktif: server punya id berbeda -> tanda muncul saat aplikasi kembali terlihat; id sama -> tidak', async () => {
    const sama = renderHook(() => useVersiBaru({ aktif: true, fetcher: ok(BUILD_ID) }))
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise(r => setTimeout(r, 50))
    expect(sama.result.current).toBe(false)
    sama.unmount()
    const beda = renderHook(() => useVersiBaru({ aktif: true, fetcher: ok('build-lain') }))
    document.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(beda.result.current).toBe(true))
  })
})
