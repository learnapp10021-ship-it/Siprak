// @vitest-environment node
// Tiga plant dalam satu database: pemasangan di atas data yang sudah berjalan, isolasi antar plant, master item bersama, dan salinan Spreadsheet.
import fs from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { klien, projectKosong } from './pgSupabase'
import { createSupaApi, emailOf, idOf, newTx } from '../lib/supa'
import { TODAY, addDays } from '../lib/utils'
import { LEMBAR, buatSkrip, idFile } from '../components/SalinanSheet'

const baca = f => fs.readFileSync(f, 'utf8')
const SQL = baca('supabase/pasang-3-plant.sql')
let db, sebelum
const S = {}
const TABEL = ['users', 'master', 'pemohon', 'request', 'item', 'konsolidasi', 'srl', 'kedatangan', 'serahterima', 'pengingat', 'monitor', 'tx']
const isiTabel = async s => { const o = {}; for (const t of TABEL) o[t] = (await db.query(`select * from ${s}.${t} order by seq`)).rows; return o }
const masuk = async (plant, id, pin) => {
  const c = klien(db, plant), api = createSupaApi(c, { masterCache: null, plant })
  const r = await api.signIn(id, pin)
  if (r.ok) S[plant + '.' + id] = { c, api }
  return r
}
const aksi = async (siapa, name, ...args) => {
  const r = await S[siapa].api.write({ tx: newTx(), name, args })
  if (!r.ok) throw new Error(`${siapa} ${name}: ${r.err}`)
  return r
}
const snap = async siapa => (await S[siapa].api._readAll()).snap
const orang = async (plant, id, n, role, pin) => {
  await aksi(plant + '.admin', 'saveUser', { mode: 'new', id, n, role, dept: 'Maintenance', rawWa: '081234567890' })
  expect(await S[plant + '.admin'].api.setPin(id, pin)).toEqual({ ok: true })
  expect((await masuk(plant, id, pin)).ok).toBe(true)
}
const alur = async (plant, qty) => {
  const y = plant + '.yani', a = plant + '.admin'
  await aksi(y, 'saveRequest', { status: 'Disetujui', lines: [{ kode: 'BRG-1', qty, datang: addDays(TODAY, 7), pakai: addDays(TODAY, 8), tipe: 'Local', urgent: 'Non Urgent' }], pemohon: 'P-1' })
  let s = await snap(y)
  const i = s.I.at(-1)
  await aksi(y, 'simpanSrl', { no: 'SRL-1', ro: '', est: addDays(TODAY, 7), dept: 'Maintenance', ids: [i.id] })
  await aksi(a, 'validasiSrl', 'SRL-1')
  s = await snap(a)
  await aksi(a, 'datang', { id: s.K.at(-1).id, q: +qty, l: 0 })
  await aksi(a, 'serahAll', [i.id])
  return i
}

