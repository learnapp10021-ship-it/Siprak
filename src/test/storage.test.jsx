// Penyimpanan database + backup: ambang peringatan, tampilan, banner merah, backup otomatis, dan migrasi SQL.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react'
import fs from 'node:fs'
import path from 'node:path'
import { TABS } from '../store'

const MB = 1048576
const fake = vi.hoisted(() => ({ u: null, usageCalls: 0, snap: 0, exp: 0, fail: '' }))
vi.mock('../lib/api', async orig => {
  const m = await orig()
  return {
    ...m,
    sys: {
      usage: async () => { fake.usageCalls++; if (fake.fail) throw new Error(fake.fail); return fake.u },
      backupNow: async () => { fake.snap++; return { ok: true, tabel: 8, baris: 353 } },
      exportAll: async () => { fake.exp++; return { users: [{ id: 'a', n: 'A' }], request: [{ id: 'R1', st: 'Draft' }] } },
    },
  }
})

const { AppProvider } = await import('../store')
const { Shell } = await import('../App')
const S = await import('../lib/storage')

const usage = (pct, extra = {}) => ({
  bytes: Math.round((500 * MB * pct) / 100), limit: 500 * MB,
  tables: [{ t: 'master', bytes: 30 * MB, rows: 12000 }, { t: 'tx', bytes: 8 * MB, rows: 40000 }, { t: 'backup.snap', bytes: 2 * MB, rows: 80 }],
  lain: 20 * MB, backup_bytes: 2 * MB, backups: 3, last_backup: '2026-12-09T03:00', ...extra,
})

beforeEach(() => {
  window.scrollTo = () => {}
  cleanup()
  localStorage.clear()
  fake.u = usage(40); fake.usageCalls = 0; fake.snap = 0; fake.exp = 0; fake.fail = ''
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  HTMLAnchorElement.prototype.click = vi.fn()
})

describe('ambang dan format', () => {
  it('level: aman < 70%, kuning 70-89%, merah >= 90%', () => {
    const lv = p => S.statusOf({ bytes: p * 10, limit: 1000 }).level
    expect(lv(0)).toBe('ok')
    expect(lv(69.9)).toBe('ok')
    expect(lv(70)).toBe('warn')
    expect(lv(89.9)).toBe('warn')
    expect(lv(90)).toBe('bad')
    expect(lv(100)).toBe('bad')
    expect(S.statusOf({ bytes: 5, limit: 0 }).level).toBe('ok')
    expect(S.statusOf({ bytes: 600 * MB, limit: 500 * MB }).sisa).toBe(0)
    expect(S.statusOf({ bytes: 100 * MB, limit: 500 * MB })).toMatchObject({ pctText: '20%', sisa: 400 * MB })
  })
  it('ukuran ditulis dalam KB, MB, atau GB', () => {
    expect(S.fmtBytes(512)).toBe('1 KB')
    expect(S.fmtBytes(5 * MB)).toBe('5,0 MB')
    expect(S.fmtBytes(500 * MB)).toBe('500 MB')
    expect(S.fmtBytes(8 * 1073741824)).toBe('8,00 GB')
    expect(S.fmtBytes(null)).toBe('0 KB')
  })
  it('backup otomatis paling sering sekali per 24 jam', () => {
    const now = Date.now()
    expect(S.perluAutoBackup(null, now)).toBe(true)
    expect(S.perluAutoBackup('abc', now)).toBe(true)
    expect(S.perluAutoBackup(String(now - 3600e3), now)).toBe(false)
    expect(S.perluAutoBackup(String(now - 25 * 3600e3), now)).toBe(true)
  })
  it('nama file backup memuat tanggal dan jam', () => {
    expect(S.backupName(new Date(2026, 11, 9, 7, 5))).toBe('siprak-backup-2026-12-09-0705.xlsx')
  })
  it('file backup: satu sheet per tabel, semua kolom ikut, sel panjang dipotong, nama sheet aman dan unik', async () => {
    const XLSX = await import('xlsx')
    const bytes = await S.buildBackup({
      users: [{ id: 'a', n: 'A' }, { id: 'b', n: 'B', extra: 'x' }],
      'item/baru?': [{ id: '1', ket: 'z'.repeat(40000) }],
      'item_baru_': [],
    })
    const wb = XLSX.read(bytes, { type: 'array' })
    expect(wb.SheetNames).toEqual(['users', 'item_baru_', 'item_baru__2'])
    const u = XLSX.utils.sheet_to_json(wb.Sheets.users, { header: 1 })
    expect(u[0]).toEqual(['id', 'n', 'extra'])
    expect(u[1]).toEqual(['a', 'A', ''])
    const it = XLSX.utils.sheet_to_json(wb.Sheets.item_baru_, { header: 1 })
    expect(it[1][1].length).toBe(32000)
  })
})

