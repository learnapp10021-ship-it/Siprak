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
