// Pemohon pilihan (akun User bersama, departemen Maintenance): aturan di server, impor, selector, dan sinkronisasi.
import { describe, it, expect } from 'vitest'
import { produce } from 'immer'
import { buildSeed } from '../data/seed'
import { makeSel } from '../lib/selectors'
import { actions } from '../lib/actions'
import { PERM, BIND } from '../lib/perm'
import { parsePemohon, parsePemohonRows, pmAktif, TODAY, addDays } from '../lib/utils'
import { TABLES, DEFAULT_COLS, createSupaApi } from '../lib/supa'
import { fakeClient } from './fakeSupabase'
import { DEPT, deptChoices } from '../config'

const db0 = () => buildSeed()
const run = (db, name, ...a) => { let r; const next = produce(db, d => { r = actions[name](makeSel(d), d, ...a) }); return { r, next } }
const mt = db => db.U.find(u => u.id == 'maya.mt')
const adm = db => db.U.find(u => u.id == 'yani.admin')
const line = (db, o = {}) => ({ kode: db.M.find(m => m.buf == '1').k, qty: '2', datang: addDays(TODAY, 20), pakai: addDays(TODAY, 22), ...o })
const kirim = (db, extra = {}, lo = {}) => run(db, 'saveRequest', { status: 'Menunggu Approval', lines: [line(db, lo)], me: mt(db), ...extra })

describe('parsePemohon (tempel dari Excel: ID, Nama)', () => {
  it('pemisah tab, titik koma, atau koma; baris judul dikenali; spasi dirapikan', () => {
    const hasil = r => r.map(x => [x.id, x.n, x.err])
    expect(hasil(parsePemohon('ID\tNama\nMT-101\t  Agus   Salim \nMT-102\tBudi'))).toEqual([['MT-101', 'Agus Salim', ''], ['MT-102', 'Budi', '']])
    expect(hasil(parsePemohon('MT-103;Citra\nMT-104;Dewi'))).toEqual([['MT-103', 'Citra', ''], ['MT-104', 'Dewi', '']])
    expect(hasil(parsePemohon('ID,Nama\nMT-105,Eko'))).toEqual([['MT-105', 'Eko', '']])
  })
  it('tanpa judul: kolom 1 = ID, kolom 2 = Nama; baris bermasalah diberi alasan', () => {
    const r = parsePemohon('A1\tAndi\n\tTanpa ID\nA3\t')
    expect(r[0].err).toBe('')
    expect(r[1].err).toMatch(/ID/)
    expect(r[2].err).toMatch(/Nama/)
  })
  it('parsePemohonRows memakai baris sel dari file Excel', () => {
    const r = parsePemohonRows([['ID', 'Nama'], ['X1', 'Xena'], ['X2', 'Yudi']])
    expect(r.map(x => x.id + ':' + x.n)).toEqual(['X1:Xena', 'X2:Yudi'])
  })
  it('pmAktif: hanya "0" yang nonaktif', () => {
    expect([pmAktif({ aktif: '1' }), pmAktif({}), pmAktif({ aktif: '0' })]).toEqual([true, true, false])
  })
})

describe('request memakai pemohon', () => {
  it('wajib dipilih bila departemen punya daftar pemohon; id tersimpan di request.pemohon', () => {
    const db = db0()
    expect(kirim(db).r.err).toMatch(/Pilih pemohon/)
    const { r, next } = kirim(db, { pemohon: 'MT-003' })
    expect(r.err).toBeUndefined()
    expect(next.R.at(-1).pemohon).toBe('MT-003')
    expect(next.R.at(-1).by).toBe('maya.mt')
  })
  it('pemohon nonaktif atau tidak dikenal ditolak; draft juga wajib', () => {
    const db = db0()
    expect(kirim(db, { pemohon: 'MT-006' }).r.err).toMatch(/nonaktif/)
    expect(kirim(db, { pemohon: 'XXX' }).r.err).toMatch(/tidak ditemukan/)
    expect(run(db, 'saveRequest', { status: 'Draft', lines: [line(db)], me: mt(db) }).r.err).toMatch(/Pilih pemohon/)
  })
  it('departemen tanpa daftar pemohon tetap boleh mengajukan sebagai akun (pemohon kosong)', () => {
    const db = db0()
    const u = db.U.find(x => x.id == 'andi.prod') // Produksi: belum punya pemohon
    const { r, next } = run(db, 'saveRequest', { status: 'Draft', lines: [line(db)], me: u })
    expect(r.err).toBeUndefined()
    expect(next.R.at(-1).pemohon).toBe('')
  })
  it('request dobel dengan isi sama untuk pemohon yang sama ditolak, pemohon lain boleh', () => {
    let db = db0()
    db = kirim(db, { pemohon: 'MT-001' }).next
    expect(kirim(db, { pemohon: 'MT-001' }).r.err).toBeTruthy()
    expect(kirim(db, { pemohon: 'MT-002' }).r.err).toBeUndefined()
  })
  it('BIND meneruskan pemohon ke server dan memaksa akun pengaju', () => {
    const a = BIND.saveRequest('maya.mt', [{ status: 'Draft', lines: [], me: { id: 'palsu' }, pemohon: 'MT-001' }])
    expect(a[0].pemohon).toBe('MT-001')
    expect(a[0].me).not.toEqual({ id: 'palsu' })
  })
})