describe('template impor pemohon', () => {
  it('sheet Pemohon berjudul ID, Nama (kosong, terbaca parser tanpa baris) dan ada sheet Petunjuk', async () => {
    const XLSX = await import('xlsx')
    const wb = XLSX.read(await S.buildTemplatePemohon(), { type: 'array' })
    expect(wb.SheetNames).toEqual(['Pemohon', 'Petunjuk'])
    const rows = XLSX.utils.sheet_to_json(wb.Sheets.Pemohon, { header: 1, blankrows: false })
    expect(rows).toEqual([['ID', 'Nama']])
  })
})

describe('hak akses menu', () => {
  it('hanya admin yang punya menu Penyimpanan', () => {
    for (const r of ['Admin Warehouse', 'Admin Dept']) expect(TABS[r].some(t => t[0] == 'sys')).toBe(true)
    for (const r of ['User', 'Atasan', 'Spv Warehouse']) expect(TABS[r].some(t => t[0] == 'sys')).toBe(false)
    expect(S.isAdminSys('Admin Warehouse') && S.isAdminSys('Admin Dept')).toBe(true)
    expect(S.isAdminSys('User') || S.isAdminSys('Atasan') || S.isAdminSys('Spv Warehouse')).toBe(false)
  })
})

async function masuk(id) {
  localStorage.setItem('siprak.me', id)
  const { container } = render(<AppProvider><Shell /></AppProvider>)
  await waitFor(() => expect(container.querySelector('main')).toBeTruthy())
  return container
}
async function bukaSys(id = 'wati.wh') {
  const c = await masuk(id)
  fireEvent.click([...c.querySelectorAll('nav button, .drawer button, aside button')].find(b => /Penyimpanan/.test(b.textContent)) || (() => { throw new Error('menu Penyimpanan tidak ditemukan') })())
  await waitFor(() => expect(c.querySelector('main.v-sys')).toBeTruthy())
  return c
}

describe('halaman Penyimpanan', () => {
  it('menampilkan terpakai, batas, sisa, status Aman, dan ukuran per tabel', async () => {
    fake.u = usage(40)
    const c = await bukaSys()
    await waitFor(() => expect(c.textContent).toMatch(/200 MB\s*dari 500 MB/))
    expect(c.textContent).toMatch(/Sisa 300 MB/)
    expect(c.textContent).toMatch(/40% terpakai/)
    expect(screen.getByText('Aman')).toBeTruthy()
    expect(c.querySelector('.sto-bar').getAttribute('aria-valuenow')).toBe('40')
    expect(c.textContent).toMatch(/master/)
    expect(c.textContent).toMatch(/backup\.snap/)
    expect(c.textContent).toMatch(/Sistem dan lainnya/)
  })
  it.each([[75, 'Perlu diperhatikan', 'warn'], [95, 'Hampir penuh', 'bad']])('pada %s%% statusnya %s', async (pct, label, lv) => {
    fake.u = usage(pct)
    const c = await bukaSys()
    await waitFor(() => expect(screen.getAllByText(label).length).toBeGreaterThan(0))
    expect(c.querySelector('.sto-bar').className).toContain(lv)
  })
  it('Snapshot sekarang memanggil server; Unduh backup mengekspor semua tabel dan mengunduh file', async () => {
    const c = await bukaSys()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Snapshot sekarang' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Snapshot sekarang' }))
    await waitFor(() => expect(fake.snap).toBe(1))
    await waitFor(() => expect(c.textContent).toMatch(/Snapshot tersimpan: 8 tabel, 353 baris/))
    fireEvent.click(screen.getByRole('button', { name: 'Unduh backup (Excel)' }))
    await waitFor(() => expect(fake.exp).toBe(1))
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1))
    expect(c.textContent).toMatch(/Backup diunduh: siprak-backup-.*\.xlsx \(2 tabel, 2 baris\)/)
  })
  it('galat server (migrasi belum dijalankan) dijelaskan dengan jelas', async () => {
    fake.fail = 'Could not find the function public.nrb_db_usage in the schema cache'
    const c = await bukaSys()
    await waitFor(() => expect(c.textContent).toMatch(/migrasi-penyimpanan\.sql/))
  })
})

