-- ===== Beberapa plant dalam satu database =====
-- Tiap plant tambahan punya schema sendiri (mis. ngoro): tabel, aturan akses, dan akun login terpisah total. Plant asal tetap di schema public;
-- tabelnya tidak dipindah dan isinya tidak diubah. Yang dipakai bersama hanya uraian master item (kode, nama, satuan, buffer, lead time, kelas, spek).
-- Akun login plant tambahan memakai awalan nama plant (ngoro.andi@...), jadi akun satu plant tidak pernah dikenali plant lain.

-- 1) Pemeriksaan awal: berhenti sebelum mengubah apa pun bila database belum lengkap
do $$
declare t text; kurang text[] := '{}';
begin
  foreach t in array array['users','master','pemohon','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','meta','monitor'] loop
    if to_regclass('public.' || t) is null then kurang := kurang || t; end if;
  end loop;
  if array_length(kurang, 1) > 0 then raise exception 'DIBATALKAN: tabel % belum ada. Jalankan dulu migrasi yang lama.', array_to_string(kurang, ', '); end if;
  foreach t in array array['k','n','sat','buf','kons','lead','cls','spek','stok','at','_v','tx'] loop
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'master' and column_name = t) then kurang := kurang || t; end if;
  end loop;
  if array_length(kurang, 1) > 0 then raise exception 'DIBATALKAN: kolom master (%) belum ada. Jalankan dulu migrasi yang lama.', array_to_string(kurang, ', '); end if;
  if not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                 where i.indrelid = 'public.master'::regclass and i.indisunique and i.indnatts = 1 and i.indpred is null and a.attname = 'k') then
    raise exception 'DIBATALKAN: kode di tabel master belum unik.';
  end if;
end $$;

-- 2) Daftar plant (dibaca layar login)
create table if not exists public.nrb_plant (skema text primary key check (skema ~ '^[a-z][a-z0-9]{2,19}$'), nama text not null, urut int not null default 100);
alter table public.nrb_plant enable row level security;
revoke all on public.nrb_plant from public, anon, authenticated;
create or replace function public.nrb_plants() returns table (kode text, nama text)
language sql stable security definer set search_path = '' as $$ select p.skema, p.nama from public.nrb_plant p order by p.urut, p.nama $$;
revoke all on function public.nrb_plants() from public;
grant execute on function public.nrb_plants() to anon, authenticated;

-- 3) Master item bersama: perubahan uraian di satu plant disalin ke plant lain. Stock dan waktunya tetap milik masing-masing.
--    Item sementara (NEW-...) tidak dibagikan. Item yang dihapus di satu plant tidak ikut dihapus di plant lain.
create or replace function public.nrb_antre_master() returns trigger
language plpgsql security definer set search_path = '' as $$ begin perform pg_advisory_xact_lock(hashtext('nrb-master')); return null; end $$;
create or replace function public.nrb_bagi_master() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p text;
begin
  if pg_trigger_depth() > 1 then return null; end if;
  for p in select x.skema from public.nrb_plant x where x.skema <> tg_table_schema and to_regclass(x.skema || '.master') is not null order by 1 loop
    execute format($q$
      insert into %I.master as t (k, n, sat, buf, kons, lead, cls, spek, _v, tx)
      select b.k, coalesce(b.n, ''), coalesce(b.sat, ''), coalesce(b.buf, ''), coalesce(b.kons, ''), coalesce(b.lead, ''), coalesce(b.cls, ''), coalesce(b.spek, ''), '1', 'BAGI-MASTER'
      from baru b where b.k not like 'NEW-%%'
      on conflict (k) do update set n = excluded.n, sat = excluded.sat, buf = excluded.buf, kons = excluded.kons, lead = excluded.lead, cls = excluded.cls, spek = excluded.spek,
        _v = (coalesce(nullif(t._v, ''), '0')::int + 1)::text, tx = 'BAGI-MASTER'
      where (coalesce(t.n, ''), coalesce(t.sat, ''), coalesce(t.buf, ''), coalesce(t.kons, ''), coalesce(t.lead, ''), coalesce(t.cls, ''), coalesce(t.spek, ''))
        is distinct from (excluded.n, excluded.sat, excluded.buf, excluded.kons, excluded.lead, excluded.cls, excluded.spek)$q$, p);
  end loop;
  return null;
