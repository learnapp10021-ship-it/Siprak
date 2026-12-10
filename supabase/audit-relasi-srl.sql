-- NRB: AUDIT RELASI RANTAI SRL (BACA SAJA, aman dijalankan kapan saja, tidak mengubah data apa pun).
-- Jalankan di Supabase > SQL Editor. Hasilnya satu tabel: jenis masalah, jumlah, contoh ID.
-- Bila tidak ada masalah, hasilnya satu baris: SEMUA_LOLOS.
--
-- Rantai yang diperiksa:  request -> item -> konsolidasi (satu article dalam satu SRL) -> srl -> kedatangan -> serahterima
-- Basis data ini tidak punya foreign key (semua kolom teks), jadi pemeriksaan ini satu-satunya cara menemukan relasi yang putus.
-- Kode masalah sama dengan pemeriksa di aplikasi (src/lib/trace.js). Detail baris: lihat bagian "DETAIL" di bawah.
--
-- Catatan: SR_LEBIH_JATAH di sini memakai pendekatan (melebihi jumlah pesanan, atau ada serah terima untuk barang
-- yang belum berstatus Sudah di ERO). Pemeriksa di aplikasi memakai jatah kedatangan yang tepat.

create or replace function pg_temp.n(t text) returns numeric language sql immutable as $$
  select case when t ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$' then t::numeric else 0 end
$$;

with v as (
  -- Konsolidasi menunjuk SRL yang tidak ada
  select 'K_SRL_YATIM' as cek, k.id as ref from public.konsolidasi k
   where not exists (select 1 from public.srl s where s.no = k.srl)
  union all
  -- Barang menunjuk konsolidasi yang tidak ada
  select 'ITEM_K_YATIM', i.id from public.item i
   where coalesce(i.kon, '') <> '' and not exists (select 1 from public.konsolidasi k where k.id = i.kon)
  union all
  -- Status barang tidak cocok dengan keanggotaan SRL
  select 'ITEM_STATUS_KON', i.id from public.item i
   where (i.status in ('Validasi Warehouse', 'Sudah di ERO') and coalesce(i.kon, '') = '')
      or (coalesce(i.status, '') not in ('Validasi Warehouse', 'Sudah di ERO') and coalesce(i.kon, '') <> '')
  union all
  -- Article barang berbeda dengan article konsolidasinya
  select 'ITEM_KODE_BEDA', i.id from public.item i join public.konsolidasi k on k.id = i.kon
   where i.kode is distinct from k.kode
  union all
  -- Departemen konsolidasi berbeda dengan SRL-nya
  select 'K_DEPT_BEDA', k.id from public.konsolidasi k join public.srl s on s.no = k.srl
   where s.dept is distinct from k.dept
  union all
  -- Departemen konsolidasi berbeda dengan departemen peminta barangnya
  select 'K_DEPT_BEDA', i.id from public.item i
    join public.konsolidasi k on k.id = i.kon
    join public.request r on r.id = i.req
    join public.users u on u.id = r."by"
   where coalesce(u.dept, '') <> '' and u.dept <> k.dept
  union all
  -- Konsolidasi aktif tanpa barang
  select 'K_KOSONG', k.id from public.konsolidasi k
   where coalesce(k.tahap, '') <> 'Dikeluarkan' and not exists (select 1 from public.item i where i.kon = k.id)
  union all
  -- Konsolidasi Dikeluarkan tetapi masih punya barang
  select 'K_DIKELUARKAN_ISI', k.id from public.konsolidasi k
   where k.tahap = 'Dikeluarkan' and exists (select 1 from public.item i where i.kon = k.id)
  union all
  -- Jumlah di konsolidasi tidak sama dengan jumlah barangnya
  select 'K_ERO_BEDA', k.id from public.konsolidasi k
   where coalesce(k.tahap, '') <> 'Dikeluarkan'
     and exists (select 1 from public.item i where i.kon = k.id)
     and pg_temp.n(k.ero) <> (select sum(pg_temp.n(i.qty)) from public.item i where i.kon = k.id)
  union all
  -- SRL tanpa konsolidasi
  select 'SRL_KOSONG', s.no from public.srl s
   where not exists (select 1 from public.konsolidasi k where k.srl = s.no)
  union all
  -- Nomor SRL ganda setelah dinormalkan (huruf besar atau kecil, spasi)
  select 'SRL_GANDA', string_agg(s.no, ' / ' order by s.no) from public.srl s
   group by upper(regexp_replace(s.no, '\s', '', 'g')) having count(*) > 1
  union all
  -- Kedatangan menunjuk konsolidasi yang tidak ada
  select 'KD_YATIM', d.id from public.kedatangan d
   where not exists (select 1 from public.konsolidasi k where k.id = d.kon)
  union all
  -- Total kedatangan ditambah sisa ditutup melebihi jumlah konsolidasi
  select 'KD_LEBIH_TOTAL', k.id from public.konsolidasi k
   where coalesce(k.tahap, '') <> 'Dikeluarkan'
     and exists (select 1 from public.item i where i.kon = k.id)
     and coalesce((select sum(pg_temp.n(d.qty)) from public.kedatangan d where d.kon = k.id), 0) + pg_temp.n(k.tutup)
         > (select sum(pg_temp.n(i.qty)) from public.item i where i.kon = k.id)
  union all
  -- Serah terima menunjuk barang yang tidak ada
  select 'SR_YATIM', r.id from public.serahterima r
   where not exists (select 1 from public.item i where i.id = r.item)
  union all
  -- Serah terima melebihi jatah (pendekatan, lihat catatan di atas)
  select 'SR_LEBIH_JATAH', i.id from public.item i
   where exists (select 1 from public.serahterima r where r.item = i.id)
     and ( i.status is distinct from 'Sudah di ERO'
        or (select sum(pg_temp.n(r.qty)) from public.serahterima r where r.item = i.id) > pg_temp.n(i.qty) )
  union all
  -- Kolom pelaku atau penerima bukan ID pengguna (penelusuran per orang tidak andal)
  select 'PELAKU_BUKAN_ID', 'konsolidasi ' || k.id || ' (' || k."by" || ')' from public.konsolidasi k
   where coalesce(k."by", '') <> '' and not exists (select 1 from public.users u where u.id = k."by")
  union all
  select 'PELAKU_BUKAN_ID', 'kedatangan ' || d.id || ' (' || d."by" || ')' from public.kedatangan d
   where coalesce(d."by", '') <> '' and not exists (select 1 from public.users u where u.id = d."by")
  union all
  select 'PELAKU_BUKAN_ID', 'serah terima ' || r.id || ' (' || r."to" || ')' from public.serahterima r
   where coalesce(r."to", '') <> '' and not exists (select 1 from public.users u where u.id = r."to")
  union all
  select 'PELAKU_BUKAN_ID', 'pengingat ' || p.id || ' (' || p."by" || ')' from public.pengingat p
   where coalesce(p."by", '') <> '' and not exists (select 1 from public.users u where u.id = p."by")
)
select cek, count(*) as jumlah, (array_agg(ref order by ref))[1:5] as contoh
  from v group by cek
union all
select 'SEMUA_LOLOS', 0, null where not exists (select 1 from v)
 order by 1;

-- DETAIL: untuk melihat semua baris bermasalah, ganti akhir kueri di atas (mulai dari "select cek, count(*)") dengan:
--   select cek, ref from v order by cek, ref;
