// QA relasi database: menguji supabase/qa-relasi.sql pada replika (PGlite) dengan data demo, lalu menyisipkan kerusakan dan
// memastikan tiap cek mendeteksinya.   npm run qa:db
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'
import { buatReplika, muatDb, jalankanQa } from './lib/replika-db.mjs'

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { buildSeed } = await vite.ssrLoadModule('/src/data/seed.js')
await vite.close()
const SQL = readFileSync('supabase/qa-relasi.sql', 'utf8')

let lulus = 0, gagal = 0
const ok = (c, m) => { if (c) lulus++; else { gagal++; console.log('  GAGAL:', m) } }
const hasil = async db => Object.fromEntries((await jalankanQa(db, SQL)).map(r => [r.kode, r]))
// cek struktur memang melaporkan temuan pada replika polos (tanpa indeks/FK/CHECK/RLS), jadi dikecualikan dari "bersih"
const STRUKTUR = ['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08']

console.log('# 1. Data demo harus bersih (semua cek data = 0)')
const db = await buatReplika()
await muatDb(db, buildSeed())
let h = await hasil(db)
const kotor = Object.values(h).filter(r => !STRUKTUR.includes(r.kode) && Number(r.jumlah) !== 0)
ok(kotor.length === 0, 'data demo bersih' + (kotor.length ? ': ' + kotor.map(r => `${r.kode}=${r.jumlah} ${r.contoh}`).join(' | ') : ''))
ok(Object.keys(h).length >= 45, `semua cek berjalan (${Object.keys(h).length} cek)`)
ok(Object.values(h).every(r => Number(r.jumlah) >= 0), 'tidak ada cek yang gagal dijalankan (TIDAK BISA DIPERIKSA)')

console.log('# 2. Struktur replika polos dilaporkan sebagai risiko')
ok(Number(h.S01.jumlah) === 10, `S01: ${h.S01.jumlah} tabel tanpa indeks unik pada kunci`)
ok(Number(h.S03.jumlah) === 6 && Number(h.S04.jumlah) === 6, 'S03/S04: tanpa FK dan CHECK terdeteksi')

console.log('# 3. Kerusakan disisipkan -> harus terdeteksi')
const kasus = [
  ['R03', `insert into public.item(id,req,kode,qty,datang,status) values ('ITM-9001','RQ-999','SRG-001','1','2026-12-01','Draft')`],
  ['R04', `update public.item set kode='XXX-999' where id=(select id from public.item limit 1)`],
  ['R05', `update public.item set kon='KON-999', status='Sudah di ERO' where id=(select id from public.item where status='Approved' limit 1)`],
  ['R08', `update public.konsolidasi set srl='SRL-0000' where id=(select id from public.konsolidasi limit 1)`],
  ['R09', `insert into public.kedatangan(id,kon,qty,"by",tgl) values ('KD-9001','KON-999','1','wati.wh','2026-12-01')`],
  ['R12', `update public.serahterima set "to"='hantu' where id=(select id from public.serahterima limit 1)`],
  ['N01', `update public.konsolidasi set "by"=(select n from public.users where id=konsolidasi."by") where id=(select id from public.konsolidasi limit 1)`],
  ['K04', `insert into public.item(id,req,kode,qty,datang,status) select id,req,kode,qty,datang,status from public.item limit 1`],
  ['E02', `update public.item set status='Selesai' where id=(select id from public.item limit 1)`],
  ['E05', `update public.item set qty='abc' where id=(select id from public.item limit 1)`],
  ['E06', `update public.request set tgl='12/11/2026' where id=(select id from public.request limit 1)`],
  ['L01', `update public.item set kon='' where id=(select id from public.item where status='Sudah di ERO' limit 1)`],
  ['L03', `update public.konsolidasi set tahap='Validasi Warehouse' where id=(select kon from public.item where status='Sudah di ERO' limit 1)`],
  ['L05', `update public.konsolidasi set dept='Produksi' where id=(select id from public.konsolidasi where dept='Maintenance' limit 1)`],
  ['J01', `insert into public.kedatangan(id,kon,qty,"by",tgl) select 'KD-9002', kon, '99999', 'wati.wh', '2026-12-01' from public.item where status='Sudah di ERO' limit 1`],
  ['J02', `insert into public.serahterima(id,item,qty,"to",tgl) select 'SR-9001', id, '99999', 'andi.prod', '2026-12-01' from public.item where status='Sudah di ERO' limit 1`],
  ['T01', `insert into public.tx(tx,status) values ('TX-ABCDEFGH','PENDING')`],
]
for (const [kode, sql] of kasus) {
  const d2 = await buatReplika()
  await muatDb(d2, buildSeed())
  try { await d2.exec(sql) } catch (e) { ok(false, `${kode}: SQL uji gagal: ${e.message}`); continue }
  const r = await hasil(d2)
  ok(Number(r[kode].jumlah) > 0, `${kode} terdeteksi (${r[kode].jumlah}) ${r[kode].contoh}`)
  const lain = Object.values(r).filter(x => !STRUKTUR.includes(x.kode) && x.kode !== kode && Number(x.jumlah) > 0).map(x => x.kode)
  if (lain.length) console.log(`  catatan: ${kode} juga memicu ${lain.join(',')}`)
}

console.log('# 4. Skrip tahan tabel yang tidak ada (produksi bisa berbeda)')
const d3 = await buatReplika()
await d3.exec('drop table public.pengingat')
await muatDb(d3, { ...buildSeed(), RM: [] }).catch(() => {})
const r3 = await hasil(d3)
ok(Number(r3.R13.jumlah) === -1 && /TIDAK BISA DIPERIKSA/.test(r3.R13.contoh), 'tabel hilang dilaporkan, cek lain tetap jalan')
ok(Number(r3.R03.jumlah) === 0, 'cek lain tetap menghasilkan angka')

