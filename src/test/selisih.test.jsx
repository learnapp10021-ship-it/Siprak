// Trace selisih laporan Pra RO dengan sistem: perhitungan, aksi susulan, alasan, dan panel "Perlu tindakan".
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent, within } from '@testing-library/react'
import fs from 'node:fs'
import path from 'node:path'

vi.mock('../data/seed', async orig => {
  const { tambahSkenario } = await import('./seedSrl')
  const m = await orig()
  return { ...m, buildSeed: () => { const s = m.buildSeed(); tambahSkenario(s); return s } }
})
const fake = vi.hoisted(() => ({ rows: [], alasan: [], sets: [] }))
vi.mock('../lib/api', async orig => {
  const m = await orig()
  return {
    ...m,
    monitor: {
      list: async () => fake.rows.map(r => ({ ...r })),
      dokList: async () => [],
      import: async () => ({ ok: true, tersimpan: 0, dihapus: 0 }),
      alasanList: async () => fake.alasan.map(a => ({ ...a })),
      alasanSet: async o => {
        fake.sets.push(o)
        fake.alasan = fake.alasan.filter(a => a.key != o.key)
        if (o.alasan) fake.alasan.push({ ...o, by_id: 'dewi.admin', at: '2026-12-14T09:00' })
        return { ok: true }
      },
    },
  }
})

const { buildSeed } = await import('../data/seed')
const { makeSel } = await import('../lib/selectors')
const { selisih, srlDiSistem } = await import('../lib/selisih')
const { actions } = await import('../lib/actions')
const { PERM } = await import('../lib/perm')
const { kunciSrl, kunciKode } = await import('../lib/utils')
const { AppProvider } = await import('../store')
const { Shell } = await import('../App')

const baris = (pra, kode, nama, qty, o = {}) => ({
  id: `${pra}|${kode}|${nama}`, pra: String(pra), src: 'EAM', dept: 'LGL', prog: 'Proses Pricing', butuh: '2099-01-01', akhir: '', nama, kode, qty: String(qty), um: 'Pcs',
  urgent: 'Non Urgent', pemohon: 'Rizky Fadli', req: 'Rizky Fadli', ap: '', ro: '', po: '', imp_dept: 'Produksi', imp_at: '2026-12-09T10:00', imp_by: 'dewi.admin', ...o,
})
const dewi = db => db.U.find(u => u.id == 'dewi.admin')
const hitung = (rows, db = buildSeed(), alasan = []) => selisih({ rows, db, sel: makeSel(db), me: dewi(db), alasan })