describe('banner peringatan', () => {
  it('tidak muncul saat aman', async () => {
    fake.u = usage(50)
    const c = await masuk('wati.wh')
    await waitFor(() => expect(fake.usageCalls).toBeGreaterThan(0))
    expect(c.querySelector('.sto-alert')).toBeNull()
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled()
  })
  it('kuning pada 70-89%: ada banner, tidak ada unduhan otomatis', async () => {
    fake.u = usage(80)
    const c = await masuk('wati.wh')
    await waitFor(() => expect(c.querySelector('.sto-alert.warn')).toBeTruthy())
    expect(c.querySelector('.sto-alert').textContent).toMatch(/80% terpakai, sisa 100 MB/)
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled()
  })
  it('merah >= 90%: banner merah dan backup Excel diunduh otomatis SEKALI per 24 jam', async () => {
    fake.u = usage(93)
    const c = await masuk('wati.wh')
    await waitFor(() => expect(c.querySelector('.sto-alert.bad')).toBeTruthy())
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1))
    expect(fake.exp).toBe(1)
    expect(localStorage.getItem(S.AUTO_KEY)).toBeTruthy()
    // admin membuka aplikasi lagi di perangkat yang sama: tidak mengunduh ulang
    cleanup()
    const c2 = await masuk('wati.wh')
    await waitFor(() => expect(c2.querySelector('.sto-alert.bad')).toBeTruthy())
    await new Promise(r => setTimeout(r, 50))
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1)
    // lewat 24 jam: boleh lagi
    cleanup()
    localStorage.setItem(S.AUTO_KEY, String(Date.now() - 25 * 3600e3))
    await masuk('wati.wh')
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(2))
  })
  it('Admin Dept juga diperingatkan; User biasa tidak melihat banner dan tidak memicu panggilan penyimpanan', async () => {
    fake.u = usage(93)
    const c = await masuk('dewi.admin')
    await waitFor(() => expect(c.querySelector('.sto-alert.bad')).toBeTruthy())
    cleanup(); localStorage.clear(); fake.usageCalls = 0
    const c2 = await masuk('siti.prod')
    await new Promise(r => setTimeout(r, 50))
    expect(fake.usageCalls).toBe(0)
    expect(c2.querySelector('.sto-alert')).toBeNull()
  })
  it('gagal mengunduh otomatis: tanda dihapus agar dicoba lagi, dan aplikasi tetap jalan', async () => {
    fake.u = usage(93)
    const orig = URL.createObjectURL
    URL.createObjectURL = () => { throw new Error('diblokir') }
    const c = await masuk('wati.wh')
    await waitFor(() => expect(c.querySelector('.sto-alert.bad')).toBeTruthy())
    await waitFor(() => expect(localStorage.getItem(S.AUTO_KEY)).toBeNull())
    URL.createObjectURL = orig
  })
})

describe('migrasi SQL penyimpanan', () => {
  const sql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrasi-penyimpanan.sql'), 'utf8')
  it('hanya admin yang boleh; schema backup tertutup untuk klien', () => {
    expect(sql).toMatch(/not in \('Admin Warehouse', 'Admin Dept'\)/)
    expect(sql).toMatch(/revoke all on schema backup from public, anon, authenticated/)
    expect(sql).toMatch(/revoke all on backup\.snap from public, anon, authenticated/)
    expect(sql).toMatch(/revoke all on function backup\.run\(boolean\) from public, anon, authenticated/)
    expect(sql).toMatch(/grant execute on function public\.nrb_db_usage\(\) to authenticated/)
    expect(sql).toMatch(/grant execute on function public\.nrb_backup_now\(\) to authenticated/)
  })
  it('snapshot berhenti saat >= 95% penuh, tidak menyalin master, dan menyimpan 7 hari / 14 snapshot', () => {
    expect(sql).toMatch(/v_used >= v_lim \* 0\.95/)
    expect(sql).not.toMatch(/array\[[^\]]*'master'/)
    expect(sql).toMatch(/interval '7 days'/)
    expect(sql).toMatch(/limit 14/)
    expect(sql).toMatch(/cron\.schedule\('nrb-backup-harian', '0 20 \* \* \*'/)
  })
  it('tabel snapshot sama dengan tabel inti aplikasi (selain master)', async () => {
    const { TABLES } = await import('../lib/supa')
    const inti = Object.values(TABLES).map(x => x.t).filter(t => t != 'master').sort()
    const list = sql.match(/v_tbls text\[\] := array\[([^\]]*)\]/)[1].split(',').map(s => s.trim().replace(/'/g, '')).sort()
    expect(list).toEqual(inti)
  })
})