describe('nama pemohon (selector)', () => {
  it('nama pemohon tampil; pemohon nonaktif tetap tampil di request lama; tanpa pemohon = nama akun', () => {
    const db = db0()
    const sel = makeSel(db)
    const r = db.R.find(x => x.pemohon == 'MT-006')
    expect(r).toBeTruthy()
    expect(sel.pemohonName(r)).toBe('Fajar Ramadhan')
    expect(sel.pemohonId(r)).toBe('MT-006')
    const tanpa = db.R.find(x => !x.pemohon && db.U.find(u => u.id == x.by).dept == 'Produksi') // dept tanpa daftar pemohon
    expect(sel.pemohonName(tanpa)).toBe(sel.nm(tanpa.by))
    expect(sel.pemohonId(tanpa)).toBe(tanpa.by)
    expect(sel.toName('MT-001')).toBe('Agus Salim')
    expect(sel.toName('maya.mt')).toBe('Maya Anggraeni')
  })
  it('seed: yang nonaktif tidak termasuk pemohon aktif', () => {
    const db = db0()
    expect(db.PM.filter(pmAktif).map(p => p.id)).not.toContain('MT-006')
  })
})

describe('kelola pemohon (Admin Dept)', () => {
  it('tambah, ubah nama, nonaktifkan, aktifkan', () => {
    let db = db0()
    db = run(db, 'savePemohon', { mode: 'new', id: 'MT-050', n: 'Gita Lestari', me: adm(db) }).next
    expect(db.PM.at(-1)).toMatchObject({ id: 'MT-050', n: 'Gita Lestari', dept: 'Maintenance', aktif: '1' })
    db = run(db, 'savePemohon', { mode: 'edit', id: 'MT-050', n: 'Gita L.', me: adm(db) }).next
    expect(db.PM.find(p => p.id == 'MT-050').n).toBe('Gita L.')
    db = run(db, 'savePemohon', { mode: 'edit', id: 'MT-050', aktif: false, me: adm(db) }).next
    expect(pmAktif(db.PM.find(p => p.id == 'MT-050'))).toBe(false)
    db = run(db, 'savePemohon', { mode: 'edit', id: 'MT-050', aktif: true, me: adm(db) }).next
    expect(pmAktif(db.PM.find(p => p.id == 'MT-050'))).toBe(true)
  })
  it('ID ganda (tanpa membedakan huruf besar/kecil) atau sama dengan ID akun ditolak', () => {
    const db = db0()
    expect(run(db, 'savePemohon', { mode: 'new', id: 'mt-001', n: 'Lain', me: adm(db) }).r.err).toMatch(/sudah dipakai/)
    expect(run(db, 'savePemohon', { mode: 'new', id: 'maya.mt', n: 'Lain', me: adm(db) }).r.err).toMatch(/akun/)
    expect(run(db, 'savePemohon', { mode: 'new', id: '', n: 'Lain', me: adm(db) }).r.err).toMatch(/ID/)
  })
  it('hapus hanya untuk yang belum dipakai request atau serah terima', () => {
    const db = db0()
    const dipakaiReq = db.R.find(r => r.pemohon).pemohon
    expect(run(db, 'hapusPemohon', { id: dipakaiReq, me: adm(db) }).r.err).toBeTruthy()
    const bebas = run(db, 'savePemohon', { mode: 'new', id: 'MT-060', n: 'Hari', me: adm(db) }).next
    const { r, next } = run(bebas, 'hapusPemohon', { id: 'MT-060', me: adm(bebas) })
    expect(r.err).toBeUndefined()
    expect(next.PM.find(p => p.id == 'MT-060')).toBeUndefined()
    // dipakai serah terima
    const sr = produce(db0(), d => { d.PM.push({ id: 'MT-070', n: 'Ivan', dept: 'Maintenance', aktif: '1' }); d.SR.push({ id: 'SR-999', item: d.I[0].id, qty: '1', to: 'MT-070', tgl: TODAY }) })
    expect(run(sr, 'hapusPemohon', { id: 'MT-070', me: adm(sr) }).r.err).toBeTruthy()
  })
  it('impor banyak: baru ditambah, nama berubah diperbarui, nonaktif diaktifkan lagi, ID ganda dan bermasalah dilewati', () => {
    const db = db0()
    const rows = parsePemohon('MT-101\tUdin\nMT-001\tAgus Salim Baru\nMT-006\tFajar Ramadhan\nMT-101\tDobel\nMT-102\t').filter(x => !x.err)
    const { r, next } = run(db, 'importPemohon', rows.map(x => ({ id: x.id, n: x.n })), adm(db))
    expect(r.err).toBeUndefined()
    expect(next.PM.find(p => p.id == 'MT-101').n).toBe('Udin')
    expect(next.PM.filter(p => p.id == 'MT-101').length).toBe(1)
    expect(next.PM.find(p => p.id == 'MT-001').n).toBe('Agus Salim Baru')
    expect(pmAktif(next.PM.find(p => p.id == 'MT-006'))).toBe(true)
    expect(r.ok).toMatch(/1 pemohon baru/)
  })
  it('impor lebih dari 3000 baris atau tanpa baris valid ditolak', () => {
    const db = db0()
    expect(run(db, 'importPemohon', Array.from({ length: 3001 }, (_, i) => ({ id: 'P' + i, n: 'N' + i })), adm(db)).r.err).toMatch(/3000/)
    expect(run(db, 'importPemohon', [{ id: '', n: '' }], adm(db)).r.err).toMatch(/valid/)
  })
  it('hanya Admin Dept; identitas dipaksa server', () => {
    ;['savePemohon', 'importPemohon', 'hapusPemohon'].forEach(n => {
      expect(PERM[n]).toBeDefined()
      expect(PERM[n]({ role: 'User', dept: 'Maintenance' })).toMatch(/Admin Dept/) // pesan penolakan
      expect(PERM[n]({ role: 'Admin Warehouse', dept: 'Warehouse' })).toMatch(/Admin Dept/)
      expect(PERM[n]({ role: 'Admin Dept', dept: 'Maintenance' })).toBe('')
    })
    expect(BIND.savePemohon('yani.admin', [{ mode: 'new', id: 'A', n: 'B', me: { id: 'palsu' } }])[0].me).not.toEqual({ id: 'palsu' })
  })
})

