// Menu Monitoring: pembaca laporan Pra RO, pengelompokan, hak akses, alur impor di UI, dan kecocokan dengan migrasi SQL.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react'
import fs from 'node:fs'
import path from 'node:path'
import { TABS } from '../store'

// Ganti api.monitor dengan tiruan (mode uji tidak terhubung ke Supabase)
vi.mock('../data/seed', async orig => (await import('./seedSrl')).srlSeed(['a', 'b', 'c', '37333', '37309', '37001'])(orig))
const fake = vi.hoisted(() => ({ db: [], calls: [], fail: '' }))
vi.mock('../lib/api', async orig => {
  const m = await orig()
  return {
    ...m,
    monitor: {
      list: async () => fake.db.map(r => ({ ...r })),
      import: async (rows, o) => {
        if (fake.fail) throw new Error(fake.fail)
        fake.calls.push({ n: rows.length, ...o })
        const at = '2026-12-09T10:00'
        for (const r of rows) {
          const i = fake.db.findIndex(x => x.id == r.id)
          const row = { ...r, imp_by: 'dewi.admin', imp_dept: 'X', imp_at: at, batch: o.batch }
          if (i >= 0) fake.db[i] = row
          else fake.db.push(row)
        }
        if (o.last && o.replace) fake.db = fake.db.filter(r => r.batch == o.batch)
        return { ok: true, tersimpan: rows.length, dihapus: 0 }
      },
    },
  }
})

const { AppProvider } = await import('../store')
const { Shell } = await import('../App')
const { parseMonitor, kelompok, urut, rankProgress, progTone, canImportMonitor, terakhir, rantai } = await import('../lib/monitor')

// Judul dua baris persis seperti ekspor asli: baris 1 = grup (sel gabungan terbaca kosong), baris 2 = sub judul
function header2() {
  const g = (name, n) => [name, ...Array(n - 1).fill('')]
  const r1 = [
    'No.', 'Source', 'No. Pra RO', 'No. RO', 'Type', 'Departemen RO', 'Bisnis Unit', 'Site', 'Department SO', 'Status Project', 'Progress', 'Urgent / Non',
    'Pemohon', 'Tgl. Butuh', 'Tgl. Akhir', 'Sub Account', 'Cost Center', 'Mata Uang', 'Entity', 'Pengguna', 'Qty', 'UM', 'Kode Item', 'Nama Item', 'Spek/Type',
    'Diskon', 'Unit Cost', 'Purc Acct', 'Ket. Detail', ...g('User Request', 2), ...g('Approval User Request', 8), ...g('Approval Pooling', 4), ...g('Approval Purchasing', 6), ...g('RO EAM', 4),
  ]
  const r2 = Array(29).fill('').concat([
    'Request', 'Tgl. Buat', 'Approval SH', 'Tgl. Approve SH', 'Approval DH', 'Tgl. Approve DH', 'Approval Div', 'Tgl. Approve Div.', 'Approval Chief', 'Tgl. Approve Chief',
    'Approval Admin Pooling', 'Tgl. Approve Admin Pooling', 'Approval Pooling', 'Tgl. Approve Pooling',
    'Approval SH Purch', 'Tgl. Approve SH', 'Approval Pricing Purch', 'Tgl. Approve PRC', 'Approval Buyer Purch', 'Tgl. Approve BUY',
    'RO EAM', 'Pooling', 'Purchasing', '',
  ])
  return [r1, r2]
}
const baris = (o = {}) => {
  const r = Array(53).fill('')
  const set = (i, v) => { r[i] = v }
  set(1, o.src ?? 'EAM'); set(2, o.pra ?? 37333); set(5, o.dept ?? 'LGL'); set(10, o.prog ?? 'Proses Pricing'); set(13, o.butuh ?? '2026-11-17'); set(14, '2027-01-08')
  set(20, o.qty ?? 6); set(21, 'Kl'); set(22, o.kode ?? 83040020172); set(23, o.nama ?? 'CAT NIPPE 480 HITAM'); set(28, 'KET')
  set(29, 'Rizky Fadli'); set(30, '09/11/2026'); set(31, 'SH ORANG'); set(32, '2026-11-10 13:19:11.000'); set(33, 'DH ORANG'); set(34, '2026-11-12 15:43:33.000')
  set(52, o.eamNo ?? 40022197)
  return r
}

