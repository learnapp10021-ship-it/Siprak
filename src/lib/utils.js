// Parser tabel teks "a|b|c" -> array objek
export const T = (s, k) =>
  s.trim().split('\n').map(l => Object.fromEntries(l.split('|').map((v, i) => [k[i], v])))

// Nomor WhatsApp: normalisasi ke 628xxxxxxxxx, kosong jika tidak valid
export const wa = s => {
  let d = String(s || '').replace(/\D/g, '')
  if (d.startsWith('0')) d = '62' + d.slice(1)
  return /^628\d{8,11}$/.test(d) ? d : ''
}
export const disp = d => (d ? '0' + d.slice(2) : '')

const pad = n => String(n).padStart(2, '0')
// Tanggal lokal (bukan UTC) supaya tidak mundur sehari di zona Asia/Jakarta
export const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export const nowStr = () => {
  const d = new Date()
  return `${todayStr()}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
// "Hari ini" dihitung saat dimuat, lalu disegarkan lewat refreshToday(): tab/PWA di HP sering terbuka
// melewati tengah malam, dan tanpa penyegaran status "terlambat" serta tanggal minimum jadi salah.
// (Di Apps Script setiap permintaan adalah eksekusi baru, jadi nilainya selalu segar.)
export let TODAY = todayStr()
// Mengembalikan true bila hari berganti sejak pemuatan/penyegaran terakhir.
export const refreshToday = () => {
  const t = todayStr()
  if (t === TODAY) return false
  TODAY = t
  return true
}

const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
// Format tanggal pendek Indonesia, tanpa Intl supaya sama di browser dan Google Apps Script
export const D = d => (d ? +d.slice(8, 10) + ' ' + BLN[+d.slice(5, 7) - 1] : 'belum diisi')

// "2026-11" -> "Nov 2026"
export const monthLabel = ym => (ym ? BLN[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4) : '')

export const days = d =>
  Math.max(0, Math.round((Date.parse(TODAY) - Date.parse(d.slice(0, 10))) / 864e5))
export const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
export const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10)
export const sum = (a, f) => a.reduce((s, x) => s + +f(x), 0)
export const f1 = x => (x == null ? '-' : String(Math.round(x * 10) / 10).replace('.', ','))
export const avg = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null)

// ID unik berikutnya, berdasarkan nomor terbesar yang ada (bukan jumlah baris).
// Di server dipanggil di dalam lock atas data terbaru, sehingga tidak pernah bentrok.
export const nextId = (rows, prefix, key = 'id') => {
  let m = 0
  for (const r of rows) {
    const s = String(r[key] == null ? '' : r[key])
    if (s.startsWith(prefix)) {
      const n = parseInt(s.slice(prefix.length), 10)
      if (n > m) m = n
    }
  }
  return prefix + String(m + 1).padStart(3, '0')
}

// Selisih menit antara sekarang dan sebuah stempel waktu (Infinity jika kosong)
export const minsAgo = at => {
  const t = at ? Date.parse(at) : NaN
  return isNaN(t) ? Infinity : (Date.parse(nowStr()) - t) / 6e4
}

// Master item: normalisasi dan parser tempel dari Excel/CSV.
const FLAG_ON = /^(1|y|ya|yes|true|buffer|konsinyasi)$/i
const FLAG_OFF = /^(0|n|no|tidak|false|-|non buffer|non konsinyasi)?$/i
export const flag = v => (FLAG_ON.test(String(v ?? '').trim()) ? '1' : '0')
// Nilai selain Ya/Tidak/1/0 (mis. "2", "x", salah ketik) ditolak, jangan diam-diam dianggap 0
const flagOk = v => { const t = String(v ?? '').trim(); return FLAG_ON.test(t) || FLAG_OFF.test(t) }
// Item baru yang belum punya article number memakai kode sementara NEW-0001, NEW-0002, dst.
export const isBaru = k => /^NEW-\d+$/.test(String(k == null ? '' : k))
// Jenis stok dari kolom Class (Stock_Sparepart): buffer / non buffer + konsinyasi.
export const bufDariClass = c => {
  const t = String(c || '').trim().toUpperCase()
  return { buf: /^BUFFER STOCK/.test(t) || t === 'KONSINYASI' ? '1' : '0', kons: t === 'KONSINYASI' ? '1' : '0' }
}
export function cleanMaster(r) {
  const k = String(r.k || '').trim().toUpperCase().replace(/\s+/g, '-')
  const n = String(r.n || '').trim()
  const sat = String(r.sat || '').trim()
  const cls = String(r.cls || '').trim().toUpperCase()
  const lead = r.lead === '' || r.lead == null ? '3' : String(r.lead).trim()
  // Kolom Buffer/Konsinyasi kosong tetapi Class ada: turunkan dari Class
  const dr = cls ? bufDariClass(cls) : null
  const bufV = dr && String(r.buf ?? '').trim() === '' ? dr.buf : r.buf
  const konsV = dr && String(r.kons ?? '').trim() === '' ? dr.kons : r.kons
  // Stok (opsional): kosong = tidak diubah. Angka Excel dibulatkan 4 desimal agar tidak muncul 0.30000000000000004.
  const stokRaw = r.stok == null ? '' : String(r.stok).trim()
  const stokN = Number(stokRaw.replace(',', '.'))
  let err = ''
  if (!k) err = 'Kode kosong'
  else if (!n) err = 'Nama kosong'
  else if (!sat) err = 'Satuan kosong'
  else if (!/^\d+$/.test(lead)) err = 'Lead time harus angka hari'
  else if (!flagOk(bufV)) err = 'Buffer harus 1/0 atau Ya/Tidak (nilai "' + String(bufV).trim() + '" tidak dikenal)'
  else if (!flagOk(konsV)) err = 'Konsinyasi harus 1/0 atau Ya/Tidak (nilai "' + String(konsV).trim() + '" tidak dikenal)'
  else if (stokRaw !== '' && !/^-?\d+([.,]\d+)?$/.test(stokRaw)) err = 'Stok harus angka (nilai "' + stokRaw + '" tidak dikenal)'
  // stok hanya ikut bila diisi, supaya mengubah item lewat form tidak menghapus stok hasil impor
  return { k, n, sat, buf: flag(bufV), kons: flag(konsV), lead, cls, ...(stokRaw !== '' && !err ? { stok: String(Math.round(stokN * 1e4) / 1e4) } : {}), err }
}

// Stok per item: master.stok (angka sebagai teks) dan master.stok_at (waktu impor stok yang mengisinya, YYYY-MM-DDTHH:mm).
// Dalam rentang ini sejak impor stok terakhir, impor ulang biasanya tidak perlu dan dialog impor memberi peringatan.
export const STOK_BARU_MENIT = 60
export const stokTerbaru = M => (M || []).reduce((m, x) => (x.stok_at && x.stok_at > m ? x.stok_at : m), '')
export const adaStok = m => m && m.stok != null && String(m.stok).trim() !== ''
export const fmtQty = v => (v == null || v === '' ? '—' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 4 }))
// "2026-12-09T12:40" -> "9 Des 2026, 12:40"
export const fmtWaktu = at => (at ? +at.slice(8, 10) + ' ' + BLN[+at.slice(5, 7) - 1] + ' ' + at.slice(0, 4) + ', ' + at.slice(11, 16) : '')
// Selisih dari sekarang dalam kata: "baru saja", "12 menit lalu", "3 jam lalu", "2 hari lalu"
export const agoLabel = at => {
  const m = minsAgo(at)
  if (!isFinite(m)) return ''
  if (m < 1) return 'baru saja'
  if (m < 60) return Math.floor(m) + ' menit lalu'
  if (m < 1440) return Math.floor(m / 60) + ' jam lalu'
  return Math.floor(m / 1440) + ' hari lalu'
}
// Urutan kolom: Kode | Nama | Satuan | Buffer | Konsinyasi | Lead time (hari). Pemisah: tab, ; | atau koma.
const HDR = {
  k: ['kode', 'code', 'item', 'part no', 'part number', 'article', 'article number', 'item number'],
  n: ['nama', 'name', 'description', 'deskripsi', 'nama item'],
  sat: ['satuan', 'uom', 'um', 'unit', 'unit of measure'],
  buf: ['buffer'],
  kons: ['konsinyasi'],
  lead: ['lead', 'lead time', 'lead days', 'lead time (hari)'],
  cls: ['class', 'kelas', 'jenis'],
  stok: ['stock', 'stok', 'qty', 'qty on hand', 'on hand', 'onhand', 'qoh', 'saldo', 'stock on hand', 'stok akhir'],
}
// Dari baris-baris sel (array of array; sel boleh angka dari Excel). Baris judul dicari di 10 baris pertama,
// jadi file Excel yang diawali judul laporan/baris kosong tetap terbaca.
export function parseMasterRows(input) {
  const cell = v => String(v == null ? '' : v).trim()
  const rows = (input || []).map(r => (Array.isArray(r) ? r : []).map(cell)).filter(r => r.some(Boolean))
  if (!rows.length) return []
  // Baris judul dengan nama kolom dikenali (mis. Part No, Description, UOM, Class, Lead Days): petakan per nama kolom
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const h = rows[i].map(c => c.toLowerCase().replace(/\s+/g, ' '))
    const col = {}
    Object.entries(HDR).forEach(([f, names]) => { const j = h.findIndex(c => names.includes(c)); if (j >= 0) col[f] = j })
    if ('k' in col && 'n' in col && 'sat' in col) {
      return rows.slice(i + 1).map(c => cleanMaster(Object.fromEntries(Object.keys(HDR).map(f => [f, f in col ? c[col[f]] : '']))))
    }
  }
  if (/^(kode|code|item)/i.test(rows[0][0]) && !/^[A-Z]{2,}-?\d/.test(rows[0][0])) rows.shift()
  return rows.map(c => cleanMaster({ k: c[0], n: c[1], sat: c[2], buf: c[3], kons: c[4], lead: c[5], cls: c[6], stok: c[7] }))
}
export function parseMaster(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  if (!lines.length) return []
  const sep = [/\t/, /;/, /\|/, /,/].find(re => re.test(lines[0])) || /\t/
  return parseMasterRows(lines.map(l => l.split(sep).map(c => c.trim().replace(/^"|"$/g, ''))))
}
