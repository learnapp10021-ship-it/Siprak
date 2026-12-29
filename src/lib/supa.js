// Backend Supabase untuk NRB: login Supabase Auth + baca/tulis tabel lewat supabase-js.
// Antarmuka sama dengan api.js (sync / write / newTx) supaya store.jsx tidak perlu tahu backend mana yang dipakai.
//
// Aturan bisnis TIDAK diduplikasi: aksi (actions.js) dan hak akses (perm.js) adalah modul yang sama dengan server Apps Script.
// Jaminan data (tanpa server perantara, jadi dijaga di sini):
//   - Setiap perubahan baris dijaga "nilai lama harus masih sama" (optimistic lock). Jika orang lain mengubah baris
//     yang sama lebih dulu, tulisan batal, data dibaca ulang, aksi dijalankan lagi (maks. 4 kali).
//   - Rencana tulis (write-ahead) disimpan di tabel tx berstatus PENDING sebelum menyentuh data. Kirim ulang dengan tx
//     yang sama melanjutkan rencana yang sama (idempoten), tidak menjalankan aksi dua kali.
//   - Jika tulisan gagal di tengah jalan karena konflik, perubahan yang sudah masuk dikembalikan.
// Batas: tanpa transaksi database, kegagalan jaringan di tengah rencana bisa meninggalkan tx PENDING sampai klien
// yang sama mengirim ulang. Untuk jaminan penuh, pindahkan penerapan rencana ke fungsi Postgres (RPC).
import { produce } from 'immer'
import { makeSel } from './selectors'
import { actions } from './actions'
import { createMasterCache } from './masterCache'
import { PERM, BIND } from './perm'
import { cleanMaster } from './utils'
import { ASAL } from './plant'

export const TABLES = {
  U: { t: 'users', key: 'id' },
  M: { t: 'master', key: 'k' },
  R: { t: 'request', key: 'id' },
  I: { t: 'item', key: 'id' },
  K: { t: 'konsolidasi', key: 'id' },
  L: { t: 'srl', key: 'no' },
  KD: { t: 'kedatangan', key: 'id' },
  SR: { t: 'serahterima', key: 'id' },
  RM: { t: 'pengingat', key: 'id' },
  PM: { t: 'pemohon', key: 'id' },
}
const KEYS = Object.keys(TABLES)
// Kolom yang diasumsikan ada bila tabel masih kosong (sama dengan sheet lama).
export const DEFAULT_COLS = {
  U: ['id', 'n', 'dept', 'role', 'boss', 'hp', 'off', '_v', 'tx'],
  M: ['k', 'n', 'sat', 'buf', 'kons', 'lead', 'cls', 'spek', 'at', 'stok', 'dept', '_v', 'tx'],
  R: ['id', 'by', 'pemohon', 'tgl', 'st', 'cat', 'at', '_v', 'tx'],
  I: ['id', 'req', 'kode', 'qty', 'datang', 'pakai', 'status', 'appr', 'kon', 'tahan', 'alasan', 'tipe', 'urgent', 'spek', 'mesin', 'ket', '_v', 'tx'],
  K: ['id', 'dept', 'by', 'kode', 'tahap', 'srl', 'ero', 'tutup', 'alasan', '_v', 'tx'],
  L: ['no', 'dept', 'est', 'ro', 'tx'],
  KD: ['kon', 'qty', 'lebih', 'by', 'cat', 'tgl', 'id', 'at', 'tx'],
  SR: ['item', 'qty', 'to', 'tgl', 'id', 'at', 'tx'],
  RM: ['item', 'by', 'at', 'id', 'tx'],
  PM: ['id', 'n', 'dept', 'aktif', '_v', 'tx'],
}
const TX_TABLE = 'tx'
const PAGE = 1000
const MAX_ATTEMPTS = 4
export const AUTH_DOMAIN = 'login.siprak.app'

// Akun plant tambahan berawalan kode plantnya (ngoro.andi@...), jadi akun satu plant tidak dikenali plant lain. Aturan yang sama ditegakkan di database.
const awalan = plant => (plant && plant !== ASAL ? plant + '.' : '')
export const emailOf = (id, domain = AUTH_DOMAIN, plant = ASAL) => `${awalan(plant)}${String(id).trim().toLowerCase()}@${domain}`
export const idOf = (email, plant = ASAL) => {
  const n = String(email || '').split('@')[0], a = awalan(plant)
  return n.startsWith(a) ? n.slice(a.length) : ''
}

const nowStr = () => {
  const d = new Date(Date.now() + 7 * 3600e3) // WIB
  return d.toISOString().slice(0, 16).replace('T', ' ')
}
const txOk = id => /^TX-[A-Za-z0-9_-]{8,80}$/.test(id)

