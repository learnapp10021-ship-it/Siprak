// Menu Monitoring: pembaca laporan "Report Pra RO" (ekspor dari sistem ERO/EAM) dan helper tampilan.
// HANYA membaca file dan memetakan kolom. Penyimpanan + hak akses ada di SERVER (rpc nrb_monitor_import).
import { cellStr, cellNum, cellDate, norm, MAX_ROWS } from './qad'

export { MAX_ROWS }

// Hanya Admin Dept yang mengimpor. Server (fungsi Postgres) juga menolak peran lain; ini hanya kemudahan tampilan.
export const canImportMonitor = role => role === 'Admin Dept'

// Urutan tahap Progress (makin besar makin maju). Progress tak dikenal dianggap di tengah.
export const PROGRESS = ['Approval User', 'Proses Pooling', 'Proses Pricing', 'Proses Buyer', 'Parsial Proses Item', 'Proses Selesai']
export const SELESAI = 'Proses Selesai'
export const rankProgress = p => {
  const i = PROGRESS.findIndex(x => norm(x) == norm(p))
  return i < 0 ? 2.5 : i
}
export const progTone = p => {
  const r = rankProgress(p)
  return norm(p) == norm(SELESAI) ? 't-ok' : r == 0 ? 't-gray' : norm(p) == norm('Parsial Proses Item') ? 't-warn' : r >= 3 ? 't-vio' : 't-info'
}

// Rantai persetujuan: [label, kolom nama, kolom tanggal] menurut urutan di laporan
const AP = [
  ['SH', 'approval user request|approval sh', 'approval user request|tgl. approve sh'],
  ['DH', 'approval user request|approval dh', 'approval user request|tgl. approve dh'],
  ['Div', 'approval user request|approval div', 'approval user request|tgl. approve div.'],
  ['Chief', 'approval user request|approval chief', 'approval user request|tgl. approve chief'],
  ['Admin Pooling', 'approval pooling|approval admin pooling', 'approval pooling|tgl. approve admin pooling'],
  ['Pooling', 'approval pooling|approval pooling', 'approval pooling|tgl. approve pooling'],
  ['SH Purch', 'approval purchasing|approval sh purch', 'approval purchasing|tgl. approve sh'],
  ['Pricing', 'approval purchasing|approval pricing purch', 'approval purchasing|tgl. approve prc'],
  ['Buyer', 'approval purchasing|approval buyer purch', 'approval purchasing|tgl. approve buy'],
]

// Kolom laporan -> field. Kunci: judul kolom (huruf kecil); kolom bergrup memakai "grup|sub judul".
const COL = {
  src: 'source', pra: 'no. pra ro', ro: 'no. ro', tipe: 'type', dept: 'departemen ro', dso: 'department so',
  prog: 'progress', urgent: 'urgent / non', pemohon: 'pemohon', butuh: 'tgl. butuh', akhir: 'tgl. akhir',
  qty: 'qty', um: 'um', kode: 'kode item', nama: 'nama item', spek: 'spek/type', ket: 'ket. detail',
  req: 'user request|request', req_tgl: 'user request|tgl. buat',
  eam: 'ro eam|ro eam', pool: 'ro eam|pooling', purch: 'ro eam|purchasing', eam_no: 'ro eam|(tanpa judul)',
}
const WAJIB = ['pra', 'nama', 'prog']
const DATES = new Set(['butuh', 'akhir', 'req_tgl'])

// Susun kunci kolom dari dua baris judul (baris 1 = grup/gabungan sel, baris 2 = sub judul). Mengembalikan daftar kunci per kolom.
function headerKeys(r1, r2) {
  const keys = []
  let grp = ''
  const n = Math.max(r1.length, r2.length)
  for (let j = 0; j < n; j++) {
    const a = norm(cellStr(r1[j]))
    const b = norm(cellStr(r2[j]))
    if (a) grp = a
    if (b) keys.push(grp + '|' + b) // kolom bergrup (sel gabungan dibaca kosong, grup diteruskan dari kiri)
    else if (a) keys.push(a)
    else keys.push(grp ? grp + '|(tanpa judul)' : '')
  }
  return keys
}
const looksSub = r => (r || []).some(c => /^(request|tgl\. buat|approval sh)$/.test(norm(cellStr(c))))

const empty = (err = '') => ({ rows: [], dilewati: 0, total: 0, err })