beforeEach(() => {
  window.scrollTo = () => {}
  cleanup()
  localStorage.clear()
  fake.db = []; fake.calls = []; fake.fail = ''
})

describe('parseMonitor: laporan Pra RO', () => {
  it('membaca judul dua baris, kolom bergrup, tanggal, dan rantai persetujuan', () => {
    const r = parseMonitor([...header2(), baris()])
    expect(r.err).toBe('')
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0]).toMatchObject({
      src: 'EAM', pra: '37333', dept: 'LGL', prog: 'Proses Pricing', butuh: '2026-11-17', akhir: '2027-01-08', qty: '6', um: 'Kl',
      kode: '83040020172', nama: 'CAT NIPPE 480 HITAM', req: 'Rizky Fadli', req_tgl: '2026-11-09', eam_no: '40022197',
      id: '37333|83040020172|CAT NIPPE 480 HITAM',
    })
    expect(rantai(r.rows[0].ap)).toEqual([['SH', 'SH ORANG', '2026-11-10'], ['DH', 'DH ORANG', '2026-11-12']])
    expect(terakhir(r.rows[0].ap)).toEqual(['DH', 'DH ORANG', '2026-11-12'])
  })
  it('"Tgl. Approve SH" yang muncul dua kali (User Request vs Purchasing) tidak tertukar', () => {
    const [a, b] = header2()
    const row = baris()
    row[43] = 'SH PURCH ORANG'; row[44] = '2026-11-16 06:32:40.000'
    const r = parseMonitor([a, b, row])
    expect(rantai(r.rows[0].ap).map(x => x[0] + ':' + x[2])).toEqual(['SH:2026-11-10', 'DH:2026-11-12', 'SH Purch:2026-11-16'])
  })
  it('baris kosong, judul berulang, dan tanpa nama dilewati; baris kembar tidak saling menimpa', () => {
    const r = parseMonitor([...header2(), baris(), Array(53).fill(''), baris(), baris({ nama: '' }), baris({ pra: 'No. Pra RO' }), baris({ kode: 5, nama: 'LAIN' })])
    expect(r.rows.map(x => x.id)).toEqual(['37333|83040020172|CAT NIPPE 480 HITAM', '37333|83040020172|CAT NIPPE 480 HITAM#2', '37333|5|LAIN'])
    expect(r.dilewati).toBe(2)
    expect(new Set(r.rows.map(x => x.id)).size).toBe(3)
  })
  it('judul satu baris juga dikenali; judul tidak ada atau kolom wajib kurang memberi galat jelas', () => {
    const one = parseMonitor([['No. Pra RO', 'Nama Item', 'Progress', 'Tgl. Butuh'], ['37001', 'A', 'Proses Buyer', '05/12/2026']])
    expect(one.err).toBe('')
    expect(one.rows[0]).toMatchObject({ pra: '37001', nama: 'A', prog: 'Proses Buyer', butuh: '2026-12-05' })
    expect(parseMonitor([['x', 'y'], ['1', '2']]).err).toMatch(/Judul kolom/)
    expect(parseMonitor([['No. Pra RO', 'Nama Item'], ['37001', 'A']]).err).toMatch(/progress/)
  })
  it('kode item panjang tidak jadi notasi ilmiah dan kunci angka tetap string', () => {
    const r = parseMonitor([...header2(), baris({ pra: 2611000982, kode: 88310020078, qty: 2000000 })])
    expect(r.rows[0]).toMatchObject({ pra: '2611000982', kode: '88310020078', qty: '2000000' })
  })
})

