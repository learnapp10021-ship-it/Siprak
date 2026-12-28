-- QA relasi database NRB (HANYA BACA: tidak mengubah apa pun). Jalankan di Supabase > SQL Editor, satu kali, lalu kirim hasilnya.
-- Hasil: satu tabel (kode, tingkat, jumlah, keterangan, contoh). Baris dengan jumlah 0 berarti lolos.
-- Tabel atau kolom yang tidak ada ditulis "TIDAK BISA DIPERIKSA" dan tidak menghentikan pemeriksaan lain.
--   KRITIS = data sudah tidak konsisten, perlu dibetulkan.   TINGGI = risiko integritas/keamanan/skala.   INFO = gambaran.
-- Aturan di sini sama dengan backend/src/rules.gs (relasi, status, jumlah); asumsi kolom: DEFAULT_COLS di src/lib/supa.js.

drop table if exists pg_temp.qa_cek;
create temp table qa_cek (kode text, tingkat text, jml bigint, ket text, contoh text);

do $qa$
declare
  c record;
  v_n bigint; v_s text;
  -- (kode, tingkat, keterangan, sql yang mengembalikan satu kolom teks: id baris bermasalah)
  cek text[][] := array[
   -- ===== Relasi: kolom penunjuk harus ada di tabel induk (kosong = tidak dipakai) =====
   ['R01','KRITIS','request.by tidak ada di users', $$select r.id from public.request r where r."by"<>'' and not exists(select 1 from public.users u where u.id=r."by")$$],
   ['R02','KRITIS','request.pemohon tidak ada di pemohon', $$select r.id from public.request r where r.pemohon<>'' and not exists(select 1 from public.pemohon p where p.id=r.pemohon)$$],
   ['R03','KRITIS','item.req tidak ada di request', $$select i.id from public.item i where not exists(select 1 from public.request r where r.id=i.req)$$],
   ['R04','KRITIS','item.kode tidak ada di master', $$select i.id from public.item i where not exists(select 1 from public.master m where m.k=i.kode)$$],
   ['R05','KRITIS','item.kon tidak ada di konsolidasi', $$select i.id from public.item i where i.kon<>'' and not exists(select 1 from public.konsolidasi k where k.id=i.kon)$$],
   ['R06','KRITIS','konsolidasi.by tidak ada di users', $$select k.id from public.konsolidasi k where not exists(select 1 from public.users u where u.id=k."by")$$],
   ['R07','KRITIS','konsolidasi.kode tidak ada di master', $$select k.id from public.konsolidasi k where not exists(select 1 from public.master m where m.k=k.kode)$$],
   ['R08','KRITIS','konsolidasi.srl tidak ada di srl', $$select k.id from public.konsolidasi k where not exists(select 1 from public.srl s where s."no"=k.srl)$$],
   ['R09','KRITIS','kedatangan.kon tidak ada di konsolidasi', $$select d.id from public.kedatangan d where not exists(select 1 from public.konsolidasi k where k.id=d.kon)$$],
   ['R10','KRITIS','kedatangan.by tidak ada di users', $$select d.id from public.kedatangan d where d."by"<>'' and not exists(select 1 from public.users u where u.id=d."by")$$],
   ['R11','KRITIS','serahterima.item tidak ada di item', $$select s.id from public.serahterima s where not exists(select 1 from public.item i where i.id=s.item)$$],
   ['R12','KRITIS','serahterima.to tidak ada di users maupun pemohon', $$select s.id from public.serahterima s where not exists(select 1 from public.users u where u.id=s."to") and not exists(select 1 from public.pemohon p where p.id=s."to")$$],
   ['R13','KRITIS','pengingat.item tidak ada di item', $$select p.id from public.pengingat p where not exists(select 1 from public.item i where i.id=p.item)$$],
   ['R14','KRITIS','pengingat.by tidak ada di users', $$select p.id from public.pengingat p where not exists(select 1 from public.users u where u.id=p."by")$$],
   ['R15','KRITIS','users.boss tidak ada di users', $$select u.id from public.users u where u.boss<>'' and not exists(select 1 from public.users b where b.id=u.boss)$$],
   -- kolom pengguna yang masih berisi NAMA (format lama), bukan ID
   ['N01','KRITIS','kolom pengguna berisi NAMA, bukan ID (konsolidasi.by/kedatangan.by/serahterima.to/pengingat.by)', $$select x.id from (select id,"by" v from public.konsolidasi union all select id,"by" from public.kedatangan union all select id,"to" from public.serahterima union all select id,"by" from public.pengingat) x where not exists(select 1 from public.users u where u.id=x.v) and exists(select 1 from public.users u where lower(u.n)=lower(x.v))$$],
   -- ===== Kunci ganda =====
   ['K01','KRITIS','users.id ganda', $$select id from public.users group by id having count(*)>1$$],
   ['K02','KRITIS','master.k ganda', $$select k from public.master group by k having count(*)>1$$],
   ['K03','KRITIS','request.id ganda', $$select id from public.request group by id having count(*)>1$$],
   ['K04','KRITIS','item.id ganda', $$select id from public.item group by id having count(*)>1$$],
   ['K05','KRITIS','konsolidasi.id ganda', $$select id from public.konsolidasi group by id having count(*)>1$$],
   ['K06','KRITIS','srl.no ganda', $$select "no" from public.srl group by "no" having count(*)>1$$],
   ['K07','KRITIS','kedatangan/serahterima/pengingat.id ganda', $$select 'KD '||id from public.kedatangan group by id having count(*)>1 union all select 'SR '||id from public.serahterima group by id having count(*)>1 union all select 'RM '||id from public.pengingat group by id having count(*)>1$$],
   ['K08','KRITIS','id kosong pada tabel berkunci id', $$select 'request' from public.request where coalesce(id,'')='' union all select 'item' from public.item where coalesce(id,'')='' union all select 'konsolidasi' from public.konsolidasi where coalesce(id,'')=''$$],
   -- ===== Nilai di luar daftar / format salah =====
   ['E01','KRITIS','request.st di luar daftar', $$select id||'='||st from public.request where st not in ('Draft','Menunggu Approval','Disetujui','Ditolak','Dibatalkan')$$],
   ['E02','KRITIS','item.status di luar daftar', $$select id||'='||status from public.item where status not in ('Draft','Menunggu Approval','Approved','Validasi Warehouse','Sudah di ERO','Ditolak','Dibatalkan')$$],
   ['E03','KRITIS','konsolidasi.tahap di luar daftar', $$select id||'='||tahap from public.konsolidasi where tahap not in ('Validasi Warehouse','Sudah di ERO','Dikeluarkan')$$],
   ['E04','KRITIS','users.role di luar daftar', $$select id||'='||role from public.users where role not in ('User','Atasan','Admin Dept','Admin Warehouse','Spv Warehouse')$$],
   ['E05','KRITIS','angka tidak valid (item.qty <= 0, kedatangan/serahterima.qty, konsolidasi.ero/tutup)', $$select 'item '||id from public.item where qty !~ '^\d+(\.\d+)?$' or (case when qty ~ '^\d+(\.\d+)?$' then qty::numeric else 0 end)<=0 union all select 'kedatangan '||id from public.kedatangan where qty !~ '^\d+(\.\d+)?$' or (lebih<>'' and lebih !~ '^\d+(\.\d+)?$') union all select 'serahterima '||id from public.serahterima where qty !~ '^\d+(\.\d+)?$' union all select 'konsolidasi '||id from public.konsolidasi where ero !~ '^\d+(\.\d+)?$' or (tutup<>'' and tutup !~ '^\d+(\.\d+)?$')$$],
   ['E06','KRITIS','tanggal bukan YYYY-MM-DD (request.tgl, item.datang/pakai, kedatangan.tgl, serahterima.tgl, srl.est)', $$select 'request '||id from public.request where tgl !~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' union all select 'item '||id from public.item where datang !~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' or (pakai<>'' and pakai !~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$') union all select 'kedatangan '||id from public.kedatangan where tgl !~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' union all select 'serahterima '||id from public.serahterima where tgl !~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' union all select 'srl '||"no" from public.srl where est<>'' and est !~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$'$$],
   ['E07','TINGGI','format ID: request RQ-nnn, item ITM-nnn, konsolidasi KON-nnn', $$select 'request '||id from public.request where id !~ '^RQ-\d{3,}$' union all select 'item '||id from public.item where id !~ '^ITM-\d{3,}$' union all select 'konsolidasi '||id from public.konsolidasi where id !~ '^KON-\d{3,}$'$$],
   -- ===== Konsistensi antar tabel =====
   ['L01','KRITIS','item berstatus Validasi Warehouse / Sudah di ERO tanpa konsolidasi', $$select id from public.item where status in ('Validasi Warehouse','Sudah di ERO') and kon=''$$],
   ['L02','KRITIS','item dengan status lain tetapi kon terisi', $$select id from public.item where status not in ('Validasi Warehouse','Sudah di ERO') and kon<>''$$],
   ['L03','KRITIS','status item tidak sama dengan tahap konsolidasinya', $$select i.id from public.item i join public.konsolidasi k on k.id=i.kon where i.status in ('Validasi Warehouse','Sudah di ERO') and i.status<>k.tahap$$],
   ['L04','KRITIS','konsolidasi Dikeluarkan tetapi masih punya item', $$select k.id from public.konsolidasi k where k.tahap='Dikeluarkan' and exists(select 1 from public.item i where i.kon=k.id)$$],
   ['L05','KRITIS','departemen konsolidasi tidak sama dengan SRL', $$select k.id from public.konsolidasi k join public.srl s on s."no"=k.srl where k.dept<>s.dept$$],
   ['L06','KRITIS','kode barang item tidak sama dengan konsolidasinya', $$select i.id from public.item i join public.konsolidasi k on k.id=i.kon where i.kode<>k.kode$$],
   -- ===== Jumlah =====
   ['J01','KRITIS','konsolidasi: datang + ditutup melebihi total request', $$select k.id from public.konsolidasi k where coalesce((select sum(case when d.qty ~ '^\d+(\.\d+)?$' then d.qty::numeric else 0 end) from public.kedatangan d where d.kon=k.id),0) + (case when k.tutup ~ '^\d+(\.\d+)?$' then k.tutup::numeric else 0 end) > coalesce((select sum(case when i.qty ~ '^\d+(\.\d+)?$' then i.qty::numeric else 0 end) from public.item i where i.kon=k.id and i.status not in ('Ditolak','Dibatalkan')),0)+1e-9$$],
   ['J02','KRITIS','item: total serah terima melebihi qty request', $$select i.id from public.item i where coalesce((select sum(case when s.qty ~ '^\d+(\.\d+)?$' then s.qty::numeric else 0 end) from public.serahterima s where s.item=i.id),0) > (case when i.qty ~ '^\d+(\.\d+)?$' then i.qty::numeric else 0 end)+1e-9$$],
   ['J03','KRITIS','konsolidasi: serah terima melebihi barang yang sudah datang', $$select k.id from public.konsolidasi k where coalesce((select sum(case when s.qty ~ '^\d+(\.\d+)?$' then s.qty::numeric else 0 end) from public.serahterima s join public.item i on i.id=s.item where i.kon=k.id),0) > coalesce((select sum(case when d.qty ~ '^\d+(\.\d+)?$' then d.qty::numeric else 0 end) from public.kedatangan d where d.kon=k.id),0)+1e-9$$],
   -- ===== Operasional =====
   ['T01','TINGGI','transaksi (tx) belum selesai (bukan OK)', $$select tx from public.tx where coalesce(status,'')<>'OK'$$],
   -- ===== Struktur database (apakah relasi dijaga oleh database itu sendiri) =====
   ['S01','TINGGI','tabel inti TANPA indeks unik/primary key pada kolom kuncinya', $$select t||'.'||c from (values ('users','id'),('master','k'),('request','id'),('item','id'),('konsolidasi','id'),('srl','no'),('kedatangan','id'),('serahterima','id'),('pengingat','id'),('pemohon','id')) v(t,c) where to_regclass('public.'||t) is not null and not exists(select 1 from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum=i.indkey[0] where i.indrelid=to_regclass('public.'||t) and a.attname=c and i.indisunique and i.indnatts=1)$$],
   ['S02','TINGGI','kolom relasi TANPA indeks (join dan pencarian anak jadi pindai penuh)', $$select t||'.'||c from (values ('item','req'),('item','kode'),('item','kon'),('item','status'),('konsolidasi','srl'),('konsolidasi','kode'),('kedatangan','kon'),('serahterima','item'),('pengingat','item'),('request','by')) v(t,c) where to_regclass('public.'||t) is not null and not exists(select 1 from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum=i.indkey[0] where i.indrelid=to_regclass('public.'||t) and a.attname=c)$$],
   ['S03','TINGGI','tabel inti tanpa satu pun FOREIGN KEY (relasi hanya dijaga aplikasi)', $$select t from (values ('item'),('konsolidasi'),('kedatangan'),('serahterima'),('pengingat'),('request')) v(t) where to_regclass('public.'||t) is not null and not exists(select 1 from pg_constraint where conrelid=to_regclass('public.'||t) and contype='f')$$],
   ['S04','TINGGI','tabel inti tanpa CHECK constraint (status/angka/tanggal bebas diisi apa saja)', $$select t from (values ('item'),('konsolidasi'),('kedatangan'),('serahterima'),('request'),('users')) v(t) where to_regclass('public.'||t) is not null and not exists(select 1 from pg_constraint where conrelid=to_regclass('public.'||t) and contype='c')$$],
   ['S05','INFO','kolom bukan teks di tabel inti (angka/tanggal bertipe asli)', $$select table_name||'.'||column_name||':'||data_type from information_schema.columns where table_schema='public' and table_name in ('users','master','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','pemohon') and data_type not in ('text','character varying') and column_name not in ('seq')$$],
   ['S06','TINGGI','tabel inti tanpa Row Level Security', $$select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname in ('users','master','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','pemohon','tx') and not c.relrowsecurity$$],
   ['S07','TINGGI','kebijakan tulis berlaku untuk SEMUA pengguna login (using true): peran tidak ditegakkan database', $$select tablename||'.'||policyname from pg_policies where schemaname='public' and cmd in ('INSERT','UPDATE','DELETE','ALL') and tablename in ('users','master','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','pemohon') and coalesce(qual,'true')='true' and coalesce(with_check,'true')='true'$$],
   ['S08','INFO','ukuran tabel inti (baris perkiraan, MB)', $$select relname||' '||reltuples::bigint||' baris '||round(pg_total_relation_size(c.oid)/1048576.0,1)||' MB' from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname in ('users','master','request','item','konsolidasi','srl','kedatangan','serahterima','pengingat','pemohon','tx','monitor') order by pg_total_relation_size(c.oid) desc$$]
  ];
  i int;
begin
  for i in 1..array_length(cek,1) loop
    begin
      execute format('select count(*), left(string_agg(x, '', '' order by x) filter (where x is not null), 160) from (select x from (%s) q(x) limit 100000) s', cek[i][4]) into v_n, v_s;
      -- jumlah baris bermasalah (bukan dibatasi contoh)
      insert into pg_temp.qa_cek values (cek[i][1], cek[i][2], v_n, cek[i][3], case when v_n=0 then '' else (select string_agg(y, ', ') from (select y from regexp_split_to_table(coalesce(v_s,''), ', ') y limit 5) z) end);
    exception when others then
      insert into pg_temp.qa_cek values (cek[i][1], cek[i][2], -1, cek[i][3], 'TIDAK BISA DIPERIKSA: '||left(sqlerrm,110));
    end;
  end loop;
end
$qa$;

select kode, tingkat, jml as jumlah, ket as keterangan, contoh
from pg_temp.qa_cek
order by case tingkat when 'KRITIS' then 1 when 'TINGGI' then 2 else 3 end, kode;
