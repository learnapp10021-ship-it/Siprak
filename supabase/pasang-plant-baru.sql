-- PASANG PLANT BARU: NRB (Nota Request Barang)
-- Tempel SELURUH isi berkas ini di Supabase > SQL Editor pada project BARU yang masih kosong, lalu tekan Run. Aman diulang.
-- Panduan lengkap: PASANG-PLANT-BARU.md
-- Berkas ini dibuat otomatis (npm run build:pasang). Jangan diedit langsung; ubah sumbernya di folder supabase/.

-- >>>>> bagian/01-inti.sql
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

-- >>>>> migrasi-monitoring.sql
-- Migrasi: menu Monitoring (impor laporan "Report Pra RO" oleh Admin Dept).
-- Jalankan SEKALI di Supabase > SQL Editor. Aman diulang. Tidak mengubah atau menghapus tabel yang sudah ada.
--
-- Hak akses ditegakkan DI DATABASE (bukan hanya di aplikasi):
--   * Tulis: hanya lewat fungsi nrb_monitor_import(), dan fungsi itu menolak selain peran 'Admin Dept'.
--            Tabel monitor TIDAK punya kebijakan insert/update/delete untuk klien, jadi tidak bisa ditulis langsung.
--   * Baca : semua pengguna login yang aktif (peran apa pun) boleh melihat; kebijakan select memakai nrb_peran() is not null.
-- Peran dicari dari akun login: email '<id>@login.siprak.app' -> users.id -> users.role (pengguna nonaktif ditolak).

-- 1) Peran pengguna yang sedang login
create or replace function public.nrb_peran() returns text
language sql stable security definer set search_path = public as $$
  select u.role from public.users u
  where lower(u.id) = lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1))
    and coalesce(u."off", '') <> 'Y'
  limit 1
$$;

create or replace function public.nrb_dept_pengguna() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(u.dept, '') from public.users u
  where lower(u.id) = lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1))
    and coalesce(u."off", '') <> 'Y'
  limit 1
$$;

-- 2) Tabel monitor: satu baris = satu baris barang di laporan Pra RO. id = "No.PraRO|Kode|Nama" (tambah #2, #3 bila kembar)
create table if not exists public.monitor (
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
create index if not exists monitor_pra_idx on public.monitor (pra);
create index if not exists monitor_impdept_idx on public.monitor (imp_dept, batch);

alter table public.monitor enable row level security;
drop policy if exists "monitor_select" on public.monitor;
drop policy if exists "auth_insert" on public.monitor;
drop policy if exists "auth_update" on public.monitor;
drop policy if exists "auth_delete" on public.monitor;
create policy "monitor_select" on public.monitor for select to authenticated using (public.nrb_peran() is not null);
grant select on public.monitor to authenticated;
revoke insert, update, delete on public.monitor from authenticated, anon;

-- 3) Impor. p_rows = baris hasil baca file (maks. 3000 per panggilan); file besar dikirim bertahap dengan p_batch yang sama.
--    p_last + p_replace: pada bagian terakhir, baris milik dept pengimpor yang BUKAN dari batch ini dihapus
--    (laporan Pra RO adalah potret penuh; baris yang sudah tidak ada di file terbaru ikut hilang).
--    Bila impor berhenti di tengah, p_last tidak pernah terkirim sehingga tidak ada yang dihapus.
create or replace function public.nrb_monitor_import(
  p_rows jsonb, p_batch text, p_last boolean default false, p_replace boolean default true
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me   text := lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1));
  v_dept text := public.nrb_dept_pengguna();
  v_now  text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
  v_n    int := 0;
  v_del  int := 0;
