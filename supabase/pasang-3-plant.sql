-- PASANG 3 PLANT: Lemah Abang (sudah berjalan) + Ngoro + Gresik dalam satu database
-- Tempel SELURUH isi berkas ini di Supabase > SQL Editor pada project SIPRAK, lalu tekan Run. Aman diulang. Panduan: MULTI-PLANT.md
-- Semua berjalan sebagai satu kesatuan: bila ada satu bagian yang gagal, tidak ada yang berubah.
-- Berkas ini sudah memuat migrasi-akun-pin.sql dan migrasi-kunci-akses.sql, jadi keduanya tidak perlu dijalankan terpisah.
-- Dibuat otomatis (npm run build:pasang). Jangan diedit langsung.
begin;

-- >>>>> migrasi-akun-pin.sql
-- Migrasi: akun login (PIN) dibuat dan diganti langsung dari aplikasi, menu Pengguna.
-- Jalankan SEKALI di Supabase > SQL Editor. Aman diulang. Tidak mengubah akun atau data yang sudah ada.
-- Tanpa ini, pengguna yang ditambah dari aplikasi tercatat tetapi belum bisa login.
--   * Admin Warehouse: semua pengguna. Admin Dept: hanya pengguna User/Atasan/Admin Dept di departemennya.
--   * Setiap orang boleh mengganti PIN miliknya sendiri.
-- PIN disimpan sebagai hash bcrypt oleh Supabase Auth; tidak bisa dibaca siapa pun, hanya bisa diganti.
create extension if not exists pgcrypto with schema extensions;

create or replace function public.nrb_akun_tulis(p_id text, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(p_id)) || '@login.siprak.app'; v_uid uuid;
begin
  if p_pin is null or p_pin !~ '^[0-9]{3,6}$' then raise exception 'PIN harus 3 sampai 6 angka.'; end if;
  if p_pin ~ '^(.)\1+$' or p_pin in ('123', '321', '1234', '4321', '12345', '54321', '123456', '654321') then raise exception 'PIN terlalu mudah ditebak. Pakai kombinasi lain.'; end if;
  select u.id into v_uid from auth.users u where u.email = v_email limit 1;
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                            created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', v_email, extensions.crypt(p_pin, extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_uid, v_uid::text, jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  else
    update auth.users set encrypted_password = extensions.crypt(p_pin, extensions.gen_salt('bf')), updated_at = now() where id = v_uid;
  end if;
end $$;
revoke all on function public.nrb_akun_tulis(text, text) from public, anon, authenticated;

create or replace function public.nrb_set_pin(p_id text, p_pin text) returns text
language plpgsql security definer set search_path = '' as $$
declare a public.users; t public.users;
begin
  select * into a from public.users u where lower(u.id) = lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1)) and coalesce(u."off", '') <> 'Y';
  if a.id is null then raise exception 'Akun tidak ditemukan atau nonaktif.' using errcode = '42501'; end if;
  select * into t from public.users u where lower(u.id) = lower(btrim(p_id));
  if t.id is null then raise exception 'Pengguna tidak ditemukan.'; end if;
  if t.id <> a.id and a.role <> 'Admin Warehouse'
     and not (a.role = 'Admin Dept' and t.dept = a.dept and t.role in ('User', 'Atasan', 'Admin Dept')) then
    raise exception 'Anda tidak berhak mengatur PIN pengguna ini.' using errcode = '42501';
  end if;
  perform public.nrb_akun_tulis(t.id, p_pin);
  return t.n;
end $$;
revoke all on function public.nrb_set_pin(text, text) from public, anon;
grant execute on function public.nrb_set_pin(text, text) to authenticated;
notify pgrst, 'reload schema';

-- >>>>> migrasi-kunci-akses.sql
-- Migrasi: hak akses per peran ditegakkan DI DATABASE, bukan hanya di aplikasi.
-- Sebelum ini, akun mana pun yang login bisa menulis hampir semua tabel (termasuk mengubah role miliknya) lewat jalur teknis.
-- Jalankan di Supabase > SQL Editor setelah backup, di luar jam sibuk. Aman diulang. Tidak mengubah isi data.
-- Kembali ke aturan lama: jalankan ulang bagian 2 di supabase/setup.sql, lalu
--   drop trigger if exists nrb_jaga on public.users; drop trigger if exists nrb_jaga on public.request; drop trigger if exists nrb_jaga on public.item;

create or replace function public.nrb_uid() returns text
language sql stable set search_path = '' as $$ select lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1)) $$;
create or replace function public.nrb_peran() returns text
language sql stable security definer set search_path = '' as $$
  select u.role from public.users u where lower(u.id) = lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1)) and coalesce(u."off", '') <> 'Y' limit 1
$$;
revoke all on function public.nrb_uid() from public, anon;
revoke all on function public.nrb_peran() from public, anon;
grant execute on function public.nrb_uid() to authenticated;
grant execute on function public.nrb_peran() to authenticated;

-- 1) Siapa boleh menulis tabel mana. Baca: semua pengguna aktif. (select ...) membuat peran dihitung sekali per perintah.
do $$
declare
  p record; i int;
  W constant text := '''Admin Warehouse''';  D constant text := '''Admin Dept''';
  -- tabel, insert, update, delete (peran; kosong = tidak ada yang boleh)
  a text[][];
begin
  a := array[
    ['users',       D||','||W,              '*',                                    ''],
    ['master',      '''User'','||D||','||W, D||','||W,                              '''User'','||D||','||W],
    ['pemohon',     D,                      D,                                      D],
    ['request',     '''User'','||D,         '''User'',''Atasan'','||D,              '''User'','||D],
    ['item',        '''User'','||D,         '''User'',''Atasan'','||D||','||W,      '''User'','||D],
    ['konsolidasi', D,                      D||','||W,                              D],
    ['srl',         D,                      D,                                      D],
    ['kedatangan',  W, '', W], ['serahterima', W, '', W], ['pengingat', W, '', W]];
  for p in select policyname, tablename from pg_policies where schemaname = 'public'
           and tablename in ('users','master','pemohon','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','tx','meta','stok') loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
  for i in 1..array_length(a, 1) loop
    execute format('alter table public.%I enable row level security', a[i][1]);
    execute format('revoke all on public.%I from anon', a[i][1]);
    execute format('grant select, insert, update, delete on public.%I to authenticated', a[i][1]);
    execute format('create policy nrb_baca on public.%I for select to authenticated using ((select public.nrb_peran()) is not null)', a[i][1]);
    if a[i][2] <> '' then execute format('create policy nrb_tambah on public.%I for insert to authenticated with check ((select public.nrb_peran()) in (%s))', a[i][1], a[i][2]); end if;
    if a[i][3] = '*' then execute format('create policy nrb_ubah on public.%I for update to authenticated using ((select public.nrb_peran()) is not null) with check (true)', a[i][1]);
    elsif a[i][3] <> '' then execute format('create policy nrb_ubah on public.%I for update to authenticated using ((select public.nrb_peran()) in (%s)) with check (true)', a[i][1], a[i][3]); end if;
    if a[i][4] <> '' then execute format('create policy nrb_hapus on public.%I for delete to authenticated using ((select public.nrb_peran()) in (%s))', a[i][1], a[i][4]); end if;
  end loop;
end $$;

-- User: hanya barang baru sementara (NEW-...) di master, dan hanya request miliknya sendiri
create policy nrb_user_tambah on public.master as restrictive for insert to authenticated with check ((select public.nrb_peran()) <> 'User' or k like 'NEW-%');
create policy nrb_user_hapus on public.master as restrictive for delete to authenticated using ((select public.nrb_peran()) <> 'User' or k like 'NEW-%');
create policy nrb_user_tambah on public.request as restrictive for insert to authenticated with check ((select public.nrb_peran()) <> 'User' or lower("by") = (select public.nrb_uid()));
create policy nrb_user_hapus on public.request as restrictive for delete to authenticated using ((select public.nrb_peran()) <> 'User' or lower("by") = (select public.nrb_uid()));

-- Catatan transaksi: hanya milik sendiri. Penanda versi dan stok: hanya baca.
alter table public.tx enable row level security;
create policy nrb_milik on public.tx for all to authenticated using (lower(actor) = (select public.nrb_uid())) with check (lower(actor) = (select public.nrb_uid()) and (select public.nrb_peran()) is not null);
revoke all on public.tx from anon; grant select, insert, update, delete on public.tx to authenticated;
alter table public.meta enable row level security;
create policy nrb_baca on public.meta for select to authenticated using (true);
revoke all on public.meta from anon, authenticated; grant select on public.meta to authenticated;
do $$ begin
  if to_regclass('public.stok') is not null then
    alter table public.stok enable row level security;
    create policy nrb_baca on public.stok for select to authenticated using ((select public.nrb_peran()) is not null);
    revoke all on public.stok from anon, authenticated; grant select on public.stok to authenticated;
  end if;
end $$;

-- 2) Aturan isi baris yang tidak bisa diungkapkan lewat kebijakan. Hanya berlaku untuk pengguna aplikasi (SQL Editor tidak terkena).
create or replace function public.nrb_jaga() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a public.users; r public.request;
begin
  if coalesce(auth.jwt() ->> 'email', '') = '' then return new; end if;
  select * into a from public.users u where lower(u.id) = lower(split_part(auth.jwt() ->> 'email', '@', 1)) and coalesce(u."off", '') <> 'Y';
  if a.id is null then raise exception 'Akun tidak ditemukan atau nonaktif.' using errcode = '42501'; end if;

  if tg_table_name = 'users' then
    if a.role = 'Admin Warehouse' then return new; end if;
    if a.role = 'Admin Dept' and new.dept = a.dept and new.role in ('User', 'Atasan', 'Admin Dept')
       and (tg_op = 'INSERT' or (old.dept = a.dept and old.role in ('User', 'Atasan', 'Admin Dept') and new.id = old.id)) then return new; end if;
    if tg_op = 'UPDATE' and old.id = a.id
       and (new.id, new.dept, new.role, new.boss, new."off") is not distinct from (old.id, old.dept, old.role, old.boss, old."off") then return new; end if;
    raise exception 'Anda tidak berhak mengubah data pengguna ini.' using errcode = '42501';
  end if;

  if tg_table_name = 'request' then
    if tg_op = 'UPDATE' and new."by" <> old."by" then raise exception 'Pembuat request tidak bisa diganti.' using errcode = '42501'; end if;
    if tg_op = 'UPDATE' and new.st = old.st then return new; end if;
    if a.role = 'User' then
      if new.st in ('Draft', 'Menunggu Approval', 'Dibatalkan') and new."by" = a.id and (tg_op = 'INSERT' or old.st in ('Draft', 'Menunggu Approval', 'Dibatalkan')) then return new; end if;
    elsif a.role = 'Atasan' then
      if new.st in ('Menunggu Approval', 'Disetujui', 'Ditolak') and exists (select 1 from public.users u where u.id = new."by" and u.boss = a.id) then return new; end if;
    elsif a.role = 'Admin Dept' then
      if exists (select 1 from public.users u where u.id = new."by" and u.dept = a.dept)
         and (tg_op = 'INSERT' and new.st = 'Disetujui' or tg_op = 'UPDATE' and old."by" = a.id and new.st in ('Disetujui', 'Dibatalkan')) then return new; end if;
    end if;
    raise exception 'Anda tidak berhak mengubah status request ini.' using errcode = '42501';
  end if;

  -- item: User hanya boleh mengisi barang request miliknya dan tidak bisa menyetujui sendiri
  if a.role = 'User' then
    if new.status not in ('Draft', 'Menunggu Approval', 'Dibatalkan') or new.kon <> '' then raise exception 'Status barang ini hanya bisa diubah atasan atau admin.' using errcode = '42501'; end if;
    select * into r from public.request q where q.id = new.req;
    if r.id is not null and r."by" <> a.id then raise exception 'Ini bukan request Anda.' using errcode = '42501'; end if;
  elsif a.role = 'Atasan' and (new.kode, new.qty, new.req) is distinct from (old.kode, old.qty, old.req) then
    raise exception 'Atasan hanya menyetujui atau menolak.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.nrb_jaga() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['users', 'request', 'item'] loop
    execute format('drop trigger if exists nrb_jaga on public.%I', t);
    execute format('create trigger nrb_jaga before insert or update on public.%I for each row execute function public.nrb_jaga()', t);
  end loop;
end $$;
notify pgrst, 'reload schema';

-- >>>>> bagian/50-multi-plant.sql
-- ===== Beberapa plant dalam satu database =====
-- Tiap plant tambahan punya schema sendiri (mis. ngoro): tabel, aturan akses, dan akun login terpisah total. Plant asal tetap di schema public;
-- tabelnya tidak dipindah dan isinya tidak diubah. Yang dipakai bersama hanya uraian master item (kode, nama, satuan, buffer, lead time, kelas, spek).
-- Akun login plant tambahan memakai awalan nama plant (ngoro.andi@...), jadi akun satu plant tidak pernah dikenali plant lain.

-- 1) Pemeriksaan awal: berhenti sebelum mengubah apa pun bila database belum lengkap
do $$
declare t text; kurang text[] := '{}';
begin
  foreach t in array array['users','master','pemohon','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','meta','monitor'] loop
    if to_regclass('public.' || t) is null then kurang := kurang || t; end if;
  end loop;
  if array_length(kurang, 1) > 0 then raise exception 'DIBATALKAN: tabel % belum ada. Jalankan dulu migrasi yang lama.', array_to_string(kurang, ', '); end if;
  foreach t in array array['k','n','sat','buf','kons','lead','cls','spek','stok','at','_v','tx'] loop
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'master' and column_name = t) then kurang := kurang || t; end if;
  end loop;
  if array_length(kurang, 1) > 0 then raise exception 'DIBATALKAN: kolom master (%) belum ada. Jalankan dulu migrasi yang lama.', array_to_string(kurang, ', '); end if;
  if not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                 where i.indrelid = 'public.master'::regclass and i.indisunique and i.indnatts = 1 and i.indpred is null and a.attname = 'k') then
    raise exception 'DIBATALKAN: kode di tabel master belum unik.';
  end if;
