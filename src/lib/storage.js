// Penyimpanan database dan backup: ambang peringatan, format ukuran, dan pembuatan file backup Excel.
// Pengambilan angka dan hak akses ada di SERVER (rpc nrb_db_usage / nrb_backup_now); modul ini hanya menafsirkan dan membuat file.
export const MB = 1048576
export const WARN_PCT = 70 // kuning
export const BAD_PCT = 90 // merah

export const isAdminSys = role => role === 'Admin Warehouse' || role === 'Admin Dept'

export function fmtBytes(b) {
  const n = Math.max(0, +b || 0)
  if (n >= 1073741824) return (n / 1073741824).toFixed(2).replace('.', ',') + ' GB'
  if (n >= 100 * MB) return Math.round(n / MB) + ' MB'
  if (n >= MB) return (n / MB).toFixed(1).replace('.', ',') + ' MB'
  return Math.round(n / 1024) + ' KB'
}

// u = { bytes, limit } dari server. level: 'ok' | 'warn' | 'bad'
export function statusOf(u) {
  const limit = +(u && u.limit) || 0
  const bytes = +(u && u.bytes) || 0
  const pct = limit > 0 ? (bytes / limit) * 100 : 0
  return { pct, pctText: pct >= 10 ? Math.round(pct) + '%' : pct.toFixed(1).replace('.', ',') + '%', sisa: Math.max(0, limit - bytes), level: pct >= BAD_PCT ? 'bad' : pct >= WARN_PCT ? 'warn' : 'ok' }
}

const pad = n => String(n).padStart(2, '0')
export const backupName = (d = new Date()) => `siprak-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.xlsx`

// Backup otomatis di perangkat saat merah: paling sering sekali per 24 jam per perangkat.
export const AUTO_KEY = 'siprak.autobackup'
export function perluAutoBackup(last, now = Date.now()) {
  const t = +last
  return !Number.isFinite(t) || t <= 0 || now - t >= 24 * 3600e3
}

const CELL_MAX = 32000 // batas sel Excel 32767 karakter
const sheetName = (s, used) => {
  let n = String(s).replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Sheet'
  let i = 2
  while (used.has(n.toLowerCase())) n = n.slice(0, 28) + '_' + i++
  used.add(n.toLowerCase())
  return n
}

// tables = { namaTabel: [baris, ...] } -> byte file .xlsx (satu sheet per tabel, semua kolom ikut)
export async function buildBackup(tables) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const used = new Set()
  for (const [name, rows] of Object.entries(tables)) {
    const cols = []
    const seen = new Set()
    for (const r of rows) for (const c of Object.keys(r)) if (!seen.has(c)) { seen.add(c); cols.push(c) }
    const aoa = [cols, ...rows.map(r => cols.map(c => (r[c] == null ? '' : String(r[c]).slice(0, CELL_MAX))))]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sheetName(name, used))
  }
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
}

// Template Excel impor pemohon: sheet "Pemohon" (judul ID, Nama) dan sheet "Petunjuk" (dilewati saat impor).
export async function buildTemplatePemohon() {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet([['ID', 'Nama']])
  ws['!cols'] = [{ wch: 18 }, { wch: 36 }]
  XLSX.utils.book_append_sheet(wb, ws, 'Pemohon')
  const info = [
    ['Petunjuk impor pemohon'],
    ['1. Isi sheet "Pemohon" mulai baris 2: satu pemohon per baris. Jangan ubah judul kolom (ID, Nama).'],
    ['2. ID unik per orang, maksimal 30 karakter (mis. NIK atau MT-007). Nama maksimal 80 huruf. Bila ID angka berawalan 0, format kolom ID sebagai Teks dulu.'],
    ['3. ID yang sudah ada: namanya diperbarui dan pemohon diaktifkan kembali bila nonaktif.'],
    ['4. ID tidak boleh sama dengan ID akun pengguna.'],
    ['5. Maksimal 3000 baris sekali impor. Simpan sebagai .xlsx lalu pilih di menu Pemohon > Impor.'],
    [''],
    ['Contoh isi:'],
    ['MT-007', 'Gunawan Setiadi'],
    ['MT-008', 'Hendri Saputra'],
  ]
  const wi = XLSX.utils.aoa_to_sheet(info)
  wi['!cols'] = [{ wch: 100 }, { wch: 24 }]
  XLSX.utils.book_append_sheet(wb, wi, 'Petunjuk')
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
}

export function downloadBytes(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

// Ekspor semua tabel lewat api.exportAll lalu unduh sebagai .xlsx. Mengembalikan { nama, tabel, baris }.
export async function unduhBackup(api) {
  const tables = await api.exportAll()
  const bytes = await buildBackup(tables)
  const nama = backupName()
  downloadBytes(bytes, nama)
  return { nama, tabel: Object.keys(tables).length, baris: Object.values(tables).reduce((a, r) => a + r.length, 0) }
}