describe('Tiga plant dalam satu database', () => {
  beforeAll(async () => {
    db = await projectKosong()
    await db.exec(baca('supabase/pasang-plant-baru.sql'))
    await db.query(`select nrb_admin_pertama('Irvan', '482913', 'admin')`)
    await masuk('public', 'admin', '482913')
    await orang('public', 'yani', 'Yani', 'Admin Dept', '570214')
    await aksi('public.yani', 'savePemohon', { mode: 'new', id: 'P-1', n: 'Agus LA' })
    await aksi('public.yani', 'importMaster', [{ k: 'BRG-1', n: 'Bearing 6204', sat: 'Pcs', buf: '1', lead: '3', stok: '77' }, { k: '000123', n: '=Baut', sat: 'Pcs', buf: '0', lead: '5' }])
    await alur('public', '4')
    // keadaan database asli sebelum migrasi kunci akses: semua akun login boleh membaca semua tabel
    await db.exec(`do $$ declare p record; t text; begin
      for p in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in ('users','master','request','item') loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
      foreach t in array array['users','master','request','item'] loop execute format('create policy auth_select on public.%I for select to authenticated using (true)', t); end loop; end $$;`)
    sebelum = await isiTabel('public')
    const r = await db.exec(SQL)
    expect(r.at(-1).rows).toEqual([{ hasil: 'Selesai: Lemah Abang, Ngoro, Gresik' }]) // tidak ada "PERLU DICEK" maupun langkah manual
    await masuk('public', 'yani', '570214')
    for (const p of ['ngoro', 'gresik']) {
      await db.query(`select ${p}.nrb_admin_pertama('Admin ${p}', '739164', 'admin')`)
      expect((await masuk(p, 'admin', '739164')).ok).toBe(true)
      await orang(p, 'yani', 'Yani ' + p, 'Admin Dept', '815263')
      await aksi(p + '.yani', 'savePemohon', { mode: 'new', id: 'P-1', n: 'Budi ' + p })
    }
  }, 180000)

  it('data plant asal tidak berubah satu baris pun, dan pengguna lamanya tetap bisa bekerja', async () => {
    expect(await isiTabel('public')).toEqual(sebelum)
    expect((await masuk('public', 'yani', '570214')).ok).toBe(true)
    expect((await snap('public.yani')).R).toHaveLength(1)
  })

  it('layar login: daftar plant, dan nama pengguna hanya dari plant yang dipilih', async () => {
    const anon = p => createSupaApi(klien(db, p), { masterCache: null, plant: p })
    expect(await anon('public').plants()).toEqual([{ kode: 'public', nama: 'Lemah Abang' }, { kode: 'ngoro', nama: 'Ngoro' }, { kode: 'gresik', nama: 'Gresik' }])
    expect((await anon('ngoro').loginUsers()).map(u => u.n)).toEqual(['Admin ngoro', 'Yani ngoro'])
    expect((await anon('public').loginUsers()).map(u => u.n)).toEqual(['Irvan', 'Yani'])
  })

  it('ID sama di plant berbeda adalah akun berbeda: PIN tidak saling berlaku', async () => {
    expect((await masuk('public', 'yani', '815263')).ok).toBe(false)
    expect((await masuk('gresik', 'yani', '570214')).ok).toBe(false)
    expect(emailOf('Andi', undefined, 'ngoro')).toMatch(/^ngoro\.andi@/)
    expect(idOf('andi@x', 'ngoro')).toBe('')
    expect(idOf('ngoro.andi@x', 'ngoro')).toBe('andi')
  })

  it('alur penuh berjalan di tiap plant dengan nomor yang sama tanpa bertabrakan', async () => {
    await alur('ngoro', '9')
    await alur('gresik', '5')
    for (const [p, q] of [['public', '4'], ['ngoro', '9'], ['gresik', '5']]) {
      const s = await snap(p + '.yani')
      expect([s.R.length, s.I[0].qty, s.SR.length, s.L[0].no]).toEqual([1, q, 1, 'SRL-1'])
    }
  })

  it('akun satu plant tidak bisa membaca, menulis, atau memanggil fungsi plant lain', async () => {
    for (const [dari, ke] of [['ngoro', 'public'], ['ngoro', 'gresik'], ['public', 'ngoro']]) {
      for (const siapa of ['admin', 'yani']) {
        const c = S[dari + '.' + siapa].c.schema(ke)
        for (const t of [...TABEL, 'monitor_dok', 'stok']) {
          const r = await c.from(t).select('*')
          expect(r.error || r.data.length == 0, `${dari}.${siapa} membaca ${ke}.${t}`).toBeTruthy()
        }
        const u = await c.from('item').update({ qty: '99' }).eq('kode', 'BRG-1').select()
        expect(u.error || u.data.length == 0).toBeTruthy()
        expect((await c.from('master').insert({ k: 'X-1', n: 'X' })).error).toBeTruthy()
        for (const [f, a] of [['nrb_set_pin', { p_id: 'admin', p_pin: '918273' }], ['nrb_db_usage', {}], ['nrb_backup_now', {}], ['nrb_wa_get', {}], ['nrb_import_master', { p_rows: [{ k: 'X', n: 'X', sat: 'X' }] }],
          ['nrb_monitor_import', { p_rows: [], p_batch: 'abcdefgh1', p_last: true, p_replace: true }], ['nrb_admin_pertama', { p_nama: 'X', p_pin: '918273' }]])
          expect((await c.rpc(f, a)).error, `${dari} memanggil ${ke}.${f}`).toBeTruthy()
      }
    }
    // plant asal tidak bisa membuat ID yang menyerupai akun plant lain lalu mengganti PIN-nya
    expect((await S['public.admin'].c.from('users').insert({ id: 'ngoro.admin', n: 'X', dept: 'Warehouse', role: 'Admin Warehouse' })).error).toBeTruthy()
    // sekalipun ID kembar, PIN hanya berubah di plant sendiri
    expect((await S['public.admin'].api.setPin('admin', '604817')).ok).toBe(true)
    expect((await masuk('ngoro', 'admin', '604817')).ok).toBe(false)
    expect((await masuk('ngoro', 'admin', '739164')).ok).toBe(true)
  })

  it('master item sama di semua plant, stock tetap milik masing-masing, barang sementara tidak dibagikan', async () => {
    const m = async (p, k) => (await snap(p + '.yani')).M.find(x => x.k == k)
    expect((await m('ngoro', 'BRG-1')).n).toBe('Bearing 6204')
    expect((await m('ngoro', 'BRG-1')).stok).toBe('')
    await aksi('ngoro.yani', 'importMaster', [{ k: 'BRG-1', n: 'Bearing 6204 ZZ', sat: 'Pcs', buf: '1', lead: '4', stok: '12' }, { k: 'BRG-9', n: 'Bearing 6209', sat: 'Pcs', buf: '1', lead: '3', stok: '5' }])
    expect([(await m('public', 'BRG-1')).n, (await m('public', 'BRG-1')).stok]).toEqual(['Bearing 6204 ZZ', '77'])
    expect([(await m('gresik', 'BRG-9')).n, (await m('gresik', 'BRG-9')).stok]).toEqual(['Bearing 6209', ''])
    expect((await m('ngoro', 'BRG-1')).stok).toBe('12')
    await aksi('gresik.admin', 'saveMaster', { mode: 'new', f: { k: 'BRG-10', n: 'Bearing 6210', sat: 'Pcs', buf: '1', kons: '0', lead: '3' } })
    expect((await m('public', 'BRG-10')).n).toBe('Bearing 6210')
    await aksi('ngoro.yani', 'saveRequest', { status: 'Disetujui', lines: [{ baru: true, nama: 'Seal khusus', um: 'Pcs', kode: '', qty: '1', datang: addDays(TODAY, 5), pakai: addDays(TODAY, 6), tipe: 'Local', urgent: 'Urgent' }], pemohon: 'P-1' })
    expect((await snap('ngoro.yani')).M.some(x => x.k.startsWith('NEW-'))).toBe(true)
    expect((await snap('public.yani')).M.some(x => x.k.startsWith('NEW-'))).toBe(false)
  })

  it('schema plant terbuka otomatis tanpa menutup yang sudah terbuka; bila tidak diizinkan, hasilnya memberi langkah manual', async () => {
    const isi = async () => (await db.query(`select c from pg_roles r, unnest(r.rolconfig) c where rolname = 'authenticator'`)).rows.map(x => x.c)
    expect(await isi()).toEqual(['pgrst.db_schemas=public, ngoro, gresik'])
    await db.exec(`create schema lain; alter role authenticator set pgrst.db_schemas = 'public, lain, sudahdihapus'`)
    await db.exec(SQL)
    expect(await isi()).toEqual(['pgrst.db_schemas=public, lain, ngoro, gresik']) // schema yang tidak ada dibuang: bisa mematikan API
    await db.exec('alter role authenticator rename to lainnya')
    expect((await db.exec(SQL)).at(-1).rows.map(x => x.hasil).join()).toMatch(/LANGKAH MANUAL/)
    await db.exec('alter role lainnya rename to authenticator')
  }, 60000)

  it('dijalankan ulang: aman, data dan akun tidak berubah', async () => {
    const a = [await isiTabel('public'), await isiTabel('ngoro')]
    await db.exec(SQL)
    expect([await isiTabel('public'), await isiTabel('ngoro')]).toEqual(a)
    expect((await masuk('ngoro', 'admin', '739164')).ok).toBe(true)
  }, 60000)

  it('admin pertama plant baru dibuat dari aplikasi, sekali saja, hanya oleh Admin Warehouse plant asal', async () => {
    await db.query(`select nrb_pasang_plant('karawang', 'Karawang')`)
    const a = S['public.admin'].api
    expect(await a.plantTanpaAdmin()).toEqual([{ kode: 'karawang', nama: 'Karawang', admin: false }])
    expect(await S['public.yani'].api.plantTanpaAdmin()).toEqual([])
    expect(await S['ngoro.admin'].api.plantTanpaAdmin()).toEqual([])
    for (const s of ['public.yani', 'ngoro.admin']) expect((await S[s].c.schema('public').rpc('nrb_plant_admin', { p_plant: 'karawang', p_nama: 'X', p_pin: '739164' })).error).toBeTruthy()
    expect((await a.buatAdminPlant('karawang', 'Rudi', '123456')).err).toMatch(/mudah ditebak/)
    for (const p of ['12', '1234567', 'abc', '']) expect((await a.buatAdminPlant('karawang', 'Rudi', p)).err).toMatch(/3 sampai 6 angka/)
    for (const p of ['123', '777']) expect((await a.buatAdminPlant('karawang', 'Rudi', p)).err).toMatch(/mudah ditebak/)
    expect(await a.buatAdminPlant('karawang', 'Rudi Hartono', '482')).toEqual({ ok: true })
    expect((await masuk('karawang', 'rudi', '482')).ok).toBe(true)
    for (const p of ['karawang', 'ngoro']) expect((await a.buatAdminPlant(p, 'Rudi Hartono', '918273')).err).toMatch(/sudah punya admin/)
    expect((await a.buatAdminPlant('auth', 'X', '918273')).ok).toBe(false)
    await db.exec(`drop schema karawang cascade; delete from nrb_plant where skema = 'karawang'`)
  }, 60000)

  it('plant keempat cukup satu perintah; kode yang berbahaya ditolak', async () => {
    await db.query(`select nrb_pasang_plant('cibitung', 'Cibitung')`)
    await db.query(`select cibitung.nrb_admin_pertama('Admin C', '739164')`)
    expect((await masuk('cibitung', 'admin', '739164')).ok).toBe(true)
    expect((await snap('cibitung.admin')).M.length).toBeGreaterThan(3)
    for (const x of ['auth', 'public', 'a-b', 'Ngoro']) await expect(db.query('select nrb_pasang_plant($1, $1)', [x])).rejects.toThrow()
  }, 60000)
})