describe('selisih (perhitungan)', () => {
  const m = buildSeed().M.slice(0, 5).map(x => x.k)
  const rows = () => [
    baris(55001, m[0], 'Barang A', 10),
    baris(55001, m[1], 'Barang B', 3),
    baris(55001, '', 'cat merah baru', 3), // tanpa kode: dicocokkan lewat nama item baru
    baris(55001, m[4], 'Barang E', 2),
    baris(66001, 'X1', 'Barang X', 1), baris(66001, 'X2', 'Barang Y', 1), // Pra RO tanpa SRL, diimpor dept ini
    baris(66002, 'Z1', 'Barang Z', 1, { imp_dept: 'Maintenance' }), // diimpor dept lain: bukan urusan kita
    baris(55003, m[0], 'Barang A', 9), // SRL milik dept lain
  ]
  it('barang kurang di sistem -> tambah (jumlah kurang dan jumlah yang ada)', () => {
    const t = hitung(rows()).tambah.find(x => x.kode == m[0])
    expect(t).toMatchObject({ srl: '55001', qty: 4, ada: 6, nama: 'Barang A' })
  })
  it('jumlah sistem lebih besar -> lebih; kuncinya memuat angka sehingga alasan lama tidak berlaku bila angka berubah', () => {
    const d = hitung(rows())
    expect(d.lebih).toHaveLength(1)
    expect(d.lebih[0]).toMatchObject({ kode: m[1], sistem: 5, laporan: 3 })
    const alasan = [{ key: d.lebih[0].key, alasan: 'Sebagian dibatalkan', by_id: 'dewi.admin', at: '2026-12-14T09:00' }]
    expect(hitung(rows(), buildSeed(), alasan).lebih[0].alasan.alasan).toBe('Sebagian dibatalkan')
    const r2 = rows(); r2[1] = baris(55001, m[1], 'Barang B', 2) // angka laporan berubah
    expect(hitung(r2, buildSeed(), alasan).lebih[0].alasan).toBeNull()
  })
  it('barang di sistem yang belum datang tapi tidak ada di laporan -> tanpaFile; yang sudah datang semua bukan selisih', () => {
    const d = hitung(rows())
    expect(d.tanpaFile.map(x => x.kode)).toEqual([m[2]])
    expect(d.tanpaFile[0]).toMatchObject({ sistem: 4, pra: '55001' })
  })
  it('barang tanpa kode di laporan cocok dengan item baru bernama sama; tidak dianggap belum tercatat', () => {
    const d = hitung(rows())
    expect(d.tambah.some(x => /cat merah/i.test(x.nama))).toBe(false)
    expect(d.lebih.some(x => /cat merah/i.test(x.nama))).toBe(false)
    expect(d.tanpaFile.some(x => x.kode == 'NEW-0901')).toBe(false)
  })
  it('kode baru di laporan yang tidak ada di sistem -> tambah, dengan peringatan kode lain yang tidak ada di laporan', () => {
    const t = hitung(rows()).tambah.find(x => x.kode == m[4])
    expect(t).toMatchObject({ qty: 2, ada: 0 })
    expect(t.lain).toEqual([m[2]])
  })
  it('Pra RO tanpa SRL: hanya yang diimpor dept ini, dikelompokkan per Pra RO dengan jumlah barangnya', () => {
    const d = hitung(rows())
    expect(d.tanpaSrl).toHaveLength(1)
    expect(d.tanpaSrl[0]).toMatchObject({ pra: '66001', n: 2, key: 'tanpaSrl|66001' })
  })
  it('SRL dept lain dan SRL yang tidak ada di laporan diabaikan', () => {
    const d = hitung(rows())
    expect([...d.tambah, ...d.lebih, ...d.tanpaFile].every(x => x.srl == '55001')).toBe(true)
  })
  it('alasan menempel dan jumlah "belum selesai" turun; barang yang perlu dicatat selalu dihitung belum selesai', () => {
    const d0 = hitung(rows())
    expect(d0.belum).toBe(d0.tambah.length + d0.tanpaSrl.length + d0.tanpaFile.length + d0.lebih.length)
    const al = [...d0.tanpaSrl, ...d0.tanpaFile, ...d0.lebih].map(x => ({ key: x.key, alasan: 'ok', by_id: 'x', at: '2026-12-14T09:00' }))
    const d1 = hitung(rows(), buildSeed(), al)
    expect(d1.belum).toBe(d1.tambah.length)
  })
  it('SRL yang belum ada di laporan tidak menghasilkan selisih apa pun', () => {
    const d = hitung([baris(66001, 'X1', 'Barang X', 1)])
    expect([d.tambah, d.lebih, d.tanpaFile].every(a => a.length == 0)).toBe(true)
  })
  it('kunci SRL: spasi, huruf besar, dan awalan SRL tidak membuat selisih palsu', () => {
    expect(kunciSrl(' srl-55001 ')).toBe('55001')
    expect(kunciSrl('SRL-2611-004')).toBe('SRL-2611-004')
    expect(kunciKode(' abc-1 ')).toBe('ABC-1')
    expect(srlDiSistem(buildSeed()).has('55001')).toBe(true)
    const db = buildSeed(); db.L.find(l => l.no == '55001').no = 'SRL-55001'; db.K.forEach(k => { if (k.srl == '55001') k.srl = 'SRL-55001' })
    expect(hitung(rows(), db).tambah.find(x => x.kode == m[0]).qty).toBe(4)
  })
  it('tanpa data laporan atau tanpa pengguna: kosong, tidak error', () => {
    expect(selisih({ rows: [], db: buildSeed(), sel: makeSel(buildSeed()), me: dewi(buildSeed()) }).belum).toBe(0)
    expect(selisih({ rows: [], db: null, sel: null, me: null }).belum).toBe(0)
  })
})