export const newTx = () => {
  const rnd = (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).replace(/-/g, '')
  return 'TX-' + Date.now().toString(36) + '-' + rnd.slice(0, 16)
}

const text = (k, v) => (k === 'off' ? (v ? 'Y' : '') : v == null ? '' : String(v))
const fromDb = (k, v) => (k === 'off' ? v === 'Y' || String(v).toUpperCase() === 'TRUE' : v == null ? '' : String(v))

function errOf(error, ctx) {
  const e = new Error(`${ctx}: ${error.message || error}`)
  e.code = error.code
  return e
}

export function createSupaApi(client, { domain = AUTH_DOMAIN, masterCache, plant = ASAL } = {}) {
  // Cache master di perangkat (IndexedDB). masterCache: null = nonaktif (tes); tidak diisi = bawaan per proyek.
  const mcache = masterCache === undefined ? createMasterCache(String((client && client.supabaseUrl) || 'default') + (plant === ASAL ? '' : '#' + plant), { need: DEFAULT_COLS.M }) : masterCache
  let memMaster = null // { mver, rows } baris master mentah terakhir (seq ikut) yang diketahui sesuai mver itu
  let memStok = null // { sver, rows } isi tabel stok terakhir
  let loadedSver = null
  let loadedVer = null // meta.ver pada pemuatan terakhir; dipakai sync() untuk menjawab { same: true } tanpa unduhan
  // ---------- sesi ----------
  async function session() {
    const { data, error } = await client.auth.getSession()
    if (error) throw errOf(error, 'sesi')
    const u = data?.session?.user
    const id = u && idOf(u.email, plant)
    return id ? { id } : null
  }
  async function signIn(id, pin) {
    const uid = String(id || '').trim().toLowerCase()
    if (!uid || !pin) return { ok: false, err: 'Isi ID pengguna dan PIN.' }
    const { error } = await client.auth.signInWithPassword({ email: emailOf(uid, domain, plant), password: String(pin) })
    if (error) {
      const m = /invalid login|credentials/i.test(error.message) ? 'ID atau PIN salah.' : /rate|too many/i.test(error.message) ? 'Terlalu banyak percobaan. Tunggu beberapa menit.' : 'Tidak bisa masuk: ' + error.message
      return { ok: false, err: m }
    }
    return { ok: true, id: uid }
  }
  // Buat atau ganti PIN login seorang pengguna (hak akses dicek database). Hanya lewat fungsi server; PIN tidak pernah disimpan di tabel.
  async function setPin(id, pin) {
    const { error } = await client.rpc('nrb_set_pin', { p_id: id, p_pin: pin })
    if (!error) return { ok: true }
    return { ok: false, err: /nrb_set_pin|schema cache|does not exist/i.test(error.message || '')
      ? 'PIN belum bisa dibuat dari aplikasi. Jalankan supabase/migrasi-akun-pin.sql di Supabase > SQL Editor.'
      : error.message || 'PIN gagal disimpan.' }
  }
  async function signOut() {
    await client.auth.signOut()
  }
  // Daftar pengguna aktif untuk layar login (rpc boleh dipanggil tanpa login). Hanya id, nama, dept, role.
  async function loginUsers() {
    const { data, error } = await client.rpc('login_users')
    if (error) {
      if (error.code === 'PGRST106' || /invalid schema/i.test(error.message || '')) throw Object.assign(new Error('Plant ini belum dibuka di Supabase. Tambahkan schema "' + plant + '" di Integrations > Data API > Settings > Exposed schemas.'), { jelas: true })
      throw errOf(error, 'daftar pengguna')
    }
    return (Array.isArray(data) ? data : [])
      .filter(u => u && u.id)
      .map(u => ({ id: String(u.id), n: String(u.n ?? u.id), dept: String(u.dept ?? ''), role: String(u.role ?? '') }))
  }
  // Daftar plant untuk layar login. Database dengan satu plant (fungsi belum dipasang): daftar kosong, pilihan plant tidak ditampilkan.
  // Plant yang belum punya admin, dan pembuat admin pertamanya (hanya Admin Warehouse plant asal; dicek database). [] = tidak ada / belum dipasang.
  async function plantTanpaAdmin() {
    if (plant !== ASAL) return []
    const { data, error } = await client.rpc('nrb_plant_status')
    return error || !Array.isArray(data) ? [] : data.filter(p => !p.admin)
  }
  async function buatAdminPlant(kode, nama, pin) {
    const { error } = await client.rpc('nrb_plant_admin', { p_plant: kode, p_nama: nama, p_pin: pin })
    return error ? { ok: false, err: error.message || 'Admin gagal dibuat.' } : { ok: true }
  }
  async function plants() {
    if (typeof client.schema !== 'function') return []
    let r = await client.schema(ASAL).rpc('nrb_plants')
    // gangguan sesaat (jaringan, database baru dimuat ulang) dicoba sekali lagi; galat tetap dilempar supaya penyebabnya terlihat
    if (r.error && r.error.code !== 'PGRST202') { await new Promise(ok => setTimeout(ok, 1500)); r = await client.schema(ASAL).rpc('nrb_plants') }
    const { data, error } = r
    if (error) throw errOf(error, 'daftar plant')
    return (Array.isArray(data) ? data : []).filter(p => p && p.kode && p.nama).map(p => ({ kode: String(p.kode), nama: String(p.nama) }))
  }
  function onAuth(cb) {
    const { data } = client.auth.onAuthStateChange((_e, s) => cb(s?.user && idOf(s.user.email, plant) ? { id: idOf(s.user.email, plant) } : null))
    return () => data?.subscription?.unsubscribe?.()
  }

  // Unggahan laporan QAD: SEMUA logika (pencocokan, jatah, anti-ganda, status) ada di fungsi Postgres di server.
  // Klien hanya mengirim baris dan menampilkan hasil. dry=true: pratinjau tanpa menyimpan.
  async function rpcUpload(fn, rows, dry) {
    const { data, error } = await client.rpc(fn, { p_rows: rows, p_dry: !!dry })
    if (error) {
      if (/schema cache|does not exist|Could not find/i.test(error.message || '')) throw new Error('Unggah laporan QAD belum dipasang di database ini. Kedatangan dan serah terima tetap bisa dicatat manual di bawah.')
      throw new Error(error.message || String(error))
    }
    return data
  }
  const uploadKedatangan = (rows, dry) => rpcUpload('nrb_upload_kedatangan', rows, dry)
  const uploadSerah = (rows, dry) => rpcUpload('nrb_upload_serah', rows, dry)

  // Notifikasi WhatsApp (Fonnte). Token HANYA di server; fungsi-fungsi ini hanya diterima dari Admin Warehouse (dicek di database).
  const rpcWa = async (fn, args) => {
    const { data, error } = await client.rpc(fn, args || {})
    if (error) throw new Error(error.message || String(error))
    return data
  }
  const waGet = () => rpcWa('nrb_wa_get')
  const waSet = ({ token, aktif, templ, hapusToken } = {}) =>
    rpcWa('nrb_wa_set', { p_token: token ?? null, p_aktif: aktif ?? null, p_templ: templ ?? null, p_hapus_token: !!hapusToken })
  const waTest = target => rpcWa('nrb_wa_test', { p_target: target })
  const waHasil = id => rpcWa('nrb_wa_hasil', { p_req_id: id })
  const waLog = (limit = 20) => rpcWa('nrb_wa_log', { p_limit: limit })
  const waKedatangan = () => rpcWa('nrb_wa_kedatangan')

  // Penyimpanan dan backup (hanya admin; server menolak peran lain). Pemakaian database, snapshot manual, dan ekspor semua tabel.
  async function dbUsage() {
    const { data, error } = await client.rpc('nrb_db_usage')
    if (error) throw new Error(error.message || String(error))
    return data
  }
  async function backupNow() {
    const { data, error } = await client.rpc('nrb_backup_now')
    if (error) throw new Error(error.message || String(error))
    return data
  }
  // Salinan otomatis ke Google Spreadsheet, diatur admin tiap plant. null = fungsinya belum dipasang di database ini.
  async function salinan(aksi = 'info') {
    const { data, error } = await client.rpc('nrb_salinan_' + aksi)
    if (error) {
      if (/schema cache|does not exist|Could not find/i.test(error.message || '')) return null
      throw new Error(error.message || String(error))
    }
    return data
  }
  async function exportTables() {
    const out = {}
    for (const k of KEYS) out[TABLES[k].t] = (await fetchTable(k)).map(({ seq, ...r }) => r)
    try {
      out.monitor = await monitorList()
      out.monitor_dok = await monitorDokList()
    } catch {
      // tabel monitor belum ada (migrasi belum dijalankan): tidak ikut diekspor
    }
    return out
  }

  // Menu Monitoring (impor laporan Pra RO). Tulis HANYA lewat rpc (server menolak selain Admin Dept); baca dibatasi RLS.
  // batch = penanda satu kali impor; last = bagian terakhir (di sini baris lama milik dept pengimpor dihapus bila replace).
  async function monitorImport(rows, { batch, last = true, replace = true } = {}) {
    const { data, error } = await client.rpc('nrb_monitor_import', { p_rows: rows, p_batch: batch, p_last: !!last, p_replace: !!replace })
    if (error) throw new Error(error.message || String(error))
    return data
  }
  async function monitorList() {
    const rows = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client.from('monitor').select('*').order('seq', { ascending: true }).range(from, from + PAGE - 1)
      if (error) throw errOf(error, 'monitor')
      rows.push(...(data || []))
      if (!data || data.length < PAGE) break
    }
    return rows.map(({ seq, ...r }) => r)
  }

  // No. RO / No. PO manual (tabel terpisah dari hasil impor). Tabel belum ada (migrasi belum dijalankan) = daftar kosong.
  async function monitorDokList() {
    const rows = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client.from('monitor_dok').select('*').order('seq', { ascending: true }).range(from, from + PAGE - 1)
      if (error) {
        if (['42P01', 'PGRST205'].includes(error.code)) return []
        throw errOf(error, 'monitor_dok')
      }
      rows.push(...(data || []))
      if (!data || data.length < PAGE) break
    }
    return rows.map(({ seq, ...r }) => r)
  }
  async function monitorDokSet(ids, { ro = '', po = '' } = {}) {
    const { data, error } = await client.rpc('nrb_monitor_dok', { p_ids: ids, p_ro: ro, p_po: po })
    if (error) {
      throw new Error(/nrb_monitor_dok|schema cache|does not exist/i.test(error.message)
        ? 'Database belum diperbarui. Jalankan supabase/migrasi-monitoring-dok.sql di Supabase > SQL Editor.'
        : error.message)
    }
    return data
  }

  // Alasan selisih Pra RO vs sistem (panel "Perlu tindakan"). Baca: hanya Admin Dept (RLS). Tulis: rpc, hanya Admin Dept.
  async function monitorAlasanList() {
    const { data, error } = await client.from('monitor_alasan').select('*').order('seq', { ascending: true })
    if (error) {
      if (['42P01', 'PGRST205'].includes(error.code)) return []
      throw errOf(error, 'monitor_alasan')
    }
    return (data || []).map(({ seq, ...r }) => r)
  }
  async function monitorAlasanSet({ key, pra = '', kode = '', nama = '', alasan = '' }) {
    const { data, error } = await client.rpc('nrb_monitor_alasan', { p_key: key, p_pra: pra, p_kode: kode, p_nama: nama, p_alasan: alasan })
    if (error) {
      throw new Error(/nrb_monitor_alasan|schema cache|does not exist/i.test(error.message)
        ? 'Database belum diperbarui. Jalankan supabase/migrasi-monitoring-alasan.sql di Supabase > SQL Editor.'
        : error.message)
    }
    return data
  }

  // ---------- baca ----------
  async function fetchTable(k) {
    const { t } = TABLES[k]
    const rows = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client.from(t).select('*').order('seq', { ascending: true }).range(from, from + PAGE - 1)
      if (error) {
        // tabel pemohon belum dibuat di database ini: aplikasi tetap terbuka, daftar pemohon kosong
        if (k === 'PM' && ['42P01', 'PGRST205'].includes(error.code)) return []
        throw errOf(error, t)
      }
      rows.push(...(data || []))
      if (!data || data.length < PAGE) break
    }
    return rows
  }

  // Baca satu baris meta: { ver, mver, sver }. sver naik saat tabel stok berubah (tidak menaikkan ver). ver naik tiap ada perubahan di tabel mana pun, mver hanya saat master berubah.
  // Selalu dibaca SEBELUM tabel lain: bila data berubah di tengah pembacaan, versi yang tercatat lebih lama dari datanya,
  // sehingga siklus berikutnya memuat ulang (tidak pernah "versi baru, data lama").
  async function readMeta() {
    const { data, error } = await client.from('meta').select('*').eq('id', 1).limit(1)
    // tabel meta belum ada (database lama): null = mode lama. Galat lain (jaringan, izin) dilempar agar tidak mencampur versi.
    if (error) {
      if (['42P01', 'PGRST205', 'PGRST116'].includes(error.code)) return null
      throw errOf(error, 'meta')
    }
    const m = data && data[0]
    if (!m) return null
    const ver = Number(m.ver)
    const mver = Number(m.mver)
    const sver = m.sver == null ? null : Number(m.sver) // database lama belum punya sver
    return Number.isFinite(ver) && Number.isFinite(mver) ? { ver, mver, sver } : null
  }

  // Baris master mentah: dari memori / cache perangkat bila mver sama, selain itu unduh penuh lalu simpan ke cache.
  async function getMaster(meta, fresh) {
    const mv = meta ? meta.mver : null
    if (!fresh && mv != null) {
      if (memMaster && memMaster.mver === mv) return memMaster.rows
      const cached = mcache ? await mcache.get(mv).catch(() => null) : null
      if (cached) {
        memMaster = { mver: mv, rows: cached }
        return cached
      }
    }
    const rows = await fetchTable('M')
    if (mv != null) {
      memMaster = { mver: mv, rows }
      if (mcache) mcache.set(mv, rows).catch(() => {}) // tidak menahan pemuatan
    }
    return rows
  }

  // Tabel stok diisi dari luar aplikasi (rpc stok_impor), hanya dibaca di sini. Diunduh ulang hanya bila sver berubah.
  // Gagal dibaca tidak boleh menghalangi aplikasi: pakai data terakhir (atau kosong) dan coba lagi di pemuatan berikutnya.
  async function getStok(meta) {
    const sv = meta ? meta.sver : null
    if (sv != null && memStok && memStok.sver === sv) return memStok.rows
    const rows = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client.from('stok').select('k,stok,smin,smax,at').order('k', { ascending: true }).range(from, from + PAGE - 1)
      if (error) return memStok ? memStok.rows : []
      rows.push(...(data || []))
      if (!data || data.length < PAGE) break
    }
    memStok = { sver: sv, rows }
    return rows
  }

  // Mengembalikan { snap (bentuk sama dengan snapshot Apps Script, tanpa ver), raw, cols, ver, mver }.
  // Tabel selain master selalu dibaca ulang; master hanya bila mver berubah (atau fresh).
  async function readAll({ fresh = false, meta } = {}) {
    const m = meta === undefined ? await readMeta() : meta
    const others = KEYS.filter(k => k !== 'M')
    const [master, stok, ...parts] = await Promise.all([getMaster(m, fresh), getStok(m), ...others.map(fetchTable)])
    const byKey = { M: master }
    others.forEach((k, i) => { byKey[k] = parts[i] })
    const snap = { HP: {} }
    const raw = {}
    const cols = {}
    KEYS.forEach(k => {
      const rows = byKey[k]
      cols[k] = rows.length ? Object.keys(rows[0]).filter(c => c !== 'seq') : DEFAULT_COLS[k]
      raw[k] = new Map()
      snap[k] = rows.map(r => {
        const { seq, ...r0 } = r
        raw[k].set(String(r0[TABLES[k].key]), r0)
        const x = {}
        for (const c of cols[k]) {
          if (c === 'tx' || (k === 'U' && c === 'hp')) continue
          x[c] = fromDb(c, r0[c])
        }
        if (k === 'U' && r0.hp) snap.HP[r0.id] = String(r0.hp)
        return x
      })
    })
    if (stok.length) snap.ST = stok
    if (m) {
      loadedVer = m.ver
      loadedSver = m.sver
    }
    return { snap, raw, cols, ver: m ? m.ver : null, mver: m ? m.mver : null }
  }

  let lastHash = ''
  const hash = s => {
    let h = 2166136261
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
    return (h >>> 0).toString(36) + ':' + s.length
  }
  // Sama seperti api.sync: { ok, snap } atau { ok, same }.
  // Polling ringan: satu baris meta. Versi sama dengan yang terakhir dimuat => tidak ada unduhan tabel.
  async function sync(since) {
    try {
      const meta = await readMeta()
      if (meta) {
        if (since && since === meta.ver && loadedVer === meta.ver && loadedSver === meta.sver) return { ok: true, same: true }
        const { snap } = await readAll({ meta })
        return { ok: true, snap: { ver: meta.ver, ...snap } }
      }
      // meta tidak tersedia (database lama): pembacaan penuh + perbandingan hash seperti sebelumnya
      const { snap } = await readAll({ meta: null })
      const h = hash(JSON.stringify(snap))
      if (since && h === lastHash) return { ok: true, same: true }
      lastHash = h
      return { ok: true, snap: { ver: Date.now(), ...snap } }
    } catch (e) {
      return { ok: false, err: e.message }
    }
  }


  // ---------- diff ----------
  // Bandingkan snapshot lama & baru -> rencana { ins:[{k,row}], upd:[{k,key,before,after}], del:[{k,key,before}] }
  function plan(before, after, raw, cols, txId, hpBefore, hpAfter) {
    const ops = { ins: [], upd: [], del: [] }
    // Field baru dari aksi yang kolomnya belum ada di tabel (SQL migrasi belum dijalankan): jangan hilang diam-diam
    const miss = new Set()
    KEYS.forEach(k => {
      const key = TABLES[k].key
      const cs = cols[k]
      const hasV = cs.includes('_v')
      const hasTx = cs.includes('tx')
      const prev = new Map(before[k].map(r => [String(r[key]), r]))
      const seen = new Set()
      for (const r of after[k]) {
        const id = String(r[key])
        seen.add(id)
        const old = prev.get(id)
        for (const c of Object.keys(r)) {
          if (!cs.includes(c) && c !== 'seq' && r[c] !== '' && r[c] != null && (!old || text(c, old[c]) !== text(c, r[c]))) miss.add(TABLES[k].t + '.' + c)
        }
        const hp = k === 'U' ? hpAfter[id] || '' : null
        if (!old) {
          const row = {}
          for (const c of cs) {
            if (c === 'tx') row.tx = txId
            else if (c === '_v') row._v = '1'
            else if (c === 'hp') row.hp = hp || ''
            else row[c] = text(c, r[c])
          }
          ops.ins.push({ k, key: id, row })
          continue
        }
        const patch = {}
        for (const c of cs) {
          if (c === 'tx' || c === '_v') continue
          if (c === 'hp') {
            if ((hpBefore[id] || '') !== hp) patch.hp = hp
            continue
          }
          if (text(c, r[c]) !== text(c, old[c])) patch[c] = text(c, r[c])
        }
        if (Object.keys(patch).length) {
          const rawOld = raw[k].get(id)
          if (hasV) patch._v = String((+rawOld._v || 0) + 1)
          if (hasTx) patch.tx = txId
          ops.upd.push({ k, key: id, guard: rawOld, patch })
        }
      }
      for (const [id] of prev) if (!seen.has(id)) ops.del.push({ k, key: id, guard: raw[k].get(id) })
    })
    ops.miss = [...miss]
    return ops
  }

  // ---------- tulis ----------
  const guarded = (q, row) => {
    for (const [c, v] of Object.entries(row)) q = v === null ? q.is(c, null) : q.eq(c, v)
    return q
  }
  const eqKey = (q, k, id) => q.eq(TABLES[k].key, id)

  async function applyIns(op) {
    const { t } = TABLES[op.k]
    // idempoten: baris yang sama dengan ID ini sudah ada (percobaan sebelumnya) dianggap berhasil bila isinya sama
    const { error } = await client.from(t).insert(op.row)
    if (!error) return 'done'
    const { data } = await eqKey(client.from(t).select('*'), op.k, op.key)
    const cur = data && data[0]
    if (cur && Object.entries(op.row).every(([c, v]) => text(c, cur[c]) === text(c, v))) return 'already'
    if (cur) return 'conflict'
    throw errOf(error, t)
  }
  async function applyUpd(op) {
    const { t } = TABLES[op.k]
    const { data, error } = await guarded(eqKey(client.from(t).update(op.patch), op.k, op.key), op.guard).select()
    if (error) throw errOf(error, t)
    if (data && data.length) return 'done'
    const { data: cur, error: e2 } = await eqKey(client.from(t).select('*'), op.k, op.key)
    if (e2) throw errOf(e2, t)
    const row = cur && cur[0]
    if (row && Object.entries(op.patch).every(([c, v]) => text(c, row[c]) === text(c, v))) return 'already'
    return 'conflict'
  }
  async function applyDel(op) {
    const { t } = TABLES[op.k]
    const { data, error } = await guarded(eqKey(client.from(t).delete(), op.k, op.key), op.guard).select()
    if (error) throw errOf(error, t)
    if (data && data.length) return 'done'
    const { data: cur } = await eqKey(client.from(t).select('*'), op.k, op.key)
    return cur && cur.length ? 'conflict' : 'already'
  }

  // Kembalikan op yang sudah 'done' (urutan terbalik). Hanya yang kita tulis sendiri (done), bukan 'already'.
  async function revert(done) {
    for (const { type, op } of [...done].reverse()) {
      const { t } = TABLES[op.k]
      try {
        if (type === 'ins') await eqKey(client.from(t).delete(), op.k, op.key)
        else if (type === 'upd') {
          const back = {}
          for (const c of Object.keys(op.patch)) back[c] = op.guard[c] === undefined ? null : op.guard[c]
          await guarded(eqKey(client.from(t).update(back), op.k, op.key), { ...op.patch })
        } else await client.from(t).insert(op.guard)
      } catch { /* upaya terbaik; tx ditandai ROLLED_BACK */ }
    }
  }

  async function getTx(id) {
    const { data, error } = await client.from(TX_TABLE).select('*').eq('tx', id)
    if (error) throw errOf(error, TX_TABLE)
    return (data && data[0]) || null
  }
  const putTx = async (row) => {
    const { error } = await client.from(TX_TABLE).insert(row)
    if (error) throw errOf(error, TX_TABLE)
  }
  const setTx = async (id, patch) => {
    const { error } = await client.from(TX_TABLE).update(patch).eq('tx', id)
    if (error) throw errOf(error, TX_TABLE)
  }

  // Beberapa baris baru di tabel yang sama dikirim dalam SATU insert (urutan seq terjaga, atomik di server).
  // Gagal karena sebab apa pun: ulang satu per satu lewat applyIns yang idempoten, supaya konflik per baris tetap dikenali.
  async function insGroup(list) {
    const kunci = r => Object.keys(r).sort().join()
    if (list.length > 1 && list.every(op => kunci(op.row) === kunci(list[0].row))) {
      const { error } = await client.from(TABLES[list[0].k].t).insert(list.map(op => op.row))
      if (!error) return list.map(op => ({ type: 'ins', op, r: 'done' }))
    }
    const out = []
    for (const op of list) {
      try { out.push({ type: 'ins', op, r: await applyIns(op) }) } catch (e) { out.push({ type: 'ins', op, e }); break }
      if (out.at(-1).r === 'conflict') break
    }
    return out
  }

  // Jalankan fungsi paralel dengan batas, menunggu SEMUA selesai (tidak ada penulisan yang masih berjalan saat kembali).
  async function paralel(list, fn, batas = 6) {
    const out = []
    let i = 0
    await Promise.all(Array.from({ length: Math.min(batas, list.length) }, async () => {
      while (i < list.length) { const x = list[i++]; out.push(await fn(x)) }
    }))
    return out
  }

  // Jalankan rencana: insert, lalu update, lalu delete; di dalam tiap tahap berjalan paralel. Mengembalikan 'ok' | 'conflict'.
  async function execute(ops, txId, done = []) {
    const perTabel = {}
    ops.ins.forEach(op => (perTabel[op.k] = perTabel[op.k] || []).push(op))
    const satu = (type, fn) => async op => { try { return { type, op, r: await fn(op) } } catch (e) { return { type, op, e } } }
    const tahap = [
      async () => (await paralel(Object.values(perTabel), insGroup)).flat(),
      () => paralel(ops.upd, satu('upd', applyUpd)),
      () => paralel(ops.del, satu('del', applyDel)),
    ]
    for (const t of tahap) {
      const hasil = await t()
      hasil.forEach(h => { if (h.r === 'done') done.push({ type: h.type, op: h.op }) })
      if (hasil.some(h => h.r === 'conflict')) {
        await revert(done)
        return 'conflict'
      }
      const gagal = hasil.find(h => h.e)
      if (gagal) throw gagal.e
    }
    return 'ok'
  }

  // Setelah klien sendiri menulis: muat ulang seperlunya (versi baru, master hanya bila mver berubah); tidak menunggu polling.
  const withSnap = async r => {
    try {
      const { snap, ver } = await readAll()
      return { ...r, snap: { ver: ver ?? Date.now(), ...snap } }
    } catch { return r }
  }
  // Impor master item/stock: satu panggilan set-based di server (nrb_import_master), bukan satu permintaan per baris.
  // null = fungsi belum ada di database (migrasi belum dijalankan): pemanggil memakai jalur lama.
  async function importMasterCepat(args) {
    const rows = args && args[0]
    if (!Array.isArray(rows) || rows.length > 3000) return { ok: false, rejected: true, err: 'Impor maksimal 3000 baris sekali jalan.' }
    const ok = rows.filter(r => r && !r.err).map(cleanMaster).filter(r => !r.err)
    const skip = rows.length - ok.length
    if (!ok.length) return { ok: false, rejected: true, err: 'Tidak ada baris yang valid.' }
    if (typeof client.rpc !== 'function') return null
    const { data, error } = await client.rpc('nrb_import_master', { p_rows: ok.map(({ err, ...r }) => r) })
    if (error) {
      if (/nrb_import_master|schema cache|does not exist|Could not find/i.test(error.message || '')) return null
      return { ok: false, rejected: true, err: error.message || 'Impor gagal.' }
    }
    const x = data || {}
    const msg = `${x.baru || 0} item baru, ${x.ubah || 0} item diperbarui.` + (x.sama ? ` ${x.sama} item tidak berubah.` : '') + (skip ? ` ${skip} baris tidak valid dilewati.` : '')
    return withSnap({ ok: true, verified: true, msg })
  }
  const retry = (err, extra) => ({ ok: false, retry: true, err, ...extra })

  async function write({ tx, name, args }) {
    if (!txOk(tx)) return { ok: false, rejected: true, err: 'ID transaksi tidak valid.' }
    if (!Object.prototype.hasOwnProperty.call(actions, name) || !PERM[name]) return { ok: false, rejected: true, err: 'Aksi tidak dikenal.' }
    try {
      const s = await session()
      if (!s) return { ok: false, rejected: true, err: 'Sesi berakhir. Silakan masuk lagi.' }

      if (name === 'importMaster') {
        const fast = await importMasterCepat(args)
        if (fast) return fast
      }

      // Data dibaca bersamaan dengan pemeriksaan tx (menghemat satu putaran jaringan); hanya dipakai bila tx ini benar-benar baru
      const awal = readAll().then(v => ({ v }), e => ({ e }))
      let prior = await getTx(tx)
      const baru = !prior
      if (prior && prior.status === 'OK') return withSnap({ ok: true, verified: true, replay: true, msg: prior.msg && prior.msg[0] !== '{' ? prior.msg : '' })
      if (prior && prior.status === 'PENDING') {
        // Percobaan sebelumnya terputus: lanjutkan rencana yang SAMA (tidak menjalankan aksi lagi)
        let saved
        try { saved = JSON.parse(prior.msg) } catch { saved = null }
        if (saved && saved.ops) {
          const r = await execute(saved.ops, tx)
          if (r === 'ok') {
            await setTx(tx, { status: 'OK', msg: saved.msg || '' })
            return withSnap({ ok: true, verified: true, msg: saved.msg || '' })
          }
          await setTx(tx, { status: 'ROLLED_BACK', msg: 'konflik saat dilanjutkan' })
          prior = null
        }
      }

      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        // percobaan ulang setelah konflik: baca segar (termasuk master) agar kunci optimistik berpijak pada data terbaru
        const { snap, raw, cols, ver } = attempt === 0 && baru ? await awal.then(x => { if (x.e) throw x.e; return x.v }) : await readAll({ fresh: attempt > 0 })
        const actor = snap.U.find(u => u.id === s.id)
        if (!actor || actor.off) return { ok: false, rejected: true, err: 'Akun tidak ditemukan atau nonaktif.', snap: { ver: ver ?? Date.now(), ...snap } }

        const hpBefore = snap.HP
        let res
        let err = ''
        const base = { ...snap }
        let next
        try {
          next = produce(base, d => {
            const sel = makeSel(d)
            err = PERM[name](actor, args, d, sel)
            if (err) return
            const bound = (BIND[name] || ((a, x) => x))(actor, args)
            res = actions[name](sel, d, ...bound)
          })
        } catch {
          err = 'Permintaan tidak valid.'
        }
        if (err || res?.err) {
          const rej = { ok: false, rejected: true, err: err || res.err, snap: { ver: ver ?? Date.now(), ...snap } }
          return rej
        }
        const ops = plan(snap, next, raw, cols, tx, hpBefore, next.HP || {})
        if (ops.miss.length) {
          return { ok: false, rejected: true, err: `Database belum diperbarui: kolom ${ops.miss.join(', ')} belum ada. Minta admin menjalankan berkas SQL di folder supabase/ (migrasi-form-order.sql untuk kolom form request, migrasi-stock-waktu.sql untuk kolom master.at; tabel pemohon dan kolom request.pemohon untuk fitur pemohon) di SQL Editor, lalu coba lagi.`, snap: { ver: ver ?? Date.now(), ...snap } }
        }
        const msg = res?.ok || ''
        const total = ops.ins.length + ops.upd.length + ops.del.length

        await putTx({ tx, action: name, actor: s.id, at: nowStr(), status: 'PENDING', msg: JSON.stringify({ ops, msg }), ms: '' })
          .catch(async e => {
            // tx sudah ada: dikirim paralel dari tab lain; biarkan klien mencoba lagi
            const again = await getTx(tx)
            if (again) throw Object.assign(new Error('Transaksi sedang diproses.'), { busyTx: true })
            throw e
          })
        const r = total ? await execute(ops, tx) : 'ok'
        if (r === 'conflict') {
          await setTx(tx, { status: 'ROLLED_BACK', msg: 'konflik, diulang' })
          // tx baru untuk percobaan berikutnya tidak diperlukan: hapus baris agar ID yang sama bisa dipakai lagi
          await client.from(TX_TABLE).delete().eq('tx', tx)
          continue
        }
        // Penulisan sudah selesai: menandai OK dan membaca ulang boleh bersamaan. Gagal menandai tetap dianggap belum pasti.
        const [, hasil] = await Promise.all([setTx(tx, { status: 'OK', msg }), withSnap({ ok: true, verified: true, msg })])
        return hasil
      }
      return retry('Data sedang sering berubah oleh pengguna lain. Coba lagi.', { busy: false })
    } catch (e) {
      return retry(e.busyTx ? e.message : 'Tidak bisa menyimpan: ' + (e.message || e), { unknown: true })
    }
  }

  return { sync, write, newTx, session, signIn, setPin, signOut, loginUsers, plants, plantTanpaAdmin, buatAdminPlant, uploadKedatangan, uploadSerah, monitorImport, monitorList, monitorDokList, monitorDokSet, monitorAlasanList, monitorAlasanSet, dbUsage, backupNow, salinan, exportTables, waGet, waSet, waTest, waHasil, waLog, waKedatangan, onAuth, _readAll: readAll }
}
