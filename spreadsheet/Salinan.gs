// NRB: salinan data otomatis ke Google Spreadsheet untuk SATU plant, diperbarui tiap jam.
// Skrip ini dibuat dari aplikasi: menu Penyimpanan > Salinan ke Spreadsheet. Semua isian di bawah sudah terisi dari sana.
// Cara pasang: pilih fungsi "pasang" di atas, tekan Run, lalu beri izin.
const KUNCI = '__KUNCI__' // hanya bisa membaca data plant ini; jangan dibagikan
const URL_DB = '__URL_DB__'
const KEY_DB = '__KEY_DB__'
const FILE = '__FILE__' // ID Spreadsheet tujuan; kosong = dibuatkan file baru
const PILIHAN = '__PILIHAN__'.split(',') // lembar yang disalin

const ZONA = 'Asia/Jakarta'
// Riwayat: baris yang sudah tidak ada di aplikasi TETAP disimpan dan diberi tanda, jadi Spreadsheet menjadi arsip jangka panjang.
// Lembar lain adalah potret keadaan terbaru.
const SEMUA = [
  { n: 'Request', versi: ['transaksi', 'katalog'], riwayat: true },
  { n: 'Kedatangan', versi: ['transaksi', 'katalog'], riwayat: true },
  { n: 'Serah terima', versi: ['transaksi', 'katalog'], riwayat: true },
  { n: 'Monitoring', versi: ['monitoring'] },
  { n: 'Katalog', versi: ['katalog'] },
  { n: 'Pemohon', versi: ['transaksi'] },
  { n: 'Pengguna', versi: ['transaksi'] },
]
const LEMBAR = SEMUA.filter(l => PILIHAN.indexOf(l.n) >= 0)
const KOLOM_TANDA = 'Catatan arsip'
const TANDA = 'Sudah tidak ada di aplikasi'

// Jalankan SEKALI. Aman diulang: file dan jadwal yang sudah ada dipakai lagi.
function pasang() {
  const hasil = salin()
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'salin').forEach(t => ScriptApp.deleteTrigger(t))
  ScriptApp.newTrigger('salin').timeBased().everyHours(1).create()
  console.log('Selesai. Salinan ' + hasil.nama + ' diperbarui otomatis tiap jam: ' + hasil.url)
}

// Dipanggil jadwal tiap jam. Hanya bagian yang berubah yang diunduh.
function salin() {
  const kunci = LockService.getScriptLock()
  if (!kunci.tryLock(30000)) throw new Error('Salinan lain masih berjalan. Coba lagi sebentar.')
  try {
    const P = PropertiesService.getScriptProperties()
    const plant = panggil_('nrb_salinan_versi', {})
    const ss = file_(P, plant)
    const galat = []
    LEMBAR.forEach(l => {
      const kode = 'v|' + ss.getId() + '|' + plant.kode + '|' + l.n
      const versi = l.versi.map(v => plant.versi[v]).join('/')
      const sudah = P.getProperty(kode)
      if (sudah === versi && ss.getSheetByName(l.n)) return
      try {
        tulis_(ss, l, panggil_('nrb_salinan', { p_lembar: l.n }), !!sudah)
        P.setProperty(kode, versi) // hanya setelah berhasil; bila gagal, dicoba lagi pada jam berikutnya
      } catch (e) { galat.push(l.n + ': ' + e.message) }
    })
    info_(ss, plant, galat)
    panggil_('nrb_salinan_lapor', { p_url: ss.getUrl(), p_status: galat.length ? 'Gagal. ' + galat.join(' | ') : 'Berhasil' })
    if (galat.length) throw new Error('Sebagian salinan gagal. ' + galat.join(' | ')) // Google mengirim email ke pemilik skrip
    return { nama: plant.nama, url: ss.getUrl() }
  } finally { kunci.releaseLock() }
}

function panggil_(fungsi, isi) {
  const r = UrlFetchApp.fetch(URL_DB + '/rest/v1/rpc/' + fungsi, {
    method: 'post', contentType: 'application/json', headers: { apikey: KEY_DB },
    payload: JSON.stringify(Object.assign({ p_kunci: KUNCI }, isi)), muteHttpExceptions: true,
  })
  const teks = r.getContentText()
  if (r.getResponseCode() === 200 || r.getResponseCode() === 204) return teks ? JSON.parse(teks) : null
  if (/Kunci salinan salah/.test(teks)) throw new Error('Kunci sudah tidak berlaku. Buat skrip baru di aplikasi: menu Penyimpanan > Salinan ke Spreadsheet.')
  if (/Could not find the function/.test(teks)) throw new Error('Database belum dipasang. Jalankan pasang-3-plant.sql di Supabase.')
  throw new Error('Database menjawab ' + r.getResponseCode() + ': ' + teks.slice(0, 200))
}