begin
  if public.nrb_peran() is distinct from 'Admin Dept' then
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

  insert into public.monitor as m (id, src, pra, ro, tipe, dept, dso, prog, urgent, pemohon, butuh, akhir, qty, um, kode, nama, spek, ket,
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
    delete from public.monitor where imp_dept = v_dept and batch <> p_batch;
    get diagnostics v_del = row_count;
  end if;

  return jsonb_build_object('ok', true, 'tersimpan', v_n, 'dihapus', v_del, 'waktu', v_now);
end $$;

revoke all on function public.nrb_monitor_import(jsonb, text, boolean, boolean) from public, anon;
grant execute on function public.nrb_monitor_import(jsonb, text, boolean, boolean) to authenticated;
revoke all on function public.nrb_peran() from public, anon;
revoke all on function public.nrb_dept_pengguna() from public, anon;
grant execute on function public.nrb_peran() to authenticated;
grant execute on function public.nrb_dept_pengguna() to authenticated;

notify pgrst, 'reload schema';

-- >>>>> migrasi-monitoring-dok.sql
-- Migrasi: No. RO / No. PO manual di Monitoring, No. RO di SRL, serta Stok dan Dept di master item.
-- Jalankan SEKALI di Supabase > SQL Editor, SETELAH migrasi-monitoring.sql. Aman diulang. Tidak mengubah atau menghapus data.

alter table public.srl add column if not exists ro text default '';
alter table public.master add column if not exists stok text default '';
alter table public.master add column if not exists dept text default '';

-- Isian manual disimpan di tabel TERPISAH dari hasil impor, sehingga impor ulang laporan Pra RO tidak menimpanya.
-- id = id baris pada tabel monitor ("No.PraRO|Kode|Nama").
create table if not exists public.monitor_dok (
  seq    bigint generated always as identity,
  id     text primary key,
  ro     text default '',
  po     text default '',
  by_id  text default '',
  at     text default ''
);
alter table public.monitor_dok enable row level security;
drop policy if exists "monitor_dok_select" on public.monitor_dok;
create policy "monitor_dok_select" on public.monitor_dok for select to authenticated using (public.nrb_peran() is not null);
grant select on public.monitor_dok to authenticated;
revoke insert, update, delete on public.monitor_dok from authenticated, anon;

create or replace function public.nrb_monitor_dok(p_ids jsonb, p_ro text, p_po text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me  text := lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1));
  v_now text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
  v_n   int := 0;
begin
  if public.nrb_peran() is distinct from 'Admin Dept' then
    raise exception 'Hanya Admin Dept yang boleh mengisi No. RO / No. PO.' using errcode = '42501';
  end if;
  if p_ids is null or jsonb_typeof(p_ids) <> 'array' or jsonb_array_length(p_ids) > 500 then
    raise exception 'Daftar barang tidak valid.' using errcode = '22023';
  end if;
  if length(coalesce(p_ro, '')) > 60 or length(coalesce(p_po, '')) > 60 then
    raise exception 'Nomor terlalu panjang.' using errcode = '22023';
  end if;
  insert into public.monitor_dok as d (id, ro, po, by_id, at)
  select distinct m.id, trim(coalesce(p_ro, '')), trim(coalesce(p_po, '')), v_me, v_now
  from jsonb_array_elements_text(p_ids) as x(id) join public.monitor m on m.id = x.id
  on conflict (id) do update set ro = excluded.ro, po = excluded.po, by_id = excluded.by_id, at = excluded.at;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'tersimpan', v_n);
end $$;

revoke all on function public.nrb_monitor_dok(jsonb, text, text) from public, anon;
grant execute on function public.nrb_monitor_dok(jsonb, text, text) to authenticated;

notify pgrst, 'reload schema';

-- >>>>> migrasi-monitoring-alasan.sql
-- Migrasi: alasan selisih antara laporan Pra RO dan request di sistem (menu Monitoring, panel "Perlu tindakan").
-- Jalankan SEKALI di Supabase > SQL Editor. Aman diulang. Tidak mengubah atau menghapus data yang ada.
--
-- Hak akses ditegakkan di database:
--   * Tulis: hanya lewat nrb_monitor_alasan(), yang menolak selain peran 'Admin Dept'. Klien tidak punya izin tulis langsung.
--   * Baca : hanya 'Admin Dept' (panel ini hanya untuk mereka).
-- Alasan disimpan terpisah dari hasil impor (tabel monitor), jadi impor ulang tidak menghapusnya.
-- Setiap perubahan dicatat di monitor_alasan_log (riwayat siapa mengubah apa dan kapan).

create or replace function public.nrb_peran() returns text
language sql stable security definer set search_path = public as $$
  select u.role from public.users u
  where lower(u.id) = lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1))
    and coalesce(u."off", '') <> 'Y'
  limit 1
