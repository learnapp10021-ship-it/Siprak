// Modul cache master: IndexedDB (tiruan), cadangan localStorage, dan validasi cache rusak.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createMasterCache, validEntry, MASTER_MAX_AGE_MS } from '../lib/masterCache'

const rows = n => Array.from({ length: n }, (_, i) => ({ seq: i + 1, k: 'K' + i, n: 'Item ' + i, sat: 'PC', cls: '', spek: '', _v: '1', tx: 'T' }))
const NEED = ['k', 'n', 'cls', 'spek']

function fakeIdb({ failOpen = false } = {}) {
  const data = new Map()
  const done = tx => setTimeout(() => tx.oncomplete && tx.oncomplete(), 0)
  return {
    data,
    open() {
      const r = {}
      setTimeout(() => {
        if (failOpen) { r.error = new Error('ditolak'); r.onerror && r.onerror(); return }
        r.result = {
          createObjectStore() {},
          close() {},
          transaction() {
            const tx = {}
            const store = {
              get: k => { done(tx); return { result: data.has(k) ? JSON.parse(JSON.stringify(data.get(k))) : undefined } },
              put: (v, k) => { data.set(k, JSON.parse(JSON.stringify(v))); done(tx); return {} },
              delete: k => { data.delete(k); done(tx); return {} },
            }
            tx.objectStore = () => store
            return tx
          },
        }
        r.onupgradeneeded && r.onupgradeneeded()
        r.onsuccess && r.onsuccess()
      }, 0)
      return r
    },
  }
}

describe('cadangan localStorage (tanpa IndexedDB)', () => {
  beforeEach(() => localStorage.clear())
  it('simpan lalu ambil; mver berbeda = tidak dipakai', async () => {
    const c = createMasterCache('p1', { need: NEED })
    expect(await c.get(5)).toBe(null) // kosong
    expect(await c.set(5, rows(20))).toBe(true)
    expect((await c.get(5)).length).toBe(20)
    expect(await c.get(6)).toBe(null)
  })
  it('tidak menyimpan data besar ke localStorage (kuota)', async () => {
    const c = createMasterCache('p1', { need: NEED })
    expect(await c.set(1, rows(6300))).toBe(false)
    expect(await c.get(1)).toBe(null)
  })
  it('JSON rusak / isi tidak utuh = null dan dibersihkan', async () => {
    const c = createMasterCache('p1', { need: NEED })
    localStorage.setItem('siprak.master.v1:p1', '{bukan json')
    expect(await c.get(1)).toBe(null)
    await c.set(1, rows(10))
    const key = 'siprak.master.v1:p1'
    const e = JSON.parse(localStorage.getItem(key)); e.rows[3].k = 7 // baris tanpa kode string
    localStorage.setItem(key, JSON.stringify(e))
    expect(await c.get(1)).toBe(null)
    expect(localStorage.getItem(key)).toBe(null) // dibuang
  })
  it('kedaluwarsa lewat 12 jam = tidak dipakai; peek tetap boleh untuk tampilan awal', async () => {
    let t = 1000
    const c = createMasterCache('p1', { need: NEED, now: () => t })
    await c.set(3, rows(5))
    expect((await c.get(3)).length).toBe(5)
    t += MASTER_MAX_AGE_MS + 1
    expect(await c.get(3)).toBe(null)
    expect((await c.peek()).rows.length).toBe(5)
  })
  it('proyek berbeda tidak saling memakai cache; kolom wajib hilang = dibuang', async () => {
    const a = createMasterCache('p1', { need: NEED })
    await a.set(1, rows(5))
    expect(await createMasterCache('p2', { need: NEED }).get(1)).toBe(null)
    const baru = createMasterCache('p1', { need: [...NEED, 'kolom_baru'] })
    expect(await baru.get(1)).toBe(null)
  })
})

describe('IndexedDB', () => {
  afterEach(() => { delete globalThis.indexedDB })
  it('menyimpan 6.300 baris dan mengambilnya kembali; clear menghapus', async () => {
    globalThis.indexedDB = fakeIdb()
    const c = createMasterCache('p1', { need: NEED })
    expect(await c.set(9, rows(6300))).toBe(true)
    const got = await c.get(9)
    expect(got.length).toBe(6300)
    expect(got[6299].k).toBe('K6299')
    expect(await c.get(10)).toBe(null)
    await c.clear()
    expect(await c.get(9)).toBe(null)
  })
  it('entri rusak di IndexedDB dibuang', async () => {
    const idb = fakeIdb(); globalThis.indexedDB = idb
    const c = createMasterCache('p1', { need: NEED })
    idb.data.set('p1', { scope: 'p1', mver: 1, at: Date.now(), n: 99, sig: 'x', rows: rows(3) })
    expect(await c.get(1)).toBe(null)
    expect(idb.data.has('p1')).toBe(false)
  })
  it('IndexedDB tidak bisa dibuka: jatuh ke localStorage untuk data kecil, tanpa galat', async () => {
    localStorage.clear()
    globalThis.indexedDB = fakeIdb({ failOpen: true })
    const c = createMasterCache('p1', { need: NEED })
    expect(await c.set(2, rows(8))).toBe(true)
    expect((await c.get(2)).length).toBe(8)
  })
})

describe('validEntry', () => {
  it('menolak bentuk yang salah', () => {
    const ok = { scope: 's', mver: 1, at: 1, n: 1, sig: '1:K0:K0', rows: rows(1) }
    expect(validEntry(ok, 's')).toBe(true)
    for (const bad of [null, 5, {}, { ...ok, scope: 'x' }, { ...ok, at: 'kemarin' }, { ...ok, sig: 'salah' }]) expect(validEntry(bad, 's')).toBe(false)
  })
})
