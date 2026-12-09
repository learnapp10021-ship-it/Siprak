// Menu Stock: ada untuk semua peran, menampilkan waktu pembaruan, dan memperingatkan saat impor berdekatan.
import { describe, it, expect } from 'vitest'
import { TABS } from '../store'
import { VIEWS } from '../views/registry'
import { nowStr } from '../lib/utils'
import fs from 'node:fs'

describe('menu Stock', () => {
  it('terdaftar di setiap peran dan punya layar', () => {
    for (const role of Object.keys(TABS)) expect(TABS[role].some(t => t[0] == 'stok'), role).toBe(true)
    expect(VIEWS.stok).toBeTruthy()
  })
  it('migrasi stok aditif dan cocok dengan DEFAULT_COLS', async () => {
    const sql = fs.readFileSync('supabase/migrasi-stok.sql', 'utf8').split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
    expect(sql).not.toMatch(/\b(drop|delete|truncate|update|insert|rename)\b/i)
    const { DEFAULT_COLS } = await import('../lib/supa')
    const cols = [...sql.matchAll(/add\s+column\s+if\s+not\s+exists\s+(\w+)/gi)].map(m => m[1])
    expect(cols).toEqual(['stok', 'stok_at'])
    expect(DEFAULT_COLS.M).toEqual(expect.arrayContaining(cols))
  })
  it('stempel waktu impor memakai format yang bisa dibaca fmtWaktu', () => {
    expect(nowStr()).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)
  })
})
