// Pembaca laporan QAD / ERO untuk unggahan kedatangan dan serah terima.
// HANYA membaca file dan memetakan kolom. Pencocokan, pembagian jatah, anti-ganda, dan status ada di SERVER (rpc).
export const MAX_ROWS = 3000

const BULAN = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 }
const pad = n => String(n).padStart(2, '0')

export const norm = s => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

// Teks sel. Angka tidak boleh berubah jadi notasi ilmiah (kode item panjang) dan tidak mendapat ".0".
export function cellStr(v) {
  if (v == null) return ''
  if (typeof v === 'number') return Number.isFinite(v) ? (Number.isInteger(v) ? v.toFixed(0) : String(v)) : ''
  if (v instanceof Date) return ''
  return String(v).replace(/\s+/g, ' ').trim()
}

export function cellNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  let s = cellStr(v).replace(/\s/g, '')
  if (!s) return null
  const neg = /^\(.*\)$/.test(s)
  s = s.replace(/^\(|\)$/g, '')
  if (!/^[+-]?[\d.,]+$/.test(s)) return null
  const dot = s.lastIndexOf('.')
  const com = s.lastIndexOf(',')
  if (dot >= 0 && com >= 0) s = dot > com ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.')
  else if (com >= 0) s = /^[+-]?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.')
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '')
  const n = Number(s)
  return Number.isFinite(n) ? (neg ? -n : n) : null
}

const iso = (y, m, d) => {
  if (y < 100) y += 2000
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() == y && t.getUTCMonth() == m - 1 && t.getUTCDate() == d ? `${y}-${pad(m)}-${pad(d)}` : ''
}

// Tanggal -> 'YYYY-MM-DD' tanpa pengaruh zona waktu. Menerima nomor seri Excel, Date, teks ISO, dd/mm/yyyy, dd-Mon-yy.
export function cellDate(v) {
  if (v instanceof Date) return Number.isNaN(+v) ? '' : iso(v.getFullYear(), v.getMonth() + 1, v.getDate())
  if (typeof v === 'number') {
    if (!(v >= 20000 && v < 80000)) return ''
    const t = new Date(Math.round((Math.floor(v) - 25569) * 86400e3))
    return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
  }
  const s = cellStr(v)
  if (!s) return ''
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/)
  if (m) return iso(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:[ T].*)?$/)
  if (m) {
    const a = +m[1]
    const b = +m[2]
    return b > 12 && a <= 12 ? iso(+m[3], a, b) : iso(+m[3], b, a) // default dd/mm/yyyy (Indonesia)
  }
  m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3,})[ ,-]*(\d{2}|\d{4})$/)
  if (m && BULAN[m[2].slice(0, 3).toLowerCase()]) return iso(+m[3], BULAN[m[2].slice(0, 3).toLowerCase()], +m[1])
  if (/^\d+(\.\d+)?$/.test(s)) return cellDate(Number(s))
  return ''
}

const KEDATANGAN = {
  item: [['item number'], true],
  qty: [['receipt quantity'], true],
  tgl: [['receipt date'], true],
  po: [['purchase order'], true],
  line: [['line'], true],
  receiver: [['receiver'], true],
  sj: [['no sj']],
  supplier: [['sort name']],
  uom: [['unit of measure']],
  site: [['site']],
  desc: [['item description']],
}
const SERAH = {
  srl: [['srl'], true],
  kode: [['kode'], true],
  tgl: [['tgl', 'tanggal'], true],
  qty: [['qty'], true],
  desc: [['nama']],
}
const headerSpec = d => {
  const out = {}
  for (const [k, [names, req]] of Object.entries(d)) out[k] = names
  return out
}
// Cari baris judul kolom (dalam 40 baris pertama) yang memuat semua kolom wajib. Kembalikan { at, col } atau null.
const findHdr = (rows, d) => {
  const spec = headerSpec(d)
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const cells = (rows[i] || []).map(norm)
    const col = {}
    for (const [k, names] of Object.entries(spec)) {
      const j = cells.findIndex(c => names.includes(c))
      if (j >= 0) col[k] = j
    }
    if (Object.entries(d).every(([k, [, req]]) => !req || k in col)) return { at: i, col }
  }
  return null
}
const missing = (rows, d) => {
  // kolom wajib yang tidak ditemukan pada baris judul terbaik, untuk pesan galat
  const spec = headerSpec(d)
  let best = null
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const cells = (rows[i] || []).map(norm)
    const have = Object.entries(spec).filter(([, names]) => cells.some(c => names.includes(c))).length
    if (!best || have > best.have) best = { have, cells }
  }
  return Object.entries(d)
    .filter(([k, [names, req]]) => req && !(best && best.cells.some(c => names.includes(c))))
    .map(([, [names]]) => names[0])
}

const empty = (err = '') => ({ rows: [], dilewati: 0, total: 0, err })

