// Pembangkit data sintetis berskala untuk QA: relasi valid dan bentuk baris sama dengan aplikasi.
// Asumsi volume (ubah lewat argumen): per request 2,5 barang; 1,8 barang per konsolidasi; 2,5 konsolidasi per SRL;
// 1,5 kedatangan per konsolidasi; 1,2 serah terima per barang; 0,4 pengingat per barang. ~3% barang masih berjalan.
const pad = (n, w = 6) => String(n).padStart(w, '0')
const d = (base, k) => { const t = new Date(Date.UTC(2026, 11, 15) - base * 864e5 + k * 864e5); return t.toISOString().slice(0, 10) }

export function bangkitkan({ reqPerTahun = 6000, tahun = 1, nMaster = 3000, nUser = 60, nPemohon = 300 } = {}) {
  const depts = ['Produksi', 'Maintenance', 'Utility', 'Warehouse']
  const U = [], PM = [], M = []
  const roles = ['User', 'Atasan', 'Admin Dept', 'Admin Warehouse', 'Spv Warehouse']
  for (let i = 0; i < nUser; i++) U.push({ id: `u${pad(i, 3)}.${depts[i % 3].slice(0, 2).toLowerCase()}`, n: `Pengguna ${i}`, dept: i % 17 == 0 ? 'Warehouse' : depts[i % 3], role: roles[i % 5], boss: '', hp: '', _v: '1', tx: '' })
  const atasan = U.filter(u => u.role == 'Atasan')
  U.forEach(u => { if (u.role == 'User') u.boss = atasan[0].id })
  const adm = U.filter(u => u.role == 'Admin Dept'), wh = U.filter(u => u.role == 'Admin Warehouse'), usr = U.filter(u => u.role == 'User')
  for (let i = 0; i < nPemohon; i++) PM.push({ id: `PM-${pad(i, 4)}`, n: `Pemohon ${i}`, dept: depts[i % 3], aktif: 'Y', _v: '1', tx: '' })
  for (let i = 0; i < nMaster; i++) M.push({ k: `ART-${pad(i, 5)}`, n: `Spare part nomor ${i} ukuran standar`, sat: ['Pcs', 'Box', 'Set', 'Kg'][i % 4], buf: String(i % 2), kons: '0', lead: String(2 + (i % 9)), cls: 'NO-BUFFER STOCK', spek: '', at: '', stok: String(i % 40), dept: '', _v: '1', tx: '' })

  const R = [], I = [], K = [], L = [], KD = [], SR = [], RM = []
  const nReq = reqPerTahun * tahun
  let nI = 0, nK = 0, nL = 0, nKD = 0, nSR = 0, nRM = 0
  const hari = 365 * tahun
  // konsolidasi dikerjakan per SRL: kumpulkan barang yang disetujui, lalu bagi
  const antri = []
  for (let r = 0; r < nReq; r++) {
    const u = usr[r % usr.length]
    const tgl = d(hari, Math.floor(r * hari / nReq))
    const rid = `RQ-${pad(r + 1)}`
    const open = r >= nReq * 0.97
    R.push({ id: rid, by: u.id, pemohon: PM[r % PM.length].id, tgl, st: open ? 'Menunggu Approval' : 'Disetujui', cat: '', at: tgl + ' 08:00', _v: '1', tx: '' })
    const ni = 1 + (r % 4 == 0 ? 2 : r % 3 == 0 ? 1 : 0) + (r % 2 ? 0 : 0) // rata-rata sekitar 2,5
    for (let j = 0; j < Math.max(1, ni + (r % 5 == 0 ? 1 : 0)); j++) {
      const it = { id: `ITM-${pad(++nI)}`, req: rid, kode: M[(r * 7 + j * 13) % nMaster].k, qty: String(1 + ((r + j) % 12)), datang: tgl, pakai: j % 2 ? tgl : '', status: open ? 'Menunggu Approval' : 'Sudah di ERO', appr: open ? '' : tgl + ' 10:00', kon: '', tahan: '', alasan: '', tipe: 'Local', urgent: 'Non Urgent', spek: j % 3 ? '' : 'Spek tambahan sesuai gambar kerja', mesin: '', ket: '', _v: '1', tx: '' }
      I.push(it)
      if (!open) antri.push({ it, dept: u.dept, tgl })
    }
  }
  // satukan: barang selesai per departemen diurutkan menurut kode; barang berkode sama (maks 2) jadi satu konsolidasi;
  // tiap 3 konsolidasi satu departemen jadi satu SRL. Semua barang non-open pasti punya konsolidasi.
  const perDept = {}
  for (const a of antri) (perDept[a.dept] = perDept[a.dept] || []).push(a)
  for (const [dept, list] of Object.entries(perDept)) {
    const adminId = (adm.find(x => x.dept == dept) || adm[0]).id
    list.sort((x, y) => (x.it.kode < y.it.kode ? -1 : x.it.kode > y.it.kode ? 1 : 0))
    let srlCur = null, kCount = 0, i = 0
    while (i < list.length) {
      const grp = [list[i]]
      while (grp.length < 2 && list[i + grp.length] && list[i + grp.length].it.kode == list[i].it.kode) grp.push(list[i + grp.length])
      i += grp.length
      if (!srlCur || kCount >= 3) { srlCur = { no: `SRL-${pad(++nL, 5)}`, dept, est: grp[0].tgl, ro: '', tx: '' }; L.push(srlCur); kCount = 0 }
      kCount++
      const kid = `KON-${pad(++nK)}`
      const total = grp.reduce((s, x) => s + +x.it.qty, 0)
      K.push({ id: kid, dept, by: adminId, kode: grp[0].it.kode, tahap: 'Sudah di ERO', srl: srlCur.no, ero: String(total), tutup: '0', alasan: '', _v: '1', tx: '' })
      grp.forEach(x => { x.it.kon = kid })
      const bagi = nK % 2 ? [total] : [Math.ceil(total / 2), total - Math.ceil(total / 2)]
      bagi.filter(q => q > 0).forEach(q => KD.push({ kon: kid, qty: String(q), lebih: '0', by: wh[0].id, cat: '', tgl: grp[0].tgl, id: `KD-${pad(++nKD)}`, at: grp[0].tgl + ' 11:00', tx: '' }))
      grp.forEach(x => {
        SR.push({ item: x.it.id, qty: x.it.qty, to: '', tgl: x.tgl, id: `SR-${pad(++nSR)}`, at: x.tgl + ' 14:00', tx: '' })
        if (nSR % 3 == 0) RM.push({ item: x.it.id, by: wh[0].id, at: x.tgl + ' 09:00', id: `RM-${pad(++nRM)}`, tx: '' })
      })
    }
  }
  // penerima serah terima = pemilik request
  const reqBy = new Map(R.map(r => [r.id, r.by]))
  const itemReq = new Map(I.map(i => [i.id, i.req]))
  SR.forEach(s => { s.to = reqBy.get(itemReq.get(s.item)) })
  return { U, HP: {}, M, R, I, K, L, KD, SR, RM, PM }
}

export const ringkasJumlah = db => Object.fromEntries(['U', 'M', 'R', 'I', 'K', 'L', 'KD', 'SR', 'RM', 'PM'].map(k => [k, (db[k] || []).length]))
