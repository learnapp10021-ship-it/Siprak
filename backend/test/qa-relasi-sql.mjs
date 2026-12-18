// Uji diferensial: supabase/qa-relasi-aturan.sql (PostgreSQL) harus menandai baris yang SAMA dengan rules.gs (validateAll_)
// pada data seed bersih dan pada ratusan data yang sengaja dirusak secara acak.
// Butuh PostgreSQL yang berjalan dan psql (bukan bagian `npm test`):
//   PGHOST=/tmp/pgs PGPORT=55432 PGUSER=postgres PGDATABASE=qa npx vite-node backend/test/qa-relasi-sql.mjs [jumlahUji=300] [seed=1]
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createBackend } from './mock-gas.mjs'
import { buildSeed } from '../../src/data/seed.js'
import { DEFAULT_COLS, TABLES } from '../../src/lib/supa.js'

const N = +(process.argv[2] || 300)
const SEED = +(process.argv[3] || 1)
const mulberry = a => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const rnd = mulberry(SEED)
const pick = a => a[Math.floor(rnd() * a.length)]
const LABEL = { U: 'Users', M: 'Master', R: 'Request', I: 'Item', K: 'Konsolidasi', L: 'SRL', KD: 'Kedatangan', SR: 'SerahTerima', RM: 'Pengingat' }
const KEY = { U: 'id', M: 'k', R: 'id', I: 'id', K: 'id', L: 'no', KD: 'id', SR: 'id', RM: 'id' }
const KS = Object.keys(LABEL)
const psql = (args, input) => execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', ...args], { input, encoding: 'utf8', maxBuffer: 1 << 26 })

const be = createBackend(); be.ctx.setup()
const jsFlagged = tables => {
  const errs = be.$('validateAll_(' + JSON.stringify(tables) + ')')
  const out = new Set()
  for (const e of errs) { const m = /^(\S+) (.+?): /.exec(e.m); if (!m) throw new Error('pesan tak terduga: ' + e.m); out.add(m[1] + '|' + m[2]) }
  return out
}

// skema PostgreSQL uji: semua kolom teks, nama tabel/kolom sama dengan Supabase
let ddl = 'create extension if not exists pg_trgm;\n'.replace(/.*\n/, '')
for (const k of [...KS, 'PM']) ddl += `drop table if exists public.${TABLES[k].t} cascade; create table public.${TABLES[k].t} (${DEFAULT_COLS[k].map(c => `"${c}" text`).join(', ')});\n`
psql(['-c', 'create schema if not exists public'], '')
psql([], ddl)

const sqlText = fs.readFileSync(new URL('../../supabase/qa-relasi-aturan.sql', import.meta.url), 'utf8')
const DETAIL = sqlText.replace(/select sev as severitas[\s\S]*$/, "select tabel || '|' || kunci from v where sev = 'ERROR' group by 1;")
if (DETAIL === sqlText) throw new Error('penutup qa-relasi-aturan.sql tidak ditemukan')
const load = tables => {
  let s = 'begin;\n' + [...KS, 'PM'].map(k => `truncate public.${TABLES[k].t};`).join('\n') + '\n'
  for (const k of [...KS, 'PM']) s += `insert into public.${TABLES[k].t} select * from jsonb_populate_recordset(null::public.${TABLES[k].t}, $q$${JSON.stringify(tables[k] || [])}$q$::jsonb);\n`
  psql([], s + 'commit;\n')
}
const sqlFlagged = () => new Set(psql(['-At'], DETAIL).split('\n').filter(Boolean))

const base = buildSeed()
const clone = () => {
  const T = JSON.parse(JSON.stringify(Object.fromEntries([...KS, 'PM'].map(k => [k, base[k] || []]))))
  // seed demo klien tidak memberi id pada kedatangan/serah terima/pengingat; data nyata selalu punya
  for (const [t, p] of [['KD', 'KD'], ['SR', 'SR'], ['RM', 'RM']]) T[t].forEach((r, i) => { if (!r.id) r.id = p + '-' + String(i + 1).padStart(3, '0') })
  return T
}

