// Polling ringan berbasis meta.ver / meta.mver + cache master di perangkat.
import { describe, it, expect } from 'vitest'
import { createSupaApi } from '../lib/supa'
import { createMemoryMasterCache } from '../lib/masterCache'
import { fakeClient } from './fakeSupabase'
import { buildSeed } from '../data/seed'
import { TODAY, addDays } from '../lib/utils'

const unduh = f => [...new Set(f.log.filter(x => x.t !== 'meta').map(x => x.t))]
const metaOnly = f => f.log.length > 0 && f.log.every(x => x.t === 'meta')
const tick = () => new Promise(r => setTimeout(r, 0)) // beri kesempatan penyimpanan cache (tanpa menunggu) selesai
const baris = (o = {}) => ({ id: 'RQ-X' + Math.random().toString(36).slice(2, 7), by: 'andi.prod', tgl: TODAY, st: 'Draft', cat: '', at: '', _v: '1', tx: 'EXT', ...o })
const mk = (opts = {}) => {
  const f = fakeClient(buildSeed(), opts.fake)
  const cache = opts.cache === undefined ? createMemoryMasterCache() : opts.cache
  const api = createSupaApi(f.client, { masterCache: cache })
  return { f, api, cache }
}

describe('sync ringan', () => {
  it('ver sama: hanya membaca satu baris meta, tidak ada unduhan tabel', async () => {
    const { f, api } = mk()
    const r0 = await api.sync(0)
    expect(r0.ok).toBe(true)
    expect(r0.snap.ver).toBe(545) // ver dari tabel meta, bukan jam
    expect(unduh(f).sort()).toEqual(Object.keys(f.tables).filter(t => t !== 'meta' && t !== 'tx' && f.log.some(x => x.t === t)).sort())
    f.log.length = 0
    const r1 = await api.sync(r0.snap.ver)
    expect(r1).toEqual({ ok: true, same: true })
    expect(f.log).toHaveLength(1)
    expect(metaOnly(f)).toBe(true)
    expect(f.log[0].bytes).toBeLessThan(80)
  })

  it('ver berubah (bukan master): hanya tabel non-master diunduh dan perubahan terbaca', async () => {
    const { f, api } = mk()
    const r0 = await api.sync(0)
    f.mutate('request', rows => rows.push(baris({ id: 'RQ-LUAR' })))
    f.log.length = 0
    const r1 = await api.sync(r0.snap.ver)
    expect(r1.snap.ver).toBe(r0.snap.ver + 1)
    expect(r1.snap.R.some(r => r.id === 'RQ-LUAR')).toBe(true)
    expect(unduh(f)).toContain('request')
    expect(unduh(f)).not.toContain('master')
    expect(r1.snap.M.length).toBe(r0.snap.M.length) // master tetap lengkap (dari memori)
  })

  it('mver berubah: master diunduh ulang dan perubahan master terbaca', async () => {
    const { f, api } = mk()
    const r0 = await api.sync(0)
    f.mutate('master', rows => rows.push({ seq: 9999, k: 'BARU-1', n: 'Barang baru', sat: 'PC', buf: '0', kons: '0', lead: '3', cls: '', spek: '', _v: '1', tx: 'EXT' }))
    f.log.length = 0
    const r1 = await api.sync(r0.snap.ver)
    expect(unduh(f)).toContain('master')
    expect(r1.snap.M.some(m => m.k === 'BARU-1')).toBe(true)
  })

  it('beberapa perubahan non-master berturut-turut: master tidak pernah diunduh ulang', async () => {
    const { f, api } = mk()
    let v = (await api.sync(0)).snap.ver
    f.log.length = 0
    for (let i = 0; i < 3; i++) {
      f.mutate('request', rows => rows.push(baris()))
      const r = await api.sync(v)
      v = r.snap.ver
    }
    expect(f.log.filter(x => x.t === 'master')).toHaveLength(0)
  })

  it('meta gagal dibaca (jaringan): sync gagal, tidak jatuh ke versi palsu', async () => {
    const { f, api } = mk()
    await api.sync(0)
    f.hooks.failMeta = true
    const r = await api.sync(545)
    expect(r.ok).toBe(false)
    expect(r.err).toMatch(/meta/)
  })

  it('database lama tanpa tabel meta: tetap bisa memuat (mode hash) dan mendeteksi tidak ada perubahan', async () => {
    const { api } = mk({ fake: { withMeta: false } })
    const r0 = await api.sync(0)
    expect(r0.ok).toBe(true)
    expect(r0.snap.R.length).toBe(buildSeed().R.length)
    expect((await api.sync(1)).same).toBe(true)
  })
})

