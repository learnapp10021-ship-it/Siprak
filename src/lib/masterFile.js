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