describe('request lama tanpa pemohon', () => {
  it('di departemen yang punya daftar pemohon, nama ditandai "pemohon belum diisi" (bukan nama akun polos)', () => {
    const db = produce(db0(), d => { d.R.find(r => r.pemohon).pemohon = '' })
    const sel = makeSel(db)
    const r = db.R.find(x => !x.pemohon && db.U.find(u => u.id == x.by).dept == 'Maintenance')
    expect(sel.tanpaPemohon(r)).toBe(true)
    expect(sel.pemohonName(r)).toBe(sel.nm(r.by) + ' (pemohon belum diisi)')
    expect(sel.pemohonSapa(r)).toBe(sel.nm(r.by)) // sapaan WA tetap nama akun
  })
  it('isiPemohon mengisi request kosong saja, tidak menimpa yang sudah terisi', () => {
    let db = produce(db0(), d => { d.R.find(r => r.pemohon).pemohon = '' })
    const kosong = db.R.filter(r => !r.pemohon && db.U.find(u => u.id == r.by).dept == 'Maintenance').map(r => r.id)
    const terisi = db.R.find(r => r.pemohon)
    expect(kosong.length).toBeGreaterThan(0)
    const { r, next } = run(db, 'isiPemohon', { ids: [...kosong, terisi.id], pemohon: 'MT-004', me: adm(db) })
    expect(r.err).toBeUndefined()
    kosong.forEach(id => expect(next.R.find(x => x.id == id).pemohon).toBe('MT-004'))
    expect(next.R.find(x => x.id == terisi.id).pemohon).toBe(terisi.pemohon)
    expect(r.ok).toMatch(new RegExp(kosong.length + ' request diisi pemohon Dedi Kurniawan'))
  })
  it('isiPemohon menolak pemohon nonaktif/tidak dikenal, daftar kosong, dan request departemen lain', () => {
    const db = db0()
    expect(run(db, 'isiPemohon', { ids: ['RQ-001'], pemohon: 'MT-006', me: adm(db) }).r.err).toMatch(/nonaktif/)
    expect(run(db, 'isiPemohon', { ids: ['RQ-001'], pemohon: 'XXX', me: adm(db) }).r.err).toMatch(/tidak ditemukan/)
    expect(run(db, 'isiPemohon', { ids: [], pemohon: 'MT-001', me: adm(db) }).r.err).toMatch(/Pilih request/)
    const prod = db.R.find(x => db.U.find(u => u.id == x.by).dept == 'Produksi' && !x.pemohon)
    expect(run(db, 'isiPemohon', { ids: [prod.id], pemohon: 'MT-001', me: adm(db) }).r.err).toMatch(/Tidak ada request/)
  })
  it('hanya Admin Dept', () => {
    expect(PERM.isiPemohon({ role: 'User', dept: 'Maintenance' })).toMatch(/Admin Dept/)
    expect(PERM.isiPemohon({ role: 'Admin Dept', dept: 'Maintenance' })).toBe('')
  })
})