// katalog kerusakan
const BLANK = { U: ['n', 'dept', 'role'], M: ['n', 'sat'], K: ['dept'], L: ['dept'] }
const FK = { R: [['by', 'U']], I: [['req', 'R'], ['kode', 'M'], ['kon', 'K']], K: [['by', 'U'], ['kode', 'M'], ['srl', 'L']], KD: [['kon', 'K'], ['by', 'U']], SR: [['item', 'I'], ['to', 'U']], RM: [['item', 'I'], ['by', 'U']] }
const ENUM = { U: [['role', ['User', 'Atasan', 'Admin Dept', 'Admin Warehouse', 'Spv Warehouse']]], R: [['st', ['Draft', 'Menunggu Approval', 'Disetujui', 'Ditolak', 'Dibatalkan']]], I: [['status', ['Draft', 'Menunggu Approval', 'Approved', 'Validasi Warehouse', 'Sudah di ERO', 'Ditolak', 'Dibatalkan']]], K: [['tahap', ['Validasi Warehouse', 'Sudah di ERO', 'Dikeluarkan']]] }
const DATE = { R: ['tgl'], I: ['datang', 'pakai'], L: ['est'], KD: ['tgl'], SR: ['tgl'] }
const NUM = { I: ['qty'], K: ['ero', 'tutup'], KD: ['qty', 'lebih'], SR: ['qty'], M: ['lead'] }
const mutators = [
  T => { const t = pick(Object.keys(BLANK)); const r = pick(T[t]); r[pick(BLANK[t])] = ''; return `kosong ${t}.${KEY[t]}=${r[KEY[t]]}` },
  T => { const t = pick(Object.keys(FK)); const [c, ref] = pick(FK[t]); const r = pick(T[t]); r[c] = pick(['NOPE-999', pick(T[ref])[KEY[ref]]]); return `fk ${t}.${c} ${r[KEY[t]]}` },
  T => { const t = pick(Object.keys(ENUM)); const [c, vals] = pick(ENUM[t]); const r = pick(T[t]); r[c] = pick(['Aneh', ...vals]); return `enum ${t}.${c} ${r[KEY[t]]}` },
  T => { const t = pick(Object.keys(DATE)); const r = pick(T[t]); r[pick(DATE[t])] = pick(['kemarin', '2026-13', '']); return `tanggal ${t} ${r[KEY[t]]}` },
  T => { const t = pick(Object.keys(NUM)); const r = pick(T[t]); r[pick(NUM[t])] = pick(['-1', 'abc', '0', '', '999999', '7']); return `angka ${t} ${r[KEY[t]]}` },
  T => { const t = pick(['U', 'M', 'R', 'I', 'K', 'L']); const a = T[t]; const i = Math.floor(rnd() * a.length); const r = a[i]; a.splice(i, 1); return `hapus ${t} ${r[KEY[t]]}` },
  T => { const r = pick(T.I); r.kon = pick(['', pick(T.K).id]); return `item.kon ${r.id}` },
  T => { const r = pick(T.K); r.srl = pick(T.L).no; return `K.srl ${r.id}` },
  T => { const k = pick(T.K); T.KD.push({ id: 'KD-9' + String(Math.floor(rnd() * 900) + 100), kon: k.id, qty: pick(['0', '1', '50', '500']), lebih: pick(['0', '0', '3']), by: pick(T.U).id, cat: '', tgl: '2026-12-01', at: '2026-12-01T09:00' }); return `KD+ ${k.id}` },
  T => { const i = pick(T.I); T.SR.push({ id: 'SR-9' + String(Math.floor(rnd() * 900) + 100), item: i.id, qty: pick(['1', '5', '300']), to: pick(T.U).id, tgl: '2026-12-01', at: '2026-12-01T09:00' }); return `SR+ ${i.id}` },
  T => { const u = pick(T.U); u.boss = pick([u.id, pick(T.U).id, 'NOPE-999', '']); return `boss ${u.id}` },
  T => { const k = pick(T.K); k.dept = pick(['Produksi', 'Maintenance', 'Gudang', 'Aneh']); return `K.dept ${k.id}` },
  T => { const i = pick(T.I); i.kode = pick(T.M).k; return `item.kode ${i.id}` },
]

let gagal = 0
const cek = (nama, T) => {
  load(T)
  const a = jsFlagged(T), b = sqlFlagged()
  const hanyaJs = [...a].filter(x => !b.has(x)), hanyaSql = [...b].filter(x => !a.has(x))
  if (hanyaJs.length || hanyaSql.length) { gagal++; console.log(`✗ ${nama}\n   hanya rules.gs: ${hanyaJs.join(', ') || '-'}\n   hanya SQL    : ${hanyaSql.join(', ') || '-'}`); return false }
  return a.size
}

const bersih = cek('seed bersih', clone())
console.log(`seed bersih: rules.gs dan SQL sama-sama menandai ${bersih === false ? '(BERBEDA)' : bersih} baris`)
let totalFlag = 0, trialDenganTemuan = 0
for (let n = 1; n <= N; n++) {
  const T = clone(); const log = []
  for (let j = 0, c = 1 + Math.floor(rnd() * 3); j < c; j++) { try { log.push(pick(mutators)(T)) } catch { /* tabel kosong akibat hapus: lewati */ } }
  const r = cek(`uji #${n}: ${log.join(' + ')}`, T)
  if (r) { totalFlag += r; trialDenganTemuan++ }
}
console.log(`${N} data rusak acak: ${trialDenganTemuan} punya temuan (total ${totalFlag} baris ditandai); pelanggaran kesepadanan: ${gagal}`)

// berkas asli (ringkasan) harus bisa dijalankan apa adanya: bersih -> 0 baris
load(clone())
const ringkas = psql(['-At'], sqlText).trim()
console.log(`ringkasan pada seed bersih: ${ringkas === '' ? '0 baris (bersih)' : ringkas}`)
process.exit(gagal || ringkas ? 1 : 0)
