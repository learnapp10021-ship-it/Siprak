// @vitest-environment node
// Uji pemasangan plant baru dari project Supabase KOSONG: jalankan satu berkas SQL, buat admin pertama, lalu seluruh alur kerja
// lewat adaptor aplikasi yang sebenarnya (src/lib/supa.js) dengan RLS aktif. Termasuk percobaan curang langsung ke database.
import fs from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { klien, projectKosong } from './pgSupabase'
import { createSupaApi, newTx } from '../lib/supa'
import { actions } from '../lib/actions'
import { TODAY, addDays } from '../lib/utils'
import { bacaDept } from '../config'
import { cekDatabase } from '../../vite.config.js'

const baca = f => fs.readFileSync(f, 'utf8')
const SQL = baca('supabase/pasang-plant-baru.sql')
let db
const S = {} // sesi per orang: { c: klien, api }
const masuk = async (id, pin) => {
  const c = klien(db), api = createSupaApi(c, { masterCache: null })
  const r = await api.signIn(id, pin)
  if (r.ok) S[id] = { c, api }
  return r
}
const dipakai = new Set()
const aksi = async (id, name, ...args) => {
  const r = await S[id].api.write({ tx: newTx(), name, args })
  if (!r.ok) throw new Error(`${id} ${name}: ${r.err}`)
  dipakai.add(name)
  return r
}
const tolak = (id, name, ...args) => S[id].api.write({ tx: newTx(), name, args })
const snap = async id => (await S[id].api._readAll()).snap
const orang = async (oleh, id, n, role, dept, pin, boss = '') => {
  await aksi(oleh, 'saveUser', { mode: 'new', id, n, role, dept, boss, rawWa: '081234567890' })
  expect(await S[oleh].api.setPin(id, pin)).toEqual({ ok: true })
  expect((await masuk(id, pin)).ok).toBe(true)
}