end $$;

-- 2) Daftar plant (dibaca layar login)
create table if not exists public.nrb_plant (skema text primary key check (skema ~ '^[a-z][a-z0-9]{2,19}$'), nama text not null, urut int not null default 100);
alter table public.nrb_plant enable row level security;
revoke all on public.nrb_plant from public, anon, authenticated;
create or replace function public.nrb_plants() returns table (kode text, nama text)
language sql stable security definer set search_path = '' as $$ select p.skema, p.nama from public.nrb_plant p order by p.urut, p.nama $$;
revoke all on function public.nrb_plants() from public;
grant execute on function public.nrb_plants() to anon, authenticated;

-- 3) Master item bersama: perubahan uraian di satu plant disalin ke plant lain. Stock dan waktunya tetap milik masing-masing.
--    Item sementara (NEW-...) tidak dibagikan. Item yang dihapus di satu plant tidak ikut dihapus di plant lain.
create or replace function public.nrb_antre_master() returns trigger
language plpgsql security definer set search_path = '' as $$ begin perform pg_advisory_xact_lock(hashtext('nrb-master')); return null; end $$;
create or replace function public.nrb_bagi_master() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p text;
begin
  if pg_trigger_depth() > 1 then return null; end if;
  for p in select x.skema from public.nrb_plant x where x.skema <> tg_table_schema and to_regclass(x.skema || '.master') is not null order by 1 loop
    execute format($q$
      insert into %I.master as t (k, n, sat, buf, kons, lead, cls, spek, _v, tx)
      select b.k, coalesce(b.n, ''), coalesce(b.sat, ''), coalesce(b.buf, ''), coalesce(b.kons, ''), coalesce(b.lead, ''), coalesce(b.cls, ''), coalesce(b.spek, ''), '1', 'BAGI-MASTER'
      from baru b where b.k not like 'NEW-%%'
      on conflict (k) do update set n = excluded.n, sat = excluded.sat, buf = excluded.buf, kons = excluded.kons, lead = excluded.lead, cls = excluded.cls, spek = excluded.spek,
        _v = (coalesce(nullif(t._v, ''), '0')::int + 1)::text, tx = 'BAGI-MASTER'
      where (coalesce(t.n, ''), coalesce(t.sat, ''), coalesce(t.buf, ''), coalesce(t.kons, ''), coalesce(t.lead, ''), coalesce(t.cls, ''), coalesce(t.spek, ''))
        is distinct from (excluded.n, excluded.sat, excluded.buf, excluded.kons, excluded.lead, excluded.cls, excluded.spek)$q$, p);
  end loop;
  return null;
end $$;
revoke all on function public.nrb_antre_master() from public, anon, authenticated;
revoke all on function public.nrb_bagi_master() from public, anon, authenticated;
create or replace function public.nrb_pasang_bagi(p text) returns void language plpgsql set search_path = '' as $$
begin
  execute format('drop trigger if exists nrb_antre_master on %I.master', p);
  execute format('drop trigger if exists nrb_bagi_tambah on %I.master', p);
  execute format('drop trigger if exists nrb_bagi_ubah on %I.master', p);
  execute format('create trigger nrb_antre_master before insert or update on %I.master for each statement execute function public.nrb_antre_master()', p);
  execute format('create trigger nrb_bagi_tambah after insert on %I.master referencing new table as baru for each statement execute function public.nrb_bagi_master()', p);
  execute format('create trigger nrb_bagi_ubah after update on %I.master referencing new table as baru for each statement execute function public.nrb_bagi_master()', p);
end $$;
revoke all on function public.nrb_pasang_bagi(text) from public, anon, authenticated;

-- Membuka schema semua plant untuk aplikasi (sama dengan mengisi "Exposed schemas" di dashboard). Schema yang sudah terbuka dipertahankan.
-- Setelah ini daftar schema diatur dari sini, bukan dari dashboard. Kembali ke pengaturan dashboard:
--   alter role authenticator reset pgrst.db_schemas; notify pgrst, 'reload config';
create or replace function public.nrb_buka_schema() returns text language plpgsql set search_path = '' as $$
declare lama text; semua text;
begin
  select split_part(c, '=', 2) into lama from pg_catalog.pg_roles r, unnest(r.rolconfig) c where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%';
  select string_agg(s, ', ' order by o) into semua from (
    select s, min(o) as o from (
      select btrim(x, ' "') as s, n as o from unnest(string_to_array(coalesce(lama, 'public, graphql_public'), ',')) with ordinality y(x, n)
      union all select p.skema, 100 + p.urut from public.nrb_plant p) z
    where s <> '' and to_regnamespace(quote_ident(s)) is not null group by s) w;
  execute format('alter role authenticator set pgrst.db_schemas = %L', semua);
  perform pg_notify('pgrst', 'reload config');
  perform pg_notify('pgrst', 'reload schema');
  return semua;
exception when others then return null; -- tidak diizinkan: diisi manual di dashboard
end $$;
revoke all on function public.nrb_buka_schema() from public, anon, authenticated;

-- Admin pertama plant lain dibuat dari aplikasi oleh Admin Warehouse plant asal, HANYA selama plant itu belum punya admin.
create or replace function public.nrb_plant_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p record; ada boolean; hasil jsonb := '[]';
begin
  if public.nrb_peran() is distinct from 'Admin Warehouse' then raise exception 'Hanya Admin Warehouse.' using errcode = '42501'; end if;
  for p in select * from public.nrb_plant where skema <> 'public' order by urut loop
    execute format('select exists (select 1 from %I.users where role = ''Admin Warehouse'' and coalesce("off", '''') <> ''Y'')', p.skema) into ada;
    hasil := hasil || jsonb_build_array(jsonb_build_object('kode', p.skema, 'nama', p.nama, 'admin', ada));
  end loop;
  return hasil;
end $$;
create or replace function public.nrb_plant_admin(p_plant text, p_nama text, p_pin text) returns text language plpgsql security definer set search_path = '' as $$
declare x jsonb; klaim text := current_setting('request.jwt.claims', true);
begin
  perform pg_advisory_xact_lock(hashtext('nrb-plant-admin'));
  select v into x from jsonb_array_elements(public.nrb_plant_status()) v where v ->> 'kode' = p_plant;
  if x is null then raise exception 'Plant tidak dikenal.'; end if;
  if (x ->> 'admin')::boolean then raise exception 'Plant % sudah punya admin. Pengguna lain ditambah oleh admin plant itu.', x ->> 'nama' using errcode = '42501'; end if;
  -- pemanggil bukan pengguna plant tujuan: identitasnya dilepas hanya selama admin pertama dibuat (hak sudah diperiksa di atas)
  perform set_config('request.jwt.claims', '', true);
  execute format('select %I.nrb_admin_pertama($1, $2)', p_plant) using p_nama, p_pin;
  perform set_config('request.jwt.claims', coalesce(klaim, ''), true);
  return btrim(p_nama);
end $$;
revoke all on function public.nrb_plant_status() from public, anon;
revoke all on function public.nrb_plant_admin(text, text, text) from public, anon;
grant execute on function public.nrb_plant_status() to authenticated;
grant execute on function public.nrb_plant_admin(text, text, text) to authenticated;

-- 4) Pemasang satu plant. Menambah plant keempat cukup: select nrb_pasang_plant('cibitung', 'Cibitung');  Aman diulang.
create or replace function public.nrb_pasang_plant(p_kode text, p_nama text) returns text
language plpgsql set search_path = '' as $PASANG$
declare isi text := $ISI$
create or replace function __PLANT__.nrb_nama_akun() returns text
language sql stable set search_path = '' as $$
  select case when starts_with(e, '__PLANT__.') then substr(e, length('__PLANT__.') + 1) else '' end from (select lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1)) as e) x
$$;
revoke all on function __PLANT__.nrb_nama_akun() from public, anon;
grant execute on function __PLANT__.nrb_nama_akun() to authenticated;
do $$ begin
  if to_regclass('__PLANT__.users') is not null and to_regclass('__PLANT__.nrb_pasang') is null then
    raise exception 'DIBATALKAN: project Supabase ini sudah punya tabel aplikasi. Berkas ini hanya untuk project BARU yang masih kosong.';
  end if;
end $$;
create table if not exists __PLANT__.nrb_pasang (id int primary key default 1 check (id = 1), at timestamptz not null default now());
insert into __PLANT__.nrb_pasang default values on conflict (id) do nothing;
alter table __PLANT__.nrb_pasang enable row level security;
revoke all on __PLANT__.nrb_pasang from public, anon, authenticated;
create extension if not exists pgcrypto with schema extensions;
do $$
declare
  d text[][] := array[
    ['users','id','id,n,dept,role,boss,hp,off,_v,tx'],
    ['master','k','k,n,sat,buf,kons,lead,cls,spek,at,stok,dept,_v,tx'],
    ['pemohon','id','id,n,dept,aktif,_v,tx'],
    ['request','id','id,by,pemohon,tgl,st,cat,at,_v,tx'],
    ['item','id','id,req,kode,qty,datang,pakai,status,appr,kon,tahan,alasan,tipe,urgent,spek,mesin,ket,_v,tx'],
    ['konsolidasi','id','id,dept,by,kode,tahap,srl,ero,tutup,alasan,_v,tx'],
    ['srl','no','no,dept,est,ro,tx'],
    ['kedatangan','id','kon,qty,lebih,by,cat,tgl,id,at,tx'],
    ['serahterima','id','item,qty,to,tgl,id,at,tx'],
    ['pengingat','id','item,by,at,id,tx'],
    ['tx','tx','tx,action,actor,at,status,msg,ms']];
  i int;
begin
  for i in 1..array_length(d, 1) loop
    execute format('create table if not exists __PLANT__.%I (seq bigint generated always as identity, %s, primary key (%I))', d[i][1],
      (select string_agg(format('%I text not null default ''''', c), ', ' order by o) from unnest(string_to_array(d[i][3], ',')) with ordinality u(c, o)), d[i][2]);
    execute format('create index if not exists %I on __PLANT__.%I (seq)', d[i][1] || '_seq_ix', d[i][1]);
    execute format('alter table __PLANT__.%I enable row level security', d[i][1]);
  end loop;