function file_(P, plant) {
  const id = FILE || P.getProperty('file|' + plant.kode)
  if (id) return SpreadsheetApp.openById(id) // file terhapus: berhenti dengan galat, tidak diam-diam membuat arsip baru yang kosong
  const ss = SpreadsheetApp.create('NRB ' + plant.nama + ' - salinan data')
  ss.setSpreadsheetTimeZone(ZONA)
  P.setProperty('file|' + plant.kode, ss.getId())
  return ss
}

const nilai_ = (v, jenis) => {
  if (v === null || v === undefined || v === '') return ''
  if (jenis === 'n') return isFinite(v) ? Number(v) : String(v)
  if (jenis === 'd' && /^\d{4}-\d{2}-\d{2}/.test(v)) return Utilities.parseDate(String(v).slice(0, 10), ZONA, 'yyyy-MM-dd')
  const s = String(v)
  return s.charAt(0) === '=' ? "'" + s : s // teks biasa, tidak pernah dijalankan sebagai rumus
}

function tulis_(ss, l, data, pernah) {
  const judul = data.kolom.map(k => k[0]).concat(l.riwayat ? [KOLOM_TANDA] : [])
  const lebar = judul.length
  let baris = data.baris.map(b => b.map((v, i) => nilai_(v, data.kolom[i][1])).concat(l.riwayat ? [''] : []))
  const sh = ss.getSheetByName(l.n) || ss.insertSheet(l.n)
  const lama = Math.max(sh.getLastRow() - 1, 0)
  // File yang sudah ada: lembar lain yang kebetulan bernama sama tidak boleh tertimpa
  if (!pernah && sh.getLastRow() > 0 && sh.getRange(1, 1, 1, 2).getValues()[0].join('|') !== judul.slice(0, 2).join('|'))
    throw new Error('lembar "' + l.n + '" sudah berisi data lain. Ganti nama lembar itu, lalu jalankan lagi')
  if (l.riwayat && lama) {
    const ada = new Set(baris.map(b => String(b[0])))
    const kepala = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]
    const letak = judul.map(j => kepala.indexOf(j)) // dicocokkan lewat judul: aman bila susunan kolom berubah
    const arsip = sh.getRange(2, 1, lama, kepala.length).getValues()
      .filter(b => b[0] !== '' && !ada.has(String(b[0])))
      .map(b => letak.map((k, i) => (i === lebar - 1 ? TANDA : k < 0 ? '' : typeof b[k] === 'string' && b[k].charAt(0) === '=' ? "'" + b[k] : b[k])))
    baris = arsip.concat(baris)
  } else if (!l.riwayat && lama > 20 && !baris.length) {
    throw new Error('data dari database kosong, salinan lama dipertahankan')
  }
  const n = baris.length
  if (sh.getMaxColumns() < lebar) sh.insertColumnsAfter(sh.getMaxColumns(), lebar - sh.getMaxColumns())
  if (sh.getMaxRows() < n + 1) sh.insertRowsAfter(sh.getMaxRows(), n + 1 - sh.getMaxRows())
  sh.getRange(1, 1, 1, lebar).setValues([judul]).setFontWeight('bold').setBackground('#E8EEF7')
  if (n) {
    // format dulu, baru isi: kode seperti 000123 tetap utuh
    data.kolom.forEach((k, i) => sh.getRange(2, i + 1, n, 1).setNumberFormat(k[1] === 'd' ? 'dd mmm yyyy' : k[1] === 'n' ? '#,##0.##' : '@'))
    sh.getRange(2, 1, n, lebar).setValues(baris)
  }
  if (lama > n) sh.getRange(n + 2, 1, lama - n, Math.max(lebar, sh.getLastColumn())).clearContent()
  sh.setFrozenRows(1)
}

function info_(ss, plant, galat) {
  const sh = ss.getSheetByName('Info NRB') || ss.insertSheet('Info NRB', 0)
  sh.getRange(1, 1, 5, 2).setValues([
    ['Salinan data NRB', plant.nama],
    ['Terakhir diperiksa', Utilities.formatDate(new Date(), ZONA, 'dd-MM-yyyy HH:mm') + ' WIB'],
    ['Status', galat.length ? 'GAGAL: ' + galat.join(' | ') : 'Berhasil'],
    ['Cara pakai', 'File ini diisi otomatis tiap jam. Ubah data di aplikasi, bukan di sini: perubahan di lembar data akan tertimpa.'],
    ['Laporan sendiri', 'Buat lembar baru untuk pivot atau rumus. Lembar buatan sendiri tidak disentuh.'],
  ])
  ;['Sheet1', 'Lembar1', 'Sheet 1'].forEach(x => { const s = ss.getSheetByName(x); if (s && ss.getSheets().length > 1 && s.getLastRow() === 0) ss.deleteSheet(s) })
}
