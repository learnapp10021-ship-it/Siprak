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