end $$;
create index if not exists item_req_ix on __PLANT__.item(req);
create index if not exists item_kode_ix on __PLANT__.item(kode);
create index if not exists item_kon_ix on __PLANT__.item(kon) where kon <> '';
create index if not exists item_status_ix on __PLANT__.item(status);
create index if not exists konsolidasi_srl_ix on __PLANT__.konsolidasi(srl);
create index if not exists konsolidasi_kode_ix on __PLANT__.konsolidasi(kode);
create index if not exists kedatangan_kon_ix on __PLANT__.kedatangan(kon);
create index if not exists serahterima_item_ix on __PLANT__.serahterima(item);
create index if not exists pengingat_item_ix on __PLANT__.pengingat(item);
create index if not exists request_by_ix on __PLANT__.request("by");
create table if not exists __PLANT__.stok (k text primary key, stok text default '', smin text default '', smax text default '', at text default '');
alter table __PLANT__.stok enable row level security;
create table if not exists __PLANT__.meta (id int primary key default 1 check (id = 1), ver bigint not null default 1, mver bigint not null default 1, sver bigint not null default 1);
insert into __PLANT__.meta (id) values (1) on conflict (id) do nothing;
alter table __PLANT__.meta enable row level security;
create or replace function __PLANT__.nrb_bump() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'stok' then update __PLANT__.meta set sver = sver + 1 where id = 1;
  elsif tg_table_name = 'master' then update __PLANT__.meta set ver = ver + 1, mver = mver + 1 where id = 1;
  else update __PLANT__.meta set ver = ver + 1 where id = 1; end if;
  return null;
end $$;
revoke all on function __PLANT__.nrb_bump() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['users','master','pemohon','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','stok'] loop
    execute format('drop trigger if exists nrb_bump on __PLANT__.%I', t);
    execute format('create trigger nrb_bump after insert or update or delete on __PLANT__.%I for each statement execute function __PLANT__.nrb_bump()', t);
  end loop;
end $$;
create or replace function __PLANT__.nrb_caller() returns text
language sql stable security definer set search_path = '' as $$
  select u.id || '|' || u.role || '|' || u.dept from __PLANT__.users u
  where lower(u.id) = __PLANT__.nrb_nama_akun() and coalesce(u."off", '') <> 'Y' limit 1
$$;
revoke all on function __PLANT__.nrb_caller() from public, anon;
grant execute on function __PLANT__.nrb_caller() to authenticated;
create or replace function __PLANT__.login_users() returns table (id text, n text, dept text, role text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.n, u.dept, u.role from __PLANT__.users u where coalesce(u."off", '') <> 'Y' order by u.seq
$$;
revoke all on function __PLANT__.login_users() from public;
grant execute on function __PLANT__.login_users() to anon, authenticated;
create or replace function __PLANT__.nrb_peran() returns text
language sql stable security definer set search_path = __PLANT__ as $$
  select u.role from __PLANT__.users u
  where lower(u.id) = __PLANT__.nrb_nama_akun()
    and coalesce(u."off", '') <> 'Y'
  limit 1
$$;
create or replace function __PLANT__.nrb_dept_pengguna() returns text
language sql stable security definer set search_path = __PLANT__ as $$
  select coalesce(u.dept, '') from __PLANT__.users u
  where lower(u.id) = __PLANT__.nrb_nama_akun()
    and coalesce(u."off", '') <> 'Y'
  limit 1
$$;
create table if not exists __PLANT__.monitor (
  seq      bigint generated always as identity,
  id       text primary key,
  src      text default '',   -- Source (EAM / QAD)
  pra      text default '',   -- No. Pra RO
  ro       text default '',   -- No. RO
  tipe     text default '',
  dept     text default '',   -- Departemen RO
  dso      text default '',   -- Department SO
  prog     text default '',   -- Progress
  urgent   text default '',
  pemohon  text default '',
  butuh    text default '',   -- Tgl. Butuh (YYYY-MM-DD)
  akhir    text default '',   -- Tgl. Akhir
  qty      text default '',
  um       text default '',
  kode     text default '',
  nama     text default '',
  spek     text default '',
  ket      text default '',
  req      text default '',   -- User Request
  req_tgl  text default '',   -- Tgl. Buat
  ap       text default '',   -- rantai persetujuan: JSON [[label, nama, tanggal], ...]
  eam      text default '',
  pool     text default '',
  purch    text default '',
  eam_no   text default '',
  imp_by   text default '',   -- id pengguna yang mengimpor
  imp_dept text default '',   -- dept pengimpor (dasar "ganti data dept saya")
  imp_at   text default '',   -- waktu impor (WIB)
  batch    text default ''    -- penanda satu kali impor
);
create index if not exists monitor_pra_idx on __PLANT__.monitor (pra);
create index if not exists monitor_impdept_idx on __PLANT__.monitor (imp_dept, batch);
alter table __PLANT__.monitor enable row level security;
drop policy if exists "monitor_select" on __PLANT__.monitor;
drop policy if exists "auth_insert" on __PLANT__.monitor;
drop policy if exists "auth_update" on __PLANT__.monitor;
drop policy if exists "auth_delete" on __PLANT__.monitor;
create policy "monitor_select" on __PLANT__.monitor for select to authenticated using (__PLANT__.nrb_peran() is not null);
grant select on __PLANT__.monitor to authenticated;
revoke insert, update, delete on __PLANT__.monitor from authenticated, anon;
create or replace function __PLANT__.nrb_monitor_import(
  p_rows jsonb, p_batch text, p_last boolean default false, p_replace boolean default true
) returns jsonb
language plpgsql security definer set search_path = __PLANT__ as $$
declare
  v_me   text := __PLANT__.nrb_nama_akun();
  v_dept text := __PLANT__.nrb_dept_pengguna();
  v_now  text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
  v_n    int := 0;
  v_del  int := 0;
begin
  if __PLANT__.nrb_peran() is distinct from 'Admin Dept' then
    raise exception 'Hanya Admin Dept yang boleh mengimpor monitoring.' using errcode = '42501';
  end if;
  if p_batch is null or p_batch !~ '^[A-Za-z0-9_-]{8,80}$' then
    raise exception 'Penanda impor tidak valid.' using errcode = '22023';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Baris impor harus berupa daftar.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 3000 then
    raise exception 'Maksimal 3000 baris per kiriman.' using errcode = '22023';
  end if;
  insert into __PLANT__.monitor as m (id, src, pra, ro, tipe, dept, dso, prog, urgent, pemohon, butuh, akhir, qty, um, kode, nama, spek, ket,
                                   req, req_tgl, ap, eam, pool, purch, eam_no, imp_by, imp_dept, imp_at, batch)
  select distinct on (x.id) x.id, coalesce(x.src,''), coalesce(x.pra,''), coalesce(x.ro,''), coalesce(x.tipe,''), coalesce(x.dept,''), coalesce(x.dso,''),
         coalesce(x.prog,''), coalesce(x.urgent,''), coalesce(x.pemohon,''), coalesce(x.butuh,''), coalesce(x.akhir,''), coalesce(x.qty,''),
         coalesce(x.um,''), coalesce(x.kode,''), coalesce(x.nama,''), coalesce(x.spek,''), coalesce(x.ket,''), coalesce(x.req,''),
         coalesce(x.req_tgl,''), coalesce(x.ap,''), coalesce(x.eam,''), coalesce(x.pool,''), coalesce(x.purch,''), coalesce(x.eam_no,''),
         v_me, v_dept, v_now, p_batch
  from jsonb_to_recordset(p_rows) as x(id text, src text, pra text, ro text, tipe text, dept text, dso text, prog text, urgent text,
         pemohon text, butuh text, akhir text, qty text, um text, kode text, nama text, spek text, ket text, req text, req_tgl text,
         ap text, eam text, pool text, purch text, eam_no text)
  where coalesce(x.id, '') <> '' and coalesce(x.pra, '') <> ''
  order by x.id
  on conflict (id) do update set
    src = excluded.src, pra = excluded.pra, ro = excluded.ro, tipe = excluded.tipe, dept = excluded.dept, dso = excluded.dso,
    prog = excluded.prog, urgent = excluded.urgent, pemohon = excluded.pemohon, butuh = excluded.butuh, akhir = excluded.akhir,
    qty = excluded.qty, um = excluded.um, kode = excluded.kode, nama = excluded.nama, spek = excluded.spek, ket = excluded.ket,
    req = excluded.req, req_tgl = excluded.req_tgl, ap = excluded.ap, eam = excluded.eam, pool = excluded.pool,
    purch = excluded.purch, eam_no = excluded.eam_no, imp_by = excluded.imp_by, imp_dept = excluded.imp_dept,
    imp_at = excluded.imp_at, batch = excluded.batch;
  get diagnostics v_n = row_count;
  if p_last and p_replace and v_dept <> '' then
    delete from __PLANT__.monitor where imp_dept = v_dept and batch <> p_batch;
    get diagnostics v_del = row_count;
  end if;
  return jsonb_build_object('ok', true, 'tersimpan', v_n, 'dihapus', v_del, 'waktu', v_now);
end $$;
revoke all on function __PLANT__.nrb_monitor_import(jsonb, text, boolean, boolean) from public, anon;
grant execute on function __PLANT__.nrb_monitor_import(jsonb, text, boolean, boolean) to authenticated;
revoke all on function __PLANT__.nrb_peran() from public, anon;
revoke all on function __PLANT__.nrb_dept_pengguna() from public, anon;
grant execute on function __PLANT__.nrb_peran() to authenticated;
grant execute on function __PLANT__.nrb_dept_pengguna() to authenticated;
notify pgrst, 'reload schema';
alter table __PLANT__.srl add column if not exists ro text default '';
alter table __PLANT__.master add column if not exists stok text default '';
alter table __PLANT__.master add column if not exists dept text default '';
create table if not exists __PLANT__.monitor_dok (
  seq    bigint generated always as identity,
  id     text primary key,
  ro     text default '',
  po     text default '',
  by_id  text default '',
  at     text default ''
);
alter table __PLANT__.monitor_dok enable row level security;
drop policy if exists "monitor_dok_select" on __PLANT__.monitor_dok;
create policy "monitor_dok_select" on __PLANT__.monitor_dok for select to authenticated using (__PLANT__.nrb_peran() is not null);
grant select on __PLANT__.monitor_dok to authenticated;
revoke insert, update, delete on __PLANT__.monitor_dok from authenticated, anon;
create or replace function __PLANT__.nrb_monitor_dok(p_ids jsonb, p_ro text, p_po text) returns jsonb
language plpgsql security definer set search_path = __PLANT__ as $$
declare
  v_me  text := __PLANT__.nrb_nama_akun();
  v_now text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
  v_n   int := 0;
begin
  if __PLANT__.nrb_peran() is distinct from 'Admin Dept' then
    raise exception 'Hanya Admin Dept yang boleh mengisi No. RO / No. PO.' using errcode = '42501';
  end if;
  if p_ids is null or jsonb_typeof(p_ids) <> 'array' or jsonb_array_length(p_ids) > 500 then
    raise exception 'Daftar barang tidak valid.' using errcode = '22023';
  end if;
  if length(coalesce(p_ro, '')) > 60 or length(coalesce(p_po, '')) > 60 then
    raise exception 'Nomor terlalu panjang.' using errcode = '22023';
  end if;
  insert into __PLANT__.monitor_dok as d (id, ro, po, by_id, at)
  select distinct m.id, trim(coalesce(p_ro, '')), trim(coalesce(p_po, '')), v_me, v_now
  from jsonb_array_elements_text(p_ids) as x(id) join __PLANT__.monitor m on m.id = x.id
  on conflict (id) do update set ro = excluded.ro, po = excluded.po, by_id = excluded.by_id, at = excluded.at;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'tersimpan', v_n);
