-- QA relasi database, padanan PENUH aturan rules.gs (BACA SAJA). Melengkapi supabase/qa-relasi.sql (cek operasional dan struktur). Tidak membuat, mengubah, atau menghapus apa pun.
-- Jalankan di Supabase > SQL Editor. Hasil kosong (0 baris) = semua aturan terpenuhi.
-- Tiap baris hasil = satu aturan yang dilanggar: severitas, aturan, jumlah baris, contoh kunci (maks. 5).
--   ERROR   : relasi putus / status tidak konsisten / jumlah tidak masuk akal. Perlu dibereskan.
--   PERINGATAN: format atau potensi masalah yang tidak merusak relasi.
--
-- Sumber aturan: backend/src/rules.gs (REL dan vLinks_), yang selama ini menjaga backend Apps Script. Di Supabase tidak ada
-- foreign key di database, jadi relasi hanya dijaga aplikasi; berkas ini memeriksanya langsung pada data.
-- Diuji dengan uji diferensial terhadap rules.gs: backend/test/qa-relasi-sql.mjs.
with
u  as (select coalesce(id,'')  id, coalesce(n,'') n, coalesce(dept,'') dept, coalesce(role,'') role, coalesce(boss,'') boss, coalesce(hp,'') hp from public.users),
m  as (select coalesce(k,'') k, coalesce(n,'') n, coalesce(sat,'') sat, coalesce(buf,'') buf, coalesce(kons,'') kons, coalesce(lead,'') lead from public.master),
r  as (select coalesce(id,'') id, coalesce(by,'') by, coalesce(pemohon,'') pemohon, coalesce(tgl,'') tgl, coalesce(st,'') st, coalesce(at,'') at from public.request),
i  as (select coalesce(id,'') id, coalesce(req,'') req, coalesce(kode,'') kode, coalesce(qty,'') qty, coalesce(datang,'') datang, coalesce(pakai,'') pakai,
              coalesce(status,'') status, coalesce(appr,'') appr, coalesce(kon,'') kon from public.item),
k  as (select coalesce(id,'') id, coalesce(dept,'') dept, coalesce(by,'') by, coalesce(kode,'') kode, coalesce(tahap,'') tahap, coalesce(srl,'') srl,
              coalesce(ero,'') ero, coalesce(tutup,'') tutup from public.konsolidasi),
l  as (select coalesce(no,'') no, coalesce(dept,'') dept, coalesce(est,'') est from public.srl),
kd as (select coalesce(id,'') id, coalesce(kon,'') kon, coalesce(qty,'') qty, coalesce(lebih,'') lebih, coalesce(by,'') by, coalesce(tgl,'') tgl, coalesce(at,'') at from public.kedatangan),
sr as (select coalesce(id,'') id, coalesce(item,'') item, coalesce(qty,'') qty, coalesce("to",'') "to", coalesce(tgl,'') tgl, coalesce(at,'') at from public.serahterima),
rm as (select coalesce(id,'') id, coalesce(item,'') item, coalesce(by,'') by, coalesce(at,'') at from public.pengingat),
pm as (select coalesce(id,'') id from public.pemohon),
-- angka untuk penjumlahan (teks bukan angka dihitung 0; angka negatif ikut dijumlahkan, sama seperti aplikasi)
ik as (select i.*, case when qty ~ '^-?\d+(\.\d+)?$' then qty::numeric else 0 end qn from i),
kn as (select k.*, case when tutup ~ '^-?\d+(\.\d+)?$' then tutup::numeric else 0 end tn from k),
kdn as (select kd.*, case when qty ~ '^-?\d+(\.\d+)?$' then qty::numeric else 0 end qn, case when lebih ~ '^-?\d+(\.\d+)?$' then lebih::numeric else 0 end ln from kd),
srn as (select sr.*, case when qty ~ '^-?\d+(\.\d+)?$' then qty::numeric else 0 end qn from sr),
-- ringkasan per konsolidasi dan per barang
tot as (select kon, sum(qn) t from ik where kon <> '' and status not in ('Ditolak','Dibatalkan') group by kon),
got as (select kon, sum(qn) g from kdn group by kon),
hand as (select item, sum(qn) h from srn group by item),
outk as (select i.kon, sum(coalesce(h.h,0)) o from ik i left join hand h on h.item = i.id where i.kon <> '' group by i.kon),
kbad as (select kn.id from kn left join tot on tot.kon = kn.id left join got on got.kon = kn.id
         where coalesce(got.g,0) + kn.tn > coalesce(tot.t,0) + 1e-9),