$$;
revoke all on function public.nrb_peran() from public, anon;
grant execute on function public.nrb_peran() to authenticated;

create table if not exists public.monitor_alasan (
  seq    bigint generated always as identity,
  key    text primary key,      -- jenis|No. SRL|kode (jenis "lebih" memuat angka, jadi alasan diminta lagi bila angkanya berubah)
  pra    text default '',
  kode   text default '',
  nama   text default '',
  alasan text default '',
  by_id  text default '',
  at     text default ''
);
create table if not exists public.monitor_alasan_log (
  id     bigint generated always as identity primary key,
  key    text not null,
  alasan text default '',
  aksi   text default '',      -- isi / ubah / hapus
  by_id  text default '',
  at     text default ''
);
alter table public.monitor_alasan enable row level security;
alter table public.monitor_alasan_log enable row level security;
drop policy if exists "monitor_alasan_select" on public.monitor_alasan;
create policy "monitor_alasan_select" on public.monitor_alasan for select to authenticated using (public.nrb_peran() = 'Admin Dept');
grant select on public.monitor_alasan to authenticated;
revoke insert, update, delete on public.monitor_alasan from authenticated, anon;
revoke all on public.monitor_alasan_log from public, anon, authenticated;

-- Isi atau ubah alasan; alasan kosong = hapus.
create or replace function public.nrb_monitor_alasan(p_key text, p_pra text, p_kode text, p_nama text, p_alasan text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me   text := lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1));
  v_now  text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
  v_al   text := btrim(coalesce(p_alasan, ''));
  v_aksi text;
begin
  if public.nrb_peran() is distinct from 'Admin Dept' then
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
    delete from public.monitor_alasan where key = p_key;
    v_aksi := 'hapus';
  else
    v_aksi := case when exists (select 1 from public.monitor_alasan where key = p_key) then 'ubah' else 'isi' end;
    insert into public.monitor_alasan as a (key, pra, kode, nama, alasan, by_id, at)
    values (p_key, coalesce(p_pra, ''), coalesce(p_kode, ''), coalesce(p_nama, ''), v_al, v_me, v_now)
    on conflict (key) do update set pra = excluded.pra, kode = excluded.kode, nama = excluded.nama,
      alasan = excluded.alasan, by_id = excluded.by_id, at = excluded.at;
  end if;
  insert into public.monitor_alasan_log (key, alasan, aksi, by_id, at) values (p_key, v_al, v_aksi, v_me, v_now);
  return jsonb_build_object('ok', true, 'aksi', v_aksi);
end $$;

revoke all on function public.nrb_monitor_alasan(text, text, text, text, text) from public, anon;
grant execute on function public.nrb_monitor_alasan(text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';

-- >>>>> migrasi-penyimpanan.sql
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

-- >>>>> migrasi-wa-fonnte.sql
-- Migrasi: notifikasi WhatsApp (Fonnte) ke Admin Dept saat laporan kedatangan QAD diimpor.
-- Jalankan SEKALI di Supabase > SQL Editor (aman diulang). Tidak mengubah/menghapus tabel yang ada.
--
-- Cara kerja: setelah Admin Warehouse menekan Simpan di unggahan kedatangan, aplikasi memanggil nrb_wa_kedatangan().
-- Fungsi ini mengambil baris kedatangan BARU (seq lebih besar dari penanda terakhir), mengelompokkannya per departemen
-- (konsolidasi.dept), lalu mengirim SATU pesan per departemen ke semua Admin Dept aktif di departemen itu yang nomor
-- WA-nya terisi (users.hp). Pengiriman memakai pg_net (HTTP dari database), jadi TOKEN FONNTE TIDAK PERNAH sampai ke browser.
--
-- Keamanan: token ada di tabel wa_cfg yang tidak bisa diakses klien sama sekali (RLS aktif, tanpa kebijakan, izin dicabut).
-- Semua pengaturan lewat fungsi di bawah dan hanya diterima dari peran 'Admin Warehouse'. Token tidak pernah dikembalikan
-- ke klien (hanya 4 karakter terakhir untuk memastikan token mana yang tersimpan).

do $$ begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net belum aktif. Aktifkan di Database > Extensions > pg_net, lalu jalankan ulang berkas ini. (%)', sqlerrm;
end $$;

-- Peran pengguna yang sedang login (sama dengan migrasi-monitoring.sql; aman ditimpa)
create or replace function public.nrb_peran() returns text
language sql stable security definer set search_path = public as $$
  select u.role from public.users u
  where lower(u.id) = lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1))
    and coalesce(u."off", '') <> 'Y'
  limit 1