end $$;
revoke all on function public.nrb_antre_master() from public, anon, authenticated;
revoke all on function public.nrb_bagi_master() from public, anon, authenticated;
create or replace function public.nrb_pasang_bagi(p text) returns void language plpgsql set search_path = '' as $$
begin
  execute format('drop trigger if exists nrb_antre_master on %I.master', p);
  execute format('drop trigger if exists nrb_bagi_tambah on %I.master', p);
  execute format('drop trigger if exists nrb_bagi_ubah on %I.master', p);
  execute format('create trigger nrb_antre_master before insert or update on %I.master for each statement execute function public.nrb_antre_master()', p);
  execute format('create trigger nrb_bagi_tambah after insert on %I.master referencing new table as baru for each statement execute function public.nrb_bagi_master()', p);
  execute format('create trigger nrb_bagi_ubah after update on %I.master referencing new table as baru for each statement execute function public.nrb_bagi_master()', p);
end $$;
revoke all on function public.nrb_pasang_bagi(text) from public, anon, authenticated;

-- Membuka schema semua plant untuk aplikasi (sama dengan mengisi "Exposed schemas" di dashboard). Schema yang sudah terbuka dipertahankan.
-- Setelah ini daftar schema diatur dari sini, bukan dari dashboard. Kembali ke pengaturan dashboard:
--   alter role authenticator reset pgrst.db_schemas; notify pgrst, 'reload config';
create or replace function public.nrb_buka_schema() returns text language plpgsql set search_path = '' as $$
declare lama text; semua text;
begin
  select split_part(c, '=', 2) into lama from pg_catalog.pg_roles r, unnest(r.rolconfig) c where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%';
  select string_agg(s, ', ' order by o) into semua from (
    select s, min(o) as o from (
      select btrim(x, ' "') as s, n as o from unnest(string_to_array(coalesce(lama, 'public, graphql_public'), ',')) with ordinality y(x, n)
      union all select p.skema, 100 + p.urut from public.nrb_plant p) z
    where s <> '' and to_regnamespace(quote_ident(s)) is not null group by s) w;
  execute format('alter role authenticator set pgrst.db_schemas = %L', semua);
  perform pg_notify('pgrst', 'reload config');
  perform pg_notify('pgrst', 'reload schema');
  return semua;
exception when others then return null; -- tidak diizinkan: diisi manual di dashboard
end $$;
revoke all on function public.nrb_buka_schema() from public, anon, authenticated;