describe('Pasang plant baru dari nol', () => {
  beforeAll(async () => {
    db = await projectKosong()
    await db.exec(SQL)
    await db.exec(SQL) // aman diulang
  }, 120000)

  it('berkas pemasangan sama dengan gabungan sumbernya, dan menolak database lama yang sudah berisi', async () => {
    const lama = await projectKosong()
    await lama.exec('create table public.users (id text)')
    await expect(lama.exec(SQL)).rejects.toThrow(/DIBATALKAN/)
    for (const f of ['migrasi-monitoring.sql', 'migrasi-akun-pin.sql', 'migrasi-kunci-akses.sql', 'bagian/01-inti.sql']) expect(SQL).toContain(baca('supabase/' + f).trimEnd())
  }, 60000)

  it('admin pertama dibuat lewat SQL Editor, PIN lemah ditolak, lalu bisa login', async () => {
    await expect(db.query(`select nrb_admin_pertama('Irvan Maulana', '123456')`)).rejects.toThrow(/mudah ditebak/)
    await db.query(`select nrb_admin_pertama('Irvan Maulana', '482913')`)
    const anon = createSupaApi(klien(db), { masterCache: null })
    expect(await anon.loginUsers()).toEqual([{ id: 'irvan', n: 'Irvan Maulana', dept: 'Warehouse', role: 'Admin Warehouse' }])
    expect((await masuk('irvan', '000000')).ok).toBe(false)
    expect((await masuk('irvan', '482913')).ok).toBe(true)
  })

  it('pengguna lain ditambah dari aplikasi lengkap dengan PIN', async () => {
    await orang('irvan', 'yani', 'Yani', 'Admin Dept', 'Utility', '570214')
    await orang('irvan', 'budi', 'Budi', 'Atasan', 'Utility', '661904')
    await orang('yani', 'andi', 'Andi', 'User', 'Utility', '718250', 'budi')
    await orang('irvan', 'agus', 'Agus', 'Spv Warehouse', 'Warehouse', '340987')
    const otomatis = await S.irvan.api.write({ tx: newTx(), name: 'saveUser', args: [{ mode: 'new', n: 'Budi Santoso', role: 'Atasan', dept: 'Utility', rawWa: '081234567891' }] })
    expect(otomatis.snap.U.map(u => u.id)).toContain('budi2')
  })

  it('alur Admin Dept langsung sampai barang diambil', async () => {
    await aksi('yani', 'importMaster', [{ k: 'BRG-1', n: 'Bearing 6204', sat: 'Pcs', buf: '1', lead: '3' }, { k: 'OLI-1', n: 'Oli Hidrolik', sat: 'Liter', buf: '0', lead: '5' }])
    await aksi('yani', 'savePemohon', { mode: 'new', id: 'UT-001', n: 'Agus Salim' })
    const baris = (kode, qty) => ({ kode, qty, datang: addDays(TODAY, 7), pakai: addDays(TODAY, 8), tipe: 'Local', urgent: 'Non Urgent' })
    await aksi('yani', 'saveRequest', { status: 'Disetujui', lines: [baris('BRG-1', '4'), baris('OLI-1', '2')], pemohon: 'UT-001' })
    let s = await snap('yani')
    expect(s.I.map(i => i.status)).toEqual(['Approved', 'Approved'])
    await aksi('yani', 'simpanSrl', { no: 'SRL-1', ro: 'RO-9', est: addDays(TODAY, 7), dept: 'Utility', ids: s.I.map(i => i.id) })
    await aksi('irvan', 'validasiSrl', 'SRL-1')
    s = await snap('irvan')
    for (const k of s.K) await aksi('irvan', 'datang', { id: k.id, q: +s.I.find(i => i.kon == k.id).qty, l: 0 })
    await aksi('irvan', 'ingat', s.I[0].id)
    await aksi('irvan', 'serahAll', s.I.map(i => i.id))
    s = await snap('agus')
    expect(s.SR.length).toBe(2)
    expect(s.SR.every(x => x.to == 'UT-001')).toBe(true)
  })

  it('alur User lewat atasan, item baru, dan pembatalan tetap berjalan', async () => {
    const l = { baru: true, nama: 'Seal khusus', um: 'Pcs', kode: '', qty: '1', datang: addDays(TODAY, 5), pakai: addDays(TODAY, 6), tipe: 'Local', urgent: 'Urgent' }
    await aksi('andi', 'saveRequest', { status: 'Menunggu Approval', lines: [l], pemohon: 'UT-001' })
    let s = await snap('andi')
    const r = s.R.at(-1)
    await aksi('budi', 'setuju', r.id)
    s = await snap('budi')
    expect(s.I.find(i => i.req == r.id).status).toBe('Approved')
    await aksi('andi', 'saveRequest', { status: 'Draft', lines: [{ ...l, qty: '3' }], pemohon: 'UT-001' })
    s = await snap('andi')
    await aksi('andi', 'ajukan', s.R.at(-1).id)
    await aksi('andi', 'batal', s.R.at(-1).id)
    await aksi('irvan', 'isiArticle', { from: s.M.find(m => m.k.startsWith('NEW-')).k, to: 'SEAL-9' })
    expect((await snap('irvan')).M.map(m => m.k)).toContain('SEAL-9')
  })

  it('semua aksi lain tetap bisa dijalankan oleh peran yang berhak (aturan akses database tidak menghalangi pekerjaan)', async () => {
    const b = (kode, qty) => ({ kode, qty, datang: addDays(TODAY, 7), pakai: addDays(TODAY, 8), tipe: 'Local', urgent: 'Non Urgent' })
    const minta = async (st, ...l) => { await aksi(st == 'Disetujui' ? 'yani' : 'andi', 'saveRequest', { status: st, lines: l, pemohon: 'UT-001' }); return (await snap('yani')).R.at(-1).id }
    const itemOf = async id => (await snap('yani')).I.filter(i => i.req == id)
    const a = await minta('Menunggu Approval', b('BRG-1', '11')), c = await minta('Menunggu Approval', b('BRG-1', '12')), t = await minta('Menunggu Approval', b('OLI-1', '13'))
    await aksi('budi', 'setujuAll', 'budi', [a, c])
    await aksi('budi', 'tolak', t, 'Stok masih ada')
    const [i1] = await itemOf(a)
    await aksi('yani', 'tahan', i1.id, 'Tunggu ukuran')
    await aksi('yani', 'lepas', i1.id)
    const e = await minta('Disetujui', b('OLI-1', '21')), z = await minta('Disetujui', b('OLI-1', '22'))
    await aksi('yani', 'batal', z)
    const ids = [...await itemOf(a), ...await itemOf(c), ...await itemOf(e)].map(i => i.id)
    await aksi('yani', 'simpanSrl', { no: 'SRL-2', ro: '', est: '', dept: 'Utility', ids })
    await aksi('yani', 'setRoSrl', { no: 'SRL-2', ro: 'RO-22' })
    await aksi('yani', 'setEstSrl', { no: 'SRL-2', est: addDays(TODAY, 9) })
    await aksi('irvan', 'keluarkan', { ids: (await itemOf(c)).map(i => i.id), alasan: 'Salah artikel' })
    // satu barang cocok dengan laporan: divalidasi otomatis; sisanya tetap menunggu dan divalidasi manual
    const k1 = (await snap('irvan')).K.find(x => x.srl == 'SRL-2' && x.kode == 'BRG-1' && x.tahap == 'Validasi Warehouse')
    expect((await tolak('yani', 'validasiOtomatis', [{ id: k1.id, total: 11 }])).ok).toBe(false)
    await aksi('irvan', 'validasiOtomatis', [{ id: k1.id, total: 11 }])
    expect((await snap('irvan')).K.filter(x => x.srl == 'SRL-2').map(x => x.kode + ' ' + x.tahap).sort()).toEqual(['BRG-1 Sudah di ERO', 'OLI-1 Validasi Warehouse'])
    await aksi('irvan', 'validasiSrl', 'SRL-2')
    let k = (await snap('irvan')).K.filter(x => x.srl == 'SRL-2' && x.tahap == 'Sudah di ERO')
    await aksi('irvan', 'datang', { id: k[0].id, q: 5, l: 0 })
    await aksi('yani', 'tutup', k[0].id, 'Supplier habis')
    await aksi('irvan', 'datangAll', 'SRL-2')
    const siap = (await itemOf(e))[0]
    await aksi('irvan', 'serah', siap.id, 1)
    await aksi('irvan', 'ingatAll', [siap.id])
    await aksi('yani', 'susulan', { srl: 'SRL-2', kode: 'BRG-7', nama: 'Bearing 6207', um: 'Pcs', qty: '2', ada: 0, pemilik: 'UT-001', alasan: 'Lupa dicatat' })
    await aksi('irvan', 'saveMaster', { mode: 'new', f: { k: 'BRG-8', n: 'Bearing 6208', sat: 'Pcs', buf: '1', kons: '0', lead: '3' } })
    await aksi('yani', 'importPemohon', [{ id: 'UT-002', n: 'Dewi' }, { id: 'UT-003', n: 'Eko' }])
    await aksi('yani', 'hapusPemohon', { id: 'UT-003' })
    await db.query(`update public.request set pemohon = '' where id = $1`, [e])
    await aksi('yani', 'isiPemohon', { ids: [e], pemohon: 'UT-002' })
    const u = (await snap('andi')).U.find(x => x.id == 'andi')
    await aksi('andi', 'saveUser', { mode: 'edit', self: true, id: 'andi', n: 'Andi Saputra', rawWa: '081234567899', baseV: u._v })
    const semua = Object.keys(actions)
    expect(semua.filter(n => !dipakai.has(n))).toEqual([])
  }, 60000)

  it('dua orang menyimpan bersamaan: tidak ada data hilang atau id kembar', async () => {
    const l = q => [{ kode: 'BRG-1', qty: q, datang: addDays(TODAY, 7), pakai: addDays(TODAY, 8), tipe: 'Local', urgent: 'Non Urgent' }]
    const n0 = (await snap('yani')).R.length
    const h = await Promise.all(['31', '32', '33'].flatMap(q => [
      S.yani.api.write({ tx: newTx(), name: 'saveRequest', args: [{ status: 'Disetujui', lines: l(q), pemohon: 'UT-001' }] }),
      S.andi.api.write({ tx: newTx(), name: 'saveRequest', args: [{ status: 'Draft', lines: l(q + '1'), pemohon: 'UT-001' }] })]))
    const jadi = h.filter(x => x.ok).length
    expect(h.filter(x => !x.ok).every(x => x.retry || x.rejected)).toBe(true) // yang kalah cepat diberi tahu, bukan hilang diam-diam
    const s = await snap('yani')
    expect(s.R.length).toBe(n0 + jadi)
    expect(new Set(s.R.map(r => r.id)).size).toBe(s.R.length)
    expect(jadi).toBeGreaterThan(0)
    for (const r of s.R) expect(s.I.some(i => i.req == r.id), r.id + ' tanpa barang').toBe(true)
    for (const i of s.I) expect(s.R.some(r => r.id == i.req), i.id + ' yatim').toBe(true)
  }, 60000)

  it('Monitoring, penyimpanan, dan ganti PIN sendiri tersedia', async () => {
    expect(await S.agus.api.monitorList()).toEqual([])
    expect(await S.agus.api.monitorDokList()).toEqual([])
    expect(await S.yani.api.dbUsage()).toBeTruthy()
    expect(await S.irvan.api.backupNow()).toBeTruthy()
    expect(await S.andi.api.setPin('andi', '905172')).toEqual({ ok: true })
    expect((await masuk('andi', '718250')).ok).toBe(false)
    expect((await masuk('andi', '905172')).ok).toBe(true)
    await expect(S.irvan.api.uploadKedatangan([], true)).rejects.toThrow(/belum dipasang/)
  })

  it('percobaan curang langsung ke database ditolak', async () => {
    const andi = S.andi.c, yani = S.yani.c, agus = S.agus.c, budi = S.budi.c
    const gagal = async p => { const r = await p; expect(r.error || (Array.isArray(r.data) && !r.data.length)).toBeTruthy() }
    await gagal(andi.from('users').update({ role: 'Admin Warehouse' }).eq('id', 'andi').select())
    await gagal(andi.from('users').insert({ id: 'x', n: 'X', dept: 'Utility', role: 'Admin Warehouse' }))
    await gagal(yani.from('users').update({ role: 'Admin Warehouse' }).eq('id', 'yani').select())
    await gagal(yani.from('users').update({ n: 'Dibajak' }).eq('id', 'irvan').select())
    const s = await snap('andi')
    await gagal(andi.from('request').insert({ id: 'RQ-900', by: 'andi', tgl: TODAY, st: 'Disetujui' }))
    await gagal(andi.from('request').insert({ id: 'RQ-901', by: 'yani', tgl: TODAY, st: 'Draft' }))
    await gagal(andi.from('item').insert({ id: 'ITM-900', req: s.R[0].id, kode: 'BRG-1', qty: '1', status: 'Approved' }))
    await gagal(andi.from('item').update({ qty: '99' }).eq('id', s.I[0].id).select())
    await gagal(budi.from('item').update({ qty: '99' }).eq('id', s.I[0].id).select())
    await gagal(agus.from('kedatangan').insert({ id: 'KD-900', kon: 'KON-001', qty: '5' }))
    await gagal(agus.from('item').delete().eq('id', s.I[0].id).select())
    await gagal(andi.from('meta').update({ ver: 1 }).eq('id', 1).select())
    await gagal(andi.from('tx').select('*').eq('actor', 'irvan'))
    expect((await S.andi.api.setPin('irvan', '111222')).ok).toBe(false)
    expect((await S.yani.api.setPin('irvan', '111222')).ok).toBe(false)
    expect((await andi.rpc('nrb_admin_pertama', { p_nama: 'Jahat', p_pin: '918273' })).error).toBeTruthy()
    expect((await andi.rpc('nrb_akun_tulis', { p_id: 'irvan', p_pin: '918273' })).error).toBeTruthy()
    const anon = klien(db)
    for (const t of ['users', 'request', 'master', 'tx', 'meta', 'monitor', 'wa_cfg']) await gagal(anon.from(t).select('*'))
    expect((await tolak('andi', 'simpanSrl', { no: 'X' })).ok).toBe(false)
  })

  it('pengguna yang dinonaktifkan langsung kehilangan akses walau sesinya masih terbuka', async () => {
    const s = await snap('irvan')
    const u = s.U.find(x => x.id == 'andi')
    await aksi('irvan', 'saveUser', { mode: 'edit', id: 'andi', n: u.n, role: u.role, boss: u.boss, dept: u.dept, rawWa: '081234567890', active: false, baseV: u._v })
    expect((await S.andi.c.from('request').select('*')).data).toEqual([])
    expect((await createSupaApi(klien(db), { masterCache: null }).loginUsers()).map(x => x.id)).not.toContain('andi')
  })

  it('data hasil seluruh alur lolos semua aturan relasi', async () => {
    const r = (await db.exec(baca('supabase/qa-relasi-aturan.sql'))).at(-1).rows
    expect(r.filter(x => Object.values(x).includes('ERROR'))).toEqual([])
  })
})

describe('Pengaturan per plant', () => {
  it('VITE_DEPT: satu atau beberapa departemen; kosong = Maintenance', () => {
    expect(bacaDept('')).toEqual(['Maintenance'])
    expect(bacaDept(' Utility , Maintenance,Utility')).toEqual(['Utility', 'Maintenance'])
  })
  it('salinan di project Vercel lain tidak bisa memakai database plant asal', () => {
    const asal = { VITE_SUPABASE_URL: 'https://zwmdmtsuqazjoerplnec.supabase.co' }
    expect(() => cekDatabase(asal, { VERCEL: '1', VERCEL_PROJECT_PRODUCTION_URL: 'nrb-cibitung.vercel.app' })).toThrow(/belum punya database sendiri/)
    expect(() => cekDatabase(asal, { VERCEL: '1', VERCEL_PROJECT_PRODUCTION_URL: 'siprak-xi.vercel.app' })).not.toThrow()
    expect(() => cekDatabase({ VITE_SUPABASE_URL: 'https://lain.supabase.co' }, { VERCEL: '1', VERCEL_PROJECT_PRODUCTION_URL: 'nrb-cibitung.vercel.app' })).not.toThrow()
    expect(() => cekDatabase(asal, {})).not.toThrow()
  })
})
