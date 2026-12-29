# Tiga plant dalam satu aplikasi: Lemah Abang, Ngoro, Gresik

Satu alamat aplikasi dan satu database. Di layar login, orang memilih plantnya dulu. Setiap plant hanya melihat datanya sendiri.

| | Bersama | Per plant |
|---|---|---|
| Uraian master item (kode, nama, satuan, buffer, lead time, kelas, spek) | Ya | |
| Stock, request, SRL, monitoring, kedatangan, serah terima, pemohon, pengguna, pengaturan WhatsApp | | Ya |

Mengubah nama atau lead time barang di satu plant otomatis berlaku di semua plant.

## A. Pasang di database (sekali, di luar jam sibuk)

1. Buka aplikasi sebagai admin, menu **Penyimpanan**, tekan **Unduh backup (Excel)**.
2. Supabase, project SIPRAK, **SQL Editor**. Tempel seluruh isi `supabase/pasang-3-plant.sql`, tekan **Run**. Bila muncul peringatan "destructive", itu karena aturan akses lama diganti; lanjutkan.
3. Lihat hasilnya:
   - `Selesai: Lemah Abang, Ngoro, Gresik`: beres.
   - `LANGKAH MANUAL`: buka **Integrations > Data API > Settings**, tambahkan `ngoro` dan `gresik` di **Exposed schemas** tanpa menghapus `public`.
   - `PERLU DICEK`: jangan lanjut dulu. Tabel atau fungsi itu mungkin masih bisa dibuka plant lain.
4. Di aplikasi, login sebagai Admin Warehouse Lemah Abang, menu **Pengguna**, bagian **Siapkan plant lain**: isi nama admin Ngoro dan Gresik, lalu kirim PIN-nya.
5. Pastikan **Authentication > Sign In / Providers > Allow new users to sign up** di Supabase mati.

Setelah itu daftar schema dikelola lewat SQL, bukan dashboard. Mengembalikannya: `alter role authenticator reset pgrst.db_schemas; notify pgrst, 'reload config';` lalu isi Exposed schemas di dashboard.

Berkas SQL ini sudah memuat `migrasi-akun-pin.sql` dan `migrasi-kunci-akses.sql`. Bila satu bagian gagal, semuanya dibatalkan dan database tetap seperti semula.

## B. Salinan otomatis ke Spreadsheet (tiap plant mengatur sendiri)

Dilakukan admin plant masing-masing, di laptop, dengan akun Google plant itu:

1. Buka aplikasi, menu **Penyimpanan > Salinan ke Spreadsheet**, tekan **Hubungkan Spreadsheet**.
2. Pilih yang mau disalin. Isi tautan bila ingin memakai file yang sudah ada; kosongkan untuk dibuatkan file baru.
3. Tekan **Buat skrip**, lalu **Salin skrip**.
4. Buka script.google.com, project baru, hapus isinya, tempel. Pilih fungsi **pasang**, tekan **Run**, beri izin.
5. Kembali ke menu Penyimpanan: statusnya menjadi **Aktif** dan ada tombol **Buka Spreadsheet**.

Skrip berisi kunci yang hanya bisa membaca data plant itu. Bagikan file Spreadsheet-nya saja (sebagai Viewer), bukan project Apps Script-nya. **Hentikan** atau **Atur ulang** langsung mematikan kunci lama.

Diperbarui tiap jam, dan hanya bagian yang berubah yang diunduh. Request, kedatangan, dan serah terima yang sudah dihapus dari aplikasi tetap tersimpan dengan tanda "Sudah tidak ada di aplikasi". Salinan ini satu arah: mengubah Spreadsheet tidak mengubah aplikasi.

## Menambah plant keempat

```sql
select nrb_pasang_plant('cibitung', 'Cibitung');
```

Lalu buat adminnya di menu **Pengguna** seperti langkah A.4.

## Batasan

- Unggah laporan QAD (kedatangan dan serah terima) baru ada di Lemah Abang. Di Ngoro dan Gresik dicatat manual sampai fungsi databasenya disalin (`supabase/ekspor-skema.sql`).
- Ruang database (Free: 500 MB) dipakai bersama oleh semua plant.
- Perubahan struktur database di masa depan harus dijalankan untuk semua plant: jalankan ulang `pasang-3-plant.sql` versi terbaru.