end $$;
revoke all on function __PLANT__.nrb_monitor_dok(jsonb, text, text) from public, anon;
grant execute on function __PLANT__.nrb_monitor_dok(jsonb, text, text) to authenticated;
notify pgrst, 'reload schema';
create or replace function __PLANT__.nrb_peran() returns text
language sql stable security definer set search_path = __PLANT__ as $$
  select u.role from __PLANT__.users u
  where lower(u.id) = __PLANT__.nrb_nama_akun()
    and coalesce(u."off", '') <> 'Y'
  limit 1
$$;
revoke all on function __PLANT__.nrb_peran() from public, anon;
grant execute on function __PLANT__.nrb_peran() to authenticated;
create table if not exists __PLANT__.monitor_alasan (
  seq    bigint generated always as identity,
  key    text primary key,      -- jenis|No. SRL|kode (jenis "lebih" memuat angka, jadi alasan diminta lagi bila angkanya berubah)
  pra    text default '',
  kode   text default '',
  nama   text default '',
  alasan text default '',
  by_id  text default '',
  at     text default ''
);
create table if not exists __PLANT__.monitor_alasan_log (
  id     bigint generated always as identity primary key,
  key    text not null,
  alasan text default '',
  aksi   text default '',      -- isi / ubah / hapus
  by_id  text default '',
  at     text default ''
);
alter table __PLANT__.monitor_alasan enable row level security;
alter table __PLANT__.monitor_alasan_log enable row level security;
drop policy if exists "monitor_alasan_select" on __PLANT__.monitor_alasan;
create policy "monitor_alasan_select" on __PLANT__.monitor_alasan for select to authenticated using (__PLANT__.nrb_peran() = 'Admin Dept');
grant select on __PLANT__.monitor_alasan to authenticated;
revoke insert, update, delete on __PLANT__.monitor_alasan from authenticated, anon;
revoke all on __PLANT__.monitor_alasan_log from public, anon, authenticated;
create or replace function __PLANT__.nrb_monitor_alasan(p_key text, p_pra text, p_kode text, p_nama text, p_alasan text) returns jsonb
language plpgsql security definer set search_path = __PLANT__ as $$
declare
  v_me   text := __PLANT__.nrb_nama_akun();
  v_now  text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
  v_al   text := btrim(coalesce(p_alasan, ''));
  v_aksi text;
begin
  if __PLANT__.nrb_peran() is distinct from 'Admin Dept' then
    raise exception 'Hanya Admin Dept yang boleh mengisi alasan selisih.' using errcode = '42501';
  end if;
  if btrim(coalesce(p_key, '')) = '' or length(p_key) > 200 then
    raise exception 'Kunci selisih tidak valid.' using errcode = '22023';
  end if;
  if length(v_al) > 200 then
    raise exception 'Alasan maksimal 200 huruf.' using errcode = '22023';
  end if;
  if length(coalesce(p_pra, '')) > 60 or length(coalesce(p_kode, '')) > 60 or length(coalesce(p_nama, '')) > 200 then
    raise exception 'Data terlalu panjang.' using errcode = '22023';
  end if;
  if v_al = '' then
    delete from __PLANT__.monitor_alasan where key = p_key;
    v_aksi := 'hapus';
  else
    v_aksi := case when exists (select 1 from __PLANT__.monitor_alasan where key = p_key) then 'ubah' else 'isi' end;
    insert into __PLANT__.monitor_alasan as a (key, pra, kode, nama, alasan, by_id, at)
    values (p_key, coalesce(p_pra, ''), coalesce(p_kode, ''), coalesce(p_nama, ''), v_al, v_me, v_now)
    on conflict (key) do update set pra = excluded.pra, kode = excluded.kode, nama = excluded.nama,
      alasan = excluded.alasan, by_id = excluded.by_id, at = excluded.at;
  end if;
  insert into __PLANT__.monitor_alasan_log (key, alasan, aksi, by_id, at) values (p_key, v_al, v_aksi, v_me, v_now);
  return jsonb_build_object('ok', true, 'aksi', v_aksi);
end $$;
revoke all on function __PLANT__.nrb_monitor_alasan(text, text, text, text, text) from public, anon;
grant execute on function __PLANT__.nrb_monitor_alasan(text, text, text, text, text) to authenticated;
notify pgrst, 'reload schema';
create or replace function __PLANT__.nrb_peran() returns text
language sql stable security definer set search_path = __PLANT__ as $$
  select u.role from __PLANT__.users u
  where lower(u.id) = __PLANT__.nrb_nama_akun()
    and coalesce(u."off", '') <> 'Y'
  limit 1
