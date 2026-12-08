// Mengukur byte per polling: perilaku lama (unduh semua tabel tiap polling) vs polling ringan berbasis meta.ver/mver.
// Jalankan: npx vite-node scripts/ukur-polling.mjs      (memakai Supabase tiruan di memori, data sebesar produksi)
import { createSupaApi, TABLES, DEFAULT_COLS } from '../src/lib/supa.js'
import { createMemoryMasterCache } from '../src/lib/masterCache.js'
import { fakeClient } from '../src/test/fakeSupabase.js'

const N = { M: 6300, R: 4000, I: 9000, K: 3000, S: 1500, KD: 5000, SR: 4000, U: 40 }
const pad = (n, w) => String(n).padStart(w, '0')
const NAMA = 'BEARING 6204 2RS SKF DEEP GROOVE'
const make = (k, i) => {
  const cols = DEFAULT_COLS[k].filter(c => !['_v', 'tx', 'seq'].includes(c))
  const v = {
    M: { k: '8302' + pad(i, 7), n: NAMA + ' ' + i, sat: 'PC', buf: '0', kons: '0', lead: '3', cls: 'NO-BUFFER STOCK', spek: '' },
    R: { id: 'RQ-' + pad(i, 5), by: 'user', tgl: '2026-11-26', st: 'Disetujui', cat: '', at: '2026-11-26T08:00' },
    I: { id: 'ITM-' + pad(i, 5), req: 'RQ-' + pad(i % 4000, 5), kode: '8302' + pad(i % 6300, 7), qty: '12', datang: '2026-12-02', pakai: '2026-12-05', status: 'Menunggu Approval', appr: '2026-11-26T09:00', kon: 'KON-' + pad(i % 3000, 4), tahan: '', alasan: '', tipe: 'Local', urgent: 'Non Urgent', spek: 'C3 SKF', mesin: 'P01MTR14LA', ket: 'CBM motor L10 LA' },
    K: { id: 'KON-' + pad(i, 4), dept: 'Produksi', by: 'admin', kode: '8302' + pad(i % 6300, 7), tahap: 'Sudah di ERO', srl: String(37000 + i % 1500), ero: '6', tutup: '0', alasan: '' },
    S: { no: String(37000 + i), dept: 'Produksi', est: '2026-12-03' },
    KD: { id: 'KD-' + pad(i, 5), kon: 'KON-' + pad(i % 3000, 4), qty: '6', lebih: '0', by: 'QAD', cat: 'Receiver I2421933', tgl: '2026-12-02', at: '2026-12-02T10:00' },
    SR: { id: 'SR-' + pad(i, 5), item: 'ITM-' + pad(i % 9000, 5), qty: '2', to: 'Produksi', by: 'QAD', cat: '', tgl: '2026-12-01', at: '2026-12-01T10:00' },
    U: { id: 'user' + i, n: 'Pengguna ' + i, dept: 'Produksi', role: 'User', boss: 'atasan', off: false },
  }[k] || {}
  return Object.fromEntries(cols.map(c => [c, v[c] ?? '']))
}
const seed = { HP: {} }
for (const k of Object.keys(TABLES)) seed[k] = Array.from({ length: N[k] || 0 }, (_, i) => make(k, i))

const total = f => f.log.reduce((s, x) => s + x.bytes, 0)
const kb = b => (b / 1024).toFixed(b < 1024 * 10 ? 2 : 0) + ' KB'
const rows = []
const poll = async (api, since) => { const r = await api.sync(since); return r }

// SEBELUM: tanpa meta + tanpa cache = unduh semua tabel tiap polling, lalu bandingkan hash
{
  const f = fakeClient(seed, { withMeta: false })
  const api = createSupaApi(f.client, { masterCache: null })
  await poll(api, 0); const pertama = total(f); f.log.length = 0
  await poll(api, 1); rows.push(['Sebelum: tiap polling, tidak ada perubahan', total(f)]); rows.push(['Sebelum: buka aplikasi (muat awal)', pertama])
}
// SESUDAH
{
  const f = fakeClient(seed)
  const cache = createMemoryMasterCache()
  const api = createSupaApi(f.client, { masterCache: cache })
  const r0 = await poll(api, 0); const ver0 = r0.snap.ver; const awal = total(f); f.log.length = 0
  await new Promise(r => setTimeout(r, 0))
  await poll(api, ver0); const sama = total(f); f.log.length = 0
  f.mutate('request', t => t.push({ seq: 99999, id: 'RQ-NEW', by: 'user', tgl: '2026-12-07', st: 'Draft', cat: '', at: '', _v: '1', tx: 'X' }))
  const r1 = await poll(api, ver0); const nonMaster = total(f); const tabel1 = [...new Set(f.log.filter(x => x.t !== 'meta').map(x => x.t))]; f.log.length = 0
  f.mutate('master', t => { t[0].n = 'DIUBAH' })
  await poll(api, r1.snap.ver); const master = total(f); f.log.length = 0
  // buka ulang aplikasi dengan cache master valid
  const api2 = createSupaApi(f.client, { masterCache: cache })
  await api2.sync(0); const bukaCache = total(f)
  rows.push(['Sesudah: tiap polling, tidak ada perubahan', sama])
  rows.push(['Sesudah: ada perubahan non-master (' + tabel1.length + ' tabel, tanpa master)', nonMaster])
  rows.push(['Sesudah: master berubah (semua tabel)', master])
  rows.push(['Sesudah: muat awal pertama (cache kosong)', awal])
  rows.push(['Sesudah: buka ulang dengan cache master valid', bukaCache])
}
console.log(`Data uji: master ${N.M}, request ${N.R}, item ${N.I}, konsolidasi ${N.K}, SRL ${N.S}, kedatangan ${N.KD}, serah terima ${N.SR}\n`)
const base = rows[0][1]
for (const [n, b] of rows) console.log(n.padEnd(62), kb(b).padStart(10), n.startsWith('Sesudah: tiap') ? `  (hemat ${(100 - (b / base) * 100).toFixed(2)}% per polling)` : '')