v(sev, aturan, tabel, kunci) as (
  -- ===== kolom wajib / format / enum =====
  select 'ERROR','Users: nama, dept, atau role kosong','Users',id from u where n='' or dept='' or role=''
  union all select 'ERROR','Users: role tidak dikenal','Users',id from u where role <> '' and role not in ('User','Atasan','Admin Dept','Admin Warehouse','Spv Warehouse')
  union all select 'PERINGATAN','Users: nomor WA tidak berbentuk nomor Indonesia','Users',id from u where hp <> '' and regexp_replace(hp,'[^0-9]','','g') !~ '^(0|62)8[0-9]{7,12}$'
  union all select 'ERROR','Master: nama atau satuan kosong','Master',k from m where n='' or sat=''
  union all select 'ERROR','Master: buf/kons harus 0 atau 1','Master',k from m where buf !~ '^[01]$' or kons !~ '^[01]$'
  union all select 'ERROR','Master: lead harus bilangan bulat >= 0','Master',k from m where lead !~ '^\d+$'
  union all select 'ERROR','Request: tanggal atau status tidak sah','Request',id from r where tgl !~ '^\d{4}-\d{2}-\d{2}$' or st not in ('Draft','Menunggu Approval','Disetujui','Ditolak','Dibatalkan')
  union all select 'ERROR','Request: waktu (at) tidak sah','Request',id from r where at <> '' and at !~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$'
  union all select 'ERROR','Item: qty harus angka > 0','Item',id from ik where qty !~ '^\d+(\.\d+)?$' or qn <= 0
  union all select 'ERROR','Item: tanggal datang/pakai tidak sah','Item',id from i where datang !~ '^\d{4}-\d{2}-\d{2}$' or (pakai <> '' and pakai !~ '^\d{4}-\d{2}-\d{2}$')
  union all select 'ERROR','Item: status tidak dikenal','Item',id from i where status not in ('Draft','Menunggu Approval','Approved','Validasi Warehouse','Sudah di ERO','Ditolak','Dibatalkan')
  union all select 'ERROR','Item: waktu approve (appr) tidak sah','Item',id from i where appr <> '' and appr !~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$'
  union all select 'ERROR','Konsolidasi: dept kosong','Konsolidasi',id from k where dept=''
  union all select 'ERROR','Konsolidasi: tahap tidak dikenal','Konsolidasi',id from k where tahap not in ('Validasi Warehouse','Sudah di ERO','Dikeluarkan')
  union all select 'ERROR','Konsolidasi: ero/tutup harus angka >= 0','Konsolidasi',id from k where ero !~ '^\d+(\.\d+)?$' or tutup !~ '^\d+(\.\d+)?$'
  union all select 'ERROR','SRL: dept kosong atau tanggal est tidak sah','SRL',no from l where dept='' or (est <> '' and est !~ '^\d{4}-\d{2}-\d{2}$')
  union all select 'ERROR','Kedatangan: qty/lebih harus angka >= 0, tanggal sah','Kedatangan',id from kd where qty !~ '^\d+(\.\d+)?$' or lebih !~ '^\d+(\.\d+)?$' or tgl !~ '^\d{4}-\d{2}-\d{2}$' or (at <> '' and at !~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$')
  union all select 'ERROR','SerahTerima: qty harus angka > 0, tanggal sah','SerahTerima',id from srn where qty !~ '^\d+(\.\d+)?$' or qn <= 0 or tgl !~ '^\d{4}-\d{2}-\d{2}$' or (at <> '' and at !~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$')
  union all select 'ERROR','Pengingat: waktu (at) wajib dan sah','Pengingat',id from rm where at !~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$'
  -- ===== format ID (nextId bisa salah bila formatnya menyimpang) =====
  union all select 'PERINGATAN','Request: ID bukan RQ-nnn','Request',id from r where id !~ '^RQ-\d{3,}$'
  union all select 'PERINGATAN','Item: ID bukan ITM-nnn','Item',id from i where id !~ '^ITM-\d{3,}$'
  union all select 'PERINGATAN','Konsolidasi: ID bukan KON-nnn','Konsolidasi',id from k where id !~ '^KON-\d{3,}$'
  union all select 'PERINGATAN','Kedatangan: ID bukan KD-nnn','Kedatangan',id from kd where id !~ '^KD-\d{3,}$'
  union all select 'PERINGATAN','SerahTerima: ID bukan SR-nnn','SerahTerima',id from sr where id !~ '^SR-\d{3,}$'
  union all select 'PERINGATAN','Pengingat: ID bukan RM-nnn','Pengingat',id from rm where id !~ '^RM-\d{3,}$'
  -- ===== relasi (foreign key yang tidak ada di database) =====
  union all select 'ERROR','Users.boss: atasan tidak ada','Users',id from u where boss <> '' and boss not in (select id from u)
  union all select 'ERROR','Users.boss: atasan = diri sendiri','Users',id from u where boss <> '' and boss = id
  union all select 'ERROR','Users.boss: atasan bukan ber-role Atasan','Users',x.id from u x join u b on b.id = x.boss where x.boss <> x.id and b.role <> 'Atasan'
  union all select 'ERROR','Request.by: pemohon (akun) tidak ada','Request',id from r where by not in (select id from u)
  union all select 'PERINGATAN','Request.pemohon: daftar pemohon tidak ada','Request',id from r where pemohon <> '' and pemohon not in (select id from pm)
  union all select 'ERROR','Item.req: request induk tidak ada','Item',id from i where req not in (select id from r)
  union all select 'ERROR','Item.kode: barang tidak ada di Master','Item',id from i where kode not in (select k from m)
  union all select 'ERROR','Item.kon: konsolidasi tidak ada','Item',id from i where kon <> '' and kon not in (select id from k)
  union all select 'ERROR','Konsolidasi.by: pembuat tidak ada','Konsolidasi',id from k where by not in (select id from u)
  union all select 'ERROR','Konsolidasi.kode: barang tidak ada di Master','Konsolidasi',id from k where kode not in (select k from m)
  union all select 'ERROR','Konsolidasi.srl: SRL tidak ada','Konsolidasi',id from k where srl not in (select no from l)
  union all select 'ERROR','Kedatangan.kon: konsolidasi tidak ada','Kedatangan',id from kd where kon not in (select id from k)
  union all select 'ERROR','Kedatangan.by: pencatat tidak ada','Kedatangan',id from kd where by not in (select id from u)
  union all select 'ERROR','SerahTerima.item: barang tidak ada','SerahTerima',id from sr where item not in (select id from i)
  union all select 'ERROR','SerahTerima.to: penerima tidak ada','SerahTerima',id from sr where "to" not in (select id from u union select id from public.pemohon)
  union all select 'ERROR','Pengingat.item: barang tidak ada','Pengingat',id from rm where item not in (select id from i)
  union all select 'ERROR','Pengingat.by: pengirim tidak ada','Pengingat',id from rm where by not in (select id from u)
  -- ===== konsistensi status dan jumlah =====
  union all select 'ERROR','Item: status Validasi/Sudah di ERO wajib punya konsolidasi','Item',id from i where status in ('Validasi Warehouse','Sudah di ERO') and kon = ''
  union all select 'ERROR','Item: konsolidasi harus kosong untuk status lain','Item',id from i where status not in ('Validasi Warehouse','Sudah di ERO') and kon <> ''
  union all select 'ERROR','Item: kode barang beda dengan konsolidasinya','Item',i.id from i join k on k.id = i.kon where k.kode <> i.kode
  union all select 'ERROR','Item: status beda dengan tahap konsolidasinya','Item',i.id from i join k on k.id = i.kon where i.status in ('Validasi Warehouse','Sudah di ERO') and k.tahap <> i.status
  union all select 'ERROR','Konsolidasi: dept beda dengan SRL','Konsolidasi',k.id from k join l on l.no = k.srl where l.dept <> k.dept
  union all select 'ERROR','Konsolidasi: tahap Dikeluarkan tapi masih berisi barang','Konsolidasi',k.id from k where tahap = 'Dikeluarkan' and exists (select 1 from i where i.kon = k.id)
  union all select 'ERROR','Konsolidasi: ada barang yang statusnya beda dengan tahap','Konsolidasi',k.id from k where tahap <> 'Dikeluarkan' and exists (select 1 from i where i.kon = k.id and i.status <> k.tahap)
  union all select 'ERROR','Konsolidasi: datang + ditutup melebihi total request','Konsolidasi',id from kbad
  union all select 'ERROR','Kedatangan: qty dan lebih sama-sama kosong/0','Kedatangan',id from kdn where qn <= 0 and ln <= 0
  union all select 'ERROR','Kedatangan: SRL belum divalidasi Warehouse','Kedatangan',kd.id from kd join k on k.id = kd.kon where k.tahap <> 'Sudah di ERO'
  union all select 'ERROR','Kedatangan: datang + ditutup melebihi total request','Kedatangan',kd.id from kd join kbad on kbad.id = kd.kon
  union all select 'ERROR','SerahTerima: barang belum berstatus Sudah di ERO','SerahTerima',sr.id from sr join i on i.id = sr.item where i.status <> 'Sudah di ERO'
  union all select 'ERROR','SerahTerima: total diserahkan melebihi qty request','SerahTerima',sr.id from sr join ik on ik.id = sr.item join hand on hand.item = ik.id where hand.h > ik.qn + 1e-9
  union all select 'ERROR','SerahTerima: total diserahkan melebihi barang yang sudah datang','SerahTerima',sr.id
    from sr join i on i.id = sr.item join k on k.id = i.kon join outk on outk.kon = k.id left join got on got.kon = k.id where outk.o > coalesce(got.g,0) + 1e-9
  -- ===== kunci SRL ganda setelah perapian (spasi/huruf besar/awalan SRL): mengacaukan pencocokan Monitoring =====
  union all select 'PERINGATAN','SRL: dua nomor jadi sama setelah dirapikan (huruf besar/spasi/awalan SRL)','SRL',min(no)
    from l group by regexp_replace(regexp_replace(upper(btrim(no)),'\s+','','g'),'^SRL[-.:]?(?=\d+$)','') having count(*) > 1
)
select sev as severitas, aturan, count(*) as jumlah, (array_agg(tabel || ' ' || kunci order by kunci))[1:5] as contoh
from v
group by sev, aturan
order by case sev when 'ERROR' then 0 else 1 end, aturan;