-- Admin pertama plant lain dibuat dari aplikasi oleh Admin Warehouse plant asal, HANYA selama plant itu belum punya admin.
create or replace function public.nrb_plant_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p record; ada boolean; hasil jsonb := '[]';
begin
  if public.nrb_peran() is distinct from 'Admin Warehouse' then raise exception 'Hanya Admin Warehouse.' using errcode = '42501'; end if;
  for p in select * from public.nrb_plant where skema <> 'public' order by urut loop
    execute format('select exists (select 1 from %I.users where role = ''Admin Warehouse'' and coalesce("off", '''') <> ''Y'')', p.skema) into ada;
    hasil := hasil || jsonb_build_array(jsonb_build_object('kode', p.skema, 'nama', p.nama, 'admin', ada));
  end loop;
  return hasil;
end $$;
create or replace function public.nrb_plant_admin(p_plant text, p_nama text, p_pin text) returns text language plpgsql security definer set search_path = '' as $$
declare x jsonb; klaim text := current_setting('request.jwt.claims', true);
begin
  perform pg_advisory_xact_lock(hashtext('nrb-plant-admin'));
  select v into x from jsonb_array_elements(public.nrb_plant_status()) v where v ->> 'kode' = p_plant;
  if x is null then raise exception 'Plant tidak dikenal.'; end if;
  if (x ->> 'admin')::boolean then raise exception 'Plant % sudah punya admin. Pengguna lain ditambah oleh admin plant itu.', x ->> 'nama' using errcode = '42501'; end if;
  -- pemanggil bukan pengguna plant tujuan: identitasnya dilepas hanya selama admin pertama dibuat (hak sudah diperiksa di atas)
  perform set_config('request.jwt.claims', '', true);
  execute format('select %I.nrb_admin_pertama($1, $2)', p_plant) using p_nama, p_pin;
  perform set_config('request.jwt.claims', coalesce(klaim, ''), true);
  return btrim(p_nama);
end $$;
revoke all on function public.nrb_plant_status() from public, anon;
revoke all on function public.nrb_plant_admin(text, text, text) from public, anon;
grant execute on function public.nrb_plant_status() to authenticated;
grant execute on function public.nrb_plant_admin(text, text, text) to authenticated;

-- 4) Pemasang satu plant. Menambah plant keempat cukup: select nrb_pasang_plant('cibitung', 'Cibitung');  Aman diulang.
create or replace function public.nrb_pasang_plant(p_kode text, p_nama text) returns text
language plpgsql set search_path = '' as $PASANG$
declare isi text := $ISI$
--@@ISI@@
$ISI$;
begin
  if p_kode !~ '^[a-z][a-z0-9]{2,19}$' or p_kode in ('public', 'auth', 'storage', 'extensions', 'backup', 'realtime', 'graphql', 'vault', 'cron', 'net') then
    raise exception 'Kode plant harus 3-20 huruf kecil/angka, contoh: ngoro.';
  end if;
  if to_regnamespace(p_kode) is not null and to_regclass(p_kode || '.nrb_pasang') is null then raise exception 'Schema % sudah dipakai untuk hal lain.', p_kode; end if;
  if exists (select 1 from public.users u where lower(u.id) like p_kode || '.%') then raise exception 'Ada ID pengguna plant asal yang berawalan "%."', p_kode; end if;
  execute format('create schema if not exists %I', p_kode);
  execute format('revoke all on schema %I from public', p_kode);
  execute format('grant usage on schema %I to anon, authenticated, service_role', p_kode);
  execute replace(isi, '__PLANT__', p_kode);
  insert into public.nrb_plant (skema, nama, urut) values (p_kode, btrim(p_nama), (select coalesce(max(urut), 0) + 1 from public.nrb_plant))
    on conflict (skema) do update set nama = excluded.nama;
  execute format($q$insert into %I.master (k, n, sat, buf, kons, lead, cls, spek, _v, tx)
    select k, coalesce(n, ''), coalesce(sat, ''), coalesce(buf, ''), coalesce(kons, ''), coalesce(lead, ''), coalesce(cls, ''), coalesce(spek, ''), '1', 'BAGI-MASTER'
    from public.master where k not like 'NEW-%%' on conflict (k) do nothing$q$, p_kode);
  perform public.nrb_pasang_bagi(p_kode);
  perform public.nrb_pasang_salinan(p_kode);
  -- ID pengguna plant asal tidak boleh menyerupai akun plant ini (mencegah pengambilalihan akun)
  execute format('alter table public.users drop constraint if exists %I', 'nrb_bukan_' || p_kode);
  execute format('alter table public.users add constraint %I check (lower(id) not like %L)', 'nrb_bukan_' || p_kode, p_kode || '.%');
  perform public.nrb_buka_schema();
  return 'Plant ' || btrim(p_nama) || ' siap. Buat adminnya di aplikasi: menu Pengguna.';
end $PASANG$;
revoke all on function public.nrb_pasang_plant(text, text) from public, anon, authenticated;

-- 5) Salinan data untuk Google Spreadsheet, diatur SENDIRI oleh admin tiap plant dari menu Penyimpanan.
--    Kunci milik satu plant hanya bisa membaca plant itu. Di database kunci disimpan sebagai sidik (sha256); kuncinya tampil sekali saat dibuat.
drop function if exists public.nrb_kunci_salinan();
drop function if exists public.nrb_salinan(text, text, text);
do $$ begin
  -- versi awal memakai satu kunci untuk semua plant (fungsi cek-nya tidak mengembalikan apa pun)
  if to_regclass('public.nrb_salinan_kunci') is not null then drop function if exists public.nrb_salinan_cek(text); drop table public.nrb_salinan_kunci; end if;
end $$;
create table if not exists public.nrb_salinan_akses (skema text primary key references public.nrb_plant (skema) on delete cascade, sidik text not null unique,
  oleh text not null default '', dibuat text not null default '', url text not null default '', terakhir text not null default '', status text not null default '');
alter table public.nrb_salinan_akses enable row level security;
revoke all on public.nrb_salinan_akses from public, anon, authenticated;
-- Kunci -> plant pemiliknya
create or replace function public.nrb_salinan_cek(p_kunci text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare s text;
begin
  select a.skema into s from public.nrb_salinan_akses a where a.sidik = encode(sha256(convert_to(coalesce(p_kunci, ''), 'UTF8')), 'hex');
  if s is null then raise exception 'Kunci salinan salah.' using errcode = '42501'; end if;
  return s;
end $$;
revoke all on function public.nrb_salinan_cek(text) from public, anon, authenticated;
-- Dipakai fungsi tiap plant di bawah; p_skema tidak pernah datang dari pengguna
create or replace function public.nrb_salinan_atur(p_skema text, p_aksi text, p_peran text, p_uid text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text; a public.nrb_salinan_akses; w text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI');
begin
  if p_peran is null or p_peran not in ('Admin Warehouse', 'Admin Dept') then raise exception 'Hanya admin yang boleh mengatur salinan Spreadsheet.' using errcode = '42501'; end if;
  if p_aksi = 'buat' then
    k := encode(extensions.gen_random_bytes(24), 'hex');
    insert into public.nrb_salinan_akses (skema, sidik, oleh, dibuat) values (p_skema, encode(sha256(convert_to(k, 'UTF8')), 'hex'), p_uid, w)
      on conflict (skema) do update set sidik = excluded.sidik, oleh = excluded.oleh, dibuat = excluded.dibuat, url = '', terakhir = '', status = '';
    return jsonb_build_object('kunci', k);
  elsif p_aksi = 'putus' then delete from public.nrb_salinan_akses where skema = p_skema; end if;
  select * into a from public.nrb_salinan_akses where skema = p_skema;
  return jsonb_build_object('ada', a.skema is not null, 'oleh', a.oleh, 'dibuat', a.dibuat, 'url', a.url, 'terakhir', a.terakhir, 'status', a.status);
end $$;
revoke all on function public.nrb_salinan_atur(text, text, text, text) from public, anon, authenticated;
create or replace function public.nrb_pasang_salinan(p text) returns void language plpgsql set search_path = '' as $$
declare n text;
begin
  foreach n in array array['info', 'buat', 'putus'] loop
    execute format('create or replace function %1$I.nrb_salinan_%2$s() returns jsonb language sql security definer set search_path = %3$L as $f$ select public.nrb_salinan_atur(%1$L, %2$L, %1$I.nrb_peran(), %1$I.nrb_uid()) $f$', p, n, '');
    execute format('revoke all on function %I.nrb_salinan_%s() from public, anon', p, n);
    execute format('grant execute on function %I.nrb_salinan_%s() to authenticated', p, n);
  end loop;
end $$;
revoke all on function public.nrb_pasang_salinan(text) from public, anon, authenticated;
-- Skrip melapor setelah menyalin, supaya admin melihat status dan tautannya di aplikasi
create or replace function public.nrb_salinan_lapor(p_kunci text, p_url text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare s text := public.nrb_salinan_cek(p_kunci);
begin
  update public.nrb_salinan_akses set status = left(coalesce(p_status, ''), 300), terakhir = to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI'),
    url = case when p_url ~ '^https://docs\.google\.com/spreadsheets/d/[A-Za-z0-9_-]+' then left(p_url, 300) else url end where skema = s;
end $$;
revoke all on function public.nrb_salinan_lapor(text, text, text) from public;
grant execute on function public.nrb_salinan_lapor(text, text, text) to anon;

-- Penanda versi per plant: Spreadsheet hanya mengunduh bagian yang berubah
create or replace function public.nrb_salinan_versi(p_kunci text) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '60s' as $$
declare p record; m jsonb; mon text; hasil jsonb; s text := public.nrb_salinan_cek(p_kunci);
begin
  for p in select * from public.nrb_plant where skema = s loop
    execute format('select to_jsonb(x) from %I.meta x where id = 1', p.skema) into m;
    execute format('select count(*) || ''|'' || coalesce(max(imp_at), '''') || ''|'' || coalesce(max(batch), '''') from %I.monitor', p.skema) into mon;
    if to_regclass(p.skema || '.monitor_dok') is not null then
      execute format('select $1 || ''|'' || count(*) || ''|'' || coalesce(max(at), '''') || ''|'' || coalesce(md5(string_agg(id || ro || po, '','' order by id)), '''') from %I.monitor_dok', p.skema) into mon using mon;
    end if;
    hasil := jsonb_build_object('kode', p.skema, 'nama', p.nama, 'versi', jsonb_build_object(
      'transaksi', m ->> 'ver', 'katalog', (m ->> 'mver') || '|' || coalesce(m ->> 'sver', ''), 'monitoring', md5(mon)));
  end loop;
  return hasil;
end $$;

-- Isi satu lembar: { kolom: [[judul, jenis t|n|d]], baris: [[...]] }. Kolom pertama selalu ID baris.
create or replace function public.nrb_salinan(p_kunci text, p_lembar text) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '60s' as $$
declare s text := public.nrb_salinan_cek(p_kunci); kol text; sql text; brs jsonb; stok text := '';
begin
  case p_lembar
  when 'Request' then
    kol := 'ID:t,No Request:t,Tanggal:d,Departemen:t,Pemohon:t,Kode:t,Nama barang:t,Qty:n,Satuan:t,Tanggal butuh:d,Tanggal pakai:d,Prioritas:t,Type:t,Status:t,Tahap:t,No SRL:t,No RO:t,Estimasi datang:d,Qty datang:n,Datang terakhir:d,Qty diserahkan:n,Diserahkan terakhir:d,Alasan:t,Spek:t,Mesin:t,Keterangan:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(i.id, i.req, left(r.tgl::text, 10), u.dept, coalesce(nullif(p.n, ''), nullif(to_jsonb(r) ->> 'pemohon', ''), u.n, r."by"), i.kode, m.n, i.qty, m.sat,
        i.datang, i.pakai, to_jsonb(i) ->> 'urgent', to_jsonb(i) ->> 'tipe', i.status, k.tahap, k.srl, to_jsonb(l) ->> 'ro', l.est, kd.q, kd.t, sr.q, sr.t,
        i.alasan, to_jsonb(i) ->> 'spek', to_jsonb(i) ->> 'mesin', to_jsonb(i) ->> 'ket') order by i.seq), '[]')
      from @.item i left join @.request r on r.id = i.req left join @.users u on u.id = r."by" left join @.pemohon p on p.id = to_jsonb(r) ->> 'pemohon'
      left join @.master m on m.k = i.kode left join @.konsolidasi k on k.id = i.kon left join @.srl l on l.no = k.srl
      left join (select kon, sum(case when qty::text ~ '^-?[0-9]+([.][0-9]+)?$' then qty::numeric else 0 end) q, max(left(tgl::text, 10)) t from @.kedatangan group by kon) kd on kd.kon = k.id
      left join (select item, sum(case when qty::text ~ '^-?[0-9]+([.][0-9]+)?$' then qty::numeric else 0 end) q, max(left(tgl::text, 10)) t from @.serahterima group by item) sr on sr.item = i.id $q$;
  when 'Kedatangan' then
    kol := 'ID:t,Tanggal:d,No SRL:t,Kode:t,Nama barang:t,Qty:n,Lebih:n,Satuan:t,Dicatat oleh:t,Catatan:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(d.id, left(d.tgl::text, 10), k.srl, k.kode, m.n, d.qty, d.lebih, m.sat, coalesce(u.n, d."by"), d.cat) order by d.seq), '[]')
      from @.kedatangan d left join @.konsolidasi k on k.id = d.kon left join @.master m on m.k = k.kode left join @.users u on u.id = d."by" $q$;
  when 'Serah terima' then
    kol := 'ID:t,Tanggal:d,No Request:t,Kode:t,Nama barang:t,Qty:n,Satuan:t,Penerima:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(d.id, left(d.tgl::text, 10), i.req, i.kode, m.n, d.qty, m.sat, coalesce(p.n, u.n, d."to")) order by d.seq), '[]')
      from @.serahterima d left join @.item i on i.id = d.item left join @.master m on m.k = i.kode left join @.pemohon p on p.id = d."to" left join @.users u on u.id = d."to" $q$;
  when 'Monitoring' then
    kol := 'ID:t,No Pra RO:t,No RO:t,No PO:t,Departemen:t,Progress:t,Kode:t,Nama barang:t,Qty:n,Satuan:t,Pemohon:t,Tanggal butuh:d,Tanggal akhir:d,Urgent:t,Keterangan:t,Waktu impor:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(x.id, x.pra, coalesce(nullif(x.ro, ''), d.ro), d.po, x.dept, x.prog, x.kode, x.nama, x.qty, x.um, x.pemohon, x.butuh, x.akhir, x.urgent, x.ket, x.imp_at) order by x.seq), '[]')
      from @.monitor x left join #DOK# d on d.id = x.id $q$;
    sql := replace(sql, '#DOK#', case when to_regclass(s || '.monitor_dok') is null then '(select null::text id, null::text ro, null::text po)' else '@.monitor_dok' end);
  when 'Katalog' then
    kol := 'Kode:t,Nama barang:t,Satuan:t,Buffer:t,Lead time (hari):n,Kelas:t,Spek:t,Stock:n,Stock diperbarui:t';
    if to_regclass(s || '.stok') is not null then stok := 'x'; end if;
    -- aturan sama dengan gabungStok() di aplikasi: stock dari tabel stok dipakai, kecuali stock di master lebih baru
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(m.k, m.n, m.sat, case when m.buf = '1' then 'Buffer' else 'Non buffer' end, m.lead, m.cls, m.spek,
        case when b.pakai then b.stok else m.stok end, case when b.pakai and b.at > coalesce(replace(m.at, ' ', 'T'), '') then b.at else m.at end) order by m.k), '[]')
      from @.master m left join lateral (select t.stok, coalesce(replace(t.at, ' ', 'T'), '') as at,
        not (coalesce(m.stok, '') <> '' and coalesce(replace(m.at, ' ', 'T'), '') > coalesce(replace(t.at, ' ', 'T'), '')) as pakai
        from #STOK# t where t.k = m.k and coalesce(t.stok, '') <> '') b on true $q$;
    sql := replace(sql, '#STOK#', case when stok = '' then '(select null::text k, null::text stok, null::text at)' else '@.stok' end);
  when 'Pemohon' then
    kol := 'ID:t,Nama:t,Departemen:t,Aktif:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(p.id, p.n, p.dept, p.aktif) order by p.seq), '[]') from @.pemohon p $q$;
  when 'Pengguna' then
    kol := 'ID:t,Nama:t,Departemen:t,Peran:t,Aktif:t';
    sql := $q$ select coalesce(jsonb_agg(jsonb_build_array(u.id, u.n, u.dept, u.role, case when u."off" = 'Y' then 'Tidak' else 'Ya' end) order by u.seq), '[]') from @.users u $q$;
  else raise exception 'Lembar tidak dikenal.';
  end case;
  execute replace(sql, '@.', quote_ident(s) || '.') into brs;
  return jsonb_build_object('kolom', (select jsonb_agg(jsonb_build_array(split_part(c, ':', 1), split_part(c, ':', 2)) order by o) from unnest(string_to_array(kol, ',')) with ordinality x(c, o)), 'baris', brs);
end $$;
revoke all on function public.nrb_salinan_versi(text) from public;
revoke all on function public.nrb_salinan(text, text) from public;
grant execute on function public.nrb_salinan_versi(text) to anon;
grant execute on function public.nrb_salinan(text, text) to anon;

-- 6) Pasang
insert into public.nrb_plant (skema, nama, urut) values ('public', 'Lemah Abang', 1) on conflict (skema) do nothing;
select public.nrb_pasang_plant('ngoro', 'Ngoro');
select public.nrb_pasang_plant('gresik', 'Gresik');
select public.nrb_pasang_bagi('public');
select public.nrb_pasang_salinan('public');
notify pgrst, 'reload schema';

-- 7) Hasil: "PERLU DICEK" berarti tabel atau fungsi plant asal itu mungkin masih bisa dipakai akun plant lain
select 'Selesai: ' || string_agg(nama, ', ' order by urut) as hasil from public.nrb_plant
union all
select 'LANGKAH MANUAL: tambahkan schema plant di Integrations > Data API > Settings > Exposed schemas'
where not exists (select 1 from pg_roles r, unnest(r.rolconfig) c where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%ngoro%gresik%')
union all
select 'PERLU DICEK: tabel ' || c.relname from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege('authenticated', c.oid, 'select')
  and (not c.relrowsecurity or exists (select 1 from pg_policies y where y.schemaname = 'public' and y.tablename = c.relname and y.permissive = 'PERMISSIVE'
       and y.cmd in ('SELECT', 'ALL') and y.qual = 'true' and y.tablename <> 'meta'))
union all
select 'PERLU DICEK: fungsi ' || f.proname from pg_proc f
where f.pronamespace = 'public'::regnamespace and f.prosecdef and f.prorettype <> 'trigger'::regtype and has_function_privilege('authenticated', f.oid, 'execute')
  and f.prosrc !~ 'nrb_(peran|caller|butuh_admin|wa_butuh_wh)\(' and f.proname not in ('nrb_plants', 'login_users', 'nrb_peran', 'nrb_caller', 'nrb_dept_pengguna', 'nrb_uid', 'nrb_set_pin', 'nrb_salinan', 'nrb_salinan_versi', 'nrb_salinan_lapor', 'nrb_plant_admin');