// rows = array-of-array (baris sheet apa adanya). Mengembalikan { rows, dilewati, total, err }.
export function parseMonitor(rows) {
  let h = -1
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const c = (rows[i] || []).map(x => norm(cellStr(x)))
    if (c.includes('no. pra ro') && c.includes('nama item')) { h = i; break }
  }
  if (h < 0) return empty('Judul kolom "Report Pra RO" tidak ditemukan (No. Pra RO, Nama Item, Progress). Pastikan memakai laporan Pra RO.')
  const sub = looksSub(rows[h + 1])
  const keys = headerKeys(rows[h] || [], sub ? rows[h + 1] : [])
  const at = {}
  for (const [f, k] of Object.entries(COL)) {
    // kolom tanpa grup bisa tertulis bergrup di file yang berbeda; cocokkan juga hanya pada sub judulnya bila unik
    let j = keys.indexOf(k)
    if (j < 0 && !k.includes('|')) j = keys.findIndex(x => x.endsWith('|' + k))
    if (j >= 0) at[f] = j
  }
  const hilang = WAJIB.filter(f => !(f in at))
  if (hilang.length) return empty('Kolom laporan Pra RO tidak lengkap. Tidak ditemukan: ' + hilang.map(f => COL[f]).join(', ') + '.')
  const apAt = AP.map(([l, a, b]) => [l, keys.indexOf(a), keys.indexOf(b)])

  const out = []
  const seen = new Map()
  let dilewati = 0
  let total = 0
  for (let i = h + (sub ? 2 : 1); i < rows.length; i++) {
    const r = rows[i] || []
    if (!r.some(x => cellStr(x))) continue
    total++
    const get = f => (f in at ? r[at[f]] : '')
    const pra = cellStr(get('pra'))
    const nama = cellStr(get('nama'))
    if (!pra || norm(pra) == 'no. pra ro' || !nama) { dilewati++; continue }
    const o = {}
    for (const f of Object.keys(COL)) o[f] = DATES.has(f) ? cellDate(get(f)) : f == 'qty' ? (cellNum(get(f)) ?? '') : cellStr(get(f))
    o.qty = o.qty === '' ? '' : String(o.qty)
    const ap = apAt.map(([l, a, b]) => [l, a >= 0 ? cellStr(r[a]) : '', b >= 0 ? cellDate(r[b]) : '']).filter(x => x[1] || x[2])
    o.ap = ap.length ? JSON.stringify(ap) : ''
    // Kunci baris: No. Pra RO + kode + nama; bila kembar di file, ditambah nomor urut supaya tidak saling menimpa
    const base = [pra, o.kode, nama].join('|')
    const n = (seen.get(base) || 0) + 1
    seen.set(base, n)
    o.id = n > 1 ? base + '#' + n : base
    o.pra = pra
    out.push(o)
  }
  return { rows: out, dilewati, total, err: '' }
}

// Baca file .xlsx/.xls/.csv -> hasil parseMonitor (sheet pertama yang memuat judul Pra RO)
export async function readMonitorFile(file) {
  const { readSheets } = await import('./qad')
  let sheets
  try {
    sheets = await readSheets(file)
  } catch {
    return empty('File tidak bisa dibaca. Pakai file .xlsx, .xls, atau .csv dari laporan asli.')
  }
  let r = null
  for (const sh of sheets) {
    const x = parseMonitor(sh.rows)
    if (!x.err) { r = x; break }
    r = r || x
  }
  if (!r) return empty('File kosong.')
  if (!r.err && !r.rows.length) r.err = 'Tidak ada baris data yang bisa dikirim di file ini.'
  return r
}

// Kelompokkan baris per No. Pra RO. Progress kelompok = tahap paling awal di antara barisnya (yang masih tertahan).
export function kelompok(rows) {
  const m = new Map()
  for (const x of rows) {
    let g = m.get(x.pra)
    if (!g) { g = { pra: x.pra, src: x.src, dept: x.dept, dso: x.dso, pemohon: x.pemohon, req: x.req, req_tgl: x.req_tgl, urgent: x.urgent, butuh: '', akhir: '', prog: x.prog, items: [] }; m.set(x.pra, g) }
    g.items.push(x)
    if (x.butuh && (!g.butuh || x.butuh < g.butuh)) g.butuh = x.butuh
    if (x.akhir && (!g.akhir || x.akhir < g.akhir)) g.akhir = x.akhir
    if (rankProgress(x.prog) < rankProgress(g.prog)) g.prog = x.prog
  }
  return [...m.values()]
}

// Urutan tampil: yang belum selesai dulu, lalu tanggal butuh terdekat, lalu No. Pra RO.
export const urut = (a, b) =>
  (norm(a.prog) == norm(SELESAI)) - (norm(b.prog) == norm(SELESAI)) ||
  (a.butuh || '9999').localeCompare(b.butuh || '9999') ||
  String(b.pra).localeCompare(String(a.pra), undefined, { numeric: true })

// Tahap terakhir yang sudah disetujui dari rantai persetujuan (JSON di kolom ap)
export function rantai(ap) {
  try {
    const a = JSON.parse(ap || '[]')
    return Array.isArray(a) ? a : []
  } catch {
    return []
  }
}
export const terakhir = ap => {
  const a = rantai(ap).filter(x => x[2])
  return a.length ? a[a.length - 1] : null
}
