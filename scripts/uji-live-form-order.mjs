// Uji langsung form request baru ke Supabase. Jalankan dari komputer yang bisa menjangkau Supabase:
//   npx vite-node scripts/uji-live-form-order.mjs -- --id user --pin 123            (hanya baca: cek kolom)
//   npx vite-node scripts/uji-live-form-order.mjs -- --id user --pin 123 --tulis    (+ buat request uji, ajukan, lalu batal)
//   tambah --wh-id <id> --wh-pin <pin> untuk dry-run unggah QAD (Admin Warehouse; tidak menyimpan apa pun)
// Memakai adaptor yang sama dengan aplikasi (src/lib/supa.js), jadi yang diuji adalah jalur sebenarnya.
// Tidak pernah menghapus data. Mode --tulis hanya MENAMBAH satu request uji lalu membatalkannya (status Dibatalkan).
import fs from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { createSupaApi, newTx } from '../src/lib/supa.js'
import { TODAY, addDays } from '../src/lib/utils.js'

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d }
const has = n => process.argv.includes('--' + n)
const env = {}
try { fs.readFileSync('.env.production', 'utf8').split('\n').forEach(l => { const m = l.match(/^(\w+)=(.*)$/); if (m) env[m[1]] = m[2].trim() }) } catch { /* tanpa berkas env */ }
const url = process.env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY
if (!url || !key) { console.error('VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY tidak ditemukan.'); process.exit(2) }

let gagal = 0
const cek = (ok, msg) => { console.log((ok ? '  ✓ ' : '  ✗ ') + msg); if (!ok) gagal++ }
const mk = () => { const c = createClient(url, key, { auth: { persistSession: false } }); return { c, api: createSupaApi(c) } }

const COLS = {
  item: ['tipe', 'urgent', 'spek', 'mesin', 'ket'],
  master: ['cls', 'spek'],
  request: ['id', 'by', 'tgl', 'st', 'cat', 'at'],
}

