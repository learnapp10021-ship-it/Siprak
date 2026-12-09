-- Migrasi: stok per item di master + waktu stok terakhir diperbarui (menu Stok).
-- Jalankan SEKALI di Supabase > SQL Editor. Aman diulang (add column if not exists). Tidak menghapus apa pun.
--
-- master:
--   stok    : jumlah stok hasil impor (angka sebagai teks, mis. '125' atau '12.5'); kosong = belum ada data
--   stok_at : waktu impor stok yang mengisinya, format YYYY-MM-DDTHH:mm (waktu setempat perangkat pengimpor)
-- Menu Stok menampilkan waktu terbaru dari stok_at agar tidak ada impor ulang dalam waktu dekat.

alter table public.master add column if not exists stok    text default '';
alter table public.master add column if not exists stok_at text default '';

-- Muat ulang cache skema PostgREST agar kolom baru langsung dikenali API
notify pgrst, 'reload schema';
