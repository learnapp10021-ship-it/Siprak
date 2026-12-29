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
