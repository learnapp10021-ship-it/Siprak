// QA skala data NRB: berapa besar data, berapa lama dimuat/diproses di klien, dan berapa lama query di Postgres.
//   node scripts/qa-skala.mjs                       klien: 1, 3, 5 tahun (6000 request/tahun)
//   node scripts/qa-skala.mjs --req 12000 --tahun 1,3
//   node scripts/qa-skala.mjs --pg 1                + Postgres (PGlite WASM) untuk 1 tahun, dengan dan tanpa indeks
// Catatan: PGlite lebih lambat daripada Postgres sungguhan; angkanya dipakai untuk PERBANDINGAN (dengan vs tanpa indeks), bukan nilai absolut.
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { produce } from 'immer'
import { bangkitkan, ringkasJumlah } from './lib/data-skala.mjs'
import { buatReplika, muatDb, jalankanQa, TABEL } from './lib/replika-db.mjs'

const arg = (k, def) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : def }
const REQ = +arg('req', 6000)
const TAHUN = String(arg('tahun', '1,3,5')).split(',').map(Number)
const PG = arg('pg', '') ? +arg('pg', 0) : 0
const ms = f => { const t = performance.now(); const r = f(); return [performance.now() - t, r] }
const msA = async f => { const t = performance.now(); const r = await f(); return [performance.now() - t, r] }
const fmt = n => n >= 100 ? n.toFixed(0) : n.toFixed(1)
const MB = b => (b / 1048576).toFixed(1)

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { actions } = await vite.ssrLoadModule('/src/lib/actions.js')
const { makeSel } = await vite.ssrLoadModule('/src/lib/selectors.js')
const U = await vite.ssrLoadModule('/src/lib/utils.js')

console.log(`Asumsi: ${REQ} request/tahun. Rasio barang/request, konsolidasi/barang, kedatangan/konsolidasi dari pembangkit (lihat scripts/lib/data-skala.mjs).\n`)
console.log('== KLIEN: seluruh data dimuat ke browser (select * semua tabel kecuali master di tiap perubahan) ==')
console.log('tahun | baris total | JSON MB (gzip MB) | parse ms | sel cache ms | render-sim ms | aksi datangAll ms | aksi simpanSrl ms')
const hasilKlien = {}
for (const th of TAHUN) {
  const db = bangkitkan({ reqPerTahun: REQ, tahun: th })
  const n = ringkasJumlah(db)
  const baris = Object.values(n).reduce((a, b) => a + b, 0)
  // bentuk seperti PostgREST: tiap baris punya seq; master dihitung terpisah karena di-cache perangkat
  const nonMaster = Object.entries(TABEL).filter(([k]) => k != 'M').map(([k]) => (k == 'U' ? db.U : db[k] || []).map((r, i) => ({ seq: i + 1, ...r })))
  const json = JSON.stringify(nonMaster)
  const gz = gzipSync(json).length
  const [tParse] = ms(() => JSON.parse(json))
  // beku seperti state React
  const [tSel, sel] = ms(() => makeSel(db, { cache: true }))
  const [tRender] = ms(() => {
    let s = 0
    for (const k of db.K.slice(-400)) s += sel.sisa(k)
    for (const i of db.I.slice(-1500)) { sel.st(i); s += sel.siap ? sel.siap(i) : 0 }
    for (const r of db.R.slice(-300)) sel.nm(r.by)
    return s
  })
  // aksi berjalan di browser atas SELURUH data memakai makeSel tanpa cache (db berubah di tengah aksi)
  const last = db.L[db.L.length - 1]
  const kLast = db.K.filter(k => k.srl == last.no)
  const dbA = { ...db, KD: db.KD.filter(d => !kLast.some(k => k.id == d.kon)) } // buat sisa kedatangan
  const [tDatang] = ms(() => produce(dbA, d => { actions.datangAll(makeSel(d), d, last.no, 'u000.xx') }))
  const adm = db.U.find(u => u.role == 'Admin Dept')
  const reqById = new Map(db.R.map(r => [r.id, r])), userById = new Map(db.U.map(u => [u.id, u]))
  const pilih = db.I.filter(i => i.status == 'Menunggu Approval' && userById.get(reqById.get(i.req)?.by)?.dept == adm.dept).slice(0, 60)
  const pilihIds = new Set(pilih.map(i => i.id)), pilihReq = new Set(pilih.map(i => i.req))
  const dbP = { ...db, I: db.I.map(i => (pilihIds.has(i.id) ? { ...i, status: 'Approved' } : i)), R: db.R.map(r => (pilihReq.has(r.id) ? { ...r, st: 'Disetujui' } : r)) }
  const [tSrl, resSrl] = ms(() => { let r; const out = produce(dbP, d => { r = actions.simpanSrl(makeSel(d), d, { no: 'SRL-UJI-001', est: U.TODAY, me: adm }) }); return r })
  hasilKlien[th] = { baris, jsonMB: json.length, gz, tParse, tSel, tRender, tDatang, tSrl }
  console.log(`${String(th).padEnd(5)} | ${String(baris).padEnd(11)} | ${MB(json.length).padStart(6)} (${MB(gz)})`.padEnd(46) + `| ${fmt(tParse).padStart(8)} | ${fmt(tSel).padStart(12)} | ${fmt(tRender).padStart(13)} | ${fmt(tDatang).padStart(17)} | ${fmt(tSrl).padStart(17)}${resSrl && resSrl.err ? '  (simpanSrl: ' + resSrl.err + ')' : ''}`)
}