describe('hanya baris ber-SRL yang diimpor', () => {
  it('SRL = nomor Pra RO 4-6 digit atau sumber EAM; nomor 10 digit dari QAD dilewati dan dihitung terpisah', async () => {
    const { adaSrl } = await import('../lib/monitor')
    expect(adaSrl('37333', '')).toBe(true)
    expect(adaSrl(' 37333 ', 'QAD')).toBe(true)
    expect(adaSrl('ABC-1', 'EAM')).toBe(true)
    expect(adaSrl('2611000982', 'QAD')).toBe(false)
    expect(adaSrl('', 'EAM')).toBe(true) // baris tanpa nomor tetap dilewati oleh aturan "tanpa No. Pra RO", bukan aturan ini
    const r = parseMonitor([...header2(), baris(), baris({ pra: 37309, nama: 'BAN' }), baris({ pra: 2611000982, src: 'QAD', dept: 'WHLA', nama: 'MUAT PIPA' }), baris({ pra: 2610001532, src: 'QAD', nama: 'JASA' })])
    expect(r.err).toBe('')
    expect(r.rows.map(x => x.pra)).toEqual(['37333', '37309'])
    expect(r.bukanSrl).toBe(2)
    expect(r.dilewati).toBe(0)
    expect(r.total).toBe(4)
  })
  it('file yang semuanya bukan SRL memberi galat yang menjelaskan', async () => {
    const { readMonitorFile } = await import('../lib/monitor')
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([...header2(), baris({ pra: 2611000982, src: 'QAD', nama: 'MUAT PIPA' })]), 'Report Pra RO')
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const r = await readMonitorFile({ name: 'x.xlsx', arrayBuffer: async () => buf })
    expect(r.err).toMatch(/Tidak ada baris ber-SRL.*1 baris bukan SRL/)
  })
})

describe('pengelompokan dan urutan', () => {
  const R = (pra, prog, butuh, extra = {}) => ({ id: pra + '|' + (extra.nama || 'a'), pra, prog, butuh, akhir: '', src: 'EAM', dept: 'LGL', nama: 'a', ...extra })
  it('progress kelompok = tahap paling awal; tanggal butuh = paling dekat', () => {
    const g = kelompok([R('1', 'Proses Selesai', '2026-12-10'), R('1', 'Proses Buyer', '2026-12-05', { nama: 'b' })])
    expect(g).toHaveLength(1)
    expect(g[0]).toMatchObject({ prog: 'Proses Buyer', butuh: '2026-12-05' })
    expect(g[0].items).toHaveLength(2)
  })
  it('yang belum selesai tampil dulu, lalu tanggal butuh terdekat', () => {
    const g = kelompok([R('1', 'Proses Selesai', '2026-01-01'), R('2', 'Proses Buyer', '2026-12-20'), R('3', 'Approval User', '2026-12-01')]).sort(urut)
    expect(g.map(x => x.pra)).toEqual(['3', '2', '1'])
  })
  it('urutan tahap dan warna progress', () => {
    expect(rankProgress('Approval User')).toBeLessThan(rankProgress('Proses Pricing'))
    expect(rankProgress('Proses Selesai')).toBeGreaterThan(rankProgress('Proses Buyer'))
    expect(progTone('Proses Selesai')).toBe('t-ok')
    expect(progTone('Parsial Proses Item')).toBe('t-warn')
  })
})

describe('hak akses', () => {
  it('hanya Admin Dept yang mengimpor; semua peran melihat menu Monitoring', () => {
    expect(canImportMonitor('Admin Dept')).toBe(true)
    for (const r of ['User', 'Atasan', 'Admin Warehouse', 'Spv Warehouse']) expect(canImportMonitor(r)).toBe(false)
    expect(TABS['Admin Dept'].some(t => t[0] == 'mon')).toBe(true)
    for (const r of ['User', 'Atasan', 'Admin Dept', 'Admin Warehouse', 'Spv Warehouse']) expect(TABS[r].some(t => t[0] == 'mon')).toBe(true)
  })
})

async function bukaMonitoring(id = 'dewi.admin') {
  localStorage.setItem('siprak.me', id)
  const { container } = render(<AppProvider><Shell /></AppProvider>)
  await waitFor(() => expect(container.querySelector('main')).toBeTruthy())
  fireEvent.click([...container.querySelectorAll('nav button')].find(b => /Monitoring/.test(b.textContent)))
  await waitFor(() => expect(container.querySelector('main.v-mon')).toBeTruthy())
  return container
}
async function fileXlsx(rows, name = 'Report Pra RO.xlsx') {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Report Pra RO')
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  const f = new File([bytes], name, { type: 'application/octet-stream' })
  f.arrayBuffer = async () => bytes
  return f
}

