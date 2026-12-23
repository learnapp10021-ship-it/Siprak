// Kunci pencocokan SRL <-> laporan Pra RO. Hanya perapian yang tidak bisa mengubah arti: spasi, huruf besar, awalan "SRL"
export const kunciSrl = v => String(v ?? '').trim().toUpperCase().replace(/\s+/g, '').replace(/^SRL[-.:]?(?=\d+$)/, '')
export const kunciKode = v => String(v ?? '').trim().toUpperCase()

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

// Stempel waktu "2026-12-09T14:32" (atau dengan spasi) -> "9 Des 2026, 14.32"; kosong/tidak valid -> ""
export const tglJam = at => {
  const s = String(at || '').replace(' ', 'T')
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) ? `${+s.slice(8, 10)} ${BLN[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}, ${s.slice(11, 13)}.${s.slice(14, 16)}` : ''
}
// Menit -> teks relatif: "baru saja", "12 menit lalu", "3 jam lalu", "2 hari lalu"
export const lalu = m => {
  if (!Number.isFinite(m)) return ''
  if (m < 1) return 'baru saja'
  if (m < 60) return Math.floor(m) + ' menit lalu'
  if (m < 1440) return Math.floor(m / 60) + ' jam lalu'
  return Math.floor(m / 1440) + ' hari lalu'
}
// Waktu impor stock terakhir = stempel `at` terbaru di master (diisi hanya oleh importMaster)
export const stokTerakhir = M => M.reduce((a, m) => { const t = String(m.at || '').replace(' ', 'T'); return t > a ? t : a }, '')

