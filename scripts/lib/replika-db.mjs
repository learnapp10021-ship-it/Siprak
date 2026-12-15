// Replika database NRB di PGlite (Postgres WASM) untuk uji QA relasi dan skala.
// Skema = yang diasumsikan aplikasi (DEFAULT_COLS di src/lib/supa.js): semua kolom teks, seq identity, TANPA indeks/FK/CHECK
// (repo tidak memuat definisi tabel inti; ini kondisi terburuk yang masuk akal). Variabel `keras` menambah indeks unik + indeks relasi.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

export const TABEL = {
  U: ['users', ['id', 'n', 'dept', 'role', 'boss', 'hp', 'off', '_v', 'tx']],
  M: ['master', ['k', 'n', 'sat', 'buf', 'kons', 'lead', 'cls', 'spek', 'at', 'stok', 'dept', '_v', 'tx']],
  R: ['request', ['id', 'by', 'pemohon', 'tgl', 'st', 'cat', 'at', '_v', 'tx']],
  I: ['item', ['id', 'req', 'kode', 'qty', 'datang', 'pakai', 'status', 'appr', 'kon', 'tahan', 'alasan', 'tipe', 'urgent', 'spek', 'mesin', 'ket', '_v', 'tx']],
  K: ['konsolidasi', ['id', 'dept', 'by', 'kode', 'tahap', 'srl', 'ero', 'tutup', 'alasan', '_v', 'tx']],
  L: ['srl', ['no', 'dept', 'est', 'ro', 'tx']],
  KD: ['kedatangan', ['kon', 'qty', 'lebih', 'by', 'cat', 'tgl', 'id', 'at', 'tx']],
  SR: ['serahterima', ['item', 'qty', 'to', 'tgl', 'id', 'at', 'tx']],
  RM: ['pengingat', ['item', 'by', 'at', 'id', 'tx']],
  PM: ['pemohon', ['id', 'n', 'dept', 'aktif', '_v', 'tx']],
}
const q = c => '"' + c + '"'

export async function buatReplika({ keras = false } = {}) {
  const db = new PGlite()
  for (const [, [t, cols]] of Object.entries(TABEL))
    await db.exec(`create table public.${t}(seq bigint generated always as identity, ${cols.map(c => `${q(c)} text not null default ''`).join(', ')})`)
  await db.exec(`create table public.tx(seq bigint generated always as identity, tx text not null default '', action text default '', actor text default '', at text default '', status text default '', msg text default '', ms text default '')`)
  await db.exec(`create table public.meta(id int primary key, ver text, mver text)`)
  if (keras) await db.exec(INDEKS_SQL)
  return db
}

// sumber tunggal: berkas usulan yang juga dipakai manusia
export const INDEKS_SQL = readFileSync(new URL('../../supabase/usulan-indeks.sql', import.meta.url), 'utf8')

// Muat db aplikasi (bentuk seed/client) ke tabel. HP dipindah ke users.hp, off -> 'Y'.
export async function muatDb(db, d) {
  // seed demo tidak memberi id pada log (kedatangan/serah terima/pengingat); server produksi memberinya (KD-001, SR-001, RM-001)
  const beriId = (rows, p) => (rows || []).map((r, i) => (r.id ? r : { ...r, id: p + '-' + String(i + 1).padStart(3, '0') }))
  d = { ...d, KD: beriId(d.KD, 'KD'), SR: beriId(d.SR, 'SR'), RM: beriId(d.RM, 'RM') }
  const rowsOf = k => (k == 'U' ? d.U.map(u => ({ ...u, hp: (d.HP || {})[u.id] || '', off: u.off ? 'Y' : '' })) : d[k] || [])
  for (const [k, [t, cols]] of Object.entries(TABEL)) {
    const rows = rowsOf(k)
    if (!rows.length) continue
    for (let i = 0; i < rows.length; i += 400) {
      const part = rows.slice(i, i + 400)
      const vals = []
      const ph = part.map((r, ri) => '(' + cols.map((c, ci) => { vals.push(r[c] == null ? '' : String(r[c])); return `$${ri * cols.length + ci + 1}` }).join(',') + ')').join(',')
      await db.query(`insert into public.${t}(${cols.map(q).join(',')}) values ${ph}`, vals)
    }
  }
}
export const jalankanQa = async (db, sql) => {
  const res = await db.exec(sql)
  const last = res[res.length - 1]
  return last.rows
}