// ---------- Salinan Spreadsheet: Salinan.gs yang sebenarnya, dengan tiruan layanan Google ----------
describe('Salinan ke Spreadsheet', () => {
  const berkas = {}
  let jawab = {}, panggilan = []
  const lembar = nama => {
    const s = { nama, d: [], f: {}, maxR: 1000, maxC: 26 }
    const lebar = () => Math.max(0, ...s.d.map(r => { let n = r.length; while (n && (r[n - 1] === '' || r[n - 1] === undefined)) n--; return n }))
    const tinggi = () => { let n = s.d.length; while (n && !(s.d[n - 1] || []).some(v => v !== '' && v !== undefined)) n--; return n }
    return Object.assign(s, {
      getLastRow: tinggi, getLastColumn: lebar, getMaxRows: () => s.maxR, getMaxColumns: () => s.maxC, insertRowsAfter: (_, n) => { s.maxR += n }, insertColumnsAfter: (_, n) => { s.maxC += n }, setFrozenRows() {},
      getRange(r, c, h, w) {
        if (h < 1 || w < 1 || r + h - 1 > s.maxR || c + w - 1 > s.maxC) throw new Error('rentang salah')
        const o = {
          getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => s.d[r + i - 1]?.[c + j - 1] ?? '')),
          setValues(v) { if (v.length != h || v.some(x => x.length != w)) throw new Error('ukuran salah'); v.forEach((x, i) => x.forEach((y, j) => { const k = r + i - 1; (s.d[k] = s.d[k] || [])[c + j - 1] = typeof y == 'string' && y[0] == "'" ? y.slice(1) : typeof y == 'string' && y[0] == '=' ? '#RUMUS' : y })); return o },
          clearContent() { for (let i = 0; i < h; i++) if (s.d[r + i - 1]) s.d[r + i - 1] = []; return o }, setNumberFormat(f) { s.f[c] = f; return o }, setFontWeight: () => o, setBackground: () => o,
        }
        return o
      },
    })
  }
  const buku = nama => { const L = [lembar('Sheet1')], id = 'F' + Object.keys(berkas).length; return (berkas[id] = { nama, L, getId: () => id, getUrl: () => 'https://sheets/' + id, setSpreadsheetTimeZone() {}, getSheets: () => L, getSheetByName: n => L.find(x => x.nama == n) || null, insertSheet: n => { L.push(lembar(n)); return L.at(-1) }, deleteSheet: s => L.splice(L.indexOf(s), 1) }) }
  // tiap plant punya project Apps Script sendiri: properti, jadwal, dan kunci terpisah
  const proyek = {}
  const jalankan = (plant, fn, { kunci = proyek[plant].kunci, ...opsi } = {}) => {
    const { props, pemicu } = proyek[plant]
    return new Function('PropertiesService', 'LockService', 'SpreadsheetApp', 'UrlFetchApp', 'Utilities', 'ScriptApp', 'console', buatSkrip({ kunci, url: 'https://db', key: 'k', ...opsi }) + `\nreturn ${fn}()`)(
      { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v) } }) }, { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
      { create: buku, openById: id => { if (!berkas[id]) throw new Error('tidak ada'); return berkas[id] } },
      { fetch: (url, o) => { const f = url.split('/').pop(), p = JSON.parse(o.payload); panggilan.push([f, p.p_lembar].filter(Boolean).join('|'))
        if (p.p_kunci != proyek[plant].kunci) return { getResponseCode: () => 403, getContentText: () => JSON.stringify({ message: 'Kunci salinan salah.' }) }
        if (f == 'nrb_salinan_lapor') { lapor.push([p.p_kunci, p.p_url, p.p_status]); return { getResponseCode: () => 204, getContentText: () => '' } }
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(jawab[[f, p.p_lembar].filter(Boolean).join('|')]) } } },
      { parseDate: s => new Date(s + 'T00:00:00+07:00'), formatDate: () => 'waktu' },
      { getProjectTriggers: () => [...pemicu], deleteTrigger: t => pemicu.splice(pemicu.indexOf(t), 1), newTrigger: h => ({ timeBased: () => ({ everyHours: () => ({ create: () => pemicu.push({ getHandlerFunction: () => h }) }) }) }) }, { log() {} })
  }
  const lapor = []
  const siapkan = async plant => { // ambil jawaban database sungguhan dengan kunci plant itu
    const anon = klien(db), ambil = async (f, a) => { const r = await anon.rpc(f, { p_kunci: proyek[plant].kunci, ...a }); if (r.error) throw new Error(r.error.message); return r.data }
    jawab = { nrb_salinan_versi: await ambil('nrb_salinan_versi', {}) }
    for (const l of LEMBAR) jawab['nrb_salinan|' + l] = await ambil('nrb_salinan', { p_lembar: l })
    panggilan = []
  }
  const isi = (nama, l) => { const s = Object.values(berkas).find(b => b.nama.includes(nama)).getSheetByName(l), [h, ...r] = s.d; return r.filter(x => x.length).map(x => Object.fromEntries(h.map((k, i) => [k, x[i]]))) }

  it('hanya admin plant itu yang bisa membuat kunci, dan kunci hanya membuka plant itu', async () => {
    await orang('ngoro', 'agus', 'Agus', 'Spv Warehouse', '340987')
    await expect(S['ngoro.agus'].api.salinan('buat')).rejects.toThrow(/Hanya admin/)
    expect((await klien(db, 'ngoro').rpc('nrb_salinan_buat')).error).toBeTruthy()
    expect((await S['ngoro.admin'].c.schema('gresik').rpc('nrb_salinan_buat')).error).toBeTruthy()
    expect((await S['ngoro.admin'].c.rpc('nrb_salinan_atur', { p_skema: 'gresik', p_aksi: 'buat', p_peran: 'Admin Warehouse', p_uid: 'x' })).error).toBeTruthy()
    expect((await S['ngoro.admin'].c.schema('public').rpc('nrb_salinan_atur', { p_skema: 'gresik', p_aksi: 'buat', p_peran: 'Admin Warehouse', p_uid: 'x' })).error).toBeTruthy()
    for (const [p, a] of [['public', 'admin'], ['ngoro', 'yani'], ['gresik', 'admin']]) {
      expect(await S[p + '.' + a].api.salinan()).toMatchObject({ ada: false })
      proyek[p] = { kunci: (await S[p + '.' + a].api.salinan('buat')).kunci, props: {}, pemicu: [] }
      expect(await S[p + '.' + a].api.salinan()).toMatchObject({ ada: true, oleh: a, terakhir: '' })
    }
    expect((await klien(db).rpc('nrb_salinan_versi', { p_kunci: proyek.ngoro.kunci })).data.kode).toBe('ngoro')
    for (const k of ['', 'salah']) expect((await klien(db).rpc('nrb_salinan', { p_kunci: k, p_lembar: 'Request' })).error).toBeTruthy()
    expect((await S['public.admin'].c.from('nrb_salinan_akses').select('*')).error).toBeTruthy()
    expect(idFile('')).toBe('')
    expect(idFile('https://docs.google.com/spreadsheets/d/1de7umqK4ntQWcRKeopt-a9wyLKX6/edit#gid=0')).toBe('1de7umqK4ntQWcRKeopt-a9wyLKX6')
    expect(idFile('https://contoh.com/x')).toBe(null)
  })

  it('tiap plant memasang sendiri; isinya hanya data plant itu dan jadwal tidak dobel', async () => {
    for (const p of ['public', 'ngoro', 'gresik']) { await siapkan(p); jalankan(p, 'pasang'); jalankan(p, 'pasang'); expect(proyek[p].pemicu).toHaveLength(1); expect(JSON.stringify(jawab)).not.toMatch(/628123/) }
    expect(Object.values(berkas).map(b => b.nama)).toEqual(['Lemah Abang', 'Ngoro', 'Gresik'].map(n => `NRB ${n} - salinan data`))
    const [r] = isi('Lemah Abang', 'Request')
    expect(r).toMatchObject({ Pemohon: 'Agus LA', Kode: 'BRG-1', 'Nama barang': 'Bearing 6204 ZZ', Qty: 4, 'No SRL': 'SRL-1', 'Qty datang': 4, 'Qty diserahkan': 4 })
    expect(r['Tanggal butuh']).toBeInstanceOf(Date)
    expect(isi('Ngoro', 'Request').map(x => x.Pemohon)).toEqual(['Budi ngoro', 'Budi ngoro'])
    expect(isi('Lemah Abang', 'Katalog').find(x => x.Kode == 'BRG-1').Stock).toBe(77)
    expect(isi('Ngoro', 'Katalog').find(x => x.Kode == 'BRG-1').Stock).toBe(12)
    expect(isi('Gresik', 'Katalog').find(x => x.Kode == '000123')['Nama barang']).toBe('=Baut') // nol di depan utuh, bukan rumus
  })

  it('jam berikutnya hanya mengunduh yang berubah; data yang hilang dari aplikasi tetap tersimpan sebagai arsip', async () => {
    await siapkan('ngoro')
    jalankan('ngoro', 'salin')
    expect(panggilan).toEqual(['nrb_salinan_versi', 'nrb_salinan_lapor'])
    await db.exec(`delete from ngoro.serahterima; delete from ngoro.kedatangan; delete from ngoro.item where kode = 'BRG-1'`)
    await siapkan('ngoro')
    jalankan('ngoro', 'salin'); jalankan('ngoro', 'salin')
    const r = isi('Ngoro', 'Request')
    expect(r).toHaveLength(2)
    expect(r.find(x => x.Kode == 'BRG-1')).toMatchObject({ Qty: 9, 'Catatan arsip': 'Sudah tidak ada di aplikasi' })
    expect(isi('Ngoro', 'Serah terima')).toHaveLength(1)
  })

  it('status dan tautan tampil di aplikasi plant itu saja', async () => {
    const url = 'https://docs.google.com/spreadsheets/d/1de7umqK4ntQWcRKeopt/edit'
    expect(lapor.at(-1)[2]).toBe('Berhasil')
    expect((await klien(db).rpc('nrb_salinan_lapor', { p_kunci: proyek.ngoro.kunci, p_url: url, p_status: 'Berhasil' })).error).toBe(null)
    expect(await S['ngoro.admin'].api.salinan()).toMatchObject({ url, status: 'Berhasil' })
    expect((await S['gresik.admin'].api.salinan()).url).toBe('')
    await klien(db).rpc('nrb_salinan_lapor', { p_kunci: proyek.ngoro.kunci, p_url: 'javascript:alert(1)', p_status: 'Berhasil' })
    expect((await S['ngoro.admin'].api.salinan()).url).toBe(url)
  })

  it('file yang sudah ada: hanya lembar terpilih yang ditambah, lembar lain dengan nama sama tidak tertimpa', async () => {
    const b = buku('File Gresik'), id = b.getId()
    b.insertSheet('Katalog').getRange(1, 1, 1, 2).setValues([['Catatan', 'Saya']])
    proyek.gresik.props = {}
    await siapkan('gresik')
    expect(() => jalankan('gresik', 'salin', { file: id, lembar: ['Request', 'Katalog'] })).toThrow(/sudah berisi data lain/)
    expect(b.getSheets().map(s => s.nama)).toEqual(['Info NRB', 'Katalog', 'Request'].sort((x, y) => b.getSheets().findIndex(s => s.nama == x) - b.getSheets().findIndex(s => s.nama == y)))
    expect(b.getSheetByName('Katalog').d[0].slice(0, 2)).toEqual(['Catatan', 'Saya'])
    expect(lapor.at(-1)[2]).toMatch(/^Gagal\. Katalog/)
  })

  it('kunci diganti atau dihentikan: skrip lama langsung mati, salinan lama tidak hilang, plant lain tidak terganggu', async () => {
    const n = isi('Lemah Abang', 'Request').length
    const lama = proyek.public.kunci
    await S['public.admin'].api.salinan('buat')
    expect((await klien(db).rpc('nrb_salinan_versi', { p_kunci: lama })).error).toBeTruthy()
    expect(() => jalankan('public', 'salin', { kunci: 'kunci-lama' })).toThrow(/tidak berlaku/)
    expect(isi('Lemah Abang', 'Request')).toHaveLength(n)
    expect(await S['ngoro.admin'].api.salinan('putus')).toMatchObject({ ada: false })
    expect((await klien(db).rpc('nrb_salinan_versi', { p_kunci: proyek.ngoro.kunci })).error).toBeTruthy()
    expect((await klien(db).rpc('nrb_salinan_versi', { p_kunci: proyek.gresik.kunci })).error).toBe(null)
  })

  it('pemasangan ulang tidak memutus salinan yang sudah berjalan', async () => {
    await db.exec(SQL)
    expect((await klien(db).rpc('nrb_salinan_versi', { p_kunci: proyek.gresik.kunci })).data.nama).toBe('Gresik')
  }, 60000)
})
