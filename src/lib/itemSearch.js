// Pencarian master item untuk ribuan barang: murni (tanpa React) agar bisa diuji dan dipakai di HP maupun desktop.
//
// - Tanda baca, spasi, dan huruf besar/kecil tidak berpengaruh: "6204-2RS", "6204 2rs", dan "62042rs" menemukan barang yang sama.
// - Semua kata yang diketik harus ada (kode, nama, spek, atau class). Urutan hasil: kode persis > awalan kode > awal kata di nama > sisanya.
// - Indeks dibangun sekali per perubahan master (useMemo), lalu tiap ketikan hanya satu putaran ringan.

export const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function buildIndex(items) {
  return (items || []).map(m => {
    const code = norm(m.k).replace(/ /g, '')
    const name = norm(m.n)
    const hay = norm([m.k, m.n, m.spek, m.cls].join(' '))
    return { m, code, name, words: name.split(' '), hay, compact: hay.replace(/ /g, '') }
  })
}

// Indeks per daftar master (WeakMap): puluhan kolom pemilih barang di desktop memakai indeks yang sama.
const cache = new WeakMap()
export function indexFor(items) {
  if (!items || typeof items != 'object') return buildIndex(items)
  let ix = cache.get(items)
  if (!ix) { ix = buildIndex(items); cache.set(items, ix) }
  return ix
}

const scoreOf = (e, tokens) => {
  let total = 0
  for (const t of tokens) {
    const c = t.replace(/ /g, '')
    let s = 0
    if (e.code === c) s = 100
    else if (e.code.startsWith(c)) s = 60
    else if (e.words.some(w => w.startsWith(t))) s = 40
    else if (e.name.includes(t)) s = 20
    else if (e.hay.includes(t)) s = 10
    else if (e.compact.includes(c)) s = 5 // "62042rs" untuk "6204 2RS"
    else return -1
    total += s
  }
  return total
}

// filter: (m) => boolean. boost: Map kode -> bobot tambahan (barang yang sering dipesan naik sedikit).
export function searchItems(index, query, { limit = 40, filter, boost } = {}) {
  const tokens = norm(query).split(' ').filter(Boolean)
  const qc = tokens.join('') // "BRG-62" -> "brg62": kode yang diketik utuh dengan tanda baca tetap dicocokkan ke kode barang
  const hit = []
  let total = 0
  for (const e of index) {
    if (filter && !filter(e.m)) continue
    let s = 0
    if (tokens.length) {
      s = scoreOf(e, tokens)
      if (s < 0) continue
      s += e.code === qc ? 200 : e.code.startsWith(qc) ? 50 : 0
    }
    if (boost) s += boost.get(e.m.k) || 0
    total++
    hit.push([s, e])
  }
  // sort stabil: skor sama mengikuti urutan master (Array.sort stabil), jadi hasil tidak melompat
  if (tokens.length || boost) hit.sort((a, b) => b[0] - a[0])
  return { out: hit.slice(0, limit).map(x => x[1].m), total }
}

// Potong teks menjadi [{ t, hit }] untuk menyorot kata yang cocok. Tidak memakai innerHTML.
export function segments(text, query) {
  const s = String(text == null ? '' : text)
  const tokens = [...new Set(String(query || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))].sort((a, b) => b.length - a.length)
  if (!tokens.length || !s) return [{ t: s, hit: false }]
  const low = s.toLowerCase()
  const mark = new Array(s.length).fill(false)
  for (const t of tokens) {
    for (let i = low.indexOf(t); i >= 0; i = low.indexOf(t, i + t.length)) for (let k = i; k < i + t.length; k++) mark[k] = true
  }
  const out = []
  for (let i = 0; i < s.length; i++) {
    const last = out[out.length - 1]
    if (last && last.hit === mark[i]) last.t += s[i]
    else out.push({ t: s[i], hit: mark[i] })
  }
  return out
}

// Barang yang paling sering dipesan pengguna ini (dari request miliknya), terbanyak dulu; seri: yang terbaru.
export function seringDipesan(db, meId, limit = 8) {
  const mine = new Map()
  for (const r of db.R || []) if (r.by == meId) mine.set(r.id, String(r.tgl || ''))
  const cnt = new Map()
  for (const i of db.I || []) {
    if (!mine.has(i.req) || !i.kode) continue
    const c = cnt.get(i.kode) || { n: 0, last: '' }
    c.n++
    if (mine.get(i.req) > c.last) c.last = mine.get(i.req)
    cnt.set(i.kode, c)
  }
  const ada = new Set((db.M || []).map(m => m.k))
  return [...cnt.entries()]
    .filter(([k]) => ada.has(k))
    .sort((a, b) => b[1].n - a[1].n || (a[1].last < b[1].last ? 1 : a[1].last > b[1].last ? -1 : 0))
    .slice(0, limit)
    .map(([k]) => k)
}

// Isian "Pengguna / Mesin" yang pernah dipakai pengguna ini (untuk dipilih cepat), terbanyak dulu.
export function mesinSering(db, meId, limit = 6) {
  const mine = new Set((db.R || []).filter(r => r.by == meId).map(r => r.id))
  const cnt = new Map()
  for (const i of db.I || []) {
    const v = String(i.mesin || '').trim()
    if (v && mine.has(i.req)) cnt.set(v, (cnt.get(v) || 0) + 1)
  }
  return [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(x => x[0])
}

// Tempel daftar dari Excel/WhatsApp: tiap baris "kode[TAB/spasi/;/,]jumlah". Kode dicocokkan tanpa memedulikan huruf besar atau tanda baca.
// Baris yang kodenya sama digabung (jumlah dijumlahkan). Mengembalikan { rows: [{ k, qty, m }], salah: [{ no, teks, alasan }] }.
export function parsePaste(text, items) {
  const byCode = new Map()
  for (const m of items || []) byCode.set(norm(m.k).replace(/ /g, ''), m)
  const rows = []
  const salah = []
  const at = new Map()
  String(text || '').split(/\r?\n/).forEach((raw, n) => {
    const line = raw.trim()
    if (!line) return
    let parts
    if (/[\t;]/.test(line)) parts = line.split(/[\t;]+/)
    else if (!/\s/.test(line) && (line.match(/,/g) || []).length == 1) parts = line.split(',')
    else parts = line.split(/\s+/)
    parts = parts.map(x => x.trim()).filter(Boolean)
    const m = byCode.get(norm(parts[0]).replace(/ /g, ''))
    if (!m) { salah.push({ no: n + 1, teks: line, alasan: 'Kode tidak ada di master' }); return }
    let qty = ''
    if (parts.length > 1) {
      const v = parseFloat(parts[parts.length - 1].replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
      if (Number.isFinite(v) && v > 0) qty = v
      else { salah.push({ no: n + 1, teks: line, alasan: 'Jumlah harus angka lebih dari 0' }); return }
    }
    if (at.has(m.k)) { const r = rows[at.get(m.k)]; if (qty !== '') r.qty = (r.qty === '' ? 0 : r.qty) + qty; return }
    at.set(m.k, rows.length)
    rows.push({ k: m.k, qty, m })
  })
  return { rows, salah }
}
