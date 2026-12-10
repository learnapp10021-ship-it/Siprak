import { sum } from './utils'

// Penelusuran (trace) dan pemeriksaan relasi rantai NRB:
//   request (NRB) -> barang (item) -> konsolidasi (K, satu article dalam satu SRL) -> SRL -> kedatangan -> serah terima -> penerima
// Murni (tanpa React), dipakai tes dan layar penelusuran. Kueri SQL yang setara untuk database live ada di
// supabase/audit-relasi-srl.sql, dan tes memastikan keduanya memberi hasil sama.

export const CEK = {
  K_SRL_YATIM: ['error', 'Konsolidasi menunjuk SRL yang tidak ada'],
  ITEM_K_YATIM: ['error', 'Barang menunjuk konsolidasi yang tidak ada'],
  ITEM_STATUS_KON: ['error', 'Status barang tidak cocok dengan keanggotaan SRL-nya'],
  ITEM_KODE_BEDA: ['error', 'Article barang berbeda dengan article konsolidasinya'],
  K_DEPT_BEDA: ['error', 'Departemen konsolidasi berbeda dengan departemen SRL atau barangnya'],
  K_KOSONG: ['error', 'Konsolidasi aktif tanpa barang'],
  K_DIKELUARKAN_ISI: ['error', 'Konsolidasi berstatus Dikeluarkan tetapi masih punya barang'],
  K_ERO_BEDA: ['error', 'Jumlah di konsolidasi tidak sama dengan jumlah barangnya'],
  SRL_KOSONG: ['error', 'SRL tanpa konsolidasi'],
  SRL_GANDA: ['error', 'Nomor SRL ganda setelah dinormalkan (huruf besar atau kecil, spasi)'],
  KD_YATIM: ['error', 'Kedatangan menunjuk konsolidasi yang tidak ada'],
  KD_LEBIH_TOTAL: ['error', 'Total kedatangan ditambah sisa ditutup melebihi jumlah konsolidasi'],
  SR_YATIM: ['error', 'Serah terima menunjuk barang yang tidak ada'],
  SR_LEBIH_JATAH: ['error', 'Serah terima melebihi jatah barang yang sudah tiba'],
  PELAKU_BUKAN_ID: ['warn', 'Kolom pelaku atau penerima bukan ID pengguna (penelusuran per orang tidak andal)'],
}

const norm = no => String(no || '').toUpperCase().replace(/\s+/g, '')
const LIVE_KON = ['Validasi Warehouse', 'Sudah di ERO']

