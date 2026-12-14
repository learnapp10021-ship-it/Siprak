// Menu Monitoring hanya menampilkan Pra RO yang punya request (SRL) di sistem. Tes UI memakai nomor Pra RO buatan,
// jadi SRL-nya ditambahkan ke data awal demo. Pakai: vi.mock('../data/seed', async orig => (await import('./seedSrl')).srlSeed(['a', '1001'])(orig))
export const srlSeed = (pras, dept = 'Produksi') => async orig => {
  const m = await orig()
  return {
    ...m,
    buildSeed: () => {
      const s = m.buildSeed()
      for (const p of pras) if (!s.L.some(l => String(l.no) == String(p))) s.L.push({ no: String(p), dept, est: '', ro: '', tx: '' })
      return s
    },
  }
}

// Skenario selisih: SRL 55001 (Produksi) dengan barang yang sengaja berbeda dari laporan. Kode barang: m[0..4] = kode master awal.
export const SKENARIO = { srl: '55001', dept: 'Produksi' }
export function tambahSkenario(s) {
  const m = s.M.slice(0, 5).map(x => x.k)
  s.L.push({ no: '55001', dept: 'Produksi', est: '', ro: '', tx: '' }, { no: '55002', dept: 'Produksi', est: '', ro: '', tx: '' }, { no: '55003', dept: 'Maintenance', est: '', ro: '', tx: '' })
  s.M.push({ k: 'NEW-0901', n: 'Cat Merah Baru', sat: 'Kg', buf: '0', kons: '0', lead: '0', cls: '', spek: '' })
  const add = (srl, kode, qty, dept = 'Produksi') => {
    const id = `KS-${srl}-${kode}`
    s.K.push({ id, dept, kode, tahap: 'Sudah di ERO', srl, ero: String(qty), tutup: '0', alasan: '', by: 'dewi.admin' })
    s.I.push({ id: 'IS-' + id, req: 'RQ-001', kode, qty: String(qty), datang: '', pakai: '', status: 'Sudah di ERO', appr: '2026-11-04', kon: id })
    return id
  }
  add('55001', m[0], 6) // laporan 10 -> kurang 4 (tambah)
  add('55001', m[1], 5) // laporan 3 -> sistem lebih besar (lebih)
  add('55001', m[2], 4) // tidak ada di laporan, belum datang (tanpaFile)
  const sudah = add('55001', m[3], 2) // tidak ada di laporan tetapi sudah datang semua: bukan selisih
  s.KD.push({ id: 'KDS-1', kon: sudah, qty: '2', lebih: '0', by: 'wati.wh', cat: '', tgl: '2026-12-01', at: '2026-12-01T09:00' })
  add('55001', 'NEW-0901', 3) // laporan tanpa kode, nama sama dengan item baru: cocok
  add('55002', m[0], 1) // SRL ini tidak ada di laporan: tidak dibandingkan
  add('55003', m[0], 1, 'Maintenance') // SRL departemen lain
  return m
}