async function main() {
  const id = arg('id', 'user'), pin = arg('pin', '')
  if (!pin) { console.error('Isi --pin.'); process.exit(2) }
  const { c, api } = mk()

  console.log(`\n1. Masuk sebagai "${id}"`)
  const s = await api.signIn(id, pin)
  cek(s.ok, s.ok ? 'login berhasil' : 'login gagal: ' + s.err)
  if (!s.ok) return

  console.log('\n2. Kolom di database (hanya baca)')
  for (const [t, cols] of Object.entries(COLS)) {
    const { error } = await c.from(t).select(cols.join(',')).limit(1)
    cek(!error, `${t}: ${cols.join(', ')}${error ? '  <- ' + error.message : ''}`)
  }
  const one = await c.from('item').select('*').limit(1)
  if (one.data && one.data[0]) console.log('  kolom item sekarang:', Object.keys(one.data[0]).join(', '))
  if (gagal) { console.log('\nKolom belum lengkap: jalankan supabase/migrasi-form-order.sql lebih dulu.'); return }

  if (has('tulis')) {
    console.log('\n3. Buat request uji dengan field baru + item NEW-xxxx (Draft -> Ajukan -> Batal)')
    const r0 = await api.sync()
    const me = r0.snap.U.find(u => u.id === id.toLowerCase())
    const m = r0.snap.M.find(x => !/^NEW-/.test(x.k) && x.buf == '0') || r0.snap.M.find(x => !/^NEW-/.test(x.k))
    cek(!!me && !!m, 'data pengguna dan master terbaca')
    if (!me || !m) return
    const base = { qty: '1', tipe: 'Import', urgent: 'Urgent', spek: 'UJI SPEK', mesin: 'UJI MESIN', ket: 'uji form request' }
    const lines = [
      { ...base, kode: m.k, datang: addDays(TODAY, +m.lead + 1), pakai: addDays(TODAY, +m.lead + 2) },
      { ...base, baru: true, nama: 'UJI BARANG BARU ' + Date.now().toString(36).toUpperCase(), um: 'PC', datang: addDays(TODAY, 3), pakai: addDays(TODAY, 4) },
    ]
    const w = await api.write({ tx: newTx(), name: 'saveRequest', args: [{ status: 'Draft', lines, me }] })
    cek(w.ok, 'simpan Draft ' + (w.ok ? 'berhasil' : 'gagal: ' + w.err))
    if (!w.ok) return
    const r1 = await api.sync()
    const req = r1.snap.R.filter(x => x.by === me.id).sort((a, b) => String(b.id).localeCompare(String(a.id)))[0]
    const items = r1.snap.I.filter(i => i.req === req.id)
    cek(items.length === 2, `request ${req.id}: ${items.length} item`)
    const ok1 = items.find(i => i.kode === m.k), ok2 = items.find(i => /^NEW-\d+$/.test(i.kode))
    cek(ok1 && ok1.tipe === 'Import' && ok1.urgent === 'Urgent' && ok1.spek === 'UJI SPEK' && ok1.mesin === 'UJI MESIN' && ok1.ket === 'uji form request', 'item biasa: tipe/urgent/spek/mesin/ket tersimpan')
    cek(!!ok2 && ok2.tipe === 'Import', 'item baru memakai kode sementara ' + (ok2 ? ok2.kode : '(tidak ada)'))
    const mb = ok2 && r1.snap.M.find(x => x.k === ok2.kode)
    cek(!!mb && mb.buf === '0' && mb.lead === '0' && mb.spek === 'UJI SPEK', 'master sementara dibuat (non buffer, lead 0)')
    // baca langsung dari tabel (bukan lewat adaptor) agar yakin kolomnya benar-benar terisi
    const raw = await c.from('item').select('id,tipe,urgent,spek,mesin,ket').eq('req', req.id)
    cek(!raw.error && raw.data.length === 2 && raw.data.every(r => r.tipe === 'Import' && r.urgent === 'Urgent' && r.mesin === 'UJI MESIN'), 'pembacaan langsung tabel item cocok')

    const aj = await api.write({ tx: newTx(), name: 'ajukan', args: [req.id] })
    cek(aj.ok, 'ajukan ' + (aj.ok ? 'berhasil' : 'gagal: ' + aj.err))
    const r2 = await api.sync()
    cek(r2.snap.I.filter(i => i.req === req.id).every(i => i.status === 'Menunggu Approval'), 'status item: Menunggu Approval')
    const bt = await api.write({ tx: newTx(), name: 'batal', args: [req.id] })
    cek(bt.ok, 'batalkan request uji ' + (bt.ok ? '(status Dibatalkan, data tidak dihapus)' : 'gagal: ' + bt.err))
    console.log(`  catatan: ${req.id} dan master ${ok2 ? ok2.kode : ''} tetap ada sebagai jejak uji.`)
  }

  const wid = arg('wh-id'), wpin = arg('wh-pin')
  if (wid && wpin) {
    console.log('\n4. Unggah QAD, dry-run (tidak menyimpan)')
    const { api: a2 } = mk()
    const l = await a2.signIn(wid, wpin)
    cek(l.ok, 'login Admin Warehouse ' + (l.ok ? 'berhasil' : 'gagal: ' + l.err))
    if (l.ok) {
      const k = await a2.uploadKedatangan([{ ref: 'UJI|UJI|1', item: 'NEW-9999', qty: 1, tgl: TODAY, po: 'UJI', line: '1', receiver: 'UJI', sj: '', supplier: '', uom: 'PC', site: '', desc: 'uji dry-run' }], true).catch(e => ({ err: e.message }))
      cek(k && !k.err && k.disimpan === false, 'nrb_upload_kedatangan dry-run: ' + (k.err || JSON.stringify(k.ringkas)))
      const sr = await a2.uploadSerah([{ srl: 'UJI-0', kode: 'NEW-9999', tgl: TODAY, qty: 1, desc: 'uji dry-run' }], true).catch(e => ({ err: e.message }))
      cek(sr && !sr.err && sr.disimpan === false, 'nrb_upload_serah dry-run: ' + (sr.err || JSON.stringify(sr.ringkas)))
    }
  }
}

main().then(() => {
  console.log(gagal ? `\nSELESAI: ${gagal} pemeriksaan gagal.` : '\nSELESAI: semua pemeriksaan lulus.')
  process.exit(gagal ? 1 : 0)
}).catch(e => { console.error('Galat:', e.message); process.exit(1) })
