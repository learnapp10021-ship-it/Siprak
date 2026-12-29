# Pasang NRB untuk plant lain

> Untuk menambah plant di dalam aplikasi dan database yang sama (Ngoro, Gresik), pakai [`MULTI-PLANT.md`](MULTI-PLANT.md). Panduan di bawah hanya untuk pemasangan yang benar-benar terpisah.

Satu plant = satu database Supabase + satu project Vercel. **Kodenya cukup satu**: semua plant memakai repo ini, jadi setiap perbaikan otomatis sampai ke semua plant. Data tiap plant terpisah total.

Yang dibutuhkan: akun Supabase, akun Vercel yang terhubung ke GitHub ini, dan daftar nama penggunanya.

## 1. Buat database (Supabase)

1. **New project**. Nama bebas, misalnya `nrb-cibitung`. Region: Singapore.
2. Buka **SQL Editor**, tempel seluruh isi `supabase/pasang-plant-baru.sql`, tekan **Run**. Hasil akhirnya harus "Pemasangan selesai".
3. Masih di SQL Editor, buat Admin Warehouse pertama (ganti nama dan PIN 3 sampai 6 angka):

   ```sql
   select nrb_admin_pertama('Nama Admin', '000000');
   ```

4. **Authentication > Sign In / Providers**: matikan **Allow new users to sign up**. Wajib, supaya orang luar tidak bisa mendaftar sendiri.
5. **Project Settings > API Keys**: salin **Project URL** dan **Publishable key**. Jangan pernah memakai Secret key.

Berkas ini hanya untuk project baru. Bila dijalankan di database yang sudah berisi aplikasi, ia berhenti sendiri tanpa mengubah apa pun.

## 2. Buat alamat aplikasi (Vercel)

1. **Add New > Project**, pilih repo ini. Beri nama, misalnya `nrb-cibitung` (alamatnya menjadi `nrb-cibitung.vercel.app`).
2. Isi **Environment Variables** sebelum menekan Deploy:

   | Nama | Isi | Contoh |
   |---|---|---|
   | `VITE_SUPABASE_URL` | Project URL dari langkah 1 | `https://abcd.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable key dari langkah 1 | `sb_publishable_...` |
   | `VITE_PLANT` | Nama plant di layar login dan menu | `Plant Cibitung` |
   | `VITE_DEPT` | Departemen yang dilayani, pisahkan koma | `Maintenance` atau `Maintenance,Utility` |

3. **Deploy**. Kalau variabel database lupa diisi, build sengaja digagalkan supaya plant baru tidak memakai data plant asal.

Mengubah variabel setelah jalan: simpan, lalu **Redeploy**.

## 3. Isi data dari aplikasi

1. Admin Warehouse login, buka **Pengguna > Tambah pengguna**. PIN dibuat otomatis dan bisa disalin untuk dikirim. Minimal: satu Admin Dept.
2. Admin Dept: **Pengguna & Pemohon > Pemohon**, impor nama pemohon dari Excel.
3. Admin Dept atau Admin Warehouse: **Katalog > Impor dari Excel**, impor stock/master item.
4. Coba satu request sampai Serah terima sebelum dibuka untuk semua.

## 4. Opsional

- **Backup otomatis tiap malam**: Database > Extensions, aktifkan `pg_cron`, lalu jalankan ulang `supabase/migrasi-penyimpanan.sql`. Tanpa itu, backup tetap bisa lewat tombol di menu Penyimpanan.
- **Notifikasi WhatsApp**: aktifkan `pg_net`, lalu isi token Fonnte di menu Pengguna.
- **Unggah laporan QAD**: fungsi databasenya belum ada di repo ini, hanya di database plant asal. Tanpa itu, kedatangan dan serah terima dicatat manual. Untuk menyalinnya, jalankan `supabase/ekspor-skema.sql` di database plant asal.

## Kalau ada masalah

| Gejala | Penyebab dan tindakan |
|---|---|
| Build Vercel gagal, "belum punya database sendiri" | Isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY`, lalu Redeploy |
| "Daftar pengguna tidak bisa dimuat" | URL atau key salah, atau SQL langkah 1 belum dijalankan |
| "ID atau PIN salah" | Admin membuka Pengguna, pilih orangnya, isi PIN baru |
| Admin pertama lupa PIN | Jalankan ulang `nrb_admin_pertama` dengan nama yang sama |
| Muncul "DIBATALKAN" di SQL Editor | Project itu sudah berisi aplikasi. Pakai project baru |

Diuji otomatis oleh `src/test/pasang-plant.test.js`: pemasangan dari database kosong, semua aksi tiap peran, dan percobaan akses yang tidak berhak.