describe('menu Monitoring di UI', () => {
  it('kosong: ajak impor; Admin Dept melihat tombol Impor', async () => {
    const c = await bukaMonitoring()
    await waitFor(() => expect(screen.getByText(/Belum ada data/)).toBeTruthy())
    expect(screen.getByRole('button', { name: 'Impor laporan Pra RO' })).toBeTruthy()
    expect(c.querySelectorAll('.mon-card').length).toBe(0)
  })

  it('impor file: pratinjau, kirim ke server dengan batch/last/replace, daftar tampil per No. Pra RO dan bisa dibuka', async () => {
    const c = await bukaMonitoring()
    const file = await fileXlsx([...header2(), baris(), baris({ nama: 'KUAS', kode: 2 }), baris({ pra: 2611000982, src: 'QAD', dept: 'WHLA', prog: 'Approval User', nama: 'JASA' })])
    fireEvent.click(await screen.findByRole('button', { name: 'Impor laporan Pra RO' }))
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [file] } })
    await waitFor(() => expect(screen.getByText('2 baris')).toBeTruthy())
    expect(screen.getByText('1 No. Pra RO')).toBeTruthy()
    expect(screen.getByText('1 bukan SRL')).toBeTruthy() // baris sumber QAD (nomor 10 digit) bukan SRL
    fireEvent.click(screen.getByRole('button', { name: 'Impor 2 baris' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]).toMatchObject({ n: 2, last: true, replace: true })
    expect(fake.calls[0].batch).toMatch(/^[A-Za-z0-9_-]{8,80}$/)
    await waitFor(() => expect(c.querySelectorAll('.mon-card').length).toBe(1))
    expect(screen.getByText(/Data diperbarui:/)).toBeTruthy()
    // kartu ditutup dulu; ketuk untuk melihat barang dan rantai persetujuan
    expect(screen.queryByText('KUAS')).toBeNull()
    fireEvent.click(c.querySelector('.mon-card .mon-h'))
    expect(screen.getAllByText(/Terakhir:/).length).toBeGreaterThan(0)
  })

  it('filter progress dan pencarian', async () => {
    fake.db = [
      { id: 'a|1|X', pra: 'a', prog: 'Approval User', butuh: '2099-01-01', src: 'QAD', dept: 'WHLA', nama: 'PIPA', kode: '1', ap: '' },
      { id: 'b|2|Y', pra: 'b', prog: 'Proses Buyer', butuh: '2099-01-01', src: 'EAM', dept: 'LGL', nama: 'CAT', kode: '2', ap: '' },
      { id: 'c|3|Z', pra: 'c', prog: 'Proses Selesai', butuh: '2020-01-01', src: 'EAM', dept: 'LGL', nama: 'BAN', kode: '3', ap: '' },
    ]
    const c = await bukaMonitoring()
    await waitFor(() => expect(c.querySelectorAll('.mon-card').length).toBe(3))
    fireEvent.click(screen.getByRole('button', { name: /^Proses Buyer/ }))
    expect(c.querySelectorAll('.mon-card').length).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: /^Semua \(\d+\)/ }))
    fireEvent.change(c.querySelector('.v-mon input[type="search"]'), { target: { value: 'pipa' } })
    await waitFor(() => expect(c.querySelectorAll('.mon-card').length).toBe(1))
    expect(c.querySelector('.mon-card').textContent).toMatch(/^a/)
  })

  it('User biasa melihat hasil impor tetapi tidak punya tombol Impor', async () => {
    fake.db = [{ id: 'a|1|X', pra: 'a', prog: 'Proses Buyer', butuh: '2099-01-01', src: 'EAM', dept: 'LGL', nama: 'PIPA', kode: '1', ap: '', imp_at: '2026-12-09T10:00', imp_by: 'dewi.admin' }]
    const { seed } = { seed: (await import('../data/seed')).buildSeed() }
    const u = seed.U.find(x => x.role === 'User')
    const c = await bukaMonitoring(u.id)
    await waitFor(() => expect(c.querySelectorAll('.mon-card').length).toBe(1))
    expect(screen.queryByRole('button', { name: 'Impor laporan Pra RO' })).toBeNull()
    expect(screen.getByText(/Data diimpor oleh Admin Dept/)).toBeTruthy()
  })

  it('Pra RO yang lewat tanggal butuh dan belum selesai diberi tanda; yang selesai tidak', async () => {
    fake.db = [
      { id: 'a|1|X', pra: 'a', prog: 'Proses Buyer', butuh: '2020-01-01', src: 'EAM', dept: 'LGL', nama: 'A', kode: '1', ap: '' },
      { id: 'b|2|Y', pra: 'b', prog: 'Proses Selesai', butuh: '2020-01-01', src: 'EAM', dept: 'LGL', nama: 'B', kode: '2', ap: '' },
    ]
    const c = await bukaMonitoring()
    await waitFor(() => expect(c.querySelectorAll('.mon-card').length).toBe(2))
    expect(c.textContent.match(/Lewat \d+ hari/g)).toHaveLength(1)
  })

  it('galat dari server ditampilkan dan dialog tetap terbuka; pesan database belum diperbarui jelas', async () => {
    const c = await bukaMonitoring()
    fake.fail = 'Hanya Admin Dept yang boleh mengimpor monitoring.'
    fireEvent.click(await screen.findByRole('button', { name: 'Impor laporan Pra RO' }))
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [await fileXlsx([...header2(), baris()])] } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Impor 1 baris' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Impor 1 baris' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Hanya Admin Dept/))
    expect(screen.getByRole('dialog')).toBeTruthy()
    fake.fail = 'Could not find the function public.nrb_monitor_import in the schema cache'
    fireEvent.click(screen.getByRole('button', { name: 'Impor 1 baris' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/migrasi-monitoring\.sql/))
    expect(c.querySelectorAll('.mon-card').length).toBe(0)
  })

  it('file lebih dari 3000 baris dikirim bertahap; hanya bagian terakhir yang memicu penghapusan data lama', async () => {
    await bukaMonitoring()
    const rows = [...header2()]
    for (let i = 0; i < 3001; i++) rows.push(baris({ pra: 100 + i, kode: i, nama: 'B' + i }))
    fireEvent.click(await screen.findByRole('button', { name: 'Impor laporan Pra RO' }))
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [await fileXlsx(rows)] } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Impor 3001 baris' })).toBeTruthy(), { timeout: 15000 })
    fireEvent.click(screen.getByRole('button', { name: 'Impor 3001 baris' }))
    await waitFor(() => expect(fake.calls).toHaveLength(2), { timeout: 15000 })
    expect(fake.calls.map(x => [x.n, x.last])).toEqual([[3000, false], [1, true]])
    expect(fake.calls[0].batch).toBe(fake.calls[1].batch)
  }, 30000)

  it('tanpa centang "ganti", server diminta tidak menghapus data lama', async () => {
    await bukaMonitoring()
    fireEvent.click(await screen.findByRole('button', { name: 'Impor laporan Pra RO' }))
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [await fileXlsx([...header2(), baris()])] } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Impor 1 baris' })).toBeTruthy())
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Impor 1 baris' }))
    await waitFor(() => expect(fake.calls).toHaveLength(1))
    expect(fake.calls[0].replace).toBe(false)
  })
})

