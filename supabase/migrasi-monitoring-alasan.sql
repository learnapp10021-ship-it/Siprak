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
