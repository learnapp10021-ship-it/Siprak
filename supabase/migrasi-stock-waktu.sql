-- Migrasi: waktu stock diperbarui (menu Stock + peringatan di Impor master item).
-- Jalankan SEKALI di Supabase > SQL Editor. Aman diulang (add column if not exists). Tidak menghapus apa pun.
--
-- master.at : stempel waktu impor terakhir baris itu (WIB perangkat pengimpor, format 2026-12-09T14:32).
--             Diisi otomatis oleh aksi Impor master item; waktu "Stock diperbarui" = nilai terbaru di kolom ini.

alter table public.master add column if not exists at text default '';

-- Muat ulang cache skema PostgREST agar kolom baru langsung dikenali API
notify pgrst, 'reload schema';
