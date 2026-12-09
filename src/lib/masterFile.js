import { readSheets } from './qad'
import { parseMasterRows } from './utils'

// Baca file Excel/CSV master item (.xlsx, .xls, .csv). Bila ada beberapa sheet, dipakai sheet dengan baris valid terbanyak.
// Hanya membaca dan menormalkan; pengecekan akhir tetap di aksi importMaster (klien dan server memakai cleanMaster yang sama).
export async function readMasterFile(file) {
  let sheets
  try {
    sheets = await readSheets(file)
  } catch (e) {
    return { err: 'File tidak bisa dibaca. Pastikan formatnya .xlsx, .xls atau .csv.' }
  }
  let best = null
  for (const s of sheets) {
    const rows = parseMasterRows(s.rows)
    const good = rows.filter(r => !r.err).length
    if (!best || good > best.good) best = { name: s.name, rows, good }
  }
  if (!best || !best.rows.length) return { err: 'Tidak ada data di file ini. Baris judul yang dikenali, mis. Part No, Description, UOM, Class, Lead Days.' }
  return { rows: best.rows, sheet: best.name }
}

// Templat Excel kosong dengan judul kolom yang dikenali parser, plus dua baris contoh.
export const TEMPLAT_MASTER = [
  ['Part No', 'Description', 'UOM', 'Class', 'Lead Days', 'Stock'],
  ['83010010006', 'AMPLAS NO 0', 'LB', 'BUFFER STOCK', 35, 120],
  ['83010010009', 'AMPLAS 1000', 'LB', 'KONSINYASI', 35, 0],
]
export async function unduhTemplatMaster() {
  const XLSX = await import('xlsx')
  const ws = XLSX.utils.aoa_to_sheet(TEMPLAT_MASTER)
  ws['!cols'] = [{ wch: 16 }, { wch: 32 }, { wch: 8 }, { wch: 18 }, { wch: 10 }, { wch: 10 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Master')
  XLSX.writeFile(wb, 'Templat-Master-Item.xlsx')
}