describe('serah terima per pemohon', () => {
  it('serah mencatat id pemohon (bukan akun bersama) di serahterima.to', () => {
    let db = db0()
    const i = db.I.find(x => x.status == 'Sudah di ERO' && makeSel(db).siap(x) > 0 && db.R.find(r => r.id == x.req).pemohon)
    const target = i || null
    if (!target) {
      // pasang pemohon pada request yang punya barang siap diambil
      const kandidat = db.I.find(x => x.status == 'Sudah di ERO' && makeSel(db).siap(x) > 0 && db.U.find(u => u.id == db.R.find(r => r.id == x.req).by).dept == 'Maintenance')
      db = produce(db, d => { d.R.find(r => r.id == kandidat.req).pemohon = 'MT-002' })
      const { next } = run(db, 'serah', kandidat.id, 1)
      expect(next.SR.at(-1).to).toBe('MT-002')
      return
    }
    const { next } = run(db, 'serah', target.id, 1)
    expect(next.SR.at(-1).to).toBe(db.R.find(r => r.id == target.req).pemohon)
  })
  it('request tanpa pemohon: penerima tetap akun pemilik', () => {
    const db = db0()
    const sel = makeSel(db)
    const i = db.I.find(x => x.status == 'Sudah di ERO' && sel.siap(x) > 0 && !db.R.find(r => r.id == x.req).pemohon)
    const { next } = run(db, 'serah', i.id, 1)
    expect(next.SR.at(-1).to).toBe(db.R.find(r => r.id == i.req).by)
  })
  it('nomor WA pemohon = nomor akun yang mengajukan atas namanya', () => {
    const db = db0()
    const r = db.R.find(x => x.pemohon)
    expect(makeSel(db).waPemohon(r.pemohon)).toBe(db.HP[r.by])
  })
})

describe('departemen Maintenance', () => {
  it('pilihan departemen di UI hanya Maintenance', () => {
    expect(DEPT).toBe('Maintenance')
    expect(deptChoices(['Produksi', 'Maintenance', 'Warehouse', 'Maintenance'])).toEqual(['Maintenance'])
    expect(deptChoices(['Produksi'])).toEqual([])
  })
})

describe('sinkronisasi tabel pemohon', () => {
  it('terdaftar di TABLES dan DEFAULT_COLS (request punya kolom pemohon)', () => {
    expect(TABLES.PM).toEqual({ t: 'pemohon', key: 'id' })
    expect(DEFAULT_COLS.PM).toEqual(['id', 'n', 'dept', 'aktif', '_v', 'tx'])
    expect(DEFAULT_COLS.R).toContain('pemohon')
  })
  it('snapshot memuat PM; request baru menyimpan pemohon di tabel request', async () => {
    const f = fakeClient(buildSeed(), { user: 'maya.mt' })
    const api = createSupaApi(f.client, { masterCache: null })
    const s = await api.sync(0)
    expect(s.snap.PM.length).toBe(buildSeed().PM.length)
    const db = buildSeed()
    const r = await api.write({ tx: 'TX-pm-0000000001', name: 'saveRequest', args: [{ status: 'Menunggu Approval', lines: [line(db)], pemohon: 'MT-004' }] })
    expect(r.ok, r.err).toBe(true)
    expect(f.tables.request.at(-1).pemohon).toBe('MT-004')
  })
  it('Admin Dept menambah pemohon lewat sinkronisasi: baris masuk tabel pemohon', async () => {
    const f = fakeClient(buildSeed(), { user: 'yani.admin' })
    const api = createSupaApi(f.client, { masterCache: null })
    const r = await api.write({ tx: 'TX-pm-0000000002', name: 'savePemohon', args: [{ mode: 'new', id: 'MT-090', n: 'Joni' }] })
    expect(r.ok, r.err).toBe(true)
    expect(f.tables.pemohon.find(p => p.id == 'MT-090')).toMatchObject({ n: 'Joni', dept: 'Maintenance', aktif: '1' })
  })
})
