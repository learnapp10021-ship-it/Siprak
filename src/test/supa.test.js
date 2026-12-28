import { describe, it, expect } from 'vitest'
import { createSupaApi } from '../lib/supa'
import { fakeClient } from './fakeSupabase'
import { buildSeed } from '../data/seed'
import { TODAY, addDays } from '../lib/utils'

const nReq = buildSeed().R.length
const lines = () => [{ kode: 'SRG-001', qty: '5', datang: addDays(TODAY, 10), pakai: addDays(TODAY, 20) }]
const tx = n => 'TX-test-' + String(n).padStart(10, '0')

describe('Supabase adapter', () => {
  it('sync menghasilkan snapshot: HP terpisah dari users, tanpa seq/tx', async () => {
    const f = fakeClient(buildSeed())
    const api = createSupaApi(f.client, { masterCache: null })
    const r = await api.sync(0)
    expect(r.ok).toBe(true)
    expect(r.snap.U[0].hp).toBeUndefined()
    expect(r.snap.U[0].seq).toBeUndefined()
    expect(r.snap.HP['andi.prod']).toBeTruthy()
    expect(r.snap.R.length).toBe(buildSeed().R.length)
    expect((await api.sync(r.snap.ver)).same).toBe(true)
  })

  it('login: PIN salah ditolak, benar masuk', async () => {
    const f = fakeClient(buildSeed(), { user: '' })
    const api = createSupaApi(f.client, { masterCache: null })
    expect((await api.signIn('andi.prod', '000000')).err).toMatch(/salah/i)
    expect(await api.session()).toBe(null)
    expect((await api.signIn('Andi.Prod', '123456')).ok).toBe(true)
    expect((await api.session()).id).toBe('andi.prod')
  })

  it('tulis: request baru tersimpan, tx OK, kirim ulang tx sama = replay tanpa baris ganda', async () => {
    const f = fakeClient(buildSeed())
    const api = createSupaApi(f.client, { masterCache: null })
    const body = { tx: tx(1), name: 'saveRequest', args: [{ status: 'Menunggu Approval', lines: lines() }] }
    const r = await api.write(body)
    expect(r.ok, r.err).toBe(true)
    expect(f.tables.request.length).toBe(nReq + 1)
    const neu = f.tables.request.at(-1)
    expect(neu.by).toBe('andi.prod') // pelaku dari sesi, bukan dari klien
    expect(f.tables.tx.find(x => x.tx === tx(1)).status).toBe('OK')
    const r2 = await api.write(body)
    expect(r2.ok && r2.replay).toBe(true)
    expect(f.tables.request.length).toBe(nReq + 1)
    expect(f.tables.item.length).toBe(seedItemCount + 1)
  })

  it('request banyak barang: urutan barang terjaga dan semua tersimpan; insert gabungan yang gagal diulang per baris', async () => {
    const kode = ['SRG-001', 'LAS-021', 'GRD-101', 'BOR-201', 'BOR-202']
    const banyak = kode.map(k => ({ ...lines()[0], kode: k }))
    for (const gagal of [false, true]) {
      const f = fakeClient(buildSeed())
      let n = 0
      if (gagal) f.hooks.failInsertOn = t => t === 'item' && n++ === 0 // percobaan pertama (gabungan) putus
      const r = await createSupaApi(f.client, { masterCache: null }).write({ tx: tx(41), name: 'saveRequest', args: [{ status: 'Menunggu Approval', lines: banyak }] })
      expect(r.ok, r.err).toBe(true)
      expect(f.tables.item.slice(-5).map(x => x.kode)).toEqual(kode)
      expect(f.tables.item.length).toBe(seedItemCount + 5)
    }
  })

  it('hak akses: pelaku tidak berwenang ditolak, data tidak berubah', async () => {
    const f = fakeClient(buildSeed(), { user: 'andi.prod' })
    const api = createSupaApi(f.client, { masterCache: null })
    const r = await api.write({ tx: tx(2), name: 'setuju', args: ['RQ-008'] }) // andi bukan atasan
    expect(r.rejected).toBe(true)
    expect(f.tables.request.find(x => x.id === 'RQ-008').st).toBe('Menunggu Approval')
    expect(f.tables.tx.length).toBe(0)
  })

  it('sesi habis ditolak', async () => {
    const f = fakeClient(buildSeed(), { user: '' })
    const r = await createSupaApi(f.client, { masterCache: null }).write({ tx: tx(3), name: 'saveRequest', args: [{ status: 'Draft', lines: lines() }] })
    expect(r.rejected).toBe(true)
  })

  it('konflik: baris diubah orang lain di tengah jalan -> baca ulang & aksi diulang', async () => {
    const f = fakeClient(buildSeed(), { user: 'budi.spv' })
    const api = createSupaApi(f.client, { masterCache: null })
    let n = 0
    f.hooks.beforeWrite = (t, op) => {
      if (t === 'request' && op === 'update' && n++ === 0) f.tables.request.find(x => x.id === 'RQ-008').cat = 'diubah orang lain'
    }
    const r = await api.write({ tx: tx(4), name: 'setuju', args: ['RQ-008'] })
    expect(r.ok, r.err).toBe(true)
    const row = f.tables.request.find(x => x.id === 'RQ-008')
    expect(row.st).toBe('Disetujui')
    expect(row.cat).toBe('diubah orang lain') // perubahan orang lain tidak tertimpa
    expect(+row._v).toBeGreaterThan(1)
  })

  it('putus di tengah rencana: kirim ulang tx sama melanjutkan, tidak dobel', async () => {
    const f = fakeClient(buildSeed())
    const api = createSupaApi(f.client, { masterCache: null })
    let fail = true
    f.hooks.failInsertOn = (t) => fail && t === 'item'
    const body = { tx: tx(5), name: 'saveRequest', args: [{ status: 'Menunggu Approval', lines: lines() }] }
    const r1 = await api.write(body)
    expect(r1.retry).toBe(true)
    fail = false
    const r2 = await api.write(body)
    expect(r2.ok, r2.err).toBe(true)
    expect(f.tables.request.filter(x => x.tx === tx(5)).length).toBe(1)
    expect(f.tables.item.filter(x => x.tx === tx(5)).length).toBe(1)
    expect(f.tables.tx.find(x => x.tx === tx(5)).status).toBe('OK')
  })

  it('database belum dimigrasi: field baru tidak hilang diam-diam, request ditolak dengan petunjuk SQL', async () => {
    const f = fakeClient(buildSeed(), { migrated: false })
    const api = createSupaApi(f.client, { masterCache: null })
    const u = buildSeed().U.find(x => x.id === 'andi.prod')
    const lines = [{ kode: buildSeed().M[0].k, qty: '1', datang: addDays(TODAY, 30), pakai: addDays(TODAY, 31), tipe: 'Import', urgent: 'Urgent' }]
    const r = await api.write({ tx: api.newTx(), name: 'saveRequest', args: [{ status: 'Draft', lines, me: u }] })
    expect(r.ok).toBe(false)
    expect(r.err).toMatch(/migrasi-form-order\.sql/)
    expect(r.err).toMatch(/item\.tipe/)
  })
})
const seedItemCount = buildSeed().I.length