console.log('# 5. Usulan indeks (supabase/usulan-indeks.sql): aman, bisa diulang, menutup S01/S02')
const dI = await buatReplika()
await muatDb(dI, buildSeed())
const sqlIdx = readFileSync('supabase/usulan-indeks.sql', 'utf8')
await dI.exec(sqlIdx)
await dI.exec(sqlIdx) // idempoten
const rI = await hasil(dI)
ok(Number(rI.S01.jumlah) === 0 && Number(rI.S02.jumlah) === 0, 'S01 dan S02 = 0 setelah indeks diterapkan')
ok(Object.values(rI).filter(r => !STRUKTUR.includes(r.kode) && Number(r.jumlah) !== 0).length === 0, 'data tetap bersih setelah indeks')
const dDup = await buatReplika()
await muatDb(dDup, buildSeed())
await dDup.exec(`insert into public.item(id,req,kode,qty,datang,status) select id,req,kode,qty,datang,status from public.item limit 1`)
let gagalIdx = false
try { await dDup.exec(sqlIdx) } catch { gagalIdx = true }
ok(gagalIdx, 'indeks unik menolak dibuat bila ada id ganda (K04 harus dibereskan dulu)')

console.log('# 6. Rancangan penjaga relasi deferred (supabase/usulan-relasi-deferred.sql)')
const dT = await buatReplika()
await muatDb(dT, buildSeed())
await dT.exec(readFileSync('supabase/usulan-relasi-deferred.sql', 'utf8'))
const cfg = (await dT.query(`select count(*)::int n from pg_trigger where tgname='nrb_relasi'`)).rows[0].n
ok(cfg === 6, 'trigger terpasang di 6 tabel')
ok(Number((await hasil(dT)).R03.jumlah) === 0, 'memasang trigger tidak mengubah data yang ada')
const baris = (srlAda, kodeKon = 'KON-T01') => async tx => {
  // urutan seperti klien: item (kon baru) -> konsolidasi -> srl
  await tx.exec(`insert into public.item(id,req,kode,qty,datang,status,kon) values ('ITM-T01','${buildSeed().R[0].id}','SRG-001','2','2026-12-20','Validasi Warehouse','${kodeKon}')`)
  await tx.exec(`insert into public.konsolidasi(id,dept,"by",kode,tahap,srl,ero,tutup) values ('KON-T01','Produksi','dewi.admin','SRG-001','Validasi Warehouse','SRL-T01','2','0')`)
  if (srlAda) await tx.exec(`insert into public.srl("no",dept,est) values ('SRL-T01','Produksi','2026-12-20')`)
}
await dT.transaction(baris(true))
ok(Number((await dT.query(`select count(*)::int n from public.item where id='ITM-T01'`)).rows[0].n) === 1, 'satu transaksi, urutan anak-sebelum-induk: LOLOS saat commit')
let tolakCommit = ''
try { await dT.transaction(async tx => { await tx.exec(`insert into public.item(id,req,kode,qty,datang,status,kon) values ('ITM-T02','${buildSeed().R[0].id}','SRG-001','2','2026-12-20','Validasi Warehouse','KON-HILANG')`) }) } catch (e) { tolakCommit = e.message }
ok(/kon KON-HILANG tidak ada/.test(tolakCommit), 'referensi menggantung ditolak saat commit: ' + tolakCommit.slice(0, 60))
ok(Number((await dT.query(`select count(*)::int n from public.item where id='ITM-T02'`)).rows[0].n) === 0, 'transaksi yang ditolak tidak meninggalkan baris')
let tolakAuto = ''
try { await dT.exec(`insert into public.item(id,req,kode,qty,datang,status,kon) values ('ITM-T03','${buildSeed().R[0].id}','SRG-001','2','2026-12-20','Validasi Warehouse','KON-T99')`) } catch (e) { tolakAuto = e.message }
ok(/tidak ada/.test(tolakAuto), 'penulisan per perintah (seperti PostgREST sekarang) ditolak: butuh RPC satu transaksi (alasan tahap 3 menunggu)')
// biaya: 5000 baris item dengan dan tanpa trigger
const dB = await buatReplika(); await muatDb(dB, buildSeed())
const dBt = await buatReplika(); await muatDb(dBt, buildSeed()); await dBt.exec(readFileSync('supabase/usulan-relasi-deferred.sql', 'utf8'))
const sisip = d => d.transaction(async tx => { await tx.exec(`insert into public.item(id,req,kode,qty,datang,status) select 'ITM-B'||g, '${buildSeed().R[0].id}', 'SRG-001', '1', '2026-12-20', 'Draft' from generate_series(1,5000) g`) })
let t = performance.now(); await sisip(dB); const tPlain = performance.now() - t
t = performance.now(); await sisip(dBt); const tTrig = performance.now() - t
console.log(`  biaya: 5000 baris item ${tPlain.toFixed(0)} ms tanpa trigger, ${tTrig.toFixed(0)} ms dengan trigger (+${((tTrig - tPlain) / 5000 * 1000).toFixed(0)} µs/baris, PGlite)`)

console.log('# 7. Ekspor skema produksi berjalan dan memuat tabel inti serta fungsi')
const eks = (await jalankanQa(dT, readFileSync('supabase/ekspor-skema.sql', 'utf8')))[0].ddl
ok(/create table if not exists public\.item/.test(eks) && /nrb_jaga_relasi/.test(eks) && /create constraint trigger|CONSTRAINT TRIGGER/i.test(eks), 'ddl memuat tabel, trigger, dan fungsi')

console.log(`\nHasil QA relasi DB: ${lulus} lulus, ${gagal} gagal`)
process.exit(gagal ? 1 : 0)
