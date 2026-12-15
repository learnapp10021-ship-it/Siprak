-- USULAN tahap 1 (belum dijalankan di produksi): indeks unik pada kolom kunci + indeks pada kolom relasi.
-- Tidak mengubah data, tipe kolom, atau perilaku aplikasi; hanya mempercepat pencarian per id dan per induk,
-- dan membuat database menolak id ganda. Diukur pada replika 1 tahun data: update per id 2,1 ms -> 0,3 ms, cari anak per konsolidasi 1,8 ms -> 0,3 ms.
--
-- SEBELUM MENJALANKAN: jalankan supabase/qa-relasi.sql. Bila cek K01-K08 (id ganda/kosong) > 0, bereskan dulu;
-- indeks unik akan GAGAL pada data ganda (aman: tidak ada yang berubah).
-- Jalankan di luar jam sibuk (tabel besar terkunci sebentar saat indeks dibuat). Aman diulang.
-- Rollback: drop index public.<nama>;

create unique index if not exists users_id_uq on public.users(id);
create unique index if not exists master_k_uq on public.master(k);
create unique index if not exists request_id_uq on public.request(id);
create unique index if not exists item_id_uq on public.item(id);
create unique index if not exists konsolidasi_id_uq on public.konsolidasi(id);
create unique index if not exists srl_no_uq on public.srl("no");
create unique index if not exists kedatangan_id_uq on public.kedatangan(id);
create unique index if not exists serahterima_id_uq on public.serahterima(id);
create unique index if not exists pengingat_id_uq on public.pengingat(id);
create unique index if not exists pemohon_id_uq on public.pemohon(id);

create index if not exists item_req_ix on public.item(req);
create index if not exists item_kode_ix on public.item(kode);
create index if not exists item_kon_ix on public.item(kon) where kon <> '';
create index if not exists item_status_ix on public.item(status);
create index if not exists konsolidasi_srl_ix on public.konsolidasi(srl);
create index if not exists konsolidasi_kode_ix on public.konsolidasi(kode);
create index if not exists kedatangan_kon_ix on public.kedatangan(kon);
create index if not exists serahterima_item_ix on public.serahterima(item);
create index if not exists pengingat_item_ix on public.pengingat(item);
create index if not exists request_by_ix on public.request("by");
