-- Migrasi: form request mengikuti sheet ORDER + item baru tanpa article number.
-- Jalankan SEKALI di Supabase > SQL Editor. Aman diulang (add column if not exists). Tidak menghapus apa pun.
--
-- item (baris barang di request):
--   tipe    : Local / Import
--   urgent  : Urgent / Non Urgent
--   spek    : Spek/Type
--   mesin   : Pengguna / Mesin
--   ket     : Ket. Detail
-- master (daftar barang):
--   cls     : Class dari Stock_Sparepart (BUFFER STOCK, NO-BUFFER STOCK, KONSINYASI, JASA, ...)
--   spek    : Spek/Type (dipakai untuk item baru yang belum punya article number)
-- Item baru memakai kode sementara NEW-0001, NEW-0002, ... di kolom master.k sampai article number diisi.

alter table public.item   add column if not exists tipe   text default '';
alter table public.item   add column if not exists urgent text default '';
alter table public.item   add column if not exists spek   text default '';
alter table public.item   add column if not exists mesin  text default '';
alter table public.item   add column if not exists ket    text default '';

alter table public.master add column if not exists cls    text default '';
alter table public.master add column if not exists spek   text default '';

-- Muat ulang cache skema PostgREST agar kolom baru langsung dikenali API
notify pgrst, 'reload schema';