$$;
revoke all on function public.nrb_peran() from public, anon;
grant execute on function public.nrb_peran() to authenticated;

create table if not exists public.wa_cfg (
  id       int primary key default 1 check (id = 1),
  token    text default '',
  aktif    boolean not null default false,
  templ    text default '',                -- kosong = pakai templat bawaan
  last_seq bigint not null default 0,      -- kedatangan.seq terakhir yang sudah diproses
  upd_by   text default '',
  upd_at   text default ''
);
insert into public.wa_cfg (id, last_seq)
select 1, coalesce((select max(seq) from public.kedatangan), 0)
where not exists (select 1 from public.wa_cfg);

create table if not exists public.wa_log (
  id     bigint generated always as identity primary key,
  at     text default '',
  dept   text default '',
  target text default '',
  n_item int default 0,
  req_id bigint,                           -- id permintaan pg_net (untuk membaca balasan Fonnte)
  ket    text default ''
);
alter table public.wa_cfg enable row level security;
alter table public.wa_log enable row level security;
revoke all on public.wa_cfg from public, anon, authenticated;
revoke all on public.wa_log from public, anon, authenticated;

-- Nomor -> 628xxxxxxxxxx (aturan sama dengan src/lib/utils.js: wa())
create or replace function public.nrb_wa_norm(p text) returns text
language sql immutable as $$
  select case when s.d ~ '^628[0-9]{8,11}$' then s.d end
  from (select case when regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') like '0%'
                    then '62' || substr(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), 2)
                    else regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') end as d) s
$$;

create or replace function public.nrb_wa_templ_default() returns text
language sql immutable as $$
  select E'*SIPRAK: barang sudah datang*\nDept {dept}, {tanggal}\n\n{daftar}\n\nTotal {jumlah} item. Buka SIPRAK untuk melihat detail dan mengambil barang.'
$$;

create or replace function public.nrb_wa_butuh_wh() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.nrb_peran() is distinct from 'Admin Warehouse' then
    raise exception 'Hanya Admin Warehouse yang boleh mengatur notifikasi WhatsApp.' using errcode = '42501';
  end if;
end $$;

-- Kirim satu pesan lewat Fonnte (asinkron). Hanya dipanggil dari fungsi lain di sini.
create or replace function public.nrb_wa_kirim(p_token text, p_target text, p_msg text) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
begin
  return net.http_post(
    url := 'https://api.fonnte.com/send',
    body := jsonb_build_object('target', p_target, 'message', p_msg, 'countryCode', '62'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', p_token),
    timeout_milliseconds := 10000
  );
end $$;

-- Baca pengaturan (tanpa token) + daftar Admin Dept dan apakah nomor WA-nya siap
create or replace function public.nrb_wa_get() returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.wa_cfg;
begin
  perform public.nrb_wa_butuh_wh();
  select * into c from public.wa_cfg where id = 1;
  return jsonb_build_object(
    'aktif', c.aktif,
    'token_set', coalesce(c.token, '') <> '',
    'token_tail', case when coalesce(c.token, '') <> '' then right(c.token, 4) else '' end,
    'templ', coalesce(c.templ, ''),
    'templ_default', public.nrb_wa_templ_default(),
    'pg_net', exists (select 1 from pg_extension where extname = 'pg_net'),
    'penerima', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'n', u.n, 'dept', u.dept, 'ok', public.nrb_wa_norm(u.hp) is not null) order by u.dept, u.n)
      from public.users u where u.role = 'Admin Dept' and coalesce(u."off", '') <> 'Y'
    ), '[]'::jsonb)
  );
end $$;

-- Simpan pengaturan. p_token kosong/null = token lama dipertahankan. p_aktif null = tidak diubah.
create or replace function public.nrb_wa_set(
  p_token text default null, p_aktif boolean default null, p_templ text default null, p_hapus_token boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.wa_cfg;
  v_tok text;
  v_me  text := lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1));
  v_now text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