$$;
revoke all on function __PLANT__.nrb_peran() from public, anon;
grant execute on function __PLANT__.nrb_peran() to authenticated;
create or replace function __PLANT__.nrb_db_limit_bytes() returns bigint
language sql immutable as $$ select 524288000::bigint $$;
revoke all on function __PLANT__.nrb_db_limit_bytes() from public, anon, authenticated;
create schema if not exists backup___PLANT__;
create table if not exists backup___PLANT__.snap (
  id   bigint generated always as identity primary key,
  at   timestamptz not null default now(),
  tbl  text not null,
  n    int  not null default 0,
  data jsonb not null
);
create index if not exists snap_at_idx on backup___PLANT__.snap (at desc);
alter table backup___PLANT__.snap enable row level security;
revoke all on schema backup___PLANT__ from public, anon, authenticated;
revoke all on backup___PLANT__.snap from public, anon, authenticated;
create or replace function backup___PLANT__.run(p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = __PLANT__, backup___PLANT__ as $$
declare
  v_tbls text[] := array['users','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','pemohon'];
  t      text;
  v_data jsonb;
  v_at   timestamptz := now();
  v_used bigint := pg_database_size(current_database());
  v_lim  bigint := __PLANT__.nrb_db_limit_bytes();
  v_last timestamptz;
  v_rows bigint := 0;
  v_tab  int := 0;
  v_del  int := 0;
begin
  if v_used >= v_lim * 0.95 then
    return jsonb_build_object('ok', false, 'dilewati', 'penuh');
  end if;
  select max(at) into v_last from backup___PLANT__.snap;
  if not p_force and v_last is not null and v_last > now() - interval '1 hour' then
    return jsonb_build_object('ok', true, 'dilewati', 'baru');
  end if;
  foreach t in array v_tbls loop
    if to_regclass('__PLANT__.' || quote_ident(t)) is null then continue; end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from __PLANT__.%I x', t) into v_data;
    insert into backup___PLANT__.snap (at, tbl, n, data) values (v_at, t, jsonb_array_length(v_data), v_data);
    v_rows := v_rows + jsonb_array_length(v_data);
    v_tab := v_tab + 1;
  end loop;
  delete from backup___PLANT__.snap
  where at <> v_at
    and (at < now() - interval '7 days'
         or at not in (select distinct s.at from backup___PLANT__.snap s order by s.at desc limit 14));
  get diagnostics v_del = row_count;
  return jsonb_build_object('ok', true, 'tabel', v_tab, 'baris', v_rows, 'dihapus', v_del,
                            'waktu', to_char(v_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI'));
end $$;
revoke all on function backup___PLANT__.run(boolean) from public, anon, authenticated;
create or replace function __PLANT__.nrb_butuh_admin() returns void
language plpgsql stable security definer set search_path = __PLANT__ as $$
begin
  if __PLANT__.nrb_peran() is null or __PLANT__.nrb_peran() not in ('Admin Warehouse', 'Admin Dept') then
    raise exception 'Hanya admin yang boleh melihat penyimpanan dan backup.' using errcode = '42501';
  end if;
end $$;
revoke all on function __PLANT__.nrb_butuh_admin() from public, anon, authenticated;
create or replace function __PLANT__.nrb_backup_now() returns jsonb
language plpgsql security definer set search_path = __PLANT__, backup___PLANT__ as $$
begin
  perform __PLANT__.nrb_butuh_admin();
  return backup___PLANT__.run(true);
end $$;
revoke all on function __PLANT__.nrb_backup_now() from public, anon;
grant execute on function __PLANT__.nrb_backup_now() to authenticated;
create or replace function __PLANT__.nrb_db_usage() returns jsonb
language plpgsql security definer set search_path = __PLANT__, backup___PLANT__ as $$
declare
  v_total bigint := pg_database_size(current_database());
  v_tabs  jsonb;
  v_sum   bigint;
begin
  perform __PLANT__.nrb_butuh_admin();
  with t as (
    select n.nspname as s, c.relname as t, pg_total_relation_size(c.oid) as b, greatest(c.reltuples, 0)::bigint as r
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p')
      and n.nspname not in ('pg_catalog', 'information_schema', 'auth', 'storage', 'extensions', 'graphql', 'graphql_public',
                            'realtime', 'supabase_functions', 'vault', 'net', 'cron', 'pgsodium', 'pgsodium_masks', 'pgbouncer',
                            'supabase_migrations', '_realtime', '_analytics', 'pg_toast')
      and n.nspname not like 'pg\_%'
  ), top as (select * from t order by b desc limit 12)
  select coalesce(jsonb_agg(jsonb_build_object('t', case when s = '__PLANT__' then t else s || '.' || t end, 'bytes', b, 'rows', r) order by b desc), '[]'::jsonb),
         coalesce(sum(b), 0)
  into v_tabs, v_sum from top;
  return jsonb_build_object(
    'bytes', v_total,
    'limit', __PLANT__.nrb_db_limit_bytes(),
    'tables', v_tabs,
    'lain', greatest(v_total - v_sum, 0),
    'backup_bytes', coalesce(pg_total_relation_size('backup___PLANT__.snap'), 0),
    'backups', (select count(distinct at) from backup___PLANT__.snap),
    'last_backup', (select to_char(max(at) at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI') from backup___PLANT__.snap)
  );
end $$;
revoke all on function __PLANT__.nrb_db_usage() from public, anon;
grant execute on function __PLANT__.nrb_db_usage() to authenticated;
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('nrb-backup-harian-__PLANT__', '0 20 * * *', 'select backup___PLANT__.run(false)');
exception when others then
  raise notice 'Jadwal otomatis belum aktif: aktifkan pg_cron di Database > Extensions lalu jalankan ulang berkas ini. (%)', sqlerrm;
end $$;
notify pgrst, 'reload schema';
do $$ begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net belum aktif. Aktifkan di Database > Extensions > pg_net, lalu jalankan ulang berkas ini. (%)', sqlerrm;
end $$;
create or replace function __PLANT__.nrb_peran() returns text
language sql stable security definer set search_path = __PLANT__ as $$
  select u.role from __PLANT__.users u
  where lower(u.id) = __PLANT__.nrb_nama_akun()
    and coalesce(u."off", '') <> 'Y'
  limit 1
$$;
revoke all on function __PLANT__.nrb_peran() from public, anon;
grant execute on function __PLANT__.nrb_peran() to authenticated;
create table if not exists __PLANT__.wa_cfg (
  id       int primary key default 1 check (id = 1),
  token    text default '',
  aktif    boolean not null default false,
  templ    text default '',                -- kosong = pakai templat bawaan
  last_seq bigint not null default 0,      -- kedatangan.seq terakhir yang sudah diproses
  upd_by   text default '',
  upd_at   text default ''
);
insert into __PLANT__.wa_cfg (id, last_seq)
select 1, coalesce((select max(seq) from __PLANT__.kedatangan), 0)
where not exists (select 1 from __PLANT__.wa_cfg);
create table if not exists __PLANT__.wa_log (
  id     bigint generated always as identity primary key,
  at     text default '',
  dept   text default '',
  target text default '',
  n_item int default 0,
  req_id bigint,                           -- id permintaan pg_net (untuk membaca balasan Fonnte)
  ket    text default ''
);
alter table __PLANT__.wa_cfg enable row level security;
alter table __PLANT__.wa_log enable row level security;
revoke all on __PLANT__.wa_cfg from public, anon, authenticated;
revoke all on __PLANT__.wa_log from public, anon, authenticated;
create or replace function __PLANT__.nrb_wa_norm(p text) returns text
language sql immutable as $$
  select case when s.d ~ '^628[0-9]{8,11}$' then s.d end
  from (select case when regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') like '0%'
                    then '62' || substr(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), 2)
                    else regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') end as d) s
$$;
create or replace function __PLANT__.nrb_wa_templ_default() returns text
language sql immutable as $$
  select E'*SIPRAK: barang sudah datang*\nDept {dept}, {tanggal}\n\n{daftar}\n\nTotal {jumlah} item. Buka SIPRAK untuk melihat detail dan mengambil barang.'
$$;
create or replace function __PLANT__.nrb_wa_butuh_wh() returns void
language plpgsql stable security definer set search_path = __PLANT__ as $$
begin
  if __PLANT__.nrb_peran() is distinct from 'Admin Warehouse' then
    raise exception 'Hanya Admin Warehouse yang boleh mengatur notifikasi WhatsApp.' using errcode = '42501';
  end if;
end $$;
create or replace function __PLANT__.nrb_wa_kirim(p_token text, p_target text, p_msg text) returns bigint
language plpgsql security definer set search_path = __PLANT__, extensions as $$
begin
  return net.http_post(
    url := 'https://api.fonnte.com/send',
    body := jsonb_build_object('target', p_target, 'message', p_msg, 'countryCode', '62'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', p_token),
    timeout_milliseconds := 10000
  );
end $$;
create or replace function __PLANT__.nrb_wa_get() returns jsonb
language plpgsql security definer set search_path = __PLANT__ as $$
declare c __PLANT__.wa_cfg;
begin
  perform __PLANT__.nrb_wa_butuh_wh();
  select * into c from __PLANT__.wa_cfg where id = 1;
  return jsonb_build_object(
    'aktif', c.aktif,
    'token_set', coalesce(c.token, '') <> '',
    'token_tail', case when coalesce(c.token, '') <> '' then right(c.token, 4) else '' end,
    'templ', coalesce(c.templ, ''),
    'templ_default', __PLANT__.nrb_wa_templ_default(),
    'pg_net', exists (select 1 from pg_extension where extname = 'pg_net'),
    'penerima', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'n', u.n, 'dept', u.dept, 'ok', __PLANT__.nrb_wa_norm(u.hp) is not null) order by u.dept, u.n)
      from __PLANT__.users u where u.role = 'Admin Dept' and coalesce(u."off", '') <> 'Y'
    ), '[]'::jsonb)
  );
end $$;
create or replace function __PLANT__.nrb_wa_set(
  p_token text default null, p_aktif boolean default null, p_templ text default null, p_hapus_token boolean default false
) returns jsonb
language plpgsql security definer set search_path = __PLANT__ as $$
declare
  c __PLANT__.wa_cfg;
  v_tok text;
  v_me  text := __PLANT__.nrb_nama_akun();
  v_now text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
begin
  perform __PLANT__.nrb_wa_butuh_wh();
  select * into c from __PLANT__.wa_cfg where id = 1 for update;
  v_tok := coalesce(c.token, '');
  if p_hapus_token then
    v_tok := '';
  elsif p_token is not null and btrim(p_token) <> '' then
    if btrim(p_token) !~ '^\S{6,200}$' then
      raise exception 'Token Fonnte tidak valid. Salin ulang token dari akun Fonnte (tanpa spasi).' using errcode = '22023';
    end if;
    v_tok := btrim(p_token);
  end if;
  if p_templ is not null and length(p_templ) > 1500 then
    raise exception 'Templat pesan terlalu panjang (maksimal 1500 karakter).' using errcode = '22023';
  end if;
  if p_aktif is true and v_tok = '' then
    raise exception 'Isi token Fonnte dulu sebelum mengaktifkan notifikasi.' using errcode = '22023';
  end if;
  update __PLANT__.wa_cfg set
    token = v_tok,
    aktif = case when v_tok = '' then false else coalesce(p_aktif, aktif) end,
    templ = coalesce(p_templ, templ),
    last_seq = case when p_aktif is true and not aktif then coalesce((select max(seq) from __PLANT__.kedatangan), 0) else last_seq end,
    upd_by = v_me, upd_at = v_now
  where id = 1;
  return jsonb_build_object('ok', true);
end $$;
create or replace function __PLANT__.nrb_wa_test(p_target text) returns jsonb
language plpgsql security definer set search_path = __PLANT__ as $$
declare v_tok text; v_t text; v_id bigint;
begin
  perform __PLANT__.nrb_wa_butuh_wh();
  select coalesce(token, '') into v_tok from __PLANT__.wa_cfg where id = 1;
  if v_tok = '' then raise exception 'Isi dan simpan token Fonnte dulu.' using errcode = '22023'; end if;
  v_t := __PLANT__.nrb_wa_norm(p_target);
  if v_t is null then raise exception 'Nomor tidak valid. Contoh: 081234567890.' using errcode = '22023'; end if;
  v_id := __PLANT__.nrb_wa_kirim(v_tok, v_t, 'SIPRAK: tes notifikasi WhatsApp berhasil. Pesan ini dikirim dari pengaturan Pengguna.');
  insert into __PLANT__.wa_log (at, dept, target, n_item, req_id, ket)
  values (to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI'), 'TES', v_t, 0, v_id, 'Pesan uji');
  return jsonb_build_object('ok', true, 'req_id', v_id);
end $$;
create or replace function __PLANT__.nrb_wa_hasil(p_req_id bigint) returns jsonb
language plpgsql security definer set search_path = __PLANT__ as $$
declare r record;
begin
  perform __PLANT__.nrb_wa_butuh_wh();
  if to_regclass('net._http_response') is null then return jsonb_build_object('ada', false); end if;
  select h.status_code, left(h.content, 300) as body, h.timed_out, h.error_msg into r
  from net._http_response h where h.id = p_req_id;
  if not found then return jsonb_build_object('ada', false); end if;
  return jsonb_build_object('ada', true, 'status', r.status_code, 'body', coalesce(r.body, ''),
                            'galat', coalesce(r.error_msg, case when r.timed_out then 'Waktu habis' end));
end $$;
create or replace function __PLANT__.nrb_wa_log(p_limit int default 20) returns jsonb
language plpgsql security definer set search_path = __PLANT__ as $$
declare v jsonb; n int := least(greatest(coalesce(p_limit, 20), 1), 100);
begin
  perform __PLANT__.nrb_wa_butuh_wh();
  if to_regclass('net._http_response') is not null then
    select coalesce(jsonb_agg(x order by x.id desc), '[]'::jsonb) into v from (
      select l.id, l.at, l.dept, l.target, l.n_item, l.ket, h.status_code as status, left(h.content, 200) as body, h.error_msg as galat
      from __PLANT__.wa_log l left join net._http_response h on h.id = l.req_id
      order by l.id desc limit n) x;
  else
    select coalesce(jsonb_agg(x order by x.id desc), '[]'::jsonb) into v from (
      select l.id, l.at, l.dept, l.target, l.n_item, l.ket from __PLANT__.wa_log l order by l.id desc limit n) x;
  end if;
  return v;
end $$;
create or replace function __PLANT__.nrb_wa_kedatangan() returns jsonb
language plpgsql security definer set search_path = __PLANT__ as $$
declare
  c      __PLANT__.wa_cfg;
  v_max  bigint;
  v_now  text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
  v_tgl  text := to_char(now() at time zone 'Asia/Jakarta', 'DD-MM-YYYY HH24:MI');
  v_tpl  text;
  d      record;
  v_n    int;
  v_more int;
  v_list text;
  v_to   text[];
  v_msg  text;
  v_id   bigint;
  v_kirim int := 0;
  v_pen   int := 0;
  v_err   int := 0;
  v_tanpa text[] := '{}';
begin
  perform __PLANT__.nrb_wa_butuh_wh();
  select * into c from __PLANT__.wa_cfg where id = 1 for update;
  if not c.aktif or coalesce(c.token, '') = '' then
    return jsonb_build_object('ok', true, 'dilewati', 'nonaktif');
  end if;
  select max(seq) into v_max from __PLANT__.kedatangan;
  if v_max is null or v_max <= c.last_seq then
    return jsonb_build_object('ok', true, 'kirim', 0, 'penerima', 0, 'tanpa_penerima', '[]'::jsonb);
  end if;
  v_tpl := coalesce(nullif(btrim(c.templ), ''), __PLANT__.nrb_wa_templ_default());
  for d in
    select distinct coalesce(k.dept, '') as dept
    from __PLANT__.kedatangan kd join __PLANT__.konsolidasi k on k.id = kd.kon
    where kd.seq > c.last_seq and kd.seq <= v_max
    order by 1
  loop
    with brg as (
      select k.kode, coalesce(nullif(m.n, ''), k.kode) as nama, coalesce(m.sat, '') as sat,
             sum(case when kd.qty ~ '^-?[0-9]+(\.[0-9]+)?$' then kd.qty::numeric else 0 end) as q
      from __PLANT__.kedatangan kd
      join __PLANT__.konsolidasi k on k.id = kd.kon
      left join __PLANT__.master m on m.k = k.kode
      where kd.seq > c.last_seq and kd.seq <= v_max and coalesce(k.dept, '') = d.dept
      group by k.kode, m.n, m.sat
    ), urut as (select b.*, row_number() over (order by b.kode) as rn from brg b)
    select count(*),
           string_agg(format('- %s %s: %s %s', kode, nama, trim_scale(q), sat), E'\n' order by rn) filter (where rn <= 15),
           count(*) filter (where rn > 15)
    into v_n, v_list, v_more from urut;
    if v_more > 0 then v_list := v_list || E'\n- dan ' || v_more || ' item lainnya'; end if;
    select array_agg(distinct __PLANT__.nrb_wa_norm(u.hp)) into v_to
    from __PLANT__.users u
    where u.role = 'Admin Dept' and u.dept = d.dept and coalesce(u."off", '') <> 'Y' and __PLANT__.nrb_wa_norm(u.hp) is not null;
    if v_to is null or d.dept = '' then
      v_tanpa := v_tanpa || coalesce(nullif(d.dept, ''), '(tanpa dept)');
      insert into __PLANT__.wa_log (at, dept, target, n_item, ket) values (v_now, d.dept, '', v_n, 'Tidak ada Admin Dept dengan nomor WA di dept ini');
      continue;
    end if;
    v_msg := replace(replace(replace(replace(v_tpl, '{dept}', d.dept), '{tanggal}', v_tgl), '{daftar}', coalesce(v_list, '')), '{jumlah}', v_n::text);
    begin
      v_id := __PLANT__.nrb_wa_kirim(c.token, array_to_string(v_to, ','), v_msg);
      insert into __PLANT__.wa_log (at, dept, target, n_item, req_id, ket) values (v_now, d.dept, array_to_string(v_to, ','), v_n, v_id, 'Dikirim ke Fonnte');
      v_kirim := v_kirim + 1;
      v_pen := v_pen + array_length(v_to, 1);
    exception when others then
      v_err := v_err + 1;
      insert into __PLANT__.wa_log (at, dept, target, n_item, ket) values (v_now, d.dept, array_to_string(v_to, ','), v_n, 'Gagal: ' || left(sqlerrm, 200));
    end;
  end loop;
  if not (v_kirim = 0 and v_err > 0) then
    update __PLANT__.wa_cfg set last_seq = v_max where id = 1;
  end if;
  delete from __PLANT__.wa_log where id < (select max(id) - 500 from __PLANT__.wa_log);
  return jsonb_build_object('ok', v_err = 0, 'kirim', v_kirim, 'penerima', v_pen, 'gagal', v_err, 'tanpa_penerima', to_jsonb(v_tanpa));
end $$;
do $$
declare f text;
begin
  foreach f in array array[
    'nrb_wa_get()', 'nrb_wa_set(text, boolean, text, boolean)', 'nrb_wa_test(text)', 'nrb_wa_hasil(bigint)',
    'nrb_wa_log(int)', 'nrb_wa_kedatangan()'
  ] loop
    execute format('revoke all on function __PLANT__.%s from public, anon', f);
    execute format('grant execute on function __PLANT__.%s to authenticated', f);
  end loop;
  foreach f in array array['nrb_wa_kirim(text, text, text)', 'nrb_wa_butuh_wh()', 'nrb_wa_templ_default()', 'nrb_wa_norm(text)'] loop
    execute format('revoke all on function __PLANT__.%s from public, anon, authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
create or replace function __PLANT__.nrb_import_master(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := __PLANT__.nrb_caller();
  w text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
  n_total int; n_baru int := 0; n_ubah int := 0; n_sama int; first_k text;
begin
  if c is null or split_part(c, '|', 2) not in ('Admin Dept', 'Admin Warehouse') then
    raise exception 'Hanya admin yang boleh mengimpor stock/master item.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 8000 then
    raise exception 'Data harus berupa daftar baris (maksimal 8000 per impor).';
  end if;
  drop table if exists pg_temp._imp;
  create temp table _imp on commit drop as
  select distinct on (nk) nk, ord, j from (
    select upper(regexp_replace(btrim(x.j ->> 'k'), '\s+', '-', 'g')) as nk, x.ord, x.j
    from jsonb_array_elements(p_rows) with ordinality as x(j, ord)
  ) s
  where nk <> '' and btrim(coalesce(j ->> 'n', '')) <> '' and btrim(coalesce(j ->> 'sat', '')) <> ''
  order by nk, ord desc;
  select count(*) into n_total from _imp;
  select nk into first_k from _imp order by ord limit 1;
  with m as (
    select t.k, i.j, t.stok as stok0, t.dept as dept0 from __PLANT__.master t
    join _imp i on upper(regexp_replace(btrim(t.k), '\s+', '-', 'g')) = i.nk
  )
  update __PLANT__.master t set
    n = m.j ->> 'n', sat = m.j ->> 'sat', buf = coalesce(m.j ->> 'buf', '0'), kons = coalesce(m.j ->> 'kons', '0'),
    lead = coalesce(m.j ->> 'lead', '3'), cls = coalesce(m.j ->> 'cls', ''),
    stok = case when m.j ? 'stok' then m.j ->> 'stok' else t.stok end,
    dept = case when m.j ? 'dept' then m.j ->> 'dept' else t.dept end,
    at = w, _v = (coalesce(nullif(t._v, ''), '0')::int + 1)::text, tx = 'IMPOR-MASTER'
  from m
  where t.k = m.k and (t.n, t.sat, t.buf, t.kons, t.lead, t.cls, t.stok, t.dept) is distinct from
    (m.j ->> 'n', m.j ->> 'sat', coalesce(m.j ->> 'buf', '0'), coalesce(m.j ->> 'kons', '0'), coalesce(m.j ->> 'lead', '3'), coalesce(m.j ->> 'cls', ''),
     case when m.j ? 'stok' then m.j ->> 'stok' else t.stok end, case when m.j ? 'dept' then m.j ->> 'dept' else t.dept end);
  get diagnostics n_ubah = row_count;
  insert into __PLANT__.master (k, n, sat, buf, kons, lead, cls, stok, dept, at, _v, tx)
  select i.nk, i.j ->> 'n', i.j ->> 'sat', coalesce(i.j ->> 'buf', '0'), coalesce(i.j ->> 'kons', '0'), coalesce(i.j ->> 'lead', '3'),
         coalesce(i.j ->> 'cls', ''), coalesce(i.j ->> 'stok', ''), coalesce(i.j ->> 'dept', ''), w, '1', 'IMPOR-MASTER'
  from _imp i
  where not exists (select 1 from __PLANT__.master t where upper(regexp_replace(btrim(t.k), '\s+', '-', 'g')) = i.nk);
  get diagnostics n_baru = row_count;
  n_sama := n_total - n_baru - n_ubah;
  if first_k is not null then
    update __PLANT__.master t set at = w
    where upper(regexp_replace(btrim(t.k), '\s+', '-', 'g')) = first_k and t.at is distinct from w;
  end if;
  return jsonb_build_object('baru', n_baru, 'ubah', n_ubah, 'sama', n_sama, 'total', n_total);
end $$;
revoke all on function __PLANT__.nrb_import_master(jsonb) from public, anon;
grant execute on function __PLANT__.nrb_import_master(jsonb) to authenticated;
notify pgrst, 'reload schema';
create extension if not exists pgcrypto with schema extensions;
create or replace function __PLANT__.nrb_akun_tulis(p_id text, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := '__PLANT__.' || lower(btrim(p_id)) || '@login.siprak.app'; v_uid uuid;
begin
  if p_pin is null or p_pin !~ '^[0-9]{3,6}$' then raise exception 'PIN harus 3 sampai 6 angka.'; end if;
  if p_pin ~ '^(.)\1+$' or p_pin in ('123', '321', '1234', '4321', '12345', '54321', '123456', '654321') then raise exception 'PIN terlalu mudah ditebak. Pakai kombinasi lain.'; end if;
  select u.id into v_uid from auth.users u where u.email = v_email limit 1;
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                            created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', v_email, extensions.crypt(p_pin, extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_uid, v_uid::text, jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  else
    update auth.users set encrypted_password = extensions.crypt(p_pin, extensions.gen_salt('bf')), updated_at = now() where id = v_uid;
  end if;
end $$;
revoke all on function __PLANT__.nrb_akun_tulis(text, text) from public, anon, authenticated;
create or replace function __PLANT__.nrb_set_pin(p_id text, p_pin text) returns text
language plpgsql security definer set search_path = '' as $$
declare a __PLANT__.users; t __PLANT__.users;
begin
  select * into a from __PLANT__.users u where lower(u.id) = __PLANT__.nrb_nama_akun() and coalesce(u."off", '') <> 'Y';
  if a.id is null then raise exception 'Akun tidak ditemukan atau nonaktif.' using errcode = '42501'; end if;
  select * into t from __PLANT__.users u where lower(u.id) = lower(btrim(p_id));
  if t.id is null then raise exception 'Pengguna tidak ditemukan.'; end if;
  if t.id <> a.id and a.role <> 'Admin Warehouse'
     and not (a.role = 'Admin Dept' and t.dept = a.dept and t.role in ('User', 'Atasan', 'Admin Dept')) then
    raise exception 'Anda tidak berhak mengatur PIN pengguna ini.' using errcode = '42501';
  end if;
  perform __PLANT__.nrb_akun_tulis(t.id, p_pin);
  return t.n;
end $$;
revoke all on function __PLANT__.nrb_set_pin(text, text) from public, anon;
grant execute on function __PLANT__.nrb_set_pin(text, text) to authenticated;
notify pgrst, 'reload schema';
create or replace function __PLANT__.nrb_uid() returns text
language sql stable set search_path = '' as $$ select __PLANT__.nrb_nama_akun() $$;
create or replace function __PLANT__.nrb_peran() returns text
language sql stable security definer set search_path = '' as $$
  select u.role from __PLANT__.users u where lower(u.id) = __PLANT__.nrb_nama_akun() and coalesce(u."off", '') <> 'Y' limit 1
$$;
revoke all on function __PLANT__.nrb_uid() from public, anon;
revoke all on function __PLANT__.nrb_peran() from public, anon;
grant execute on function __PLANT__.nrb_uid() to authenticated;
grant execute on function __PLANT__.nrb_peran() to authenticated;
do $$
declare
  p record; i int;
  W constant text := '''Admin Warehouse''';  D constant text := '''Admin Dept''';
  a text[][];
begin
  a := array[
    ['users',       D||','||W,              '*',                                    ''],
    ['master',      '''User'','||D||','||W, D||','||W,                              '''User'','||D||','||W],
    ['pemohon',     D,                      D,                                      D],
    ['request',     '''User'','||D,         '''User'',''Atasan'','||D,              '''User'','||D],
    ['item',        '''User'','||D,         '''User'',''Atasan'','||D||','||W,      '''User'','||D],
    ['konsolidasi', D,                      D||','||W,                              D],
    ['srl',         D,                      D,                                      D],
    ['kedatangan',  W, '', W], ['serahterima', W, '', W], ['pengingat', W, '', W]];
  for p in select policyname, tablename from pg_policies where schemaname = '__PLANT__'
           and tablename in ('users','master','pemohon','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','tx','meta','stok') loop
    execute format('drop policy %I on __PLANT__.%I', p.policyname, p.tablename);
  end loop;
  for i in 1..array_length(a, 1) loop
    execute format('alter table __PLANT__.%I enable row level security', a[i][1]);
    execute format('revoke all on __PLANT__.%I from anon', a[i][1]);
    execute format('grant select, insert, update, delete on __PLANT__.%I to authenticated', a[i][1]);
    execute format('create policy nrb_baca on __PLANT__.%I for select to authenticated using ((select __PLANT__.nrb_peran()) is not null)', a[i][1]);
    if a[i][2] <> '' then execute format('create policy nrb_tambah on __PLANT__.%I for insert to authenticated with check ((select __PLANT__.nrb_peran()) in (%s))', a[i][1], a[i][2]); end if;
    if a[i][3] = '*' then execute format('create policy nrb_ubah on __PLANT__.%I for update to authenticated using ((select __PLANT__.nrb_peran()) is not null) with check (true)', a[i][1]);
    elsif a[i][3] <> '' then execute format('create policy nrb_ubah on __PLANT__.%I for update to authenticated using ((select __PLANT__.nrb_peran()) in (%s)) with check (true)', a[i][1], a[i][3]); end if;
    if a[i][4] <> '' then execute format('create policy nrb_hapus on __PLANT__.%I for delete to authenticated using ((select __PLANT__.nrb_peran()) in (%s))', a[i][1], a[i][4]); end if;
  end loop;
end $$;
create policy nrb_user_tambah on __PLANT__.master as restrictive for insert to authenticated with check ((select __PLANT__.nrb_peran()) <> 'User' or k like 'NEW-%');
create policy nrb_user_hapus on __PLANT__.master as restrictive for delete to authenticated using ((select __PLANT__.nrb_peran()) <> 'User' or k like 'NEW-%');
create policy nrb_user_tambah on __PLANT__.request as restrictive for insert to authenticated with check ((select __PLANT__.nrb_peran()) <> 'User' or lower("by") = (select __PLANT__.nrb_uid()));
create policy nrb_user_hapus on __PLANT__.request as restrictive for delete to authenticated using ((select __PLANT__.nrb_peran()) <> 'User' or lower("by") = (select __PLANT__.nrb_uid()));
alter table __PLANT__.tx enable row level security;
create policy nrb_milik on __PLANT__.tx for all to authenticated using (lower(actor) = (select __PLANT__.nrb_uid())) with check (lower(actor) = (select __PLANT__.nrb_uid()) and (select __PLANT__.nrb_peran()) is not null);
revoke all on __PLANT__.tx from anon; grant select, insert, update, delete on __PLANT__.tx to authenticated;
alter table __PLANT__.meta enable row level security;
create policy nrb_baca on __PLANT__.meta for select to authenticated using (true);
revoke all on __PLANT__.meta from anon, authenticated; grant select on __PLANT__.meta to authenticated;
do $$ begin
  if to_regclass('__PLANT__.stok') is not null then
    alter table __PLANT__.stok enable row level security;
    create policy nrb_baca on __PLANT__.stok for select to authenticated using ((select __PLANT__.nrb_peran()) is not null);
    revoke all on __PLANT__.stok from anon, authenticated; grant select on __PLANT__.stok to authenticated;
  end if;
end $$;
create or replace function __PLANT__.nrb_jaga() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a __PLANT__.users; r __PLANT__.request;
begin
  if coalesce(auth.jwt() ->> 'email', '') = '' then return new; end if;
  select * into a from __PLANT__.users u where lower(u.id) = __PLANT__.nrb_nama_akun() and coalesce(u."off", '') <> 'Y';
  if a.id is null then raise exception 'Akun tidak ditemukan atau nonaktif.' using errcode = '42501'; end if;
  if tg_table_name = 'users' then
    if a.role = 'Admin Warehouse' then return new; end if;
    if a.role = 'Admin Dept' and new.dept = a.dept and new.role in ('User', 'Atasan', 'Admin Dept')
       and (tg_op = 'INSERT' or (old.dept = a.dept and old.role in ('User', 'Atasan', 'Admin Dept') and new.id = old.id)) then return new; end if;
    if tg_op = 'UPDATE' and old.id = a.id
       and (new.id, new.dept, new.role, new.boss, new."off") is not distinct from (old.id, old.dept, old.role, old.boss, old."off") then return new; end if;
    raise exception 'Anda tidak berhak mengubah data pengguna ini.' using errcode = '42501';
  end if;
  if tg_table_name = 'request' then
    if tg_op = 'UPDATE' and new."by" <> old."by" then raise exception 'Pembuat request tidak bisa diganti.' using errcode = '42501'; end if;
    if tg_op = 'UPDATE' and new.st = old.st then return new; end if;
    if a.role = 'User' then
      if new.st in ('Draft', 'Menunggu Approval', 'Dibatalkan') and new."by" = a.id and (tg_op = 'INSERT' or old.st in ('Draft', 'Menunggu Approval', 'Dibatalkan')) then return new; end if;
    elsif a.role = 'Atasan' then
      if new.st in ('Menunggu Approval', 'Disetujui', 'Ditolak') and exists (select 1 from __PLANT__.users u where u.id = new."by" and u.boss = a.id) then return new; end if;
    elsif a.role = 'Admin Dept' then
      if exists (select 1 from __PLANT__.users u where u.id = new."by" and u.dept = a.dept)
         and (tg_op = 'INSERT' and new.st = 'Disetujui' or tg_op = 'UPDATE' and old."by" = a.id and new.st in ('Disetujui', 'Dibatalkan')) then return new; end if;
    end if;
    raise exception 'Anda tidak berhak mengubah status request ini.' using errcode = '42501';
  end if;
  if a.role = 'User' then
    if new.status not in ('Draft', 'Menunggu Approval', 'Dibatalkan') or new.kon <> '' then raise exception 'Status barang ini hanya bisa diubah atasan atau admin.' using errcode = '42501'; end if;
    select * into r from __PLANT__.request q where q.id = new.req;
    if r.id is not null and r."by" <> a.id then raise exception 'Ini bukan request Anda.' using errcode = '42501'; end if;
  elsif a.role = 'Atasan' and (new.kode, new.qty, new.req) is distinct from (old.kode, old.qty, old.req) then
    raise exception 'Atasan hanya menyetujui atau menolak.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function __PLANT__.nrb_jaga() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['users', 'request', 'item'] loop
    execute format('drop trigger if exists nrb_jaga on __PLANT__.%I', t);
    execute format('create trigger nrb_jaga before insert or update on __PLANT__.%I for each row execute function __PLANT__.nrb_jaga()', t);
  end loop;
end $$;
notify pgrst, 'reload schema';
create or replace function __PLANT__.nrb_admin_pertama(p_nama text, p_pin text, p_id text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id text := lower(coalesce(nullif(btrim(p_id), ''), regexp_replace(split_part(btrim(p_nama), ' ', 1), '[^A-Za-z0-9]', '', 'g')));
begin
  if btrim(coalesce(p_nama, '')) = '' or v_id = '' then raise exception 'Isi nama admin.'; end if;
  if exists (select 1 from __PLANT__.users u where u.id = v_id and u.n <> btrim(p_nama)) then
    raise exception 'ID % sudah dipakai orang lain. Isi ID lain: nrb_admin_pertama(nama, pin, id).', v_id;
  end if;
  insert into __PLANT__.users (id, n, dept, role, _v, tx) values (v_id, btrim(p_nama), 'Warehouse', 'Admin Warehouse', '1', 'PASANG')
  on conflict (id) do update set role = 'Admin Warehouse', n = excluded.n, "off" = '';
  perform __PLANT__.nrb_akun_tulis(v_id, p_pin);
  return 'Siap. Buka aplikasi, pilih nama "' || btrim(p_nama) || '", lalu masukkan PIN.';
end $$;
revoke all on function __PLANT__.nrb_admin_pertama(text, text, text) from public, anon, authenticated;
notify pgrst, 'reload schema';
select 'Pemasangan selesai. Langkah berikutnya: select nrb_admin_pertama(''Nama Admin'', ''PIN 3-6 angka'');' as hasil;
$ISI$;
begin
  if p_kode !~ '^[a-z][a-z0-9]{2,19}$' or p_kode in ('public', 'auth', 'storage', 'extensions', 'backup', 'realtime', 'graphql', 'vault', 'cron', 'net') then
    raise exception 'Kode plant harus 3-20 huruf kecil/angka, contoh: ngoro.';
  end if;
  if to_regnamespace(p_kode) is not null and to_regclass(p_kode || '.nrb_pasang') is null then raise exception 'Schema % sudah dipakai untuk hal lain.', p_kode; end if;
  if exists (select 1 from public.users u where lower(u.id) like p_kode || '.%') then raise exception 'Ada ID pengguna plant asal yang berawalan "%."', p_kode; end if;
  execute format('create schema if not exists %I', p_kode);
  execute format('revoke all on schema %I from public', p_kode);
  execute format('grant usage on schema %I to anon, authenticated, service_role', p_kode);
  execute replace(isi, '__PLANT__', p_kode);
  insert into public.nrb_plant (skema, nama, urut) values (p_kode, btrim(p_nama), (select coalesce(max(urut), 0) + 1 from public.nrb_plant))
    on conflict (skema) do update set nama = excluded.nama;
  execute format($q$insert into %I.master (k, n, sat, buf, kons, lead, cls, spek, _v, tx)
    select k, coalesce(n, ''), coalesce(sat, ''), coalesce(buf, ''), coalesce(kons, ''), coalesce(lead, ''), coalesce(cls, ''), coalesce(spek, ''), '1', 'BAGI-MASTER'
    from public.master where k not like 'NEW-%%' on conflict (k) do nothing$q$, p_kode);
  perform public.nrb_pasang_bagi(p_kode);
  perform public.nrb_pasang_salinan(p_kode);
  -- ID pengguna plant asal tidak boleh menyerupai akun plant ini (mencegah pengambilalihan akun)
  execute format('alter table public.users drop constraint if exists %I', 'nrb_bukan_' || p_kode);
  execute format('alter table public.users add constraint %I check (lower(id) not like %L)', 'nrb_bukan_' || p_kode, p_kode || '.%');
  perform public.nrb_buka_schema();
  return 'Plant ' || btrim(p_nama) || ' siap. Buat adminnya di aplikasi: menu Pengguna.';
end $PASANG$;
revoke all on function public.nrb_pasang_plant(text, text) from public, anon, authenticated;

-- 5) Salinan data untuk Google Spreadsheet, diatur SENDIRI oleh admin tiap plant dari menu Penyimpanan.
--    Kunci milik satu plant hanya bisa membaca plant itu. Di database kunci disimpan sebagai sidik (sha256); kuncinya tampil sekali saat dibuat.
drop function if exists public.nrb_kunci_salinan();
drop function if exists public.nrb_salinan(text, text, text);
do $$ begin
  -- versi awal memakai satu kunci untuk semua plant (fungsi cek-nya tidak mengembalikan apa pun)
  if to_regclass('public.nrb_salinan_kunci') is not null then drop function if exists public.nrb_salinan_cek(text); drop table public.nrb_salinan_kunci; end if;
end $$;
create table if not exists public.nrb_salinan_akses (skema text primary key references public.nrb_plant (skema) on delete cascade, sidik text not null unique,
  oleh text not null default '', dibuat text not null default '', url text not null default '', terakhir text not null default '', status text not null default '');
alter table public.nrb_salinan_akses enable row level security;
revoke all on public.nrb_salinan_akses from public, anon, authenticated;
-- Kunci -> plant pemiliknya
create or replace function public.nrb_salinan_cek(p_kunci text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare s text;
begin
  select a.skema into s from public.nrb_salinan_akses a where a.sidik = encode(sha256(convert_to(coalesce(p_kunci, ''), 'UTF8')), 'hex');
  if s is null then raise exception 'Kunci salinan salah.' using errcode = '42501'; end if;
  return s;
end $$;
revoke all on function public.nrb_salinan_cek(text) from public, anon, authenticated;
-- Dipakai fungsi tiap plant di bawah; p_skema tidak pernah datang dari pengguna
create or replace function public.nrb_salinan_atur(p_skema text, p_aksi text, p_peran text, p_uid text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text; a public.nrb_salinan_akses; w text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
begin
  if p_peran is null or p_peran not in ('Admin Warehouse', 'Admin Dept') then raise exception 'Hanya admin yang boleh mengatur salinan Spreadsheet.' using errcode = '42501'; end if;
  if p_aksi = 'buat' then
    k := encode(extensions.gen_random_bytes(24), 'hex');
    insert into public.nrb_salinan_akses (skema, sidik, oleh, dibuat) values (p_skema, encode(sha256(convert_to(k, 'UTF8')), 'hex'), p_uid, w)
      on conflict (skema) do update set sidik = excluded.sidik, oleh = excluded.oleh, dibuat = excluded.dibuat, url = '', terakhir = '', status = '';
    return jsonb_build_object('kunci', k);
  elsif p_aksi = 'putus' then delete from public.nrb_salinan_akses where skema = p_skema; end if;
  select * into a from public.nrb_salinan_akses where skema = p_skema;
  return jsonb_build_object('ada', a.skema is not null, 'oleh', a.oleh, 'dibuat', a.dibuat, 'url', a.url, 'terakhir', a.terakhir, 'status', a.status);
end $$;
revoke all on function public.nrb_salinan_atur(text, text, text, text) from public, anon, authenticated;
create or replace function public.nrb_pasang_salinan(p text) returns void language plpgsql set search_path = '' as $$
declare n text;
begin
  foreach n in array array['info', 'buat', 'putus'] loop
    execute format('create or replace function %1$I.nrb_salinan_%2$s() returns jsonb language sql security definer set search_path = %3$L as $f$ select public.nrb_salinan_atur(%1$L, %2$L, %1$I.nrb_peran(), %1$I.nrb_uid()) $f$', p, n, '');
    execute format('revoke all on function %I.nrb_salinan_%s() from public, anon', p, n);
    execute format('grant execute on function %I.nrb_salinan_%s() to authenticated', p, n);
  end loop;
end $$;
revoke all on function public.nrb_pasang_salinan(text) from public, anon, authenticated;
-- Skrip melapor setelah menyalin, supaya admin melihat status dan tautannya di aplikasi
create or replace function public.nrb_salinan_lapor(p_kunci text, p_url text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare s text := public.nrb_salinan_cek(p_kunci);
begin
  update public.nrb_salinan_akses set status = left(coalesce(p_status, ''), 300), terakhir = to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI'),
    url = case when p_url ~ '^https://docs\.google\.com/spreadsheets/d/[A-Za-z0-9_-]+' then left(p_url, 300) else url end where skema = s;
end $$;
revoke all on function public.nrb_salinan_lapor(text, text, text) from public;
grant execute on function public.nrb_salinan_lapor(text, text, text) to anon;

-- Penanda versi per plant: Spreadsheet hanya mengunduh bagian yang berubah
create or replace function public.nrb_salinan_versi(p_kunci text) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '60s' as $$
declare p record; m jsonb; mon text; hasil jsonb; s text := public.nrb_salinan_cek(p_kunci);
begin
  for p in select * from public.nrb_plant where skema = s loop
    execute format('select to_jsonb(x) from %I.meta x where id = 1', p.skema) into m;
    execute format('select count(*) || ''|'' || coalesce(max(imp_at), '''') || ''|'' || coalesce(max(batch), '''') from %I.monitor', p.skema) into mon;
    if to_regclass(p.skema || '.monitor_dok') is not null then
      execute format('select $1 || ''|'' || count(*) || ''|'' || coalesce(max(at), '''') || ''|'' || coalesce(md5(string_agg(id || ro || po, '','' order by id)), '''') from %I.monitor_dok', p.skema) into mon using mon;
    end if;
    hasil := jsonb_build_object('kode', p.skema, 'nama', p.nama, 'versi', jsonb_build_object(
      'transaksi', m ->> 'ver', 'katalog', (m ->> 'mver') || '|' || coalesce(m ->> 'sver', ''), 'monitoring', md5(mon)));
  end loop;
  return hasil;
end $$;

-- Isi satu lembar: { kolom: [[judul, jenis t|n|d]], baris: [[...]] }. Kolom pertama selalu ID baris.
create or replace function public.nrb_salinan(p_kunci text, p_lembar text) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '60s' as $$
declare s text := public.nrb_salinan_cek(p_kunci); kol text; sql text; brs jsonb; stok text := '';
begin
  case p_lembar
  when 'Request' then
    kol := 'ID:t,No Request:t,Tanggal:d,Departemen:t,Pemohon:t,Kode:t,Nama barang:t,Qty:n,Satuan:t,Tanggal butuh:d,Tanggal pakai:d,Prioritas:t,Type:t,Status:t,Tahap:t,No SRL:t,No RO:t,Estimasi datang:d,Qty datang:n,Datang terakhir:d,Qty diserahkan:n,Diserahkan terakhir:d,Alasan:t,Spek:t,Mesin:t,Keterangan:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(i.id, i.req, left(r.tgl::text, 10), u.dept, coalesce(nullif(p.n, ''), nullif(to_jsonb(r) ->> 'pemohon', ''), u.n, r."by"), i.kode, m.n, i.qty, m.sat,
        i.datang, i.pakai, to_jsonb(i) ->> 'urgent', to_jsonb(i) ->> 'tipe', i.status, k.tahap, k.srl, to_jsonb(l) ->> 'ro', l.est, kd.q, kd.t, sr.q, sr.t,
        i.alasan, to_jsonb(i) ->> 'spek', to_jsonb(i) ->> 'mesin', to_jsonb(i) ->> 'ket') order by i.seq), '[]')
      from @.item i left join @.request r on r.id = i.req left join @.users u on u.id = r."by" left join @.pemohon p on p.id = to_jsonb(r) ->> 'pemohon'
      left join @.master m on m.k = i.kode left join @.konsolidasi k on k.id = i.kon left join @.srl l on l.no = k.srl
      left join (select kon, sum(case when qty::text ~ '^-?[0-9]+([.][0-9]+)?$' then qty::numeric else 0 end) q, max(left(tgl::text, 10)) t from @.kedatangan group by kon) kd on kd.kon = k.id
      left join (select item, sum(case when qty::text ~ '^-?[0-9]+([.][0-9]+)?$' then qty::numeric else 0 end) q, max(left(tgl::text, 10)) t from @.serahterima group by item) sr on sr.item = i.id $q$;
  when 'Kedatangan' then
    kol := 'ID:t,Tanggal:d,No SRL:t,Kode:t,Nama barang:t,Qty:n,Lebih:n,Satuan:t,Dicatat oleh:t,Catatan:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(d.id, left(d.tgl::text, 10), k.srl, k.kode, m.n, d.qty, d.lebih, m.sat, coalesce(u.n, d."by"), d.cat) order by d.seq), '[]')
      from @.kedatangan d left join @.konsolidasi k on k.id = d.kon left join @.master m on m.k = k.kode left join @.users u on u.id = d."by" $q$;
  when 'Serah terima' then
    kol := 'ID:t,Tanggal:d,No Request:t,Kode:t,Nama barang:t,Qty:n,Satuan:t,Penerima:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(d.id, left(d.tgl::text, 10), i.req, i.kode, m.n, d.qty, m.sat, coalesce(p.n, u.n, d."to")) order by d.seq), '[]')
      from @.serahterima d left join @.item i on i.id = d.item left join @.master m on m.k = i.kode left join @.pemohon p on p.id = d."to" left join @.users u on u.id = d."to" $q$;
  when 'Monitoring' then
    kol := 'ID:t,No Pra RO:t,No RO:t,No PO:t,Departemen:t,Progress:t,Kode:t,Nama barang:t,Qty:n,Satuan:t,Pemohon:t,Tanggal butuh:d,Tanggal akhir:d,Urgent:t,Keterangan:t,Waktu impor:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(x.id, x.pra, coalesce(nullif(x.ro, ''), d.ro), d.po, x.dept, x.prog, x.kode, x.nama, x.qty, x.um, x.pemohon, x.butuh, x.akhir, x.urgent, x.ket, x.imp_at) order by x.seq), '[]')
      from @.monitor x left join #DOK# d on d.id = x.id $q$;
    sql := replace(sql, '#DOK#', case when to_regclass(s || '.monitor_dok') is null then '(select null::text id, null::text ro, null::text po)' else '@.monitor_dok' end);
  when 'Katalog' then
    kol := 'Kode:t,Nama barang:t,Satuan:t,Buffer:t,Lead time (hari):n,Kelas:t,Spek:t,Stock:n,Stock diperbarui:t';
    if to_regclass(s || '.stok') is not null then stok := 'x'; end if;
    -- aturan sama dengan gabungStok() di aplikasi: stock dari tabel stok dipakai, kecuali stock di master lebih baru
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(m.k, m.n, m.sat, case when m.buf = '1' then 'Buffer' else 'Non buffer' end, m.lead, m.cls, m.spek,
        case when b.pakai then b.stok else m.stok end, case when b.pakai and b.at > coalesce(replace(m.at, ' ', 'T'), '') then b.at else m.at end) order by m.k), '[]')
      from @.master m left join lateral (select t.stok, coalesce(replace(t.at, ' ', 'T'), '') as at,
        not (coalesce(m.stok, '') <> '' and coalesce(replace(m.at, ' ', 'T'), '') > coalesce(replace(t.at, ' ', 'T'), '')) as pakai
        from #STOK# t where t.k = m.k and coalesce(t.stok, '') <> '') b on true $q$;
    sql := replace(sql, '#STOK#', case when stok = '' then '(select null::text k, null::text stok, null::text at)' else '@.stok' end);
  when 'Pemohon' then
    kol := 'ID:t,Nama:t,Departemen:t,Aktif:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(p.id, p.n, p.dept, p.aktif) order by p.seq), '[]') from @.pemohon p $q$;
  when 'Pengguna' then
    kol := 'ID:t,Nama:t,Departemen:t,Peran:t,Aktif:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(u.id, u.n, u.dept, u.role, case when u."off" = 'Y' then 'Tidak' else 'Ya' end) order by u.seq), '[]') from @.users u $q$;
  else raise exception 'Lembar tidak dikenal.';
  end case;
  execute replace(sql, '@.', quote_ident(s) || '.') into brs;
  return jsonb_build_object('kolom', (select jsonb_agg(jsonb_build_array(split_part(c, ':', 1), split_part(c, ':', 2)) order by o) from unnest(string_to_array(kol, ',')) with ordinality x(c, o)), 'baris', brs);
end $$;
revoke all on function public.nrb_salinan_versi(text) from public;
revoke all on function public.nrb_salinan(text, text) from public;
grant execute on function public.nrb_salinan_versi(text) to anon;
grant execute on function public.nrb_salinan(text, text) to anon;

-- 6) Pasang
insert into public.nrb_plant (skema, nama, urut) values ('public', 'Lemah Abang', 1) on conflict (skema) do nothing;
select public.nrb_pasang_plant('ngoro', 'Ngoro');
select public.nrb_pasang_plant('gresik', 'Gresik');
select public.nrb_pasang_bagi('public');
select public.nrb_pasang_salinan('public');
notify pgrst, 'reload schema';

commit;

-- 7) Hasil: "PERLU DICEK" berarti tabel atau fungsi plant asal itu mungkin masih bisa dipakai akun plant lain
select 'Selesai: ' || string_agg(nama, ', ' order by urut) as hasil from public.nrb_plant
union all
select 'LANGKAH MANUAL: tambahkan schema plant di Integrations > Data API > Settings > Exposed schemas'
where not exists (select 1 from pg_roles r, unnest(r.rolconfig) c where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%ngoro%gresik%')
union all
select 'PERLU DICEK: tabel ' || c.relname from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege('authenticated', c.oid, 'select')
  and (not c.relrowsecurity or exists (select 1 from pg_policies y where y.schemaname = 'public' and y.tablename = c.relname and y.permissive = 'PERMISSIVE'
       and y.cmd in ('SELECT', 'ALL') and y.qual = 'true' and y.tablename <> 'meta'))
union all
select 'PERLU DICEK: fungsi ' || f.proname from pg_proc f
where f.pronamespace = 'public'::regnamespace and f.prosecdef and f.prorettype <> 'trigger'::regtype and has_function_privilege('authenticated', f.oid, 'execute')
  and f.prosrc !~ 'nrb_(peran|caller|butuh_admin|wa_butuh_wh)\(' and f.proname not in ('nrb_plants', 'login_users', 'nrb_peran', 'nrb_caller', 'nrb_dept_pengguna', 'nrb_uid', 'nrb_set_pin', 'nrb_salinan', 'nrb_salinan_versi', 'nrb_salinan_lapor', 'nrb_plant_admin');