describe('cache master di perangkat', () => {
  it('dibuka ulang dengan mver sama: master tidak diunduh, isinya sama', async () => {
    const f = fakeClient(buildSeed())
    const cache = createMemoryMasterCache()
    const a = createSupaApi(f.client, { masterCache: cache })
    const r0 = await a.sync(0)
    await tick()
    expect(cache.entry()).toBeTruthy()
    f.log.length = 0
    const b = createSupaApi(f.client, { masterCache: cache }) // aplikasi dibuka ulang: instance baru, memori kosong
    const r1 = await b.sync(0)
    expect(r1.ok).toBe(true)
    expect(unduh(f)).not.toContain('master')
    expect(unduh(f)).toContain('item')
    expect(r1.snap.M).toEqual(r0.snap.M)
  })

  it('mver berubah saat aplikasi tertutup: cache dibuang, master diunduh dan cache diperbarui', async () => {
    const f = fakeClient(buildSeed())
    const cache = createMemoryMasterCache()
    await createSupaApi(f.client, { masterCache: cache }).sync(0)
    await tick()
    f.mutate('master', rows => { rows[0].n = 'Nama diubah orang lain' })
    f.log.length = 0
    const r = await createSupaApi(f.client, { masterCache: cache }).sync(0)
    expect(unduh(f)).toContain('master')
    expect(r.snap.M[0].n).toBe('Nama diubah orang lain')
    await tick()
    expect(cache.entry().mver).toBe(f.tables.meta[0].mver)
  })

  for (const [nama, rusak] of [
    ['jumlah baris tidak cocok', { n: 3 }],
    ['isi bukan larik', { rows: 'rusak' }],
    ['baris tanpa kode', { rows: [{ nama: 'tanpa k' }], n: 1, sig: '1:undefined:undefined' }],
    ['mver bukan angka', { mver: 'abc' }],
  ]) {
    it(`cache rusak (${nama}): kembali ke unduhan penuh dan hasil tetap benar`, async () => {
      const f = fakeClient(buildSeed())
      const cache = createMemoryMasterCache()
      const r0 = await createSupaApi(f.client, { masterCache: cache }).sync(0)
      await tick()
      cache.corrupt(rusak)
      f.log.length = 0
      const r1 = await createSupaApi(f.client, { masterCache: cache }).sync(0)
      expect(r1.ok).toBe(true)
      expect(unduh(f)).toContain('master')
      expect(r1.snap.M).toEqual(r0.snap.M)
      await tick()
      expect(cache.entry().n).toBe(r0.snap.M.length) // cache dipulihkan
    })
  }

  it('cache dari skema lama (tanpa kolom hasil migrasi) dibuang', async () => {
    const f = fakeClient(buildSeed())
    const cache = createMemoryMasterCache({ need: ['cls', 'spek'] })
    const lama = f.tables.master.map(({ cls, spek, ...r }) => r)
    await cache.set(f.tables.meta[0].mver, lama)
    expect(await cache.get(f.tables.meta[0].mver)).toBe(null)
    f.log.length = 0
    const r = await createSupaApi(f.client, { masterCache: cache }).sync(0)
    expect(unduh(f)).toContain('master')
    expect(r.snap.M[0]).toHaveProperty('cls')
  })

  it('penyimpanan cache gagal: aplikasi tetap bekerja', async () => {
    const f = fakeClient(buildSeed())
    const buruk = { get: async () => { throw new Error('IDB rusak') }, set: async () => { throw new Error('kuota') }, peek: async () => null, clear: async () => {} }
    const r = await createSupaApi(f.client, { masterCache: buruk }).sync(0)
    expect(r.ok).toBe(true)
    expect(r.snap.M.length).toBe(buildSeed().M.length)
  })
})

describe('setelah menulis sendiri', () => {
  const lines = () => [{ kode: 'SRG-001', qty: '5', datang: addDays(TODAY, 10), pakai: addDays(TODAY, 20) }]
  const u = () => buildSeed().U.find(x => x.id === 'andi.prod')

  it('snapshot dari write sudah terbaru dan polling berikutnya tidak mengunduh tabel apa pun', async () => {
    const { f, api } = mk()
    await api.sync(0)
    f.log.length = 0
    const r = await api.write({ tx: 'TX-uji-0000000001', name: 'saveRequest', args: [{ status: 'Draft', lines: lines(), me: u() }] })
    expect(r.ok).toBe(true)
    expect(r.snap.R.length).toBe(buildSeed().R.length + 1)
    expect(r.snap.ver).toBe(f.tables.meta[0].ver)
    expect(f.log.filter(x => x.t === 'master')).toHaveLength(0) // master tidak berubah: tidak diunduh ulang
    f.log.length = 0
    expect(await api.sync(r.snap.ver)).toEqual({ ok: true, same: true })
    expect(metaOnly(f)).toBe(true)
  })

  it('tulisan klien A terlihat oleh klien B pada polling berikutnya (tanpa unduh master)', async () => {
    const f = fakeClient(buildSeed())
    const A = createSupaApi(f.client, { masterCache: createMemoryMasterCache() })
    const B = createSupaApi(f.client, { masterCache: createMemoryMasterCache() })
    const vB = (await B.sync(0)).snap.ver
    await A.sync(0)
    await A.write({ tx: 'TX-uji-0000000002', name: 'saveRequest', args: [{ status: 'Draft', lines: lines(), me: u() }] })
    f.log.length = 0
    const rB = await B.sync(vB)
    expect(rB.snap.R.length).toBe(buildSeed().R.length + 1)
    expect(unduh(f)).not.toContain('master')
  })

  it('tulis master: setelah menulis, master dimuat ulang karena mver naik', async () => {
    const { f, api } = mk()
    const r0 = await api.sync(0)
    const admin = buildSeed().U.find(x => x.role === 'Admin Warehouse')
    f.state.user = admin.id
    f.log.length = 0
    const r = await api.write({ tx: 'TX-uji-0000000003', name: 'saveMaster', args: [{ mode: 'new', f: { k: 'ZZ-TES', n: 'Barang tes', sat: 'PC', buf: '0', kons: '0', lead: '3' } }] })
    expect(r.ok).toBe(true)
    expect(r.snap.M.some(m => m.k === 'ZZ-TES')).toBe(true)
    expect(r.snap.M.length).toBe(r0.snap.M.length + 1)
    expect(f.log.some(x => x.t === 'master')).toBe(true)
  })
})