if (PG) {
  console.log(`\n== POSTGRES (PGlite): ${PG} tahun data, ${REQ} request/tahun ==`)
  const data = bangkitkan({ reqPerTahun: REQ, tahun: PG })
  const sqlQa = readFileSync('supabase/qa-relasi.sql', 'utf8')
  for (const keras of [false, true]) {
    const db = await buatReplika({ keras })
    const [tMuat] = await msA(() => muatDb(db, data))
    const ids = (await db.query(`select id from public.item order by seq desc limit 200`)).rows.map(r => r.id)
    const kons = (await db.query(`select id from public.konsolidasi order by seq desc limit 200`)).rows.map(r => r.id)
    const [tLoad] = await msA(async () => { for (const t of ['users', 'request', 'item', 'konsolidasi', 'srl', 'kedatangan', 'serahterima', 'pengingat']) { const n = +(await db.query(`select count(*) c from public.${t}`)).rows[0].c; for (let o = 0; o < n; o += 1000) await db.query(`select * from public.${t} order by seq limit 1000 offset ${o}`) } })
    const [tUpd] = await msA(async () => { for (const id of ids) await db.query(`update public.item set _v='2' where id=$1 and _v='1'`, [id]) })
    const [tChild] = await msA(async () => { for (const k of kons) await db.query(`select * from public.item where kon=$1`, [k]) })
    const [tChild2] = await msA(async () => { for (const k of kons) await db.query(`select * from public.kedatangan where kon=$1`, [k]) })
    const [tQa, qa] = await msA(() => jalankanQa(db, sqlQa))
    const kotor = qa.filter(r => !r.kode.startsWith('S') && Number(r.jumlah) !== 0)
    console.log(`${keras ? 'DENGAN indeks (unik + relasi)' : 'TANPA indeks (kondisi repo)  '} | muat ${fmt(tMuat / 1000)}s | baca penuh (paging 1000) ${fmt(tLoad)}ms | 200x update by id+_v ${fmt(tUpd)}ms (${fmt(tUpd / 200)} ms/aksi) | 200x anak by kon ${fmt(tChild)}ms (item) ${fmt(tChild2)}ms (kedatangan) | audit relasi ${fmt(tQa / 1000)}s${kotor.length ? ' TEMUAN ' + kotor.map(r => r.kode).join(',') : ' (bersih)'}`)
  }
}
await vite.close()
