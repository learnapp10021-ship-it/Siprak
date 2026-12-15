-- RANCANGAN tahap 3 (JANGAN dijalankan sekarang): penjaga relasi di database, diperiksa saat COMMIT.
--
-- Syarat: seluruh perubahan satu aksi harus ditulis dalam SATU transaksi (mis. lewat fungsi RPC "nrb_apply").
-- Saat ini klien menulis per tabel lewat PostgREST (tiap perintah = satu transaksi) dengan urutan item -> konsolidasi -> srl,
-- sehingga pemeriksaan langsung akan menolak penulisan yang sah (item menunjuk konsolidasi yang baru ditulis sesudahnya).
-- Pemeriksaan DEFERRED menunggu akhir transaksi, jadi urutan di dalam satu aksi tidak masalah.
-- Memakai trigger (bukan FOREIGN KEY) karena kolom relasi opsional berisi '' (bukan NULL) dan tipe kolom semuanya teks.
-- Diuji pada replika (scripts/qa-db.mjs, bagian 6). Hanya memeriksa INSERT/UPDATE baris anak; tidak mengubah perilaku DELETE.

create or replace function public.nrb_jaga_relasi() returns trigger language plpgsql as $$
declare
  v text;
begin
  if tg_table_name = 'item' then
    if not exists (select 1 from public.request where id = new.req) then raise exception 'item %: req % tidak ada', new.id, new.req using errcode = '23503'; end if;
    if not exists (select 1 from public.master where k = new.kode) then raise exception 'item %: kode % tidak ada di master', new.id, new.kode using errcode = '23503'; end if;
    if new.kon <> '' and not exists (select 1 from public.konsolidasi where id = new.kon) then raise exception 'item %: kon % tidak ada', new.id, new.kon using errcode = '23503'; end if;
  elsif tg_table_name = 'konsolidasi' then
    if not exists (select 1 from public.srl where "no" = new.srl) then raise exception 'konsolidasi %: srl % tidak ada', new.id, new.srl using errcode = '23503'; end if;
    if not exists (select 1 from public.master where k = new.kode) then raise exception 'konsolidasi %: kode % tidak ada di master', new.id, new.kode using errcode = '23503'; end if;
    if not exists (select 1 from public.users where id = new."by") then raise exception 'konsolidasi %: by % bukan id pengguna', new.id, new."by" using errcode = '23503'; end if;
  elsif tg_table_name = 'kedatangan' then
    if not exists (select 1 from public.konsolidasi where id = new.kon) then raise exception 'kedatangan %: kon % tidak ada', new.id, new.kon using errcode = '23503'; end if;
  elsif tg_table_name = 'serahterima' then
    if not exists (select 1 from public.item where id = new.item) then raise exception 'serahterima %: item % tidak ada', new.id, new.item using errcode = '23503'; end if;
    if not exists (select 1 from public.users where id = new."to") then raise exception 'serahterima %: to % bukan id pengguna', new.id, new."to" using errcode = '23503'; end if;
  elsif tg_table_name = 'pengingat' then
    if not exists (select 1 from public.item where id = new.item) then raise exception 'pengingat %: item % tidak ada', new.id, new.item using errcode = '23503'; end if;
  elsif tg_table_name = 'request' then
    if not exists (select 1 from public.users where id = new."by") then raise exception 'request %: by % bukan id pengguna', new.id, new."by" using errcode = '23503'; end if;
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['item','konsolidasi','kedatangan','serahterima','pengingat','request'] loop
    execute format('drop trigger if exists nrb_relasi on public.%I', t);
    execute format('create constraint trigger nrb_relasi after insert or update on public.%I deferrable initially deferred for each row execute function public.nrb_jaga_relasi()', t);
  end loop;
end $$;