// rows = array-of-array (baris sheet apa adanya).
export function parseKedatangan(rows) {
  const h = findHdr(rows, KEDATANGAN)
  if (!h) return empty('Kolom laporan QAD tidak lengkap. Tidak ditemukan: ' + (missing(rows, KEDATANGAN).join(', ') || 'baris judul') + '. Pastikan memakai laporan "Receipt PO Transactions" (sheet Data).')
  const { col: c } = h
  const get = (r, k) => (k in c ? r[c[k]] : '')
  const out = []
  let dilewati = 0
  let total = 0
  for (let i = h.at + 1; i < rows.length; i++) {
    const r = rows[i] || []
    if (!r.some(x => cellStr(x))) continue
    total++
    const item = cellStr(get(r, 'item'))
    if (!item || norm(item) == 'item number') { dilewati++; continue }
    const receiver = cellStr(get(r, 'receiver'))
    const po = cellStr(get(r, 'po'))
    const line = cellStr(get(r, 'line'))
    out.push({
      ref: `${receiver}|${po}|${line}`,
      item,
      qty: cellNum(get(r, 'qty')),
      tgl: cellDate(get(r, 'tgl')),
      po,
      line,
      receiver,
      sj: cellStr(get(r, 'sj')),
      supplier: cellStr(get(r, 'supplier')),
      uom: cellStr(get(r, 'uom')),
      site: cellStr(get(r, 'site')),
      desc: cellStr(get(r, 'desc')),
    })
  }
  return { rows: out, dilewati, total, err: '' }
}

export function parseSerah(rows) {
  const h = findHdr(rows, SERAH)
  if (!h) return empty('Kolom laporan pengeluaran tidak lengkap. Tidak ditemukan: ' + (missing(rows, SERAH).join(', ') || 'baris judul') + '. Pastikan memakai laporan pengeluaran per SRL.')
  const { col: c } = h
  const get = (r, k) => (k in c ? r[c[k]] : '')
  const out = []
  let dilewati = 0
  let total = 0
  for (let i = h.at + 1; i < rows.length; i++) {
    const r = rows[i] || []
    if (!r.some(x => cellStr(x))) continue
    total++
    const srl = cellStr(get(r, 'srl'))
    const kode = cellStr(get(r, 'kode'))
    // judul grup, SUB TOTAL, GRAND TOTAL, dan judul kolom yang berulang: SRL atau Kode kosong
    if (!srl || !kode || /total/i.test(srl) || /total/i.test(kode) || norm(srl) == 'srl') { dilewati++; continue }
    out.push({ srl, kode, tgl: cellDate(get(r, 'tgl')), qty: cellNum(get(r, 'qty')), desc: cellStr(get(r, 'desc')) })
  }
  return { rows: out, dilewati, total, err: '' }
}

export const PARSERS = {
  kedatangan: { parse: parseKedatangan, sheet: 'Data' },
  serah: { parse: parseSerah, sheet: '' },
}

// Baca file .xlsx/.xls/.csv -> daftar sheet [{ name, rows }] (array-of-array), sheet pilihan dulu. SheetJS dimuat saat dibutuhkan.
export async function readSheets(file, preferSheet = '') {
  const XLSX = await import('xlsx')
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array', raw: true })
  const names = [...(wb.SheetNames || [])].sort((a, b) => (norm(b) == norm(preferSheet) && preferSheet ? 1 : 0) - (norm(a) == norm(preferSheet) && preferSheet ? 1 : 0))
  return names.map(name => ({ name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false }) }))
}

export async function readQadFile(file, kind) {
  const p = PARSERS[kind]
  if (!p) throw new Error('Jenis unggahan tidak dikenal.')
  let sheets
  try {
    sheets = await readSheets(file, p.sheet)
  } catch {
    return empty('File tidak bisa dibaca. Pakai file .xlsx, .xls, atau .csv dari laporan asli.')
  }
  // sheet pertama yang memuat judul kolom laporan; bila tidak ada, laporkan galat sheet pilihan
  let r = null
  for (const sh of sheets) {
    const x = p.parse(sh.rows)
    if (!x.err) { r = x; break }
    r = r || x
  }
  if (!r) return empty('File kosong.')
  if (!r.err && !r.rows.length) r.err = 'Tidak ada baris data yang bisa dikirim di file ini.'
  if (!r.err && r.rows.length > MAX_ROWS) r.err = `File berisi ${r.rows.length} baris. Maksimal ${MAX_ROWS} baris per unggahan; bagi file menjadi beberapa bagian.`
  return r
}

// Tampilan status dari server: label Indonesia + warna (kelas t-*) yang sudah ada di design system.
export const STATUS = {
  dicatat: ['Dicatat', 't-ok'],
  sebagian: ['Sebagian', 't-info'],
  menunggu_validasi: ['Menunggu validasi', 't-warn'],
  menunggu_kedatangan: ['Menunggu kedatangan', 't-warn'],
  belum_divalidasi: ['Belum divalidasi', 't-warn'],
  kelebihan: ['Kelebihan', 't-vio'],
  bukan_nrb: ['Bukan NRB', 't-gray'],
  sudah_diproses: ['Sudah diproses', 't-gray'],
  berbeda_dari_tercatat: ['Berbeda dari tercatat', 't-bad'],
  lebih_kecil_dari_tercatat: ['Lebih kecil dari tercatat', 't-bad'],
  tidak_ditemukan: ['Tidak ditemukan', 't-bad'],
  tidak_valid: ['Tidak valid', 't-bad'],
}
export const statusOf = s => STATUS[s] || [String(s || '-').replace(/_/g, ' '), 't-gray']