describe('migrasi SQL monitoring', () => {
  const sql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrasi-monitoring.sql'), 'utf8')
  it('kolom yang dikirim klien persis sama dengan kolom yang dibaca fungsi impor dan ada di tabel', () => {
    const r = parseMonitor([...header2(), baris()]).rows[0]
    const xs = sql.match(/as x\(([^)]*)\)/s)[1].split(',').map(s => s.trim().split(/\s+/)[0]).sort()
    expect(xs).toEqual(Object.keys(r).sort())
    const tbl = sql.match(/create table if not exists public\.monitor \(([\s\S]*?)\n\);/)[1]
    for (const k of Object.keys(r)) expect(tbl, k).toMatch(new RegExp('^\\s+' + k + '\\s+text', 'm'))
  })
  it('hak akses ditegakkan di database: hanya Admin Dept menulis lewat rpc, klien tak punya izin tulis langsung, semua pengguna aktif boleh membaca', () => {
    expect(sql).toMatch(/nrb_peran\(\) is distinct from 'Admin Dept'/)
    expect(sql).toMatch(/revoke insert, update, delete on public\.monitor from authenticated, anon/)
    expect(sql).not.toMatch(/create policy "[^"]*" on public\.monitor for (insert|update|delete)/)
    expect(sql).toMatch(/for select to authenticated using \(public\.nrb_peran\(\) is not null\)/)
    expect(sql).toMatch(/revoke all on function public\.nrb_monitor_import.*from public, anon/)
  })
  it('hapus data lama hanya pada bagian terakhir, hanya milik dept pengimpor, dan hanya bila dept diketahui', () => {
    expect(sql).toMatch(/if p_last and p_replace and v_dept <> ''/)
    expect(sql).toMatch(/delete from public\.monitor where imp_dept = v_dept and batch <> p_batch/)
  })
})
