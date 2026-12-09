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
