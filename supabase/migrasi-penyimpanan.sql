-- Migrasi: indikator sisa penyimpanan database + backup otomatis (snapshot harian di dalam database).
-- Jalankan SEKALI di Supabase > SQL Editor. Aman diulang. Tidak mengubah atau menghapus data aplikasi.
--
-- Isi:
--   1) nrb_db_usage()    : ukuran database, batas paket, ukuran per tabel (hanya Admin Warehouse / Admin Dept).
--   2) backup.run()      : salin isi tabel inti ke schema "backup" (jsonb), simpan 7 hari / maks. 14 snapshot.
--                          Dilewati bila database sudah >= 95% penuh (backup tidak boleh membuatnya penuh).
--   3) pg_cron           : snapshot otomatis tiap hari 03:00 WIB (bila pg_cron bisa diaktifkan).
--   4) nrb_backup_now()  : snapshot manual dari tombol di aplikasi.
-- Tabel master TIDAK ikut snapshot (bisa diimpor ulang dari Excel); tabel tx/meta/monitor juga tidak.
-- Snapshot memakai penyimpanan yang sama, jadi bukan pengganti backup di luar Supabase: gunakan juga tombol Unduh backup (Excel).
--
-- Batas paket ada di nrb_db_limit_bytes(): 500 MB untuk paket Free. Ubah angkanya bila pindah paket (Pro = 8 GB).

create or replace function public.nrb_peran() returns text
language sql stable security definer set search_path = public as $$
  select u.role from public.users u
  where lower(u.id) = lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1))
    and coalesce(u."off", '') <> 'Y'
  limit 1
$$;
revoke all on function public.nrb_peran() from public, anon;
grant execute on function public.nrb_peran() to authenticated;

create or replace function public.nrb_db_limit_bytes() returns bigint
language sql immutable as $$ select 524288000::bigint $$;
revoke all on function public.nrb_db_limit_bytes() from public, anon, authenticated;

-- Schema backup: tidak terbuka lewat API dan tidak bisa diakses klien.
create schema if not exists backup;
create table if not exists backup.snap (
  id   bigint generated always as identity primary key,
  at   timestamptz not null default now(),
  tbl  text not null,
  n    int  not null default 0,
  data jsonb not null
);
create index if not exists snap_at_idx on backup.snap (at desc);
alter table backup.snap enable row level security;
revoke all on schema backup from public, anon, authenticated;
revoke all on backup.snap from public, anon, authenticated;

-- Snapshot. p_force = true mengabaikan jeda 1 jam antar snapshot (tombol manual).
create or replace function backup.run(p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = public, backup as $$
declare
  v_tbls text[] := array['users','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','pemohon'];
  t      text;
  v_data jsonb;
  v_at   timestamptz := now();
  v_used bigint := pg_database_size(current_database());
  v_lim  bigint := public.nrb_db_limit_bytes();
  v_last timestamptz;
  v_rows bigint := 0;
  v_tab  int := 0;
  v_del  int := 0;
begin
  if v_used >= v_lim * 0.95 then
    return jsonb_build_object('ok', false, 'dilewati', 'penuh');
  end if;
  select max(at) into v_last from backup.snap;
  if not p_force and v_last is not null and v_last > now() - interval '1 hour' then
    return jsonb_build_object('ok', true, 'dilewati', 'baru');
  end if;
  foreach t in array v_tbls loop
    if to_regclass('public.' || quote_ident(t)) is null then continue; end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into v_data;
    insert into backup.snap (at, tbl, n, data) values (v_at, t, jsonb_array_length(v_data), v_data);
    v_rows := v_rows + jsonb_array_length(v_data);
    v_tab := v_tab + 1;
  end loop;
  -- Simpan 7 hari terakhir dan paling banyak 14 snapshot; snapshot yang baru dibuat tidak pernah dihapus
  delete from backup.snap
  where at <> v_at
    and (at < now() - interval '7 days'
         or at not in (select distinct s.at from backup.snap s order by s.at desc limit 14));
  get diagnostics v_del = row_count;
  return jsonb_build_object('ok', true, 'tabel', v_tab, 'baris', v_rows, 'dihapus', v_del,
                            'waktu', to_char(v_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI'));
end $$;
revoke all on function backup.run(boolean) from public, anon, authenticated;

create or replace function public.nrb_butuh_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.nrb_peran() is null or public.nrb_peran() not in ('Admin Warehouse', 'Admin Dept') then
    raise exception 'Hanya admin yang boleh melihat penyimpanan dan backup.' using errcode = '42501';
  end if;
end $$;
revoke all on function public.nrb_butuh_admin() from public, anon, authenticated;

create or replace function public.nrb_backup_now() returns jsonb
language plpgsql security definer set search_path = public, backup as $$
begin
  perform public.nrb_butuh_admin();
  return backup.run(true);
end $$;
revoke all on function public.nrb_backup_now() from public, anon;
grant execute on function public.nrb_backup_now() to authenticated;

-- Pemakaian database: total, batas, 12 tabel terbesar (semua schema buatan sendiri, termasuk arsip/backup), dan info snapshot
create or replace function public.nrb_db_usage() returns jsonb
language plpgsql security definer set search_path = public, backup as $$
declare
  v_total bigint := pg_database_size(current_database());
  v_tabs  jsonb;
  v_sum   bigint;
begin
  perform public.nrb_butuh_admin();
  with t as (
    select n.nspname as s, c.relname as t, pg_total_relation_size(c.oid) as b, greatest(c.reltuples, 0)::bigint as r
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p')
      and n.nspname not in ('pg_catalog', 'information_schema', 'auth', 'storage', 'extensions', 'graphql', 'graphql_public',
                            'realtime', 'supabase_functions', 'vault', 'net', 'cron', 'pgsodium', 'pgsodium_masks', 'pgbouncer',
                            'supabase_migrations', '_realtime', '_analytics', 'pg_toast')
      and n.nspname not like 'pg\_%'
  ), top as (select * from t order by b desc limit 12)
  select coalesce(jsonb_agg(jsonb_build_object('t', case when s = 'public' then t else s || '.' || t end, 'bytes', b, 'rows', r) order by b desc), '[]'::jsonb),
         coalesce(sum(b), 0)
  into v_tabs, v_sum from top;
  return jsonb_build_object(
    'bytes', v_total,
    'limit', public.nrb_db_limit_bytes(),
    'tables', v_tabs,
    'lain', greatest(v_total - v_sum, 0),
    'backup_bytes', coalesce(pg_total_relation_size('backup.snap'), 0),
    'backups', (select count(distinct at) from backup.snap),
    'last_backup', (select to_char(max(at) at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from backup.snap)
  );
end $$;
revoke all on function public.nrb_db_usage() from public, anon;
grant execute on function public.nrb_db_usage() to authenticated;

-- Jadwal harian 03:00 WIB = 20:00 UTC. Bila pg_cron belum bisa diaktifkan, migrasi tetap berhasil (tombol manual tetap jalan).
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('nrb-backup-harian', '0 20 * * *', 'select backup.run(false)');
exception when others then
  raise notice 'Jadwal otomatis belum aktif: aktifkan pg_cron di Database > Extensions lalu jalankan ulang berkas ini. (%)', sqlerrm;
end $$;

notify pgrst, 'reload schema';
