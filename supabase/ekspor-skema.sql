-- Ekspor skema produksi (HANYA BACA). Jalankan di Supabase > SQL Editor, salin hasil kolom "ddl" ke berkas baru
-- supabase/skema-produksi.sql di repo ini. Tujuan: repo menjadi sumber kebenaran struktur database
-- (definisi tabel inti dan fungsi nrb_*/arsip_* saat ini hanya ada di database produksi, tidak di repo).
-- Tidak memuat data, token, atau isi tabel wa_cfg.
select string_agg(ddl, E'\n' order by urut, nama) as ddl from (
  -- 1) kolom per tabel
  select 1 urut, c.relname nama,
         format('-- tabel %I' || E'\n' || 'create table if not exists public.%I (%s);', c.relname, c.relname,
                (select string_agg(format('%I %s%s%s', a.attname, format_type(a.atttypid, a.atttypmod),
                                          case when a.attnotnull then ' not null' else '' end,
                                          coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), '')), ', ' order by a.attnum)
                 from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
                 where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped)) ddl
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and c.relname not in ('wa_cfg')
  union all
  -- 2) constraint (PK, unique, FK, CHECK)
  select 2, conrelid::regclass::text || '.' || conname,
         format('alter table %s add constraint %I %s;', conrelid::regclass, conname, pg_get_constraintdef(oid))
  from pg_constraint where connamespace='public'::regnamespace
  union all
  -- 3) indeks (yang bukan dari constraint)
  select 3, indexname, indexdef || ';' from pg_indexes where schemaname='public'
    and indexname not in (select conname from pg_constraint where connamespace='public'::regnamespace)
  union all
  -- 4) RLS dan kebijakan
  select 4, tablename || '.' || policyname,
         format('create policy %I on public.%I as %s for %s to %s%s%s;', policyname, tablename, permissive, cmd, array_to_string(roles, ','),
                coalesce(' using (' || qual || ')', ''), coalesce(' with check (' || with_check || ')', ''))
  from pg_policies where schemaname='public'
  union all
  select 4, c.relname || '.rls', format('alter table public.%I enable row level security;', c.relname)
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity
  union all
  -- 5) trigger
  select 5, tgname, pg_get_triggerdef(t.oid) || ';' from pg_trigger t where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace='public'::regnamespace)
  union all
  -- 6) fungsi aplikasi (nrb_*, arsip_*, login_users, backup.*)
  select 6, p.proname || '/' || p.oid, pg_get_functiondef(p.oid) || ';'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='public' and (p.proname like 'nrb\_%' or p.proname like 'arsip\_%' or p.proname = 'login_users')) or n.nspname='backup'
) x;
