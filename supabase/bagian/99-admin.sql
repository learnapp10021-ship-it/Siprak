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