begin
  perform public.nrb_wa_butuh_wh();
  select * into c from public.wa_cfg where id = 1 for update;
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
  update public.wa_cfg set
    token = v_tok,
    aktif = case when v_tok = '' then false else coalesce(p_aktif, aktif) end,
    templ = coalesce(p_templ, templ),
    -- baru diaktifkan: kedatangan yang sudah ada TIDAK dikirim ulang, hanya yang masuk setelah ini
    last_seq = case when p_aktif is true and not aktif then coalesce((select max(seq) from public.kedatangan), 0) else last_seq end,
    upd_by = v_me, upd_at = v_now
  where id = 1;
  return jsonb_build_object('ok', true);
end $$;

-- Pesan uji ke satu nomor (untuk memastikan token dan nomor benar)
create or replace function public.nrb_wa_test(p_target text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_tok text; v_t text; v_id bigint;
begin
  perform public.nrb_wa_butuh_wh();
  select coalesce(token, '') into v_tok from public.wa_cfg where id = 1;
  if v_tok = '' then raise exception 'Isi dan simpan token Fonnte dulu.' using errcode = '22023'; end if;
  v_t := public.nrb_wa_norm(p_target);
  if v_t is null then raise exception 'Nomor tidak valid. Contoh: 081234567890.' using errcode = '22023'; end if;
  v_id := public.nrb_wa_kirim(v_tok, v_t, 'SIPRAK: tes notifikasi WhatsApp berhasil. Pesan ini dikirim dari pengaturan Pengguna.');
  insert into public.wa_log (at, dept, target, n_item, req_id, ket)
  values (to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI'), 'TES', v_t, 0, v_id, 'Pesan uji');
  return jsonb_build_object('ok', true, 'req_id', v_id);
end $$;

-- Balasan Fonnte untuk satu pengiriman (pg_net menyimpannya sementara)
create or replace function public.nrb_wa_hasil(p_req_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  perform public.nrb_wa_butuh_wh();
  if to_regclass('net._http_response') is null then return jsonb_build_object('ada', false); end if;
  select h.status_code, left(h.content, 300) as body, h.timed_out, h.error_msg into r
  from net._http_response h where h.id = p_req_id;
  if not found then return jsonb_build_object('ada', false); end if;
  return jsonb_build_object('ada', true, 'status', r.status_code, 'body', coalesce(r.body, ''),
                            'galat', coalesce(r.error_msg, case when r.timed_out then 'Waktu habis' end));
end $$;

-- Riwayat pengiriman terakhir (dengan status balasan Fonnte bila masih tersimpan)
create or replace function public.nrb_wa_log(p_limit int default 20) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb; n int := least(greatest(coalesce(p_limit, 20), 1), 100);
begin
  perform public.nrb_wa_butuh_wh();
  if to_regclass('net._http_response') is not null then
    select coalesce(jsonb_agg(x order by x.id desc), '[]'::jsonb) into v from (
      select l.id, l.at, l.dept, l.target, l.n_item, l.ket, h.status_code as status, left(h.content, 200) as body, h.error_msg as galat
      from public.wa_log l left join net._http_response h on h.id = l.req_id
      order by l.id desc limit n) x;
  else
    select coalesce(jsonb_agg(x order by x.id desc), '[]'::jsonb) into v from (
      select l.id, l.at, l.dept, l.target, l.n_item, l.ket from public.wa_log l order by l.id desc limit n) x;
  end if;
  return v;
end $$;

-- Dipanggil aplikasi SETELAH unggahan kedatangan tersimpan. Aman dipanggil berulang: baris yang sama tidak dikirim dua kali.
create or replace function public.nrb_wa_kedatangan() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c      public.wa_cfg;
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
  perform public.nrb_wa_butuh_wh();
  select * into c from public.wa_cfg where id = 1 for update;
  if not c.aktif or coalesce(c.token, '') = '' then
    return jsonb_build_object('ok', true, 'dilewati', 'nonaktif');
  end if;
  select max(seq) into v_max from public.kedatangan;
  if v_max is null or v_max <= c.last_seq then
    return jsonb_build_object('ok', true, 'kirim', 0, 'penerima', 0, 'tanpa_penerima', '[]'::jsonb);
  end if;
  v_tpl := coalesce(nullif(btrim(c.templ), ''), public.nrb_wa_templ_default());

  for d in
    select distinct coalesce(k.dept, '') as dept
    from public.kedatangan kd join public.konsolidasi k on k.id = kd.kon
    where kd.seq > c.last_seq and kd.seq <= v_max
    order by 1
  loop
    with brg as (
      select k.kode, coalesce(nullif(m.n, ''), k.kode) as nama, coalesce(m.sat, '') as sat,
             sum(case when kd.qty ~ '^-?[0-9]+(\.[0-9]+)?$' then kd.qty::numeric else 0 end) as q
      from public.kedatangan kd
      join public.konsolidasi k on k.id = kd.kon
      left join public.master m on m.k = k.kode
      where kd.seq > c.last_seq and kd.seq <= v_max and coalesce(k.dept, '') = d.dept
      group by k.kode, m.n, m.sat
    ), urut as (select b.*, row_number() over (order by b.kode) as rn from brg b)
    select count(*),
           string_agg(format('- %s %s: %s %s', kode, nama, trim_scale(q), sat), E'\n' order by rn) filter (where rn <= 15),
           count(*) filter (where rn > 15)
    into v_n, v_list, v_more from urut;
    if v_more > 0 then v_list := v_list || E'\n- dan ' || v_more || ' item lainnya'; end if;

    select array_agg(distinct public.nrb_wa_norm(u.hp)) into v_to
    from public.users u
    where u.role = 'Admin Dept' and u.dept = d.dept and coalesce(u."off", '') <> 'Y' and public.nrb_wa_norm(u.hp) is not null;

    if v_to is null or d.dept = '' then
      v_tanpa := v_tanpa || coalesce(nullif(d.dept, ''), '(tanpa dept)');
      insert into public.wa_log (at, dept, target, n_item, ket) values (v_now, d.dept, '', v_n, 'Tidak ada Admin Dept dengan nomor WA di dept ini');
      continue;
    end if;

    v_msg := replace(replace(replace(replace(v_tpl, '{dept}', d.dept), '{tanggal}', v_tgl), '{daftar}', coalesce(v_list, '')), '{jumlah}', v_n::text);
    begin
      v_id := public.nrb_wa_kirim(c.token, array_to_string(v_to, ','), v_msg);
      insert into public.wa_log (at, dept, target, n_item, req_id, ket) values (v_now, d.dept, array_to_string(v_to, ','), v_n, v_id, 'Dikirim ke Fonnte');
      v_kirim := v_kirim + 1;
      v_pen := v_pen + array_length(v_to, 1);
    exception when others then
      v_err := v_err + 1;
      insert into public.wa_log (at, dept, target, n_item, ket) values (v_now, d.dept, array_to_string(v_to, ','), v_n, 'Gagal: ' || left(sqlerrm, 200));
    end;
  end loop;

  -- Bila SEMUA pengiriman gagal, penanda tidak maju supaya bisa dicoba lagi (mis. pg_net belum aktif)
  if not (v_kirim = 0 and v_err > 0) then
    update public.wa_cfg set last_seq = v_max where id = 1;
  end if;
  delete from public.wa_log where id < (select max(id) - 500 from public.wa_log);

  return jsonb_build_object('ok', v_err = 0, 'kirim', v_kirim, 'penerima', v_pen, 'gagal', v_err, 'tanpa_penerima', to_jsonb(v_tanpa));
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'nrb_wa_get()', 'nrb_wa_set(text, boolean, text, boolean)', 'nrb_wa_test(text)', 'nrb_wa_hasil(bigint)',
    'nrb_wa_log(int)', 'nrb_wa_kedatangan()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['nrb_wa_kirim(text, text, text)', 'nrb_wa_butuh_wh()', 'nrb_wa_templ_default()', 'nrb_wa_norm(text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- >>>>> migrasi-impor-master-cepat.sql
-- Migrasi: impor master item/stock cepat (satu panggilan, set-based di server).
-- Menggantikan jalur lama yang menulis satu baris per permintaan (ribuan permintaan, lambat) untuk aksi Impor master item.
-- Jalankan SEKALI di Supabase > SQL Editor. Aman diulang. Tidak menghapus data. Jika belum dijalankan, aplikasi memakai jalur lama.
-- Hanya Admin Dept / Admin Warehouse (dicek lewat nrb_caller()).

create or replace function public.nrb_import_master(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := public.nrb_caller();
  w text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
  n_total int; n_baru int := 0; n_ubah int := 0; n_sama int; first_k text;
begin
  if c is null or split_part(c, '|', 2) not in ('Admin Dept', 'Admin Warehouse') then
    raise exception 'Hanya admin yang boleh mengimpor stock/master item.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 8000 then
    raise exception 'Data harus berupa daftar baris (maksimal 8000 per impor).';
  end if;

  -- baris terakhir menang bila kode sama; kunci = kode dipangkas, huruf besar, spasi jadi '-'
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

  -- baris yang sudah ada dan isinya berubah
  with m as (
    select t.k, i.j, t.stok as stok0, t.dept as dept0 from public.master t
    join _imp i on upper(regexp_replace(btrim(t.k), '\s+', '-', 'g')) = i.nk
  )
  update public.master t set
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

  -- item baru
  insert into public.master (k, n, sat, buf, kons, lead, cls, stok, dept, at, _v, tx)
  select i.nk, i.j ->> 'n', i.j ->> 'sat', coalesce(i.j ->> 'buf', '0'), coalesce(i.j ->> 'kons', '0'), coalesce(i.j ->> 'lead', '3'),
         coalesce(i.j ->> 'cls', ''), coalesce(i.j ->> 'stok', ''), coalesce(i.j ->> 'dept', ''), w, '1', 'IMPOR-MASTER'
  from _imp i
  where not exists (select 1 from public.master t where upper(regexp_replace(btrim(t.k), '\s+', '-', 'g')) = i.nk);
  get diagnostics n_baru = row_count;

  n_sama := n_total - n_baru - n_ubah;
  -- baris penanda: waktu "stock diperbarui" ikut maju walau isinya sama
  if first_k is not null then
    update public.master t set at = w
    where upper(regexp_replace(btrim(t.k), '\s+', '-', 'g')) = first_k and t.at is distinct from w;
  end if;

  return jsonb_build_object('baru', n_baru, 'ubah', n_ubah, 'sama', n_sama, 'total', n_total);
end $$;

revoke all on function public.nrb_import_master(jsonb) from public, anon;
grant execute on function public.nrb_import_master(jsonb) to authenticated;
notify pgrst, 'reload schema';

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

-- >>>>> bagian/99-admin.sql
-- ===== Terakhir. Pembuat Admin Warehouse pertama (hanya bisa dipanggil dari SQL Editor) =====
create or replace function public.nrb_admin_pertama(p_nama text, p_pin text, p_id text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id text := lower(coalesce(nullif(btrim(p_id), ''), regexp_replace(split_part(btrim(p_nama), ' ', 1), '[^A-Za-z0-9]', '', 'g')));
begin
  if btrim(coalesce(p_nama, '')) = '' or v_id = '' then raise exception 'Isi nama admin.'; end if;
  if exists (select 1 from public.users u where u.id = v_id and u.n <> btrim(p_nama)) then
    raise exception 'ID % sudah dipakai orang lain. Isi ID lain: nrb_admin_pertama(nama, pin, id).', v_id;
  end if;
  insert into public.users (id, n, dept, role, _v, tx) values (v_id, btrim(p_nama), 'Warehouse', 'Admin Warehouse', '1', 'PASANG')
  on conflict (id) do update set role = 'Admin Warehouse', n = excluded.n, "off" = '';
  perform public.nrb_akun_tulis(v_id, p_pin);
  return 'Siap. Buka aplikasi, pilih nama "' || btrim(p_nama) || '", lalu masukkan PIN.';
end $$;
revoke all on function public.nrb_admin_pertama(text, text, text) from public, anon, authenticated;
notify pgrst, 'reload schema';

select 'Pemasangan selesai. Langkah berikutnya: select nrb_admin_pertama(''Nama Admin'', ''PIN 3-6 angka'');' as hasil;
