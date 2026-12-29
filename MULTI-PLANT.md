# Tiga plant dalam satu aplikasi: Lemah Abang, Ngoro, Gresik

Satu alamat aplikasi dan satu database. Di layar login, orang memilih plantnya dulu. Setiap plant hanya melihat datanya sendiri.

| | Bersama | Per plant |
|---|---|---|
| Uraian master item (kode, nama, satuan, buffer, lead time, kelas, spek) | Ya | |
| Stock, request, SRL, monitoring, kedatangan, serah terima, pemohon, pengguna, pengaturan WhatsApp | | Ya |

Mengubah nama atau lead time barang di satu plant otomatis berlaku di semua plant.

## A. Pasang di database (sekali, di laptop, di luar jam sibuk)

1. Buka aplikasi sebagai admin, menu **Penyimpanan**, tekan **Unduh backup (Excel)**.
2. Supabase, project SIPRAK, **SQL Editor**. Tempel seluruh isi `supabase/pasang-3-plant.sql`, tekan **Run**. Bila muncul peringatan "destructive", itu karena aturan akses lama diganti; lanjutkan.
   Hasilnya harus `Selesai: Lemah Abang, Ngoro, Gresik`. Bila ada baris `PERLU DICEK`, jangan lanjut dulu: tabel atau fungsi itu mungkin masih bisa dibuka plant lain.
3. **Integrations > Data API > Settings**, bagian **Exposed schemas**: tambahkan `ngoro` dan `gresik`, simpan. Jangan hapus `public`.
4. Kembali ke SQL Editor, buat admin tiap plant (ganti nama dan PIN 6 angka):

   ```sql
   select ngoro.nrb_admin_pertama('Nama Admin Ngoro', '000000');
   select gresik.nrb_admin_pertama('Nama Admin Gresik', '000000');
   ```

5. Pastikan **Authentication > Sign In / Providers > Allow new users to sign up** mati.
6. Buka aplikasi. Pilihan plant sudah muncul. Admin tiap plant menambah penggunanya di menu **Pengguna**.

Berkas SQL ini sudah memuat `migrasi-akun-pin.sql` dan `migrasi-kunci-akses.sql`. Bila satu bagian gagal, semuanya dibatalkan dan database tetap seperti semula.

## B. Salinan otomatis ke Spreadsheet (sekali)

1. SQL Editor: `select nrb_kunci_salinan();` lalu salin hasilnya. Kunci ini bisa membaca data semua plant, jadi jangan dibagikan.
2. Buka script.google.com, **Project baru**, hapus isinya, tempel `spreadsheet/Salinan.gs`.
3. Ganti `TEMPEL_KUNCI_DI_SINI` dengan kunci tadi. Pilih fungsi **pasang**, tekan **Run**, beri izin.
4. Tiga Spreadsheet muncul di Google Drive, satu per plant. Bagikan file Spreadsheet ke tiap plant sebagai **Viewer**. Jangan membagikan project Apps Script-nya.

Diperbarui tiap jam, dan hanya bagian yang berubah yang diunduh. Request, kedatangan, dan serah terima yang sudah dihapus dari aplikasi tetap tersimpan dengan tanda "Sudah tidak ada di aplikasi". Salinan ini satu arah: mengubah Spreadsheet tidak mengubah aplikasi. Bila gagal, Google mengirim email ke pemilik skrip.

## Menambah plant keempat

```sql
select nrb_pasang_plant('cibitung', 'Cibitung');
select cibitung.nrb_admin_pertama('Nama Admin', '000000');
```

Lalu tambahkan `cibitung` di Exposed schemas. Spreadsheet-nya dibuat sendiri pada jam berikutnya.

## Batasan

- Unggah laporan QAD (kedatangan dan serah terima) baru ada di Lemah Abang. Di Ngoro dan Gresik dicatat manual sampai fungsi databasenya disalin (`supabase/ekspor-skema.sql`).
- Ruang database (Free: 500 MB) dipakai bersama oleh semua plant.
- Perubahan struktur database di masa depan harus dijalankan untuk semua plant: jalankan ulang `pasang-3-plant.sql` versi terbaru.
