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
