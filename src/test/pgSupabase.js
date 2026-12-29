// Klien mirip supabase-js di atas PostgreSQL sungguhan (PGlite) dengan RLS aktif: tiap permintaan berjalan sebagai peran
// anon/authenticated dengan klaim JWT pengguna, sama seperti PostgREST. Dipakai menguji pemasangan plant baru dari nol.
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

// Tiruan lingkungan project Supabase kosong: peran, skema auth/extensions, dan auth.jwt()
const LINGKUNGAN = `
create role authenticator noinherit login; create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema extensions; grant usage on schema public, extensions, auth to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant execute on function auth.jwt() to anon, authenticated;
create table auth.users (instance_id uuid, id uuid primary key, aud varchar, role varchar, email varchar unique, encrypted_password varchar, email_confirmed_at timestamptz,
  confirmation_token varchar, recovery_token varchar, email_change varchar, email_change_token_new varchar, raw_app_meta_data jsonb, raw_user_meta_data jsonb,
  created_at timestamptz, updated_at timestamptz, is_sso_user boolean not null default false, is_anonymous boolean not null default false);
create table auth.identities (id uuid primary key default gen_random_uuid(), provider_id text not null, user_id uuid not null references auth.users(id), identity_data jsonb not null,
  provider text not null, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz, email text generated always as (lower(identity_data ->> 'email')) stored, unique (provider_id, provider));`

export async function projectKosong() {
  const db = new PGlite({ extensions: { pgcrypto } })
  await db.exec(LINGKUNGAN)
  return db
}

const q = c => '"' + String(c).replace(/"/g, '""') + '"'
// schema: sama dengan opsi db.schema di supabase-js (plant tambahan)
export function klien(db, schema = 'public') {
  let user = ''
  const S = q(schema)
  const jalan = fn => db.transaction(async t => {
    await t.query(`select set_config('request.jwt.claims', $1, true)`, [user ? JSON.stringify({ email: user + '@login.siprak.app', role: 'authenticated' }) : ''])
    await t.exec(`set local role ${user ? 'authenticated' : 'anon'}`)
    return fn(t)
  }).then(data => ({ data, error: null }), e => ({ data: null, error: { message: e.message, code: e.code } }))
  const from = t => {
    let op = 'select', isi, kolom = '*', lo = 0, hi = 999, urut = '', balik = false
    const f = []
    const where = p => (f.length ? ' where ' + f.map(([c, v]) => (v === null ? `${q(c)} is null` : (p.push(v), `${q(c)} = $${p.length}`))).join(' and ') : '')
    const b = {
      select(k) { if (op === 'select') kolom = k && k !== '*' ? k.split(',').map(q).join(',') : '*'; else balik = true; return b },
      insert(x) { op = 'insert'; isi = Array.isArray(x) ? x : [x]; return b },
      update(x) { op = 'update'; isi = x; return b },
      delete() { op = 'delete'; return b },
      eq(c, v) { f.push([c, v]); return b }, is(c, v) { f.push([c, v]); return b },
      order(c) { urut = ' order by ' + q(c); return b }, range(a, z) { lo = a; hi = z; return b }, limit(n) { lo = 0; hi = n - 1; return b },
      then(ok, no) {
        return jalan(async x => {
          const p = []
          if (op === 'select') return (await x.query(`select ${kolom} from ${S}.${q(t)}${where(p)}${urut} limit ${hi - lo + 1} offset ${lo}`, p)).rows
          if (op === 'insert') {
            const ks = Object.keys(isi[0])
            return (await x.query(`insert into ${S}.${q(t)} (${ks.map(q).join(',')}) values ${isi.map(r => '(' + ks.map(k => (p.push(r[k]), '$' + p.length)).join(',') + ')').join(',')}`, p)).rows
          }
          const set = op === 'update' ? Object.entries(isi).map(([k, v]) => (p.push(v), `${q(k)} = $${p.length}`)).join(', ') : ''
          const sql = (op === 'update' ? `update ${S}.${q(t)} set ${set}` : `delete from ${S}.${q(t)}`) + where(p) + (balik ? ' returning *' : '')
          return (await x.query(sql, p)).rows
        }).then(ok, no)
      },
    }
    return b
  }
  return {
    from,
    schema: s => { const k = klien(db, s); k._masuk(user); return k },
    _masuk: u => { user = u },
    rpc: (fn, args = {}) => jalan(async x => {
      const ks = Object.keys(args)
      const r = (await x.query(`select * from ${S}.${q(fn)}(${ks.map((k, i) => `${q(k)} => $${i + 1}`).join(', ')})`, ks.map(k => (args[k] && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k])))).rows
      return ['login_users', 'nrb_plants'].includes(fn) ? r : r[0]?.[fn]
    }),
    auth: {
      getSession: async () => ({ data: { session: user ? { user: { email: user + '@login.siprak.app' } } : null }, error: null }),
      // sama seperti Supabase Auth: cocokkan PIN dengan hash bcrypt di auth.users dan pastikan identitasnya ada
      signInWithPassword: async ({ email, password }) => {
        const r = (await db.query(`select 1 from auth.users u join auth.identities i on i.user_id = u.id and i.provider = 'email' where u.email = $1 and u.email_confirmed_at is not null and u.encrypted_password = extensions.crypt($2, u.encrypted_password)`, [email, password])).rows
        if (!r.length) return { error: { message: 'Invalid login credentials' } }
        user = email.split('@')[0]
        return { error: null }
      },
      signOut: async () => { user = '' },
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  }
}