export function auditSrl(db, sel) {
  const out = []
  const bad = (kode, ref, msg) => out.push({ kode, sev: CEK[kode][0], ref, msg: msg || CEK[kode][1] })
  const L = new Map(db.L.map(l => [l.no, l]))
  const K = new Map(db.K.map(k => [k.id, k]))
  const I = new Map(db.I.map(i => [i.id, i]))
  const users = new Set(db.U.map(u => u.id))
  const itemsOf = new Map()
  db.I.forEach(i => { if (i.kon) (itemsOf.get(i.kon) || itemsOf.set(i.kon, []).get(i.kon)).push(i) })
  const kdOf = new Map()
  db.KD.forEach(d => kdOf.set(d.kon, (kdOf.get(d.kon) || 0) + +d.qty))
  const srOf = new Map()
  db.SR.forEach(r => srOf.set(r.item, (srOf.get(r.item) || 0) + +r.qty))

  // Nomor SRL ganda setelah dinormalkan
  const byNorm = new Map()
  db.L.forEach(l => (byNorm.get(norm(l.no)) || byNorm.set(norm(l.no), []).get(norm(l.no))).push(l.no))
  byNorm.forEach(a => { if (a.length > 1) bad('SRL_GANDA', a.join(' / ')) })

  // SRL tanpa konsolidasi
  const srlHasK = new Set(db.K.map(k => k.srl))
  db.L.forEach(l => { if (!srlHasK.has(l.no)) bad('SRL_KOSONG', l.no) })

  db.K.forEach(k => {
    const l = L.get(k.srl)
    if (!l) bad('K_SRL_YATIM', k.id, 'Konsolidasi ' + k.id + ' menunjuk SRL ' + k.srl + ' yang tidak ada')
    else if (l.dept != k.dept) bad('K_DEPT_BEDA', k.id, 'Konsolidasi ' + k.id + ' (' + k.dept + ') berada di SRL ' + l.no + ' milik ' + l.dept)
    const its = itemsOf.get(k.id) || []
    if (k.tahap == 'Dikeluarkan') { if (its.length) bad('K_DIKELUARKAN_ISI', k.id) } else {
      if (!its.length) bad('K_KOSONG', k.id)
      const tot = sum(its, i => +i.qty)
      if (its.length && String(tot) != String(k.ero)) bad('K_ERO_BEDA', k.id, 'Konsolidasi ' + k.id + ': tercatat ' + k.ero + ', jumlah barang ' + tot)
      const got = kdOf.get(k.id) || 0
      if (got + +k.tutup > tot + 1e-9 && its.length) bad('KD_LEBIH_TOTAL', k.id, 'Konsolidasi ' + k.id + ': datang ' + got + ' + ditutup ' + k.tutup + ' > jumlah ' + tot)
    }
    if (k.by && !users.has(k.by)) bad('PELAKU_BUKAN_ID', 'konsolidasi ' + k.id + ' (' + k.by + ')')
  })

  db.I.forEach(i => {
    if (i.kon && !K.has(i.kon)) bad('ITEM_K_YATIM', i.id, 'Barang ' + i.id + ' menunjuk konsolidasi ' + i.kon + ' yang tidak ada')
    const inSrl = LIVE_KON.includes(i.status)
    if ((inSrl && !i.kon) || (!inSrl && i.kon)) bad('ITEM_STATUS_KON', i.id, 'Barang ' + i.id + ' berstatus ' + i.status + (i.kon ? ' tetapi punya konsolidasi ' + i.kon : ' tanpa konsolidasi'))
    const k = K.get(i.kon)
    if (k && k.kode != i.kode) bad('ITEM_KODE_BEDA', i.id, 'Barang ' + i.id + ' article ' + i.kode + ' berada di konsolidasi article ' + k.kode)
    if (k && sel.deptOf(i) && k.dept != sel.deptOf(i)) bad('K_DEPT_BEDA', i.id, 'Barang ' + i.id + ' (' + sel.deptOf(i) + ') berada di konsolidasi ' + k.id + ' departemen ' + k.dept)
  })

  db.KD.forEach(d => {
    if (!K.has(d.kon)) bad('KD_YATIM', d.id, 'Kedatangan ' + d.id + ' menunjuk konsolidasi ' + d.kon + ' yang tidak ada')
    if (d.by && !users.has(d.by)) bad('PELAKU_BUKAN_ID', 'kedatangan ' + d.id + ' (' + d.by + ')')
  })
  db.SR.forEach(r => {
    const i = I.get(r.item)
    if (!i) bad('SR_YATIM', r.id, 'Serah terima ' + r.id + ' menunjuk barang ' + r.item + ' yang tidak ada')
    if (r.to && !users.has(r.to)) bad('PELAKU_BUKAN_ID', 'serah terima ' + r.id + ' (' + r.to + ')')
  })
  srOf.forEach((q, id) => {
    const i = I.get(id)
    if (!i) return
    const mx = i.status == 'Sudah di ERO' ? sel.berhak(i) : 0
    if (q > mx + 1e-9) bad('SR_LEBIH_JATAH', id, 'Barang ' + id + ': diserahkan ' + q + ', jatah yang sudah tiba ' + mx)
  })
  db.RM.forEach(r => { if (r.by && !users.has(r.by)) bad('PELAKU_BUKAN_ID', 'pengingat ' + r.id + ' (' + r.by + ')') })
  return out
}

// Ringkas per kode: { KODE: jumlah }
export const hitung = hasil => hasil.reduce((m, x) => ((m[x.kode] = (m[x.kode] || 0) + 1), m), {})

// Telusuri satu SRL dari nomor: konsolidasi, kedatangan, barang per peminta, serah terima
export function traceSrl(db, sel, no) {
  const l = db.L.find(x => x.no == no)
  if (!l) return null
  const lines = db.K.filter(k => k.srl == no).map(k => {
    const items = db.I.filter(i => i.kon == k.id).map(i => ({
      id: i.id, nrb: i.req, peminta: sel.RQ(i.req)?.by, qty: +i.qty, status: i.status,
      jatah: i.status == 'Sudah di ERO' ? sel.berhak(i) : 0,
      serah: db.SR.filter(r => r.item == i.id).map(r => ({ tgl: r.tgl, qty: +r.qty, kepada: r.to })),
    }))
    return {
      kon: k.id, kode: k.kode, nama: sel.mi(k.kode)?.n || k.kode, tahap: k.tahap, dibuatOleh: k.by, total: sum(items, x => x.qty), tutup: +k.tutup,
      kedatangan: db.KD.filter(d => d.kon == k.id).map(d => ({ tgl: d.tgl, qty: +d.qty, lebih: +d.lebih, oleh: d.by })), items,
    }
  })
  return { no, dept: l.dept, est: l.est, lines }
}

// Telusuri satu request (NRB): tiap barang berada di SRL mana, kapan tiba, kapan dan kepada siapa diserahkan
export function traceRequest(db, sel, id) {
  const r = db.R.find(x => x.id == id)
  if (!r) return null
  return {
    id, peminta: r.by, tgl: r.tgl, status: r.st,
    items: db.I.filter(i => i.req == id).map(i => {
      const k = i.kon ? db.K.find(x => x.id == i.kon) : null
      return {
        id: i.id, kode: i.kode, nama: sel.mi(i.kode)?.n || i.kode, qty: +i.qty, status: i.status, srl: k?.srl || '', kon: k?.id || '',
        kedatangan: k ? db.KD.filter(d => d.kon == k.id).map(d => ({ tgl: d.tgl, qty: +d.qty })) : [],
        serah: db.SR.filter(s => s.item == i.id).map(s => ({ tgl: s.tgl, qty: +s.qty, kepada: s.to })),
        catatan: i.alasan || '',
      }
    }),
  }
}
