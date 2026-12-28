-- ===== 1. Tabel inti, versi data, dan daftar nama login =====
-- Penjaga: berkas ini HANYA untuk project Supabase baru. Database lama yang sudah berjalan tidak disentuh.
do $$ begin
  if to_regclass('public.users') is not null and to_regclass('public.nrb_pasang') is null then
    raise exception 'DIBATALKAN: project Supabase ini sudah punya tabel aplikasi. Berkas ini hanya untuk project BARU yang masih kosong.';
  end if;
end $$;
create table if not exists public.nrb_pasang (id int primary key default 1 check (id = 1), at timestamptz not null default now());
insert into public.nrb_pasang default values on conflict (id) do nothing;
alter table public.nrb_pasang enable row level security;
revoke all on public.nrb_pasang from public, anon, authenticated;

create extension if not exists pgcrypto with schema extensions;

-- Semua kolom teks (sama dengan yang dibaca/ditulis aplikasi, lihat DEFAULT_COLS di src/lib/supa.js); kunci utama menolak id ganda.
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
    execute format('create table if not exists public.%I (seq bigint generated always as identity, %s, primary key (%I))', d[i][1],
      (select string_agg(format('%I text not null default ''''', c), ', ' order by o) from unnest(string_to_array(d[i][3], ',')) with ordinality u(c, o)), d[i][2]);
    execute format('create index if not exists %I on public.%I (seq)', d[i][1] || '_seq_ix', d[i][1]);
    execute format('alter table public.%I enable row level security', d[i][1]);
  end loop;
end $$;

create index if not exists item_req_ix on public.item(req);
create index if not exists item_kode_ix on public.item(kode);
create index if not exists item_kon_ix on public.item(kon) where kon <> '';
create index if not exists item_status_ix on public.item(status);
create index if not exists konsolidasi_srl_ix on public.konsolidasi(srl);
create index if not exists konsolidasi_kode_ix on public.konsolidasi(kode);
create index if not exists kedatangan_kon_ix on public.kedatangan(kon);
create index if not exists serahterima_item_ix on public.serahterima(item);
create index if not exists pengingat_item_ix on public.pengingat(item);
create index if not exists request_by_ix on public.request("by");

create table if not exists public.stok (k text primary key, stok text default '', smin text default '', smax text default '', at text default '');
alter table public.stok enable row level security;

-- Penanda versi: aplikasi cukup membaca satu baris ini untuk tahu ada perubahan atau tidak.
create table if not exists public.meta (id int primary key default 1 check (id = 1), ver bigint not null default 1, mver bigint not null default 1, sver bigint not null default 1);
insert into public.meta (id) values (1) on conflict (id) do nothing;
alter table public.meta enable row level security;

create or replace function public.nrb_bump() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'stok' then update public.meta set sver = sver + 1 where id = 1;
  elsif tg_table_name = 'master' then update public.meta set ver = ver + 1, mver = mver + 1 where id = 1;
  else update public.meta set ver = ver + 1 where id = 1; end if;
  return null;
end $$;
revoke all on function public.nrb_bump() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['users','master','pemohon','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','stok'] loop
    execute format('drop trigger if exists nrb_bump on public.%I', t);
    execute format('create trigger nrb_bump after insert or update or delete on public.%I for each statement execute function public.nrb_bump()', t);
  end loop;
end $$;

-- Pengguna yang sedang login: 'id|role|dept' (null bila tidak dikenal atau nonaktif)
create or replace function public.nrb_caller() returns text
language sql stable security definer set search_path = '' as $$
  select u.id || '|' || u.role || '|' || u.dept from public.users u
  where lower(u.id) = lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1)) and coalesce(u."off", '') <> 'Y' limit 1
$$;
revoke all on function public.nrb_caller() from public, anon;
grant execute on function public.nrb_caller() to authenticated;

-- Daftar nama di layar login: hanya pengguna aktif, tanpa nomor WhatsApp
create or replace function public.login_users() returns table (id text, n text, dept text, role text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.n, u.dept, u.role from public.users u where coalesce(u."off", '') <> 'Y' order by u.seq
$$;
revoke all on function public.login_users() from public;
grant execute on function public.login_users() to anon, authenticated;