// Gabungkan tabel stok (db.ST) ke baris master untuk ditampilkan. Bila master juga punya stok (impor lewat aplikasi),
// yang stempel waktunya lebih baru yang dipakai. Hasilnya hanya untuk tampilan, tidak ditulis balik.
export const gabungStok = (M, ST) => {
  if (!ST || !ST.length) return M
  const by = new Map(ST.map(s => [s.k, s]))
  const waktu = x => String(x || '').replace(' ', 'T')
  return M.map(m => {
    const s = by.get(m.k)
    if (!s || String(s.stok ?? '') === '') return m
    if (String(m.stok ?? '') !== '' && waktu(m.at) > waktu(s.at)) return m
    return { ...m, stok: String(s.stok), at: waktu(s.at) > waktu(m.at) ? s.at : m.at }
  })
}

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
  let err = ''
  if (!k) err = 'Kode kosong'
  else if (!n) err = 'Nama kosong'
  else if (!sat) err = 'Satuan kosong'
  else if (!/^\d+$/.test(lead)) err = 'Lead time harus angka hari'
  else if (!flagOk(bufV)) err = 'Buffer harus 1/0 atau Ya/Tidak (nilai "' + String(bufV).trim() + '" tidak dikenal)'
  else if (!flagOk(konsV)) err = 'Konsinyasi harus 1/0 atau Ya/Tidak (nilai "' + String(konsV).trim() + '" tidak dikenal)'
  const out = { k, n, sat, buf: flag(bufV), kons: flag(konsV), lead, cls, err }
  // Stok dan Dept hanya diikutkan bila diisi, supaya impor tanpa kolom itu tidak mengosongkan data lama
  const stok = String(r.stok ?? '').trim()
  if (stok) {
    // "1.250" bisa berarti 1250 atau 1,25: ditolak, jangan ditebak
    if (/^-?\d{1,3}\.\d{3}$/.test(stok) || !/^-?\d+([.,]\d+)?$/.test(stok)) out.err = out.err || 'Stok harus angka tanpa pemisah ribuan'
    out.stok = stok.replace(',', '.')
  }
  const dept = String(r.dept ?? '').trim()
  if (dept) out.dept = dept
  return out
}
// Pemohon (orang yang butuh barang) dalam satu akun User bersama. Tabel pemohon: id, n, dept, aktif ('1'/'0').
// aktif kosong dianggap aktif; hanya '0' yang menonaktifkan.
export const pmAktif = p => !!p && String(p.aktif == null ? '1' : p.aktif).trim() !== '0'
// Kunci pembanding ID pemohon: tanpa beda huruf besar/kecil dan spasi ganda
export const pmKey = id => String(id == null ? '' : id).trim().replace(/\s+/g, ' ').toLowerCase()
export const samaDept = (a, b) => pmKey(a) === pmKey(b)
export function cleanPemohon(r) {
  const id = String(r.id == null ? '' : r.id).trim().replace(/\s+/g, ' ')
  const n = String(r.n == null ? '' : r.n).trim().replace(/\s+/g, ' ')
  let err = ''
  if (!id) err = 'ID kosong'
  else if (id.length > 30) err = 'ID maksimal 30 karakter'
  else if (!n) err = 'Nama kosong'
  else if (n.length > 80) err = 'Nama maksimal 80 huruf'
  return { id, n, err }
}
// Judul kolom yang dikenali; tanpa judul, urutan kolom: ID | Nama
const HDR_PM = {
  id: ['id', 'nik', 'no', 'no.', 'no id', 'id pemohon', 'nomor', 'kode', 'nomor induk', 'no induk'],
  n: ['nama', 'name', 'nama pemohon', 'nama lengkap', 'nama karyawan'],
}
// Tempel dari Excel (kolom: ID, Nama). Pemisah: tab, ; | atau koma. Baris judul dikenali otomatis.
export function parsePemohon(text) {
  // Awal baris tidak dipangkas: sel ID yang kosong (baris diawali tab) harus tetap terbaca sebagai ID kosong
  const lines = String(text || '').split(/\r?\n/).filter(l => l.trim())
  if (!lines.length) return []
  const sep = [/\t/, /;/, /\|/, /,/].find(re => re.test(lines[0])) || /\t/
  return parsePemohonRows(lines.map(l => l.split(sep).map(c => c.trim().replace(/^"|"$/g, ''))))
}
export function parsePemohonRows(rows0) {
  const rows = rows0.filter(r => r.some(c => String(c ?? '').trim() !== '')).map(r => r.map(c => String(c ?? '').trim()))
  if (!rows.length) return []
  const h = rows[0].map(c => c.toLowerCase().replace(/\s+/g, ' '))
  const ci = h.findIndex(c => HDR_PM.id.includes(c))
  const cn = h.findIndex(c => HDR_PM.n.includes(c))
  if (ci >= 0 && cn >= 0 && ci !== cn) return rows.slice(1).map(c => cleanPemohon({ id: c[ci], n: c[cn] }))
  return rows.map(c => cleanPemohon({ id: c[0], n: c[1] }))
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
  stok: ['stok', 'stock', 'qty on hand', 'on hand', 'qty oh', 'sisa stok', 'saldo'],
  dept: ['dept', 'department', 'departemen'],
}
export function parseMaster(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  if (!lines.length) return []
  const sep = [/\t/, /;/, /\|/, /,/].find(re => re.test(lines[0])) || /\t/
  return parseMasterRows(lines.map(l => l.split(sep).map(c => c.trim().replace(/^"|"$/g, ''))))
}
// Inti parser: array baris (tiap baris = array sel teks). Dipakai tempel teks dan file Excel.
export function parseMasterRows(rows0) {
  const rows = rows0.filter(r => r.some(c => String(c ?? '').trim() !== '')).map(r => r.map(c => String(c ?? '').trim()))
  if (!rows.length) return []
  // Baris judul dengan nama kolom dikenali (mis. Part No, Description, UOM, Class, Lead Days): petakan per nama kolom
  const h = rows[0].map(c => c.toLowerCase().replace(/\s+/g, ' '))
  const col = {}
  Object.entries(HDR).forEach(([f, names]) => { const i = h.findIndex(c => names.includes(c)); if (i >= 0) col[f] = i })
  if ('k' in col && 'n' in col && 'sat' in col) {
    return rows.slice(1).map(c => cleanMaster(Object.fromEntries(Object.keys(HDR).map(f => [f, f in col ? c[col[f]] : '']))))
  }
  if (/^(kode|code|item)/i.test(rows[0][0]) && !/^[A-Z]{2,}-?\d/.test(rows[0][0])) rows.shift()
  return rows.map(c => cleanMaster({ k: c[0], n: c[1], sat: c[2], buf: c[3], kons: c[4], lead: c[5], cls: c[6] }))
}
