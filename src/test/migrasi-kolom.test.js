// Migrasi form request harus aditif dan cocok dengan kolom yang dipakai kode (supa.js + aksi).
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { produce } from 'immer'
import { buildSeed } from '../data/seed'
import { makeSel } from '../lib/selectors'
import { actions } from '../lib/actions'
import { DEFAULT_COLS } from '../lib/supa'
import { TODAY, addDays } from '../lib/utils'

const SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrasi-form-order.sql'), 'utf8')
const kode = SQL.split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
const tambah = {}
for (const m of kode.matchAll(/alter\s+table\s+public\.(\w+)\s+add\s+column\s+if\s+not\s+exists\s+(\w+)\s+text/gi)) (tambah[m[1]] ||= []).push(m[2])

describe('migrasi-form-order.sql', () => {
  it('aditif: hanya add column if not exists (+ reload schema), tanpa hapus/ubah data', () => {
    expect(kode).not.toMatch(/\b(drop|delete|truncate|update|insert|rename|alter\s+column|set\s+not\s+null)\b/i)
    const stmt = kode.split(';').map(s => s.trim()).filter(Boolean)
    expect(stmt.every(s => /^alter\s+table\s+public\.\w+\s+add\s+column\s+if\s+not\s+exists\s+\w+\s+text\s+default\s+''$/i.test(s) || /^notify\s+pgrst,\s*'reload schema'$/i.test(s))).toBe(true)
  })
  it('kolom per tabel', () => {
    expect(tambah).toEqual({ item: ['tipe', 'urgent', 'spek', 'mesin', 'ket'], master: ['cls', 'spek'] })
  })
  it('DEFAULT_COLS di supa.js memuat semua kolom baru', () => {
    expect(DEFAULT_COLS.I).toEqual(expect.arrayContaining(tambah.item))
    expect(DEFAULT_COLS.M).toEqual(expect.arrayContaining(tambah.master))
  })
  it('semua field baru yang ditulis aksi (request + item baru) ada di migrasi; tidak ada kolom lain yang tak terdaftar', () => {
    const db = buildSeed()
    const u = db.U.find(x => x.role == 'User' && x.boss)
    const m = db.M.find(x => x.buf == '0')
    const base = { qty: '1', datang: addDays(TODAY, 30), pakai: addDays(TODAY, 31), tipe: 'Import', urgent: 'Urgent', spek: 'a', mesin: 'b', ket: 'c' }
    const next = produce(db, d => {
      actions.saveRequest(makeSel(d), d, { status: 'Draft', me: u, lines: [{ ...base, kode: m.k }, { ...base, baru: true, nama: 'Barang uji', um: 'PC' }] })
    })
    const extra = (rows, ref) => [...new Set(rows.flatMap(r => Object.keys(r)))].filter(c => !ref.includes(c))
    expect(extra(next.I, Object.keys(db.I[0]))).toEqual(expect.arrayContaining([]))
    expect(extra(next.I, Object.keys(db.I[0])).sort()).toEqual([...tambah.item].sort())
    expect(extra(next.M, Object.keys(db.M[0])).sort()).toEqual([...tambah.master].sort())
    expect(Object.keys(next.R.at(-1)).sort()).toEqual(DEFAULT_COLS.R.filter(c => c !== '_v' && c !== 'tx').sort()) // tabel request: kolom lama sudah cukup
  })
})