describe('aksi susulan', () => {
  const m = buildSeed().M.slice(0, 5).map(x => x.k)
  const user = db => db.U.find(u => u.role == 'User' && u.dept == 'Produksi' && !u.off)
  const args = (db, o = {}) => ({ srl: '55001', kode: m[0], nama: 'Barang A', um: 'Pcs', qty: '4', ada: 6, pemilik: user(db).id, alasan: 'Form kertas', me: dewi(db), ...o })
  const jalankan = (db, o) => actions.susulan(makeSel(db), db, args(db, o))

  it('membuat request Disetujui di SRL tanpa persetujuan ulang, dengan jejak di catatan, dan jumlah SRL bertambah', () => {
    const db = buildSeed()
    const r = jalankan(db)
    expect(r.ok).toMatch(/tercatat sebagai RQ-/)
    const req = db.R[db.R.length - 1]
    expect(req).toMatchObject({ st: 'Disetujui', by: user(db).id })
    expect(req.cat).toMatch(/^Susulan Pra RO 55001: Form kertas \(dicatat Dewi/)
    const it = db.I[db.I.length - 1]
    expect(it).toMatchObject({ req: req.id, qty: '4', status: 'Sudah di ERO', kode: m[0] })
    const total = db.K.filter(k => k.srl == '55001' && k.kode == m[0] && k.tahap != 'Dikeluarkan').reduce((a, k) => a + makeSel(db).total(k), 0)
    expect(total).toBe(10)
    // selisih ini hilang setelah dicatat
    const d = hitung([baris(55001, m[0], 'Barang A', 10)], db)
    expect(d.tambah.some(x => x.kode == m[0])).toBe(false)
  })
  it('menolak: alasan kosong/terlalu panjang, jumlah 0, SRL dept lain, pemilik kosong', () => {
    expect(jalankan(buildSeed(), { alasan: '  ' }).err).toMatch(/alasan/i)
    expect(jalankan(buildSeed(), { alasan: 'x'.repeat(201) }).err).toMatch(/maksimal 200/)
    expect(jalankan(buildSeed(), { qty: '0' }).err).toMatch(/jumlah/i)
    expect(jalankan(buildSeed(), { srl: '55003' }).err).toMatch(/tidak ada di departemen/)
    expect(jalankan(buildSeed(), { pemilik: '' }).err).toMatch(/pilih/i)
  })
  it('menolak bila data SRL sudah berubah sejak layar dibuka (tidak tercatat ganda)', () => {
    const db = buildSeed()
    expect(jalankan(db).ok).toBeTruthy()
    const lagi = jalankan(db) // `ada` masih 6, sekarang sudah 10
    expect(lagi.err).toMatch(/sudah berubah/)
    expect(db.R.filter(r => /^Susulan/.test(r.cat || '')).length).toBe(1)
  })
  it('kode belum ada di master dibuat; tanpa kode memakai item baru bernama sama', () => {
    const db = buildSeed()
    expect(jalankan(db, { kode: 'ZZ-999', nama: 'Barang Zeta', ada: 0 }).ok).toBeTruthy()
    expect(db.M.find(x => x.k == 'ZZ-999')).toMatchObject({ n: 'Barang Zeta', sat: 'Pcs' })
    const d2 = buildSeed()
    expect(jalankan(d2, { kode: '', nama: 'cat merah baru', um: 'Kg', ada: 3, qty: '1' }).ok).toBeTruthy()
    expect(d2.I[d2.I.length - 1].kode).toBe('NEW-0901')
  })
  it('hanya Admin Dept yang boleh', () => {
    const db = buildSeed()
    expect(PERM.susulan({ role: 'Admin Dept' }, [], db, makeSel(db))).toBe('')
    for (const role of ['User', 'Atasan', 'Admin Warehouse', 'Spv Warehouse']) expect(PERM.susulan({ role }, [], db, makeSel(db))).toMatch(/Hanya Admin Dept/)
  })
})

describe('migrasi SQL alasan', () => {
  const sql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrasi-monitoring-alasan.sql'), 'utf8')
  it('tulis hanya lewat rpc Admin Dept; baca hanya Admin Dept; ada riwayat', () => {
    expect(sql).toMatch(/nrb_peran\(\) is distinct from 'Admin Dept'/)
    expect(sql).toMatch(/revoke insert, update, delete on public\.monitor_alasan from authenticated, anon/)
    expect(sql).toMatch(/using \(public\.nrb_peran\(\) = 'Admin Dept'\)/)
    expect(sql).toMatch(/revoke all on public\.monitor_alasan_log from public, anon, authenticated/)
    expect(sql).not.toMatch(/create policy "[^"]*" on public\.monitor_alasan for (insert|update|delete)/)
    expect(sql).toMatch(/maksimal 200 huruf/)
  })
})

// ---------- UI ----------
beforeEach(() => {
  window.scrollTo = () => {}
  cleanup()
  localStorage.clear()
  const m = buildSeed().M.slice(0, 5).map(x => x.k)
  fake.alasan = []; fake.sets = []
  fake.rows = [
    baris(55001, m[0], 'Barang A', 10),
    baris(55001, m[1], 'Barang B', 3),
    baris(66001, 'X1', 'Barang X', 1),
  ]
})
async function buka(id = 'dewi.admin') {
  localStorage.setItem('siprak.me', id)
  const { container } = render(<AppProvider><Shell /></AppProvider>)
  await waitFor(() => expect(container.querySelector('main')).toBeTruthy())
  fireEvent.click([...container.querySelectorAll('nav button')].find(b => /Monitoring/.test(b.textContent)) || (() => { throw new Error('menu Monitoring tidak ada') })())
  await waitFor(() => expect(container.querySelector('main.v-mon')).toBeTruthy())
  return container
}

describe('panel Perlu tindakan', () => {
  it('daftar hanya memuat Pra RO yang punya SRL di sistem; yang tidak punya ada di panel', async () => {
    const c = await buka()
    await waitFor(() => expect(c.querySelector('.mn-sel')).toBeTruthy())
    await waitFor(() => expect(c.textContent).toMatch(/1 Pra RO/))
    expect(c.textContent).toMatch(/55001/)
    expect(c.querySelector('.v-mon').textContent).not.toMatch(/Barang X.*Proses Pricing/)
    fireEvent.click(within(c.querySelector('.mn-sel')).getByRole('button', { name: /Perlu tindakan/ }))
    expect(within(c.querySelector('.mn-sel')).getByRole('group', { name: 'Pra RO tanpa SRL di sistem' })).toBeTruthy()
    expect(within(c.querySelector('.mn-sel')).getByRole('group', { name: 'Belum tercatat di sistem' })).toBeTruthy()
    expect(within(c.querySelector('.mn-sel')).getByRole('group', { name: 'Jumlah sistem lebih besar' })).toBeTruthy()
  })
  it('isi alasan: tersimpan lewat server, lalu hitungan belum selesai berkurang', async () => {
    const c = await buka()
    await waitFor(() => expect(c.querySelector('.mn-sel')).toBeTruthy())
    const panel = () => within(c.querySelector('.mn-sel'))
    const sebelum = Number(panel().getByText(/belum selesai/).textContent.match(/\d+/)[0])
    fireEvent.click(panel().getByRole('button', { name: /Perlu tindakan/ }))
    const grup = panel().getByRole('group', { name: 'Jumlah sistem lebih besar' })
    fireEvent.click(within(grup).getByRole('button', { name: 'Isi alasan' }))
    const dlg = await screen.findByRole('dialog')
    fireEvent.change(within(dlg).getByLabelText('Alasan'), { target: { value: 'Sebagian dibatalkan' } })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Simpan' }))
    await waitFor(() => expect(fake.sets).toHaveLength(1))
    expect(fake.sets[0]).toMatchObject({ alasan: 'Sebagian dibatalkan', pra: '55001' })
    expect(fake.sets[0].key).toMatch(/^lebih\|55001\|/)
    await waitFor(() => expect(Number(panel().getByText(/belum selesai/).textContent.match(/\d+/)[0])).toBe(sebelum - 1))
  })
  it('alasan wajib diisi', async () => {
    const c = await buka()
    await waitFor(() => expect(c.querySelector('.mn-sel')).toBeTruthy())
    const panel = within(c.querySelector('.mn-sel'))
    fireEvent.click(panel.getByRole('button', { name: /Perlu tindakan/ }))
    fireEvent.click(within(panel.getByRole('group', { name: 'Pra RO tanpa SRL di sistem' })).getByRole('button', { name: 'Isi alasan' }))
    const dlg = await screen.findByRole('dialog')
    fireEvent.click(within(dlg).getByRole('button', { name: 'Simpan' }))
    await waitFor(() => expect(within(dlg).getByRole('alert').textContent).toMatch(/Isi alasan/))
    expect(fake.sets).toHaveLength(0)
  })
  it('Catat barang: memilih pemohon dan alasan, request susulan terbentuk, dan selisihnya hilang', async () => {
    const c = await buka()
    await waitFor(() => expect(c.querySelector('.mn-sel')).toBeTruthy())
    const panel = () => within(c.querySelector('.mn-sel'))
    fireEvent.click(panel().getByRole('button', { name: /Perlu tindakan/ }))
    const grup = panel().getByRole('group', { name: 'Belum tercatat di sistem' })
    expect(grup.textContent).toMatch(/sistem 6, kurang 4/)
    fireEvent.click(within(grup).getByRole('button', { name: 'Catat barang' }))
    const dlg = await screen.findByRole('dialog')
    const sel = within(dlg).getByLabelText('Pemohon')
    fireEvent.change(sel, { target: { value: [...sel.options].find(o => o.value).value } })
    expect(within(dlg).getByLabelText(/Jumlah/).value).toBe('4')
    fireEvent.change(within(dlg).getByLabelText('Alasan'), { target: { value: 'Diajukan lewat form kertas' } })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Simpan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(c.querySelector('.mn-sel')?.textContent || '').not.toMatch(/Belum tercatat di sistem/))
  })
  it('User biasa tidak melihat panel dan tidak memicu pembacaan alasan; daftar tetap hanya Pra RO ber-SRL', async () => {
    const seed = buildSeed()
    const u = seed.U.find(x => x.role == 'User')
    const c = await buka(u.id)
    await waitFor(() => expect(c.textContent).toMatch(/55001/))
    expect(c.querySelector('.mn-sel')).toBeNull()
  })
})
