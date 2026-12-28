import { TABLES } from '../lib/supa'

// Supabase tiruan di memori: hanya bagian yang dipakai adapter (select/insert/update/delete + eq/is + auth).
export function fakeClient(seed, { user = 'andi.prod', migrated = true, withMeta = true } = {}) {
  const tables = {}
  const hooks = { beforeWrite: null, failInsertOn: null, failMeta: false }
  const log = [] // setiap select tabel: { t, rows, bytes } (untuk mengukur unduhan)
  let seq = 0
  const rowsOf = k => {
    const { t } = TABLES[k]
    tables[t] = (seed[k] || []).map((r, i) => {
      const o = { seq: ++seq }
      if (r[TABLES[k].key] === undefined) o[TABLES[k].key] = `${k}-seed-${i}` // data contoh lama tanpa id
      for (const [c, v] of Object.entries(r)) o[c] = c === 'off' ? (v ? 'Y' : '') : String(v ?? '')
      if (k === 'U') o.hp = seed.HP[r.id] || ''
      if (['U', 'M', 'R', 'I', 'K'].includes(k)) o._v = '1'
      if (k === 'R' && o.at === undefined) o.at = '' // kolom at ada di database asli (setup.sql)
      if (k === 'R' && o.pemohon === undefined && migrated !== false) o.pemohon = '' // kolom request.pemohon ada di database yang sudah disiapkan
      if (migrated && k === 'I') Object.assign(o, { tipe: '', urgent: '', spek: '', mesin: '', ket: '' })
      if (migrated && k === 'M') Object.assign(o, { cls: '', spek: '', at: '' })
      o.tx = 'SEED'
      return o
    })
  }
  Object.keys(TABLES).forEach(rowsOf)
  tables.tx = []
  tables.meta = [{ id: 1, ver: 545, mver: 1 }] // seperti tabel meta asli (id=1)
  const DATA = new Set(Object.values(TABLES).map(x => x.t))
  // Meniru trigger server: tiap pernyataan tulis menaikkan ver; khusus master juga mver
  const bump = t => {
    if (!DATA.has(t)) return
    tables.meta[0].ver += 1
    if (t === 'master') tables.meta[0].mver += 1
  }
  const state = { user }
  const builder = (t) => {
    let op = 'select', payload, filters = [], lo = 0, hi = 1e9
    const run = () => {
      const all = (tables[t] = tables[t] || [])
      const match = r => filters.every(([c, v]) => (v === null ? r[c] == null : r[c] === v))
      if (t === 'meta' && (!withMeta || hooks.failMeta)) return { data: null, error: hooks.failMeta ? { message: 'jaringan putus' } : { code: '42P01', message: 'relation "meta" does not exist' } }
      if (op === 'select') {
        const out = all.filter(match).slice(lo, hi + 1).map(r => ({ ...r }))
        log.push({ t, rows: out.length, bytes: JSON.stringify(out).length })
        return { data: out, error: null }
      }
      if (hooks.beforeWrite) hooks.beforeWrite(t, op, payload)
      if (op === 'insert' && Array.isArray(payload)) { // insert banyak baris: atomik, seperti PostgREST
        const key = Object.values(TABLES).find(x => x.t === t)?.key || 'tx'
        for (const p of payload) {
          if (hooks.failInsertOn && hooks.failInsertOn(t, p)) return { data: null, error: { message: 'jaringan putus' } }
          if (all.some(r => r[key] === p[key])) return { data: null, error: { message: 'duplicate key', code: '23505' } }
        }
        payload.forEach(p => all.push({ seq: ++seq, ...p }))
        bump(t)
        return { data: payload, error: null }
      }
      if (op === 'insert') {
        if (hooks.failInsertOn && hooks.failInsertOn(t, payload)) return { data: null, error: { message: 'jaringan putus' } }
        const key = Object.values(TABLES).find(x => x.t === t)?.key || 'tx'
        if (all.some(r => r[key] === payload[key])) return { data: null, error: { message: 'duplicate key', code: '23505' } }
        all.push({ seq: ++seq, ...payload })
        bump(t)
        return { data: [payload], error: null }
      }
      const hit = all.filter(match)
      if (op === 'update') { hit.forEach(r => Object.assign(r, payload)); bump(t); return { data: hit.map(r => ({ ...r })), error: null } }
      if (op === 'delete') { tables[t] = all.filter(r => !hit.includes(r)); bump(t); return { data: hit, error: null } }
    }
    const b = {
      select() { return b },
      order() { return b },
      range(a, z) { lo = a; hi = z; return b },
      limit(n) { lo = 0; hi = n - 1; return b },
      insert(p) { op = 'insert'; payload = p; return b },
      update(p) { op = 'update'; payload = p; return b },
      delete() { op = 'delete'; return b },
      eq(c, v) { filters.push([c, v]); return b },
      is(c, v) { filters.push([c, v]); return b },
      then(res, rej) { return Promise.resolve(run()).then(res, rej) },
    }
    return b
  }
  const client = {
    from: builder,
    auth: {
      getSession: async () => ({ data: { session: state.user ? { user: { email: state.user + '@login.siprak.app' } } : null }, error: null }),
      signInWithPassword: async ({ email, password }) => (password === '123456' ? ((state.user = email.split('@')[0]), { error: null }) : { error: { message: 'Invalid login credentials' } }),
      signOut: async () => { state.user = '' },
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  }
  // Perubahan dari klien/pengguna lain: ubah tabel langsung lalu naikkan versi seperti trigger server
  const mutate = (t, fn) => { tables[t] = tables[t] || []; fn(tables[t]); bump(t) }
  return { client, tables, hooks, state, log, mutate, bump }
}

