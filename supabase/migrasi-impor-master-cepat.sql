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
