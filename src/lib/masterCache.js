// Cache baris tabel master (bisa 6.000+ baris) di perangkat, berkunci `mver` dari tabel meta.
// Tujuan: master tidak diunduh ulang selama mver tidak berubah. Cache hanya mempercepat; sumber kebenaran tetap database.
// Prinsip: cache kosong, rusak, kedaluwarsa, atau skemanya beda => anggap tidak ada (pemanggil mengunduh penuh).
// Tidak pernah melempar galat ke pemanggil.
const DB_NAME = 'siprak-master'
const STORE = 'kv'
const LS_KEY = 'siprak.master.v1'
const LS_MAX_CHARS = 300000 // cadangan localStorage hanya untuk data kecil (kuota ~5 MB dipakai juga oleh hal lain)
export const MASTER_MAX_AGE_MS = 12 * 3600e3 // paksa unduh penuh minimal tiap 12 jam, jaga-jaga ada perubahan yang tidak menaikkan mver

const hasIdb = () => typeof indexedDB !== 'undefined' && !!indexedDB
const hasLs = () => {
  try { return typeof localStorage !== 'undefined' && !!localStorage } catch { return false }
}

const sigOf = rows => `${rows.length}:${rows[0]?.k}:${rows[rows.length - 1]?.k}`

// Isi cache harus utuh: bentuk benar, jumlah cocok, tanda tangan cocok, dan kolom wajib ada.
// `need` = kolom yang harus ada pada baris (mis. kolom hasil migrasi), supaya cache dari skema lama dibuang.
export function validEntry(e, scope, need = []) {
  if (!e || typeof e !== 'object') return false
  if (e.scope !== scope || typeof e.mver !== 'number' || !Number.isFinite(e.mver)) return false
  if (!Array.isArray(e.rows) || e.n !== e.rows.length || typeof e.at !== 'number') return false
  if (e.sig !== sigOf(e.rows)) return false
  for (const r of e.rows) if (!r || typeof r !== 'object' || typeof r.k !== 'string') return false
  if (e.rows.length) for (const c of need) if (!(c in e.rows[0])) return false
  return true
}

function openDb() {
  return new Promise((res, rej) => {
    let r
    try { r = indexedDB.open(DB_NAME, 1) } catch (e) { rej(e); return }
    r.onupgradeneeded = () => { try { r.result.createObjectStore(STORE) } catch { /* sudah ada */ } }
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error || new Error('IndexedDB gagal dibuka'))
    r.onblocked = () => rej(new Error('IndexedDB diblokir'))
  })
}
const idbRun = (mode, fn) =>
  openDb().then(
    db =>
      new Promise((res, rej) => {
        const tx = db.transaction(STORE, mode)
        const req = fn(tx.objectStore(STORE))
        tx.oncomplete = () => { db.close(); res(req && 'result' in req ? req.result : undefined) }
        tx.onerror = tx.onabort = () => { db.close(); rej(tx.error || new Error('transaksi IndexedDB gagal')) }
      })
  )

async function readRaw(scope) {
  if (hasIdb()) {
    try { return await idbRun('readonly', s => s.get(scope)) } catch { /* jatuh ke cadangan */ }
  }
  if (hasLs()) {
    try { return JSON.parse(localStorage.getItem(LS_KEY + ':' + scope)) } catch { return null }
  }
  return null
}
async function writeRaw(scope, entry) {
  if (hasIdb()) {
    try { await idbRun('readwrite', s => s.put(entry, scope)); return true } catch { /* jatuh ke cadangan */ }
  }
  if (hasLs()) {
    try {
      const s = JSON.stringify(entry)
      if (s.length > LS_MAX_CHARS) return false
      localStorage.setItem(LS_KEY + ':' + scope, s)
      return true
    } catch { return false }
  }
  return false
}
async function removeRaw(scope) {
  if (hasIdb()) { try { await idbRun('readwrite', s => s.delete(scope)) } catch { /* abaikan */ } }
  if (hasLs()) { try { localStorage.removeItem(LS_KEY + ':' + scope) } catch { /* abaikan */ } }
}

// scope = pembeda proyek (mis. URL Supabase) agar cache proyek lain tidak terpakai.
// need = kolom wajib pada baris master (DEFAULT_COLS.M tanpa tx).
export function createMasterCache(scope = 'default', { need = [], now = () => Date.now() } = {}) {
  return {
    // Baris master bila cache valid DAN mver sama DAN belum kedaluwarsa; selain itu null.
    async get(mver) {
      try {
        const e = await readRaw(scope)
        if (!validEntry(e, scope, need)) { if (e) await removeRaw(scope); return null }
        if (e.mver !== mver || now() - e.at > MASTER_MAX_AGE_MS) return null
        return e.rows
      } catch { return null }
    },
    // Untuk tampilan awal cepat: cache valid dengan mver berapa pun (nanti dikoreksi oleh sinkronisasi pertama).
    async peek() {
      try {
        const e = await readRaw(scope)
        if (!validEntry(e, scope, need)) { if (e) await removeRaw(scope); return null }
        return { mver: e.mver, rows: e.rows }
      } catch { return null }
    },
    async set(mver, rows) {
      try {
        if (!Array.isArray(rows)) return false
        return await writeRaw(scope, { scope, mver, at: now(), n: rows.length, sig: sigOf(rows), rows })
      } catch { return false }
    },
    async clear() { await removeRaw(scope) },
  }
}

// Cache di memori untuk tes atau saat penyimpanan perangkat tidak dipakai.
export function createMemoryMasterCache(opts = {}) {
  let entry = null
  return {
    entry: () => entry,
    corrupt: patch => { entry = { ...entry, ...patch } },
    async get(mver) {
      if (!validEntry(entry, 'memori', opts.need || [])) return null
      return entry.mver === mver ? entry.rows : null
    },
    async peek() { return validEntry(entry, 'memori', opts.need || []) ? { mver: entry.mver, rows: entry.rows } : null },
    async set(mver, rows) { entry = { scope: 'memori', mver, at: Date.now(), n: rows.length, sig: sigOf(rows), rows }; return true },
    async clear() { entry = null },
  }
}
