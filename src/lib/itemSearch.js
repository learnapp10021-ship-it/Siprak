// Pencarian master barang untuk pemilih barang di form request. Murni (tanpa React), diuji tersendiri.
// - Cocok pada article (kode), nama, class, dan spek. Beberapa kata = semuanya harus cocok.
// - Tanda hubung dan spasi pada article diabaikan: "grd102", "grd 102", dan "GRD-102" menemukan barang yang sama.
// - Hasil diurutkan: article persis, awalan article, awalan nama, awal kata, lalu sisanya.

const alnum = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
export const tokens = q => String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean)

// Dibuat sekali per perubahan master (bisa ribuan baris), bukan tiap ketikan
export function buildIndex(items) {
  return items.map(m => ({
    m,
    k: String(m.k).toLowerCase(),
    kc: alnum(m.k),
    n: String(m.n || '').toLowerCase(),
    hay: (m.k + ' ' + (m.n || '') + ' ' + (m.cls || '') + ' ' + (m.spek || '')).toLowerCase(),
  }))
}

const awalKata = (teks, w) => (' ' + teks).includes(' ' + w)

export function search(index, q, max = 40) {
  const t = tokens(q)
  if (!t.length) return { out: [], total: 0 }
  const qc = alnum(q)
  const qq = t.join(' ')
  const hits = []
  for (const e of index) {
    let sc = 0
    let ok = true
    for (const w of t) {
      const wc = alnum(w)
      const dalamKode = wc.length >= 2 && e.kc.includes(wc)
      if (!(e.hay.includes(w) || dalamKode)) { ok = false; break }
      if (e.k == w || e.kc == wc) sc += 60
      else if (e.k.startsWith(w) || (wc && e.kc.startsWith(wc))) sc += 40
      else if (e.n.startsWith(w)) sc += 35
      else if (awalKata(e.n, w)) sc += 25
      else if (e.k.includes(w) || dalamKode) sc += 15
      else sc += 8
    }
    if (!ok) continue
    if (e.kc == qc) sc += 100
    else if (e.n == qq) sc += 80
    hits.push([sc, e])
  }
  hits.sort((a, b) => b[0] - a[0] || a[1].n.localeCompare(b[1].n, undefined, { numeric: true })) // 8mm sebelum 10mm
  return { out: hits.slice(0, max).map(h => h[1].m), total: hits.length }
}

// Potongan teks untuk disorot: [{ t: 'Mata ', hit: false }, { t: 'bor', hit: true }, ...]
export function marks(teks, q) {
  const s = String(teks ?? '')
  const t = tokens(q)
  if (!t.length || !s) return [{ t: s, hit: false }]
  const low = s.toLowerCase()
  const r = new Array(s.length).fill(false)
  t.forEach(w => {
    let i = low.indexOf(w)
    while (i >= 0) {
      for (let j = i; j < i + w.length; j++) r[j] = true
      i = low.indexOf(w, i + w.length)
    }
  })
  const out = []
  let cur = ''
  let hit = r[0]
  for (let i = 0; i < s.length; i++) {
    if (r[i] !== hit) { out.push({ t: cur, hit }); cur = ''; hit = r[i] }
    cur += s[i]
  }
  out.push({ t: cur, hit })
  return out
}

// Barang yang paling sering diminta pengguna ini (dari request miliknya), terbaru di antara yang sama sering.
// Hanya barang yang masih ada di master. Tanpa penyimpanan tambahan: dihitung dari data yang sudah ada.
export function seringDiminta(db, uid, n = 5) {
  const tgl = new Map()
  db.R.forEach(r => { if (r.by == uid) tgl.set(r.id, r.tgl || '') })
  const hit = new Map()
  db.I.forEach(i => {
    if (!tgl.has(i.req)) return
    const c = hit.get(i.kode) || { n: 0, last: '' }
    c.n++
    if (tgl.get(i.req) > c.last) c.last = tgl.get(i.req)
    hit.set(i.kode, c)
  })
  const mk = new Map(db.M.map(m => [m.k, m]))
  return [...hit.entries()]
    .filter(([k]) => mk.has(k))
    .sort((a, b) => b[1].n - a[1].n || (b[1].last < a[1].last ? -1 : b[1].last > a[1].last ? 1 : 0) || (a[0] < b[0] ? -1 : 1))
    .slice(0, n)
    .map(([k]) => mk.get(k))
}
